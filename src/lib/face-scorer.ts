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
import {
  calibratePslScores,
  classifyTierFromTen,
  computePercentileFromTen,
  computeWeightedTenScore,
  getTierLabel,
  tenScaleToPercentIndex,
  tenScaleToPsl,
} from "@/lib/psl-engine";
import {
  buildSharedPslRubricPrompt,
  formatPslMetricsContext,
} from "@/lib/psl-rubric";
import type {
  FacialMetrics,
  PslCategoryScores,
  PslTierKey,
  ScaleMode,
} from "@/types/psl";

export interface ParsedFaceImage {
  mimeType: "image/jpeg" | "image/webp" | "image/png";
  base64: string;
  bytes: Buffer;
}

export interface CanonicalFaceScorePayload {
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
  engine: "gemini-decision-1" | "gemini-3.1-flash-lite" | "mediapipe-fallback";
}

interface CacheEntry {
  expiresAt: number;
  data: CanonicalFaceScorePayload;
}

const CACHE_TTL_MS = 1000 * 60 * 60 * 24;
const CACHE_MAX_ENTRIES = 500;
const analysisCache = new Map<string, CacheEntry>();

const TEN_RUBRIC_CRITERIA: string[] = [
  "0.0 / 10: Unrateable or heavily occluded image.",
  "1.0 / 10 (Very Low Range): Extreme craniofacial disharmony or severe facial distortion.",
  "2.0 / 10 (Very Low Range): Very low facial harmony with strongly recessed bone structure or extreme bloat.",
  "3.0 / 10 (LTN — 3.1–4.3 / 10): Borderline Very Low / Low Tier Normie; weak jaw, soft cheeks, or weak eye area.",
  "4.0 / 10 (LTN — 3.1–4.3 / 10): Below-average skeletal definition, recessed chin/jaw, or multiple clear Failos.",
  "5.0 / 10 (MTN — 4.4–5.5 / 10): Everyday population average baseline (50th percentile); normal proportions without standout bone structure.",
  "6.0 / 10 (HTN — 5.6–6.8 / 10): Noticeably above average handsomeness, clean facial harmony, and good orbital/jaw support.",
  "7.0 / 10 (Chadlite — 6.9–8.4 / 10): Clear standout structure, strong Halos, crisp angularity or prettyboy appeal with minor lower-third/brow limits.",
  "8.0 / 10 (High Chadlite — 6.9–8.4 / 10): High-level model-adjacent aesthetics; elite eye area and crisp bone definition with one minor limitation keeping it under Chad.",
  "9.0 / 10 (Chad — 8.5–9.5 / 10): Rare elite (~Top 0.5%); near-flawless skeletal projection across EVERY pillar—wide square jaw, strong vertical ramus, prominent low-set brow ridge, elite eye area.",
  "10.0 / 10 (True Adam — 9.6–10.0 / 10): Ultra-dense theoretical ceiling, essentially non-existent in everyday uploads, reserved strictly for prime-era supermodel/archetype perfection (zero Failos, stacked Halos).",
];

function clampTen(val: number): number {
  return Math.round(Math.min(10, Math.max(0, val)) * 10) / 10;
}

export function parseFaceImageDataUrl(dataUrl?: string): ParsedFaceImage | null {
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

export function buildCanonicalPayload(
  categoriesRaw: PslCategoryScores,
  mode: ScaleMode,
  engine: CanonicalFaceScorePayload["engine"],
  observations?: {
    halos: string[];
    failos: string[];
    anatomicalSummary: string;
  }
): CanonicalFaceScorePayload {
  const categories: PslCategoryScores = {
    harmony: clampTen(categoriesRaw.harmony),
    dimorphism: clampTen(categoriesRaw.dimorphism),
    angularity: clampTen(categoriesRaw.angularity),
    miscellaneous: clampTen(categoriesRaw.miscellaneous),
  };

  const tenScore = computeWeightedTenScore(categories);
  const percentIndex = tenScaleToPercentIndex(tenScore);
  const pslScore = tenScaleToPsl(tenScore);
  const tierKey = classifyTierFromTen(tenScore);

  return {
    pslScore,
    tenScore,
    percentIndex,
    tierKey,
    tierLabel: getTierLabel(tierKey, mode),
    percentile: computePercentileFromTen(tenScore),
    categories,
    categoriesTen: {
      harmony: categories.harmony,
      dimorphism: categories.dimorphism,
      angularity: categories.angularity,
      miscellaneous: categories.miscellaneous,
    },
    categoriesPercent: {
      harmony: tenScaleToPercentIndex(categories.harmony),
      dimorphism: tenScaleToPercentIndex(categories.dimorphism),
      angularity: tenScaleToPercentIndex(categories.angularity),
      miscellaneous: tenScaleToPercentIndex(categories.miscellaneous),
    },
    halos: observations?.halos ?? [],
    failos: observations?.failos ?? [],
    anatomicalSummary: observations?.anatomicalSummary ?? "",
    engine,
  };
}

function getCached(key: string): CanonicalFaceScorePayload | null {
  const entry = analysisCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    analysisCache.delete(key);
    return null;
  }
  return entry.data;
}

function setCached(key: string, data: CanonicalFaceScorePayload): void {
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
  image: ParsedFaceImage,
  metrics: FacialMetrics | undefined,
  mode: ScaleMode
): Promise<CanonicalFaceScorePayload> {
  const client = new GoogleGenAI({ apiKey });
  const metricsText = formatPslMetricsContext(metrics, mode);

  const prompt = `Act as an elite, completely objective human PSL facial aesthetics rater ("Smart Human Eye") performing a Deep Anatomical Inspection—never like a 2D pixel sensor. Never blend raw MediaPipe scores into your rating.

STEP 1 — OBSERVATIONS FIRST (before assigning ANY numeric scores):
Carefully inspect the high-resolution portrait across the 4 PSL pillars, then populate the schema fields in exact order:
- "halos": List concrete standout elite traits visibly present (e.g., "deep-set hooded eye area with positive canthal tilt", "sharp gonial angle and clean ramus", "pronounced zygomatic cheekbone width & hollow cheeks", "high eyebrow-to-eye contrast and straight nose bridge"). Use [] if none stand out.
- "failos": List ONLY clear, significant structural or aesthetic flaws visibly present (e.g., "weak/recessed chin or mandible", "facial bloat / soft buccal cheek fullness", "noticeable scleral show or upper eyelid exposure", "negative canthal tilt", "marked facial thirds imbalance", "pronounced skin texture blemishes or deep under-eye hollowness"). Do NOT pad with trivial nitpicks. Use [] if none.
- "anatomicalSummary": Write a concise, objective 2–3 sentence anatomical synthesis covering orbital eye area, midface/thirds harmony, jawline/cheekbone angularity, skin/hair framing, and exact tier reasoning before outputting numeric scores.

STEP 2 — ${buildSharedPslRubricPrompt(mode)}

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
      harmony: { type: Type.NUMBER },
      dimorphism: { type: Type.NUMBER },
      angularity: { type: Type.NUMBER },
      miscellaneous: { type: Type.NUMBER },
    },
    propertyOrdering: [
      "halos",
      "failos",
      "anatomicalSummary",
      "harmony",
      "dimorphism",
      "angularity",
      "miscellaneous",
    ],
    required: [
      "halos",
      "failos",
      "anatomicalSummary",
      "harmony",
      "dimorphism",
      "angularity",
      "miscellaneous",
    ],
  };

  const baseConfig: GenerateContentConfig = {
    responseMimeType: "application/json",
    responseSchema: schema,
    temperature: 0.25,
    maxOutputTokens: 900,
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

  return buildCanonicalPayload(
    {
      harmony: num("harmony"),
      dimorphism: num("dimorphism"),
      angularity: num("angularity"),
      miscellaneous: num("miscellaneous"),
    },
    mode,
    "gemini-3.1-flash-lite",
    {
      halos: strList("halos"),
      failos: strList("failos"),
      anatomicalSummary:
        typeof parsed.anatomicalSummary === "string"
          ? parsed.anatomicalSummary.trim()
          : "",
    }
  );
}

async function scoreWithDecisionApiFallback(
  apiKey: string,
  image: ParsedFaceImage,
  metrics: FacialMetrics | undefined,
  mode: ScaleMode
): Promise<CanonicalFaceScorePayload> {
  const client = new GoogleGenAI({
    apiKey,
    apiVersion: "v1beta",
  });

  const metricsText = formatPslMetricsContext(metrics, mode);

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
        text: `Act as an elite, unbiased human PSL rater ("Smart Human Eye") scoring each attribute directly on the 0.0–10.0 bell curve (5.0 / 10 = 50th percentile; 90–95% pure facial beauty/skeletal aesthetics; ±0.1–0.3 max for lighting/grooming):
- < 3.1 / 10: Very Low Range (major recession, severe asymmetry, extreme bloat)
- 3.1–4.3 / 10: LTN (below-average bone structure, soft jaw, or 2+ major Failos)
- 4.4–5.5 / 10: MTN (everyday average baseline)
- 5.6–6.8 / 10: HTN (clearly above average handsomeness & bone structure)
- 6.9–8.4 / 10: Chadlite (strong Halos; high-appeal prettyboy faces with narrow/tapered jaws or lighter brow ridges and any minor lower-third/harmony imperfection stay in Chadlite)
- 8.5–9.5 / 10: Chad (reserved strictly for men combining elite harmony/eye area WITH unmistakable high-masculinity bone mass: wide square jaw, strong vertical ramus, prominent low-set brow ridge)
- 9.6–10.0 / 10: True Adam (ultra-dense theoretical ceiling, essentially non-existent in everyday uploads, reserved strictly for prime-era supermodel perfection with zero Failos and stacked Halos)

Do NOT penalize cool poses, 3/4 angles, slight haze, film grain, or artistic filters, and do NOT mistake harsh shadows on soft/bloated cheeks for real jawline angularity.

${metricsText}`,
      },
    ],
    questions: {
      harmony: {
        type: "score",
        instructions:
          "Score Harmony (0.0–10.0 scale, 35% weight): equal facial thirds, compact-to-balanced midface ratio, ES ratio, horizontal fifths, and left/right cohesion without penalizing angled poses.",
        criteria: TEN_RUBRIC_CRITERIA,
      },
      dimorphism: {
        type: "score",
        instructions:
          mode === "masculine"
            ? "Score Masculine Dimorphism (0.0–10.0 scale, 25% weight): rigorously evaluate bigonial jaw width vs. cheekbones, vertical ramus length, square/broad chin projection (penalize narrow/tapered/V-shaped chins), heavy/low-set supraorbital brow ridge, and deep-set orbital support—do NOT confuse prettyboy eye appeal with masculine bone mass."
            : "Score Feminine Dimorphism (0.0–10.0 scale, 25% weight): feminine neoteny, soft-bone balance, zygomatic harmony, and graceful orbital/lower-third delicacy.",
        criteria: TEN_RUBRIC_CRITERIA,
      },
      angularity: {
        type: "score",
        instructions:
          "Score Angularity (0.0–10.0 scale, 25% weight): true skeletal sharpness—hollow cheeks, defined gonial angle, strong ramus, clean mandibular border (never fooled by harsh shadows on soft/bloated cheeks).",
        criteria: TEN_RUBRIC_CRITERIA,
      },
      miscellaneous: {
        type: "score",
        instructions:
          "Score Miscellaneous / Individual Features (0.0–10.0 scale, 15% weight): eye area (canthal tilt, hooding/upper eyelid support, zero scleral show), eyebrow thickness & low-set position, nasolabial folds, coloring & facial contrast, nose bridge/tip shape, philtrum-to-lip ratio, skin clarity, and hair framing (ignore slight haze, film grain, or artistic filters).",
        criteria: TEN_RUBRIC_CRITERIA,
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

  return buildCanonicalPayload(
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

/**
 * Canonical single-face AI scorer shared identically by `/api/analyze-face` (Basic Scan)
 * and `/api/coaching` (Compare Your Past, executed independently in parallel).
 */
export async function scoreSingleFaceCanonical(params: {
  apiKey?: string;
  parsedImage: ParsedFaceImage;
  metrics?: FacialMetrics;
  mode: ScaleMode;
  locale: string;
}): Promise<{ payload: CanonicalFaceScorePayload; cached: boolean }> {
  const { apiKey, parsedImage, metrics, mode, locale } = params;

  const cacheKey = createHash("sha256")
    .update("v13:")
    .update(parsedImage.bytes)
    .update(`:${mode}`)
    .digest("hex");

  const cached = getCached(cacheKey);
  if (cached) {
    return { payload: cached, cached: true };
  }

  if (apiKey) {
    try {
      const flashResult = await scoreWithFlashLitePrimary(
        apiKey,
        parsedImage,
        metrics,
        mode
      );
      setCached(cacheKey, flashResult);
      return { payload: flashResult, cached: false };
    } catch {
      try {
        const decisionResult = await scoreWithDecisionApiFallback(
          apiKey,
          parsedImage,
          metrics,
          mode
        );
        setCached(cacheKey, decisionResult);
        return { payload: decisionResult, cached: false };
      } catch {
        // Proceed to MediaPipe fallback below
      }
    }
  }

  if (metrics) {
    const local = calibratePslScores(metrics, mode, locale);
    const fallbackResult = buildCanonicalPayload(
      local.categories,
      mode,
      "mediapipe-fallback"
    );
    setCached(cacheKey, fallbackResult);
    return { payload: fallbackResult, cached: false };
  }

  const neutralFallback = buildCanonicalPayload(
    { harmony: 5.0, dimorphism: 5.0, angularity: 5.0, miscellaneous: 5.0 },
    mode,
    "mediapipe-fallback"
  );
  return { payload: neutralFallback, cached: false };
}
