import { createHash } from "node:crypto";
import {
  createPartFromBase64,
  GoogleGenAI,
  MediaResolution,
  PartMediaResolutionLevel,
  ThinkingLevel,
  Type,
  type Decisions,
  type GenerateContentConfig,
  type Part,
} from "@google/genai";
import { NextResponse } from "next/server";
import {
  buildLocalizedCategoryDescriptions,
  LOCALE_LANGUAGE_NAMES,
} from "@/lib/category-descriptions";
import {
  calibratePslScores,
  classifyTier,
  getTierLabel,
  pslToPercentIndex,
  pslToTenScale,
} from "@/lib/psl-engine";
import type {
  FacialMetrics,
  PslCategoryDescriptions,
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
  halos: string[];
  failos: string[];
  anatomicalSummary: string;
  categoryDescriptions: PslCategoryDescriptions;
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
  "0.0–0.9 PSL: Unrateable or heavily occluded image.",
  "1.0–2.49 PSL (Very Low Range | < 3.1 / 10 | < 31%): Major structural recession, severe asymmetry, or extreme facial disharmony.",
  "2.50–3.49 PSL (LTN — Low Tier Normie | 3.1–4.3 / 10 | 31–43%): Below-average bone structure, soft/recessed jaw, round cheeks, or weak eye area.",
  "3.50–4.49 PSL (MTN — Mid Tier Normie | 4.4–5.5 / 10 | 44–55%): Average everyday baseline (4.0 PSL = 5.0 / 10 = 50th percentile).",
  "4.50–5.49 PSL (HTN — High Tier Normie | 5.6–6.8 / 10 | 56–68%): Noticeably above average handsomeness, clean facial harmony, good orbital/jaw support.",
  "5.50–6.49 PSL (Chadlite / Stacylite | 6.9–8.0 / 10 | 69–80%): Standout top ~6–7%; crisp bone structure, hollow cheeks or defined mandible, strong eye area & dimorphism.",
  "6.50–7.43 PSL (Chad / Stacy | 8.1–9.29 / 10 | 81–93%): Rare elite (~Top 0.7%); stunning craniofacial projection, sharp gonial angle & high ramus, striking harmony.",
  "7.44–8.00 PSL (True Adam / Eve — Theoretical Ceiling | 9.3–10.0 / 10 | 93–100%): Ultra-dense theoretical ceiling, essentially non-existent in everyday life, reserved strictly for prime-era supermodel/archetype perfection (zero Failos, stacked Halos).",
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
  return Math.round(Math.min(99.9, Math.max(1.0, normalCdf((psl - 4.0) / 1.0) * 100)) * 100) / 100;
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
  engine: AnalyzeFaceResponseBody["engine"],
  locale: string,
  metrics?: FacialMetrics,
  observations?: {
    halos: string[];
    failos: string[];
    anatomicalSummary: string;
    categoryDescriptions?: Partial<PslCategoryDescriptions>;
  }
): Omit<AnalyzeFaceResponseBody, "cached"> {
  const pslScore = clampPsl(pslRaw);
  const categories: PslCategoryScores = {
    harmony: clampPsl(categoriesRaw.harmony),
    dimorphism: clampPsl(categoriesRaw.dimorphism),
    angularity: clampPsl(categoriesRaw.angularity),
    miscellaneous: clampPsl(categoriesRaw.miscellaneous),
  };

  const fallbackDescs = buildLocalizedCategoryDescriptions(
    locale,
    categories,
    metrics,
    mode
  );
  const descOrFallback = (key: keyof PslCategoryDescriptions): string => {
    const val = observations?.categoryDescriptions?.[key];
    return typeof val === "string" && val.trim().length > 0
      ? val.trim()
      : fallbackDescs[key];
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
    halos: observations?.halos ?? [],
    failos: observations?.failos ?? [],
    anatomicalSummary: observations?.anatomicalSummary ?? "",
    categoryDescriptions: {
      harmony: descOrFallback("harmony"),
      dimorphism: descOrFallback("dimorphism"),
      angularity: descOrFallback("angularity"),
      miscellaneous: descOrFallback("miscellaneous"),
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
  mode: ScaleMode,
  locale: string
): Promise<Omit<AnalyzeFaceResponseBody, "cached">> {
  const client = new GoogleGenAI({ apiKey });
  const metricsText = formatMetricsSummary(metrics, mode);
  const languageName = LOCALE_LANGUAGE_NAMES[locale] ?? "English";

  const prompt = `Act as an elite, completely objective human PSL facial aesthetics rater ("Smart Human Eye") performing a Deep Anatomical Inspection—never like a 2D pixel sensor. Never blend raw MediaPipe scores into your rating.

STEP 1 — OBSERVATIONS FIRST (before assigning ANY numeric scores):
Carefully inspect the high-resolution portrait across the 4 PSL pillars, then populate the schema fields in exact order:
- "halos": List concrete standout elite traits visibly present (e.g., "deep-set hooded eye area with positive canthal tilt", "sharp gonial angle and clean ramus", "pronounced zygomatic cheekbone width & hollow cheeks", "high eyebrow-to-eye contrast and straight nose bridge"). Use [] if none stand out.
- "failos": List ONLY clear, significant structural or aesthetic flaws visibly present (e.g., "weak/recessed chin or mandible", "facial bloat / soft buccal cheek fullness", "noticeable scleral show or upper eyelid exposure", "negative canthal tilt", "marked facial thirds imbalance", "pronounced skin texture blemishes or deep under-eye hollowness"). Do NOT pad with trivial nitpicks. Use [] if none.
- "anatomicalSummary": Write a concise, objective 2–3 sentence anatomical synthesis covering orbital eye area, midface/thirds harmony, jawline/cheekbone angularity, skin/hair framing, and exact tier reasoning before outputting numeric scores.

STEP 2 — SCORING RULES (Smart Human Eye & Core Attractiveness):
- Do NOT penalize cool poses, 3/4 angles, head tilts, slight haze, film grain, or artistic filters.
- 90–95% of the score MUST reflect pure facial beauty, handsomeness, natural appeal/neoteny where genuinely attractive, and skeletal/feature aesthetics—never drag down a genuinely handsome/majestic face for a plain background or casual lighting.
- Side factors (lighting, camera sharpness, grooming/hair styling) may adjust only ±0.1–0.3 PSL.

STEP 3 — 4-PILLAR ANATOMICAL CHECKLIST (for ${mode} calibration):
- Harmony (35% — "harmony"): Equal facial thirds, compact-to-balanced midface ratio, ES ratio, horizontal fifths, left/right cohesion.
- Dimorphism (25% — "dimorphism"): Brow ridge projection, zygomatic/cheekbone width, chin/jaw breadth and projection (or feminine neoteny/soft-bone balance in feminine mode).
- Angularity (25% — "angularity"): True skeletal sharpness—hollow cheeks, defined gonial angle, strong ramus, clean mandibular border (NEVER fooled by harsh shadows on soft/bloated cheeks).
- Miscellaneous / Individual Features (15% — "miscellaneous"): Eye area (canthal tilt, hooding/upper eyelid support, zero scleral show), eyebrow thickness & low-set position, nasolabial folds, coloring & facial contrast, nose bridge/tip shape, philtrum-to-lip ratio, skin clarity, and hair framing.

STEP 4 — STRICT UNIFIED BELL-CURVE SCALE & FAILO CEILING CAP (0–8 internal scale -> 0–10 / 0–100% Hero Scale):
- Ensure "overallPsl" strictly matches your "anatomicalSummary" and weighted 4-pillar scores.
- CRITICAL RULE: When 2+ clear MAJOR Failos exist (such as marked chin/jaw recession, pronounced facial bloat, obvious scleral show, negative canthal tilt, or severe facial thirds imbalance), place "overallPsl" strictly in the 2.50–3.45 PSL (3.1–4.3 / 10) LTN / Very Low range—do NOT round up to 3.50+ PSL (MTN). Minor imperfections on an otherwise balanced face do NOT force an LTN cap.
- < 2.50 PSL (< 3.1 / 10 | < 31%) — Very Low Range: Major structural recession, severe asymmetry, or extreme facial bloat.
- 2.50–3.49 PSL (3.1–4.3 / 10 | 31–43%) — LTN (Low Tier Normie): Below-average bone structure, soft jaw, or 2+ clear flaws (a true 3.3 face lands strictly ~3.1–3.4 PSL LTN, NEVER rounded up to MTN).
- 3.50–4.49 PSL (4.4–5.5 / 10 | 44–55%) — MTN (Mid Tier Normie): Everyday average baseline (4.0 PSL = 5.0 / 10 = 50th percentile).
- 4.50–5.49 PSL (5.6–6.8 / 10 | 56–68%) — HTN (High Tier Normie): Clearly above average handsomeness, bone structure, and eye area.
- 5.50–6.49 PSL (6.9–8.0 / 10 | 69–80%) — Chadlite / Stacylite: Standout top ~6–7%; crisp skeletal projection, elite eye area, and sharp angularity.
- 6.50–7.43 PSL (8.1–9.29 / 10 | 81–93%) — Chad / Stacy: Rare elite (~Top 0.7%); stunning model-tier harmony, sharp ramus/jawline, zero significant Failos.
- 7.44–8.00 PSL (9.3–10.0 / 10 | 93–100%) — True Adam / Eve (Theoretical Ceiling): Ultra-dense theoretical ceiling, essentially non-existent in everyday life and reserved strictly for prime-era supermodel/archetype perfection (zero Failos, stacked Halos).

STEP 5 — LOCALIZED ATTRIBUTE BREAKDOWNS ("categoryDescriptions" in ${languageName}):
- For each key ("harmony", "dimorphism", "angularity", "miscellaneous"), write a short 1–2 sentence visual explanation in ${languageName} explaining WHY that specific attribute received its score based purely on the portrait's observed anatomy.
- Strictly observational ONLY: do NOT include coaching, diet advice, skincare routines, haircuts, or improvement action steps, and do NOT cite 0–8 or /8 numbers inside descriptions.

${metricsText}`;

  const schema: GenerateContentConfig["responseSchema"] = {
    type: Type.OBJECT,
    properties: {
      halos: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
      },
      failos: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
      },
      anatomicalSummary: { type: Type.STRING },
      overallPsl: { type: Type.NUMBER },
      harmony: { type: Type.NUMBER },
      dimorphism: { type: Type.NUMBER },
      angularity: { type: Type.NUMBER },
      miscellaneous: { type: Type.NUMBER },
      categoryDescriptions: {
        type: Type.OBJECT,
        properties: {
          harmony: { type: Type.STRING },
          dimorphism: { type: Type.STRING },
          angularity: { type: Type.STRING },
          miscellaneous: { type: Type.STRING },
        },
        required: ["harmony", "dimorphism", "angularity", "miscellaneous"],
      },
    },
    propertyOrdering: [
      "halos",
      "failos",
      "anatomicalSummary",
      "overallPsl",
      "harmony",
      "dimorphism",
      "angularity",
      "miscellaneous",
      "categoryDescriptions",
    ],
    required: [
      "halos",
      "failos",
      "anatomicalSummary",
      "overallPsl",
      "harmony",
      "dimorphism",
      "angularity",
      "miscellaneous",
      "categoryDescriptions",
    ],
  };

  const baseConfig: GenerateContentConfig = {
    responseMimeType: "application/json",
    responseSchema: schema,
    temperature: 0.25,
  };

  const highResPart = createPartFromBase64(
    image.base64,
    image.mimeType,
    PartMediaResolutionLevel.MEDIA_RESOLUTION_HIGH
  );
  const plainImagePart: Part = {
    inlineData: {
      mimeType: image.mimeType,
      data: image.base64,
    },
  };

  // Ordered attempts so part-level mediaResolution & thinkingLevel never 400
  const attempts: Array<{ imagePart: Part; config: GenerateContentConfig }> = [
    {
      imagePart: highResPart,
      config: {
        ...baseConfig,
        thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
      },
    },
    {
      imagePart: plainImagePart,
      config: {
        ...baseConfig,
        mediaResolution: MediaResolution.MEDIA_RESOLUTION_HIGH,
        thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
      },
    },
    {
      imagePart: plainImagePart,
      config: {
        ...baseConfig,
        mediaResolution: MediaResolution.MEDIA_RESOLUTION_HIGH,
        thinkingConfig: { thinkingBudget: 1024 },
      },
    },
    {
      imagePart: plainImagePart,
      config: baseConfig,
    },
  ];

  let resultText = "";
  let lastError: unknown;
  for (let i = 0; i < attempts.length; i++) {
    const attempt = attempts[i];
    try {
      const result = await client.models.generateContent({
        model: "gemini-3.1-flash-lite",
        contents: [
          {
            role: "user",
            parts: [{ text: prompt }, attempt.imagePart],
          },
        ],
        config: attempt.config,
      });
      resultText = result.text || "";
      lastError = undefined;
      break;
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isConfigUnsupported =
        /400|INVALID_ARGUMENT|unknown name|not supported|thinking|mediaResolution|media_resolution/i.test(
          msg
        );
      if (!isConfigUnsupported || i === attempts.length - 1) {
        throw err;
      }
    }
  }

  if (lastError) {
    throw lastError;
  }

  const parsed = JSON.parse(resultText || "{}") as Record<string, unknown>;
  const num = (key: string): number => {
    const v = Number(parsed[key]);
    if (!Number.isFinite(v)) throw new Error(`Invalid Flash Lite field: ${key}`);
    return v;
  };
  const strList = (key: string): string[] => {
    const raw = parsed[key];
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
      .map((item) => item.trim());
  };

  const halos = strList("halos");
  const failos = strList("failos");
  const anatomicalSummary =
    typeof parsed.anatomicalSummary === "string" ? parsed.anatomicalSummary.trim() : "";

  const rawDescs =
    parsed.categoryDescriptions && typeof parsed.categoryDescriptions === "object"
      ? (parsed.categoryDescriptions as Record<string, unknown>)
      : {};
  const strDesc = (key: keyof PslCategoryDescriptions): string | undefined =>
    typeof rawDescs[key] === "string" && rawDescs[key].trim().length > 0
      ? rawDescs[key].trim()
      : undefined;

  const overallPsl = num("overallPsl");

  return buildFinalPayload(
    overallPsl,
    {
      harmony: num("harmony"),
      dimorphism: num("dimorphism"),
      angularity: num("angularity"),
      miscellaneous: num("miscellaneous"),
    },
    mode,
    "gemini-3.1-flash-lite",
    locale,
    metrics,
    {
      halos,
      failos,
      anatomicalSummary,
      categoryDescriptions: {
        harmony: strDesc("harmony"),
        dimorphism: strDesc("dimorphism"),
        angularity: strDesc("angularity"),
        miscellaneous: strDesc("miscellaneous"),
      },
    }
  );
}

async function scoreWithDecisionApiFallback(
  apiKey: string,
  image: { mimeType: "image/jpeg" | "image/webp" | "image/png"; base64: string },
  metrics: FacialMetrics,
  mode: ScaleMode,
  locale: string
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
        text: `Act as an elite, unbiased human PSL rater ("Smart Human Eye") using the EXACT unified 0–8 PSL bell curve (4.0 PSL = 5.0 / 10 = 50th percentile; 90–95% pure facial beauty/skeletal aesthetics; ±0.1–0.3 PSL max for lighting/grooming):
- < 2.50 PSL (< 3.1 / 10): Very Low Range (major recession, severe asymmetry, extreme bloat)
- 2.50–3.49 PSL (3.1–4.3 / 10): LTN (below-average bone structure, soft jaw, or multiple flaws; if 2+ clear Failos exist—weak chin/jaw, facial bloat, heavy scleral show, negative canthal tilt, thirds imbalance—cap at 2.50–3.45 PSL)
- 3.50–4.49 PSL (4.4–5.5 / 10): MTN (everyday average baseline)
- 4.50–5.49 PSL (5.6–6.8 / 10): HTN (clearly above average handsomeness & bone structure)
- 5.50–6.49 PSL (6.9–8.0 / 10): Chadlite / Stacylite (standout crisp projection & sharp angularity)
- 6.50–7.43 PSL (8.1–9.29 / 10): Chad / Stacy (rare elite ~Top 0.7%)
- 7.44–8.00 PSL (9.3–10.0 / 10): True Adam / Eve (ultra-dense theoretical ceiling, essentially non-existent in everyday life, reserved strictly for prime-era supermodel perfection with zero Failos and stacked Halos)

Do NOT penalize cool poses, 3/4 angles, slight haze, film grain, or artistic filters, and do NOT mistake harsh shadows on soft/bloated cheeks for real jawline angularity.

${metricsText}`,
      },
    ],
    questions: {
      overall_psl: {
        type: "score",
        instructions: `Score overall holistic facial aesthetics for ${mode} calibration on the exact unified 0–8 PSL bell curve (apply Failo ceiling cap <= 3.45 PSL if 2+ clear Failos exist).`,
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
    "gemini-decision-1",
    locale,
    metrics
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
      "mediapipe-fallback",
      locale,
      body.metrics
    );
    return NextResponse.json({ ...payload, cached: false });
  }

  const cacheKey = createHash("sha256")
    .update("v10:")
    .update(parsedImage.bytes)
    .update(`:${mode}:${locale}`)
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
        mode,
        locale
      );
      setCached(cacheKey, flashResult);
      return NextResponse.json({ ...flashResult, cached: false });
    } catch {
      try {
        const decisionResult = await scoreWithDecisionApiFallback(
          apiKey,
          parsedImage,
          body.metrics,
          mode,
          locale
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
    "mediapipe-fallback",
    locale,
    body.metrics
  );
  setCached(cacheKey, fallbackResult);
  return NextResponse.json({ ...fallbackResult, cached: false });
}
