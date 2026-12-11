import { createHash } from "node:crypto";
import { GoogleGenAI, Type, type Decisions } from "@google/genai";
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
  "0.0–0.9 PSL: Severe occlusion or unrateable image.",
  "1.0–1.9 PSL: Extreme craniofacial disharmony (<0.5th percentile).",
  "2.0–2.9 PSL: Very low facial harmony with strongly recessed bone structure (~bottom 2%).",
  "3.0–3.9 PSL (LTN): Below average; noticeable asymmetry, weak bone projection, or excess facial softness.",
  "4.0–4.9 PSL (MTN): Average / Mid-Tier everyday face. Balanced normal features with neither standout bone structure nor severe flaws.",
  "5.0–5.9 PSL (HTN): Noticeably above average / High-Tier; clean facial harmony, good orbital/jaw support, and attractive proportions.",
  "6.0–6.9 PSL (Chadlite / Stacylite): Standout top ~2–5%; crisp bone structure, hollow cheeks or defined mandible, strong eye area & dimorphism.",
  "7.0–7.5 PSL (Chad / Stacy): Rare elite (<1%); exceptional craniofacial projection, sharp gonial angle & high ramus, striking harmony.",
  "7.6–8.0 PSL (True Adam / Eve): Ultra-rare (<0.1%) peak top-model bone structure and facial aesthetics.",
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
  return Math.round(Math.min(99.9, Math.max(1.0, normalCdf((psl - 4.45) / 0.85) * 100)) * 100) / 100;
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
  const angled = metrics.isAngledPose || metrics.poseWarning;
  if (angled) {
    return [
      `Calibration mode: ${mode}`,
      `Pose estimate: yaw ${metrics.yawDeg}°, pitch ${metrics.pitchDeg}°, roll ${metrics.rollDeg}°`,
      "POSE NOTE: Head is tilted or 3/4 angled. Judge purely from visual 3D human aesthetics—do NOT use 2D ratios and do NOT penalize cool poses, tilts, slight haze, or artistic filters.",
    ].join("\n");
  }

  return [
    `Calibration mode: ${mode}`,
    "Optional geometric context (straight-on pose; use only as light reference, let your visual human judgment decide):",
    `fWHR: ${metrics.facialWidthToHeightRatio}`,
    `Canthal tilt: ${metrics.canthalTiltDeg}°`,
    `Midface ratio: ${metrics.midfaceRatio}`,
    `Jaw-to-cheekbone ratio: ${metrics.jawToCheekboneRatio}`,
    `Jaw taper/gonial proxy angle: ${metrics.gonialAngleDeg}°`,
    `Chin-to-philtrum ratio: ${metrics.chinToPhiltrumRatio}`,
    `Bilateral symmetry index: ${metrics.symmetryIndex}/100`,
    `Facial thirds balance: ${metrics.thirdsBalance}/100`,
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

async function scoreWithFlashLitePrimary(
  apiKey: string,
  image: { mimeType: "image/jpeg" | "image/webp" | "image/png"; base64: string },
  metrics: FacialMetrics,
  mode: ScaleMode
): Promise<Omit<AnalyzeFaceResponseBody, "cached">> {
  const client = new GoogleGenAI({ apiKey });
  const metricsText = formatMetricsSummary(metrics, mode);

  const prompt = `Act as an experienced human PSL facial aesthetics rater. Judge purely from visual human aesthetics using the FULL 1.00–8.00 PSL bell curve—do NOT cluster everyone near 5.0 and do NOT blend any automated sensor score:
- 3.0–3.9 PSL: Noticeable flaws in harmony, jawline/cheek definition, or eye area (LTN)
- 4.0–4.8 PSL: Everyday average / mid-tier features (MTN)
- 5.0–5.9 PSL: Clearly above average bone structure, eye area, and harmony (HTN)
- 6.0–6.9 PSL: Striking / model-adjacent craniofacial aesthetics (Chadlite / Stacylite)
- 7.0+ PSL: Rare elite (Chad+ / Stacy+)

Judgment guidelines:
- Separate tiers cleanly using full decimal precision (e.g., 3.45, 4.35, 5.55, 6.45, 7.20) so standout faces truly score 6.0+ and below-average faces score 3.0–3.9 without middle-clustering.
- Do NOT penalize cool poses, 3/4 angles, head tilts, slight haze, or artistic filters.
- Do NOT mistake harsh lighting shadows on soft cheeks for genuine hollow cheeks or sharp mandibular angularity.
- Evaluate for ${mode} aesthetics across overall_psl, harmony, dimorphism, angularity, and miscellaneous (skin clarity, under-eye freshness, de-bloated look, hair framing).

${metricsText}`;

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
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          overall_psl: { type: Type.NUMBER },
          harmony: { type: Type.NUMBER },
          dimorphism: { type: Type.NUMBER },
          angularity: { type: Type.NUMBER },
          miscellaneous: { type: Type.NUMBER },
        },
        required: [
          "overall_psl",
          "harmony",
          "dimorphism",
          "angularity",
          "miscellaneous",
        ],
      },
      temperature: 0.25,
    },
  });

  const parsed = JSON.parse(result.text || "{}") as Record<string, unknown>;
  const num = (key: string): number => {
    const v = Number(parsed[key]);
    if (!Number.isFinite(v)) throw new Error(`Invalid Flash Lite field: ${key}`);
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

async function scoreWithDecisionApiFallback(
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
        text: `Act as an experienced human PSL rater using the FULL 1–8 bell curve without middle-clustering:
- 3.0–3.9 PSL: Noticeable flaws in harmony, jawline/cheek definition, or eye area (LTN)
- 4.0–4.8 PSL: Everyday average / mid-tier features (MTN)
- 5.0–5.9 PSL: Clearly above average bone structure, eye area, and harmony (HTN)
- 6.0–6.9 PSL: Striking / model-adjacent (Chadlite)
- 7.0+ PSL: Rare elite (Chad+)

Do NOT penalize cool poses, 3/4 angles, slight haze, or artistic filters, and do NOT mistake harsh shadows on soft cheeks for real jawline angularity.

${metricsText}`,
      },
    ],
    questions: {
      overall_psl: {
        type: "score",
        instructions: `Score overall holistic facial aesthetics for ${mode} calibration on the full 1–8 PSL bell curve without clustering near 5.0.`,
        criteria: PSL_RUBRIC_CRITERIA,
      },
      harmony: {
        type: "score",
        instructions:
          "Score true 3D facial harmony: eye-area quality, midface/thirds balance, and structural symmetry without penalizing angled poses.",
        criteria: PSL_RUBRIC_CRITERIA,
      },
      dimorphism: {
        type: "score",
        instructions: `Score ${mode} sexual dimorphism: brow/orbital support, canthal tilt, craniofacial width, and chin-to-philtrum balance.`,
        criteria: PSL_RUBRIC_CRITERIA,
      },
      angularity: {
        type: "score",
        instructions:
          "Score true skeletal angularity: genuine cheekbone projection, gonial angle, ramus height, and lean mandibular border without mistaking shadows on soft tissue for bone.",
        criteria: PSL_RUBRIC_CRITERIA,
      },
      miscellaneous: {
        type: "score",
        instructions:
          "Score soft-tissue presentation & grooming: skin clarity, under-eye freshness, de-bloated face, and hair framing without penalizing slight haze or filters.",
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
    .update("v4:")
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
      const flashResult = await scoreWithFlashLitePrimary(
        apiKey,
        parsedImage,
        body.metrics,
        mode
      );
      setCached(cacheKey, flashResult);
      return NextResponse.json({ ...flashResult, cached: false });
    } catch {
      try {
        const decisionResult = await scoreWithDecisionApiFallback(
          apiKey,
          parsedImage,
          body.metrics,
          mode
        );
        setCached(cacheKey, decisionResult);
        return NextResponse.json({ ...decisionResult, cached: false });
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
