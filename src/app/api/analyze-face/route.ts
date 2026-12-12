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
      "POSE NOTE: Head is tilted or 3/4 angled. Judge purely from visual 3D human aesthetics—disregard 2D symmetry/fWHR projection drops and do NOT penalize cool poses, tilts, slight haze, film grain, or artistic filters.",
    ].join("\n");
  }

  return [
    `Calibration mode: ${mode}`,
    "Optional geometric context (straight-on pose; use only as light reference—never blend raw sensor scores into your visual human rating):",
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

  const prompt = `Act as an elite, completely objective human PSL facial aesthetics rater ("Smart Human Eye")—never like a 2D pixel sensor. Never blend raw MediaPipe scores into your rating.

1. Smart Human Eye & Core Attractiveness vs. Side Factors:
- Do NOT penalize cool poses, 3/4 angles, head tilts, slight haze, film grain, or artistic filters.
- 90–95% of the score MUST reflect pure facial beauty, handsomeness, natural appeal/neoteny where genuinely attractive, and skeletal/feature aesthetics—never drag down a genuinely handsome/majestic face for a plain background or casual lighting.
- Side factors (lighting, camera sharpness, grooming/hair styling) may adjust only ±0.1–0.3 PSL.

2. Complete 4-Pillar PSL Anatomical Guidelines (for ${mode} calibration):
- Harmony (35% — "harmony"): Equal facial thirds, compact-to-balanced midface ratio, ES ratio, horizontal fifths, left/right cohesion.
- Dimorphism (25% — "dimorphism"): Brow ridge projection, zygomatic/cheekbone width, chin/jaw breadth and projection (or feminine neoteny/soft-bone balance in feminine mode).
- Angularity (25% — "angularity"): True skeletal sharpness—hollow cheeks, defined gonial angle, strong ramus, clean mandibular border (NEVER fooled by harsh shadows on soft/bloated cheeks).
- Miscellaneous / Individual Features (15% — "miscellaneous"): Eye area (canthal tilt, hooding/upper eyelid support, zero scleral show), eyebrow thickness & low-set position, nasolabial folds, coloring & facial contrast, nose bridge/tip shape, philtrum-to-lip ratio, skin clarity, and hair framing.

3. PSL Halos, Failos & Failo Ceiling Caps:
- Failos to count ("failo_count"): (1) weak/recessed chin or jaw, (2) facial bloat/soft buccal cheeks, (3) heavy scleral show, (4) negative canthal tilt, (5) noticeable facial thirds imbalance.
- CRITICAL RULE: If 2+ clear Failos exist (failo_count >= 2), cap overall_psl in the 2.5–3.6 PSL (3.1–4.5 / 10) range—do NOT round up to 4.0+ PSL.
- Halos: Identify standout elite traits (piercing hooded eye area, hollow cheeks + sharp ramus, elite facial contrast, standout harmony) without generosity inflation.

4. Full Bell-Curve Scale (0–8 PSL -> 1–10 Hero Scale, Up to Top 0.7%):
- 1.5–2.9 PSL (1.9–3.6 / 10) — Sub-3: Major structural recession, severe asymmetry, or extreme bloat.
- 3.0–3.9 PSL (3.75–4.9 / 10) — LTN: Below-average bone structure, soft jaw, or multiple minor/moderate flaws (a true 3.3 normie must land ~3.2–3.5 PSL / 4.0–4.4 / 10).
- 4.0–4.9 PSL (5.0–6.1 / 10) — MTN: True everyday average (4.0 PSL = 5.0 / 10 = 50th percentile).
- 5.0–5.9 PSL (6.25–7.4 / 10) — HTN: Clearly above average handsomeness, bone structure, and eye area.
- 6.0–7.43 PSL (7.5–9.29 / 10) — Chadlite / Model-Tier: Striking, rare bone projection, elite eye area, and sharp angularity.
- 7.44–8.00 PSL (9.3–10.0 / 10) — Top 0.7% Elite (Majestic / True Adam): Very rare, but NOT impossible—if a face has zero major Failos and stacked Halos with breathtaking harmony, eye area, and skeletal structure, award 7.44–8.00 PSL honestly.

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
          failo_count: { type: Type.INTEGER },
        },
        required: [
          "overall_psl",
          "harmony",
          "dimorphism",
          "angularity",
          "miscellaneous",
          "failo_count",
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

  const failoCount = Number(parsed.failo_count) || 0;
  let overallPsl = num("overall_psl");
  if (failoCount >= 2 && overallPsl > 3.6) {
    overallPsl = 3.6;
  }

  return buildFinalPayload(
    overallPsl,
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
        text: `Act as an elite, unbiased human PSL rater ("Smart Human Eye") using the FULL 1.00–8.00 bell curve (4.0 PSL = 5.0 / 10 = 50th percentile; 90–95% pure facial beauty/skeletal aesthetics; ±0.1–0.3 PSL max for lighting/grooming):
- 1.5–2.9 PSL: Sub-3 (major recession, severe asymmetry, extreme bloat)
- 3.0–3.9 PSL: LTN (below-average bone structure, soft jaw, or multiple flaws; if 2+ clear Failos exist—weak chin/jaw, facial bloat, heavy scleral show, negative canthal tilt, thirds imbalance—cap at 2.5–3.6 PSL)
- 4.0–4.9 PSL: MTN (true everyday average)
- 5.0–5.9 PSL: HTN (clearly above average handsomeness & bone structure)
- 6.0–7.43 PSL: Chadlite / Model-Tier
- 7.44–8.00 PSL: Top 0.7% Elite (zero major Failos, stacked Halos)

Do NOT penalize cool poses, 3/4 angles, slight haze, film grain, or artistic filters, and do NOT mistake harsh shadows on soft/bloated cheeks for real jawline angularity.

${metricsText}`,
      },
    ],
    questions: {
      overall_psl: {
        type: "score",
        instructions: `Score overall holistic facial aesthetics for ${mode} calibration on the full 1–8 PSL bell curve (apply Failo ceiling cap <= 3.6 PSL if 2+ clear Failos exist).`,
        criteria: PSL_RUBRIC_CRITERIA,
      },
      harmony: {
        type: "score",
        instructions:
          "Score Harmony (35%): equal facial thirds, compact-to-balanced midface ratio, ES ratio, horizontal fifths, and left/right cohesion without penalizing angled poses.",
        criteria: PSL_RUBRIC_CRITERIA,
      },
      dimorphism: {
        type: "score",
        instructions: `Score ${mode} Dimorphism (25%): brow ridge projection, zygomatic/cheekbone width, chin/jaw breadth and projection (or feminine neoteny/soft-bone balance in feminine mode).`,
        criteria: PSL_RUBRIC_CRITERIA,
      },
      angularity: {
        type: "score",
        instructions:
          "Score Angularity (25%): true skeletal sharpness—hollow cheeks, defined gonial angle, strong ramus, clean mandibular border (never fooled by harsh shadows on soft/bloated cheeks).",
        criteria: PSL_RUBRIC_CRITERIA,
      },
      miscellaneous: {
        type: "score",
        instructions:
          "Score Miscellaneous / Individual Features (15%): eye area (canthal tilt, hooding/upper eyelid support, zero scleral show), eyebrow thickness & low-set position, nasolabial folds, coloring & facial contrast, nose bridge/tip shape, philtrum-to-lip ratio, skin clarity, and hair framing (ignore slight haze, film grain, or artistic filters).",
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
    .update("v7:")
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
