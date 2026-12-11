import { createHash } from "node:crypto";
import { GoogleGenAI, type Decisions } from "@google/genai";
import { NextResponse } from "next/server";
import {
  calibratePslScores,
  classifyTier,
  getTierLabel,
  pslToPercentIndex,
  pslToTenScale,
} from "@/lib/psl-engine";
import type {
  FacialMetrics,
  PslCategoryScores,
  PslTierKey,
  ScaleMode,
} from "@/types/psl";

interface AnalyzeFaceRequestBody {
  imageDataUrl?: string;
  metrics?: FacialMetrics;
  mode?: ScaleMode;
  locale?: string;
}

interface AnalyzeFaceResponseBody {
  pslScore: number;
  tenScore: number;
  percentIndex: number;
  tierKey: PslTierKey;
  tierLabel: string;
  percentile: number;
  categories: PslCategoryScores;
  categoriesTen: PslCategoryScores;
  categoriesPercent: PslCategoryScores;
  engine: "gemini-decision-1" | "gemini-3.1-flash-lite" | "mediapipe-fallback";
  cached: boolean;
}

interface CacheEntry {
  expiresAt: number;
  data: Omit<AnalyzeFaceResponseBody, "cached">;
}

const CACHE_TTL_MS = 1000 * 60 * 60 * 24;
const CACHE_MAX_ENTRIES = 500;
const analysisCache = new Map<string, CacheEntry>();

const PSL_RUBRIC_CRITERIA: string[] = [
  "0.0–0.9 PSL: Extreme deformity, heavy occlusion, or unrateable image.",
  "1.0–1.9 PSL: Severe structural disharmony (<0.5th percentile).",
  "2.0–2.9 PSL: Very low facial harmony with strongly recessed bone structure (~bottom 2%).",
  "3.0–3.5 PSL (LTN): Below-average normie; noticeable asymmetry, soft buccal/jawline tissue, or weak bone definition.",
  "3.6–4.4 PSL (MTN / True Average): True everyday average normie (4.5–5.5 / 10). Most normal faces belong here; NEVER inflate ordinary faces to 5.0+ PSL.",
  "4.5–5.4 PSL (HTN): Above-average harmony; reserve 5.0+ PSL (6.25+ / 10) strictly for genuinely above-average bone structure.",
  "5.5–6.2 PSL (Chadlite / Stacylite): Rare top ~5%; reserve 6.0+ PSL (7.5+ / 10) for rare model-tier bone projection, hollow cheeks, and crisp eye/jaw framing.",
  "6.3–7.0 PSL (Chad / Stacy): Top ~1%; elite craniofacial projection, sharp gonial angle, high ramus, and striking eye area.",
  "7.1–8.0 PSL (True Adam / Eve): Ultra-rare (<0.1%) top-model facial harmony and skeletal perfection.",
];

function clampPsl(val: number): number {
  return Math.round(Math.min(8, Math.max(1, val)) * 100) / 100;
}

function normalCdf(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989423 * Math.exp((-z * z) / 2);
  const prob =
    d *
    t *
    (0.3193815 +
      t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z > 0 ? 1 - prob : prob;
}

function computePercentile(psl: number): number {
  return Math.round(Math.min(99.9, Math.max(1.0, normalCdf((psl - 4.05) / 0.85) * 100)) * 100) / 100;
}

function parseDataUrl(dataUrl?: string): {
  mimeType: "image/jpeg" | "image/webp" | "image/png";
  base64: string;
  bytes: Buffer;
} | null {
  if (!dataUrl || !dataUrl.startsWith("data:image/")) return null;
  const commaIdx = dataUrl.indexOf(",");
  if (commaIdx === -1) return null;
  const header = dataUrl.slice(0, commaIdx);
  const base64 = dataUrl.slice(commaIdx + 1);
  const mimeMatch = header.match(/^data:(image\/(?:jpeg|jpg|webp|png));base64$/i);
  if (!mimeMatch || !base64) return null;
  const normalizedMime =
    mimeMatch[1].toLowerCase() === "image/jpg"
      ? "image/jpeg"
      : (mimeMatch[1].toLowerCase() as "image/jpeg" | "image/webp" | "image/png");
  const bytes = Buffer.from(base64, "base64");
  if (bytes.length === 0 || bytes.length > 2 * 1024 * 1024) return null;
  return { mimeType: normalizedMime, base64, bytes };
}

function formatMetricsSummary(metrics: FacialMetrics, mode: ScaleMode): string {
  return [
    `Calibration mode: ${mode}`,
    `fWHR: ${metrics.facialWidthToHeightRatio}`,
    `Canthal tilt: ${metrics.canthalTiltDeg}°`,
    `Midface ratio: ${metrics.midfaceRatio}`,
    `Jaw-to-cheekbone ratio: ${metrics.jawToCheekboneRatio}`,
    `Jaw taper/gonial proxy angle: ${metrics.gonialAngleDeg}°`,
    `Chin-to-philtrum ratio: ${metrics.chinToPhiltrumRatio}`,
    `Bilateral symmetry index: ${metrics.symmetryIndex}/100`,
    `Facial thirds balance: ${metrics.thirdsBalance}/100`,
    `Skin texture evenness: ${metrics.skinEvenness}/100`,
    `Under-eye freshness contrast: ${metrics.underEyeContrast}/100`,
    `Jawline shadow definition: ${metrics.jawlineShadowDef}/100`,
    `Pose estimate: yaw ${metrics.yawDeg}°, pitch ${metrics.pitchDeg}°, roll ${metrics.rollDeg}°`,
  ].join("\n");
}

function buildFinalPayload(
  pslRaw: number,
  categoriesRaw: PslCategoryScores,
  mode: ScaleMode,
  engine: AnalyzeFaceResponseBody["engine"]
): Omit<AnalyzeFaceResponseBody, "cached"> {
  const pslScore = clampPsl(pslRaw);
  const categories: PslCategoryScores = {
    harmony: clampPsl(categoriesRaw.harmony),
    dimorphism: clampPsl(categoriesRaw.dimorphism),
    angularity: clampPsl(categoriesRaw.angularity),
    miscellaneous: clampPsl(categoriesRaw.miscellaneous),
  };

  const tierKey = classifyTier(pslScore);

  return {
    pslScore,
    tenScore: pslToTenScale(pslScore),
    percentIndex: pslToPercentIndex(pslScore),
    tierKey,
    tierLabel: getTierLabel(tierKey, mode),
    percentile: computePercentile(pslScore),
    categories,
    categoriesTen: {
      harmony: pslToTenScale(categories.harmony),
      dimorphism: pslToTenScale(categories.dimorphism),
      angularity: pslToTenScale(categories.angularity),
      miscellaneous: pslToTenScale(categories.miscellaneous),
    },
    categoriesPercent: {
      harmony: pslToPercentIndex(categories.harmony),
      dimorphism: pslToPercentIndex(categories.dimorphism),
      angularity: pslToPercentIndex(categories.angularity),
      miscellaneous: pslToPercentIndex(categories.miscellaneous),
    },
    engine,
  };
}

function getCached(key: string): Omit<AnalyzeFaceResponseBody, "cached"> | null {
  const entry = analysisCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    analysisCache.delete(key);
    return null;
  }
  return entry.data;
}

function setCached(
  key: string,
  data: Omit<AnalyzeFaceResponseBody, "cached">
): void {
  if (analysisCache.size >= CACHE_MAX_ENTRIES) {
    const oldestKey = analysisCache.keys().next().value;
    if (oldestKey) analysisCache.delete(oldestKey);
  }
  analysisCache.set(key, {
    expiresAt: Date.now() + CACHE_TTL_MS,
    data,
  });
}

async function scoreWithDecisionApi(
  apiKey: string,
  image: { mimeType: "image/jpeg" | "image/webp" | "image/png"; base64: string },
  metrics: FacialMetrics,
  mode: ScaleMode
): Promise<Omit<AnalyzeFaceResponseBody, "cached">> {
  const client = new GoogleGenAI({
    apiKey,
    apiVersion: "v1beta",
  });

  const metricsText = formatMetricsSummary(metrics, mode);

  const response = await client.decisions.create({
    api_version: "v1beta",
    model: "models/gemini-decision-1",
    input: [
      {
        type: "image",
        data: image.base64,
        mime_type: image.mimeType,
      },
      {
        type: "text",
        text: `Evaluate this subject using strict looksmaxxing/PSL calibration with zero inflation:
- True average / normie faces MUST land around 3.6–4.4 PSL (4.5–5.5 / 10), NOT 5.8–6.5 / 10.
- Reserve 5.0+ PSL (6.25+ / 10) for genuinely above-average bone structure.
- Reserve 6.0+ PSL (7.5+ / 10) for rare model-tier features.
- Ignore squinting, downward head tilt, or harsh directional shadows when judging angularity.

Client-side 478-point MediaPipe & Canvas telemetry:
${metricsText}`,
      },
    ],
    questions: {
      overall_psl: {
        type: "score",
        instructions: `Score overall holistic facial aesthetics for ${mode} calibration on the strict 0–8 PSL bell curve. True average normies score 3.6–4.4 PSL; reserve 5.0+ for genuinely above-average bone structure and 6.0+ for rare model-tier features.`,
        criteria: PSL_RUBRIC_CRITERIA,
      },
      harmony: {
        type: "score",
        instructions:
          "Strictly calibrate Harmony: penalize bilateral asymmetry, narrow/wide midface deviations, vertical facial thirds imbalance, and eye-area flaws (upper eyelid exposure, scleral show, negative tilt, asymmetry).",
        criteria: PSL_RUBRIC_CRITERIA,
      },
      dimorphism: {
        type: "score",
        instructions: `Strictly calibrate ${mode} Dimorphism: evaluate orbital/brow support, canthal tilt, fWHR, and chin-to-philtrum ratio. Ordinary faces belong around 3.6–4.4 PSL.`,
        criteria: PSL_RUBRIC_CRITERIA,
      },
      angularity: {
        type: "score",
        instructions:
          "Strictly calibrate Angularity: do NOT confuse harsh shadows, downward head tilt, or squinting with true hollow cheeks, sharp gonial angle, or high ramus/jawline definition. Penalize soft buccal/jawline tissue or unclear lighting.",
        criteria: PSL_RUBRIC_CRITERIA,
      },
      miscellaneous: {
        type: "score",
        instructions:
          "Strictly calibrate Miscellaneous: account for skin texture/clarity, blemishes, under-eye hollows/dark circles, facial bloating, and hair framing.",
        criteria: PSL_RUBRIC_CRITERIA,
      },
    },
  });

  const answers = response.answers;
  if (!answers) {
    throw new Error("Decisions API returned no answers.");
  }

  const readScore = (key: string): number => {
    const ans = answers[key] as Decisions.ScoreAnswer | undefined;
    if (!ans || ans.type !== "score" || typeof ans.score !== "number") {
      throw new Error(`Missing score answer for ${key}`);
    }
    return ans.score;
  };

  return buildFinalPayload(
    readScore("overall_psl"),
    {
      harmony: readScore("harmony"),
      dimorphism: readScore("dimorphism"),
      angularity: readScore("angularity"),
      miscellaneous: readScore("miscellaneous"),
    },
    mode,
    "gemini-decision-1"
  );
}

async function scoreWithFlashLiteFallback(
  apiKey: string,
  image: { mimeType: "image/jpeg" | "image/webp" | "image/png"; base64: string },
  metrics: FacialMetrics,
  mode: ScaleMode
): Promise<Omit<AnalyzeFaceResponseBody, "cached">> {
  const client = new GoogleGenAI({ apiKey });
  const metricsText = formatMetricsSummary(metrics, mode);

  const prompt = `You are a strict looksmaxxing/PSL facial aesthetics evaluator. Avoid score inflation completely:
- True average / normie faces MUST land around 3.6–4.4 PSL (4.5–5.5 / 10), NOT 5.8–6.5 / 10.
- Reserve 5.0+ PSL (6.25+ / 10) for genuinely above-average bone structure.
- Reserve 6.0+ PSL (7.5+ / 10) for rare model-tier features.
- Angularity: do NOT confuse harsh shadows, downward head tilt, or squinting with true hollow cheeks, sharp gonial angle, or high ramus/jawline definition. Penalize soft buccal/jawline tissue or unclear lighting.
- Harmony: penalize asymmetry, narrow/wide midface deviations, vertical thirds imbalance, and eye-area flaws.
- Miscellaneous: account for skin texture/clarity, under-eye hollows, facial bloating, and hair framing.

Evaluate BOTH the attached photo and the 478-point MediaPipe telemetry below for ${mode} calibration:
${metricsText}

Return ONLY valid JSON with numeric values between 1.00 and 8.00:
{
  "overall_psl": number,
  "harmony": number,
  "dimorphism": number,
  "angularity": number,
  "miscellaneous": number
}`;

  const result = await client.models.generateContent({
    model: "gemini-3.1-flash-lite",
    contents: [
      {
        role: "user",
        parts: [
          { text: prompt },
          {
            inlineData: {
              mimeType: image.mimeType,
              data: image.base64,
            },
          },
        ],
      },
    ],
    config: {
      responseMimeType: "application/json",
      temperature: 0.2,
    },
  });

  const parsed = JSON.parse(result.text || "{}") as Record<string, unknown>;
  const num = (key: string): number => {
    const v = Number(parsed[key]);
    if (!Number.isFinite(v)) throw new Error(`Invalid fallback field: ${key}`);
    return v;
  };

  return buildFinalPayload(
    num("overall_psl"),
    {
      harmony: num("harmony"),
      dimorphism: num("dimorphism"),
      angularity: num("angularity"),
      miscellaneous: num("miscellaneous"),
    },
    mode,
    "gemini-3.1-flash-lite"
  );
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as AnalyzeFaceRequestBody | null;
  if (!body?.metrics) {
    return NextResponse.json(
      { error: "Missing MediaPipe facial metrics." },
      { status: 400 }
    );
  }

  const mode: ScaleMode = body.mode === "feminine" ? "feminine" : "masculine";
  const locale = body.locale || "en";
  const parsedImage = parseDataUrl(body.imageDataUrl);

  if (!parsedImage) {
    // Still gracefully fall back to recalibrated MediaPipe if image missing/oversized
    const local = calibratePslScores(body.metrics, mode, locale);
    const payload = buildFinalPayload(
      local.pslScore,
      local.categories,
      mode,
      "mediapipe-fallback"
    );
    return NextResponse.json({ ...payload, cached: false });
  }

  const cacheKey = createHash("sha256")
    .update("v2:")
    .update(parsedImage.bytes)
    .update(`:${mode}`)
    .digest("hex");

  const cached = getCached(cacheKey);
  if (cached) {
    return NextResponse.json({ ...cached, cached: true });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (apiKey) {
    try {
      const decisionResult = await scoreWithDecisionApi(
        apiKey,
        parsedImage,
        body.metrics,
        mode
      );
      setCached(cacheKey, decisionResult);
      return NextResponse.json({ ...decisionResult, cached: false });
    } catch {
      try {
        const flashResult = await scoreWithFlashLiteFallback(
          apiKey,
          parsedImage,
          body.metrics,
          mode
        );
        setCached(cacheKey, flashResult);
        return NextResponse.json({ ...flashResult, cached: false });
      } catch {
        // Proceed to MediaPipe fallback below
      }
    }
  }

  const local = calibratePslScores(body.metrics, mode, locale);
  const fallbackResult = buildFinalPayload(
    local.pslScore,
    local.categories,
    mode,
    "mediapipe-fallback"
  );
  setCached(cacheKey, fallbackResult);
  return NextResponse.json({ ...fallbackResult, cached: false });
}
