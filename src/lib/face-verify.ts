import { computeFacialMetrics, type Landmark3D } from "@/lib/psl-engine";
import type { FacialMetrics } from "@/types/psl";

const MEDIAPIPE_WASM_URL =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22-rc.20250304/wasm";
const FACE_LANDMARKER_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

export interface VerifiedFacePayload {
  metrics: FacialMetrics;
  cleanDataUrl: string;
  apiDataUrl: string;
  previewUrl: string;
}

export interface FaceLandmarkerInstance {
  detect: (img: HTMLCanvasElement) => {
    faceLandmarks?: Landmark3D[][];
  };
}

function selectPrimaryFace(faces: Landmark3D[][]): Landmark3D[] | null {
  let bestFace: Landmark3D[] | null = null;
  let bestScore = -1;

  for (const landmarks of faces) {
    if (!landmarks || landmarks.length < 468) continue;
    let minX = 1;
    let maxX = 0;
    let minY = 1;
    let maxY = 0;
    for (const pt of landmarks) {
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.y > maxY) maxY = pt.y;
    }
    const area = Math.max(0.0001, (maxX - minX) * (maxY - minY));
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const centerDist = Math.hypot(cx - 0.5, cy - 0.5);
    const score = area * (1 - 0.45 * centerDist);
    if (score > bestScore) {
      bestScore = score;
      bestFace = landmarks;
    }
  }

  return bestFace;
}

function computePrimaryFaceCrop(
  landmarks: Landmark3D[],
  w: number,
  h: number
): { cropX: number; cropY: number; cropW: number; cropH: number } {
  let minX = 1;
  let maxX = 0;
  let minY = 1;
  let maxY = 0;
  for (const pt of landmarks) {
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.y > maxY) maxY = pt.y;
  }

  const faceW = Math.max(1, (maxX - minX) * w);
  const faceH = Math.max(1, (maxY - minY) * h);
  const faceCx = ((minX + maxX) / 2) * w;
  const faceCy = ((minY + maxY) / 2) * h;

  const cropSide = Math.max(faceW, faceH) * 2.05;
  const targetCy = faceCy - faceH * 0.08;

  const cropW = Math.min(w, Math.max(Math.round(faceW * 1.35), Math.round(cropSide)));
  const cropH = Math.min(
    h,
    Math.max(Math.round(faceH * 1.35), Math.round(cropSide * 1.08))
  );
  const cropX = Math.max(0, Math.min(w - cropW, Math.round(faceCx - cropW / 2)));
  const cropY = Math.max(0, Math.min(h - cropH, Math.round(targetCy - cropH / 2)));

  return { cropX, cropY, cropW, cropH };
}

function drawLandmarksOverlay(
  ctx: CanvasRenderingContext2D,
  landmarks: Landmark3D[],
  w: number,
  h: number
) {
  ctx.save();
  ctx.fillStyle = "rgba(245, 196, 81, 0.72)";
  for (let i = 0; i < landmarks.length; i += 2) {
    const p = landmarks[i];
    ctx.beginPath();
    ctx.arc(p.x * w, p.y * h, Math.max(1.2, w * 0.0022), 0, Math.PI * 2);
    ctx.fill();
  }

  const jawIndices = [172, 136, 150, 149, 176, 152, 377, 400, 378, 365, 397];
  ctx.strokeStyle = "rgba(245, 196, 81, 0.85)";
  ctx.lineWidth = Math.max(1.5, w * 0.003);
  ctx.beginPath();
  jawIndices.forEach((idx, i) => {
    const pt = landmarks[idx];
    if (!pt) return;
    if (i === 0) ctx.moveTo(pt.x * w, pt.y * h);
    else ctx.lineTo(pt.x * w, pt.y * h);
  });
  ctx.stroke();

  const lOuter = landmarks[33];
  const lInner = landmarks[133];
  const rInner = landmarks[362];
  const rOuter = landmarks[263];
  if (lOuter && lInner && rInner && rOuter) {
    ctx.strokeStyle = "rgba(80, 227, 194, 0.85)";
    ctx.beginPath();
    ctx.moveTo(lOuter.x * w, lOuter.y * h);
    ctx.lineTo(lInner.x * w, lInner.y * h);
    ctx.moveTo(rInner.x * w, rInner.y * h);
    ctx.lineTo(rOuter.x * w, rOuter.y * h);
    ctx.stroke();
  }
  ctx.restore();
}

export async function loadSharedFaceLandmarker(
  cacheRef: { current: unknown },
  onStage?: (stage: "loadingModel" | "analyzing") => void
): Promise<FaceLandmarkerInstance> {
  if (cacheRef.current) {
    return cacheRef.current as FaceLandmarkerInstance;
  }

  onStage?.("loadingModel");
  const { FaceLandmarker, FilesetResolver } = await import(
    "@mediapipe/tasks-vision"
  );
  const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);

  try {
    const gpuLandmarker = await FaceLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: FACE_LANDMARKER_MODEL_URL,
        delegate: "GPU",
      },
      outputFaceBlendshapes: false,
      runningMode: "IMAGE",
      numFaces: 5,
    });
    cacheRef.current = gpuLandmarker;
    return gpuLandmarker;
  } catch {
    const cpuLandmarker = await FaceLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: FACE_LANDMARKER_MODEL_URL,
        delegate: "CPU",
      },
      outputFaceBlendshapes: false,
      runningMode: "IMAGE",
      numFaces: 5,
    });
    cacheRef.current = cpuLandmarker;
    return cpuLandmarker;
  }
}

export async function verifyAndCropFaceFromImage(params: {
  imgSource: HTMLImageElement;
  srcWidth: number;
  srcHeight: number;
  landmarkerRef: { current: unknown };
  noFaceMessage: string;
  onStage?: (stage: "loadingModel" | "analyzing") => void;
}): Promise<VerifiedFacePayload> {
  const maxDetectDim = 1280;
  const scale = Math.min(
    1,
    maxDetectDim / Math.max(params.srcWidth, params.srcHeight)
  );
  const w = Math.max(1, Math.round(params.srcWidth * scale));
  const h = Math.max(1, Math.round(params.srcHeight * scale));

  const workCanvas = document.createElement("canvas");
  workCanvas.width = w;
  workCanvas.height = h;
  const workCtx = workCanvas.getContext("2d", { willReadFrequently: true });
  if (!workCtx) throw new Error("Canvas unavailable");
  workCtx.drawImage(params.imgSource, 0, 0, w, h);

  const landmarker = await loadSharedFaceLandmarker(
    params.landmarkerRef,
    params.onStage
  );

  params.onStage?.("analyzing");
  const detection = landmarker.detect(workCanvas);
  const primaryLandmarks = selectPrimaryFace(detection.faceLandmarks ?? []);

  if (!primaryLandmarks) {
    throw new Error(params.noFaceMessage);
  }

  const { cropX, cropY, cropW, cropH } = computePrimaryFaceCrop(
    primaryLandmarks,
    w,
    h
  );
  const cropScale = Math.min(1, 960 / Math.max(cropW, cropH));
  const outW = Math.max(1, Math.round(cropW * cropScale));
  const outH = Math.max(1, Math.round(cropH * cropScale));

  const cropCanvas = document.createElement("canvas");
  cropCanvas.width = outW;
  cropCanvas.height = outH;
  const cropCtx = cropCanvas.getContext("2d", { willReadFrequently: true });
  if (!cropCtx) throw new Error("Canvas unavailable");
  cropCtx.drawImage(
    workCanvas,
    cropX,
    cropY,
    cropW,
    cropH,
    0,
    0,
    outW,
    outH
  );

  const croppedLandmarks: Landmark3D[] = primaryLandmarks.map((pt) => ({
    x: (pt.x * w - cropX) / cropW,
    y: (pt.y * h - cropY) / cropH,
    z: (pt.z * w) / cropW,
  }));

  const metrics = computeFacialMetrics(croppedLandmarks, cropCtx, outW, outH);
  const cleanDataUrl = cropCanvas.toDataURL("image/jpeg", 0.9);

  const previewCanvas = document.createElement("canvas");
  previewCanvas.width = outW;
  previewCanvas.height = outH;
  const previewCtx = previewCanvas.getContext("2d");
  let previewUrl = cleanDataUrl;
  if (previewCtx) {
    previewCtx.drawImage(cropCanvas, 0, 0, outW, outH);
    drawLandmarksOverlay(previewCtx, croppedLandmarks, outW, outH);
    previewUrl = previewCanvas.toDataURL("image/jpeg", 0.9);
  }

  const apiScale = Math.min(1, 768 / Math.max(outW, outH));
  const aw = Math.max(1, Math.round(outW * apiScale));
  const ah = Math.max(1, Math.round(outH * apiScale));
  const apiCanvas = document.createElement("canvas");
  apiCanvas.width = aw;
  apiCanvas.height = ah;
  const apiCtx = apiCanvas.getContext("2d");
  let apiDataUrl = cleanDataUrl;
  if (apiCtx) {
    apiCtx.drawImage(cropCanvas, 0, 0, aw, ah);
    apiDataUrl = apiCanvas.toDataURL("image/jpeg", 0.9);
  }

  return {
    metrics,
    cleanDataUrl,
    apiDataUrl,
    previewUrl,
  };
}

export function verifyAndCropFaceFromFile(params: {
  file: File;
  landmarkerRef: { current: unknown };
  noFaceMessage: string;
  onStage?: (stage: "loadingModel" | "analyzing") => void;
}): Promise<VerifiedFacePayload> {
  if (!params.file.type.startsWith("image/")) {
    return Promise.reject(new Error(params.noFaceMessage));
  }

  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(params.file);
    const img = new Image();
    img.onload = async () => {
      try {
        const result = await verifyAndCropFaceFromImage({
          imgSource: img,
          srcWidth: img.naturalWidth,
          srcHeight: img.naturalHeight,
          landmarkerRef: params.landmarkerRef,
          noFaceMessage: params.noFaceMessage,
          onStage: params.onStage,
        });
        resolve(result);
      } catch (err) {
        reject(err);
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error(params.noFaceMessage));
    };
    img.src = objectUrl;
  });
}
