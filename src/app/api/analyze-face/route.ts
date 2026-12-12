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
  "0.0–1.4 PSL: Unrateable occlusion or extreme non-standard distortion.",
  "1.5–2.2 PSL (1.9–2.8 / 10 — Sub-3): Severe structural recession, heavy asymmetry, or extreme facial bloat.",
  "2.3–2.9 PSL (2.9–3.6 / 10 — Sub-3): Marked skeletal recession, weak orbital/jaw projection, or pronounced disharmony.",
  "3.0–3.9 PSL (3.75–4.9 / 10 — LTN): Below-average bone structure, soft/recessed jaw, round cheeks, or weak eye area (a true 3.3 PSL face must score ~3.2–3.5 PSL / 4.0–4.4 / 10, never rounded up).",
  "4.0–4.9 PSL (5.0–6.1 / 10 — MTN): Everyday average normie (4.0 PSL = 5.0 / 10 = 50th percentile). Normal features without standout skeletal projection.",
  "5.0–5.9 PSL (6.25–7.4 / 10 — HTN): Clearly above average handsomeness, bone structure, facial harmony, and eye area.",
  "6.0–6.8 PSL (7.5–8.5 / 10 — Chadlite / Stacylite): Striking craniofacial projection, elite eye area, and sharp skeletal angularity.",
  "6.9–7.43 PSL (8.6–9.29 / 10 — Model-Tier / Chad): Exceptional bone structure, hollow cheeks, strong ramus/gonial sharpness, and commanding harmony.",
  "7.44–8.00 PSL (9.3–10.0 / 10 — Top 0.7% Elite / Majestic): Very rare top-0.7% majestic beauty, piercing eye area, flawless harmony, and razor-sharp bone structure.",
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
  // 4.0 PSL (5.0 / 10) = 50th percentile; 7.44 PSL (9.3 / 10) = 99.3rd percentile (Top 0.7%)
  return Math.round(Math.min(99.9, Math.max(1.0, normalCdf((psl - 4.0) / 1.4) * 100)) * 100) / 100;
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

  const prompt = `Act as an elite, completely objective human PSL facial aesthetics rater. Eliminate generosity bias and use the FULL 1.00–8.00 PSL scale with pinpoint precision—do NOT hesitate to score 2.5–3.8 PSL when warranted, and do NOT artificially round 3.2–3.5 PSL faces up to 4.0–4.5 PSL.

1. Core Attractiveness vs. Side Factors Rule:
- 90–95% of the score MUST reflect pure facial beauty, handsomeness, natural harmony (including neoteny/appeal where genuinely attractive), and skeletal/feature aesthetics—independent of plain/messy backgrounds, camera quality, or studio vs. casual lighting.
- Side factors (good lighting, sharp focus, clean grooming/hair styling) may provide ONLY a subtle boost (~0.1–0.3 PSL). Never let great lighting inflate an average face, and never let a plain background or casual lighting drag down a genuinely handsome or majestic face.

2. Authentic 4-Pillar PSL Anatomical Guidelines (for ${mode} calibration):
- Harmony (35% weight — "harmony"): Facial thirds balance, midface ratio (IPD to midface height), ES (eye separation) ratio, horizontal fifths, and left/right cohesion.
- Dimorphism (25% weight — "dimorphism"): Brow ridge projection, cheekbone/zygomatic width, chin/jaw masculinity (or feminine neoteny/soft-bone balance in feminine mode).
- Angularity (25% weight — "angularity"): True skeletal sharpness—hollow cheeks, defined gonial angle, strong ramus, clean jawline border (NEVER fooled by harsh shadows on soft cheeks).
- Miscellaneous / Features (15% weight — "miscellaneous"): Eye area (canthal tilt, hooding/upper eyelid support, brow spacing), nose proportion, lip/philtrum balance, skin clarity, hair framing.

3. Strict Bell-Curve Calibration (0–8 PSL -> 1–10 Hero Scale):
- 1.5–2.9 PSL (1.9–3.6 / 10) — Sub-3: Heavy structural recession, severe asymmetry, or extreme facial bloat.
- 3.0–3.9 PSL (3.75–4.9 / 10) — LTN: Below-average bone structure, soft/recessed jaw, round cheeks, or weak eye area (a true 3.3 PSL face must score ~3.2–3.5 PSL, NOT 4.2 PSL).
- 4.0–4.9 PSL (5.0–6.1 / 10) — MTN: Everyday average (4.0 PSL = 5.0 / 10 = 50th percentile).
- 5.0–5.9 PSL (6.25–7.4 / 10) — HTN: Clearly above average handsomeness, bone structure, and eye area.
- 6.0–7.43 PSL (7.5–9.29 / 10) — Chadlite / Model-Tier: Striking, rare skeletal projection, elite eye area, and sharp angularity.
- 7.44–8.00 PSL (9.3–10.0 / 10) — Top 0.7% Elite (Majestic / True Adam): Very rare, but NOT impossible—if a face genuinely radiates top-0.7% majestic beauty, piercing eye area, flawless harmony, and razor-sharp bone structure, award 7.44–8.00 PSL honestly.

4. Smart Human Eye Pose & Filter Tolerance:
- Do NOT penalize cool poses, 3/4 angles, head tilts, slight haze, or artistic filters.
- Ensure overall_psl aligns consistently with the 35%/25%/25%/15% pillar weights using full 2-decimal precision (e.g., 3.35, 4.10, 5.45, 6.65, 7.60).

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
        text: `Act as an elite, unbiased human PSL rater using the FULL 1.00–8.00 bell curve (no generosity bias; 4.0 PSL = 5.0 / 10 = 50th percentile; 90–95% pure facial beauty/skeletal aesthetics, side factors like lighting/grooming at most ~0.1–0.3 PSL boost):
- 1.5–2.9 PSL: Sub-3 (heavy recession, severe asymmetry, extreme bloat)
- 3.0–3.9 PSL: LTN (below-average bone structure, soft/recessed jaw, weak eye area; do not round 3.3 up)
- 4.0–4.9 PSL: MTN (everyday average)
- 5.0–5.9 PSL: HTN (clearly above average handsomeness & bone structure)
- 6.0–7.43 PSL: Chadlite / Model-Tier
- 7.44–8.00 PSL: Top 0.7% Elite (Majestic / True Adam)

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
    .update("v6:")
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
