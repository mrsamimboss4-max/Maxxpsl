import { createHash, createHmac } from "node:crypto";
import { cookies } from "next/headers";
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
import { PRO_DAILY_SCAN_LIMIT } from "@/lib/plans";
import { getProfileProState } from "@/lib/profile-pro";
import {
  calibratePslScores,
  classifyTierFromTen,
  computeWeightedTenScore,
  FREE_DAILY_SCAN_LIMIT,
  getTierLabel,
  tenScaleToPercentIndex,
  tenScaleToPsl,
} from "@/lib/psl-engine";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { TEMP_BYPASS_FREE_SCAN_LIMIT } from "@/lib/usage-limits";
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
  halos: string[];
  failos: string[];
  anatomicalSummary: string;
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

const PRO_QUOTA_COOKIE = "freepsl_pro_quota";
const QUOTA_SECRET =
  process.env.RAZORPAY_WEBHOOK_SECRET ||
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  "freepsl-local-quota-salt";
const proUserDailyScans = new Map<string, { date: string; count: number }>();

function signQuotaPayload(raw: string): string {
  return createHmac("sha256", QUOTA_SECRET)
    .update(raw)
    .digest("hex")
    .slice(0, 24);
}

function readSignedProQuota(
  cookieVal: string | undefined,
  userId: string,
  today: string
): number {
  if (!cookieVal) return 0;
  const [raw, sig] = cookieVal.split(".");
  if (!raw || !sig || signQuotaPayload(raw) !== sig) return 0;
  try {
    const parsed = JSON.parse(
      Buffer.from(raw, "base64url").toString("utf8")
    ) as { date?: string; userId?: string; count?: number };
    if (parsed.date !== today || parsed.userId !== userId) return 0;
    return Number(parsed.count) || 0;
  } catch {
    return 0;
  }
}

function encodeSignedProQuota(
  userId: string,
  today: string,
  count: number
): string {
  const raw = Buffer.from(
    JSON.stringify({ date: today, userId, count }),
    "utf8"
  ).toString("base64url");
  return `${raw}.${signQuotaPayload(raw)}`;
}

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

function computePercentileFromTen(tenScore: number): number {
  return (
    Math.round(
      Math.min(99.9, Math.max(1.0, normalCdf((tenScore - 5.0) / 1.25) * 100)) *
        100
    ) / 100
  );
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
  categoriesRaw: PslCategoryScores,
  mode: ScaleMode,
  engine: AnalyzeFaceResponseBody["engine"],
  observations?: {
    halos: string[];
    failos: string[];
    anatomicalSummary: string;
  }
): Omit<AnalyzeFaceResponseBody, "cached"> {
  // Categories are natively on 0.0–10.0 (1 decimal place, never multiplied by 10/8)
  const categories: PslCategoryScores = {
    harmony: clampTen(categoriesRaw.harmony),
    dimorphism: clampTen(categoriesRaw.dimorphism),
    angularity: clampTen(categoriesRaw.angularity),
    miscellaneous: clampTen(categoriesRaw.miscellaneous),
  };

  // Weighted hero 0–10 score directly from the 4 pillars (0.35 / 0.25 / 0.25 / 0.15)
  const tenScore = computeWeightedTenScore(categories);
  const percentIndex = tenScaleToPercentIndex(tenScore);
  // Single PSL Equivalent badge derived from tenScore: (score10 / 10) * 8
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

  const prompt = `Act as an elite, completely objective human PSL facial aesthetics rater ("Smart Human Eye") performing a Deep Anatomical Inspection—never like a 2D pixel sensor. Never blend raw MediaPipe scores into your rating.

STEP 1 — OBSERVATIONS FIRST (before assigning ANY numeric scores):
Carefully inspect the high-resolution portrait across the 4 PSL pillars, then populate the schema fields in exact order:
- "halos": List concrete standout elite traits visibly present (e.g., "deep-set hooded eye area with positive canthal tilt", "sharp gonial angle and clean ramus", "pronounced zygomatic cheekbone width & hollow cheeks", "high eyebrow-to-eye contrast and straight nose bridge"). Use [] if none stand out.
- "failos": List ONLY clear, significant structural or aesthetic flaws visibly present (e.g., "weak/recessed chin or mandible", "facial bloat / soft buccal cheek fullness", "noticeable scleral show or upper eyelid exposure", "negative canthal tilt", "marked facial thirds imbalance", "pronounced skin texture blemishes or deep under-eye hollowness"). Do NOT pad with trivial nitpicks. Use [] if none.
- "anatomicalSummary": Write a concise, objective 2–3 sentence anatomical synthesis covering orbital eye area, midface/thirds harmony, jawline/cheekbone angularity, skin/hair framing, and exact tier reasoning before outputting numeric scores.

STEP 2 — SCORING RULES (Smart Human Eye & Core Attractiveness):
- Output each of the 4 category scores ("harmony", "dimorphism", "angularity", "miscellaneous") DIRECTLY on the 0.0–10.0 scale (1 decimal place, e.g., 5.2, 6.4, 7.8). Do NOT score out of 8.
- The server computes the overall hero 0–10 score directly via: 0.35*harmony + 0.25*dimorphism + 0.25*angularity + 0.15*miscellaneous. Calibrate each pillar so that weighted average reflects your exact intended tier placement!
- Do NOT penalize cool poses, 3/4 angles, head tilts, slight haze, film grain, or artistic filters.
- 90–95% of the score MUST reflect pure facial beauty, handsomeness, natural appeal/neoteny where genuinely attractive, and skeletal/feature aesthetics—never drag down a genuinely handsome/majestic face for a plain background or casual lighting.
- Side factors (lighting, camera sharpness, grooming/hair styling) may adjust only ±0.1–0.3 points.

STEP 3 — 4-PILLAR ANATOMICAL CHECKLIST (0.0–10.0 native scale for ${mode} calibration):
- Harmony (35% weight — "harmony"): Equal facial thirds, compact-to-balanced midface ratio, ES ratio, horizontal fifths, left/right cohesion.
- ${mode === "masculine" ? "Masculinity / Dimorphism" : "Femininity / Dimorphism"} (25% weight — "dimorphism"): ${
    mode === "masculine"
      ? "Evaluate TRUE masculine craniofacial dimorphism rigorously: bigonial jaw width relative to cheekbones, vertical ramus length, square/broad chin projection (NOT narrow, tapered, or V-shaped), heavy/low-set supraorbital brow ridge, and deep-set orbital support. Distinguish Prettyboy / Youthful Appeal from true masculine bone mass: elite eyes, coloring, or symmetry with a narrow/tapered jaw, softer chin width, or light brow ridge MUST score below 8.0 in Dimorphism (typically 6.2–7.6 / 10) so the weighted total remains in Chadlite (6.9–8.4 / 10)—NEVER Chad."
      : "Feminine neoteny, soft-bone harmony, graceful orbital framing, zygomatic balance, and refined lower-third proportions."
  }
- Angularity (25% weight — "angularity"): True skeletal sharpness—hollow cheeks, defined gonial angle, strong ramus, clean mandibular border (NEVER fooled by harsh shadows on soft/bloated cheeks).
- Miscellaneous / Individual Features (15% weight — "miscellaneous"): Eye area (canthal tilt, hooding/upper eyelid support, zero scleral show), eyebrow thickness & low-set position, nasolabial folds, coloring & facial contrast, nose bridge/tip shape, philtrum-to-lip ratio, skin clarity, and hair framing.

STEP 4 — STRICT UNIFIED 0.0–10.0 BELL-CURVE BOUNDARIES & GATING:
- Ensure the weighted average (0.35*harmony + 0.25*dimorphism + 0.25*angularity + 0.15*miscellaneous) aligns cleanly with your "anatomicalSummary" tier placement:
- CRITICAL FAILO RULE: When 2+ clear MAJOR Failos exist (such as marked chin/jaw recession, pronounced facial bloat, obvious scleral show, negative canthal tilt, or severe facial thirds imbalance), score the pillars so the weighted 0–10 total stays in LTN / Very Low (<= 4.3 / 10)—do NOT round up into 4.4+ (MTN). Minor imperfections on an otherwise balanced face do NOT force an LTN cap.${
    mode === "masculine"
      ? "\n- CRITICAL PRETTYBOY VS. CHAD GATE: High-appeal prettyboy faces (elite eyes, coloring, and harmony, but narrow/tapered/V-shaped jaw, softer chin width, short ramus, or light brow ridge) MUST score so their weighted total lands in Chadlite (6.9–8.4 / 10)—NEVER 8.5+ (Chad). Chad (8.5–9.5 / 10) is reserved strictly for men combining elite harmony/eye area WITH unmistakable high-masculinity bone mass (wide square jaw, strong ramus, prominent brow ridge, dimorphism >= 8.2)."
      : ""
  }
- < 3.1 / 10 (< 31%) — Very Low Range: Major structural recession, severe asymmetry, or extreme facial bloat.
- 3.1 – 4.3 / 10 (31%–43%) — LTN (Low Tier Normie): Below-average bone structure, soft jaw, or 2+ major flaws (a true ~4.0–4.3 normie lands strictly ~3.9–4.3 / 10 LTN, NEVER rounded up to 4.4+ MTN).
- 4.4 – 5.5 / 10 (44%–55%) — MTN (Mid Tier Normie): Everyday average baseline (5.0 / 10 = 50th percentile).
- 5.6 – 6.8 / 10 (56%–68%) — HTN (High Tier Normie): Clearly above average handsomeness, bone structure, and eye area.
- 6.9 – 8.4 / 10 (69%–84%) — Chadlite: Standout top ~6–7%; strong Halos and crisp skeletal projection, including high-appeal prettyboy faces and any standout face with a minor lower-third, brow-ridge, or harmony limitation.
- 8.5 – 9.5 / 10 (85%–95%) — Chad: Rare elite (~Top 0.5%); reserved strictly for near-flawless skeletal projection across EVERY pillar—unmistakable wide square jaw, strong vertical ramus, prominent low-set brow ridge, elite eye area, and zero significant Failos.
- 9.6 – 10.0 / 10 (96%–100%) — True Adam (Theoretical Ceiling): Ultra-dense theoretical ceiling, essentially non-existent in everyday uploads and reserved strictly for prime-era supermodel/archetype perfection (zero Failos, stacked Halos).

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

  const harmony = num("harmony");
  const dimorphism = num("dimorphism");
  const angularity = num("angularity");
  const miscellaneous = num("miscellaneous");

  return buildFinalPayload(
    {
      harmony,
      dimorphism,
      angularity,
      miscellaneous,
    },
    mode,
    "gemini-3.1-flash-lite",
    {
      halos,
      failos,
      anatomicalSummary,
    }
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

  return buildFinalPayload(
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
      { error: "Missing facial metrics." },
      { status: 400 }
    );
  }

  const today = new Date().toISOString().slice(0, 10);
  let proQuotaCookieValue: string | null = null;

  const supabase = await getSupabaseServerClient();
  if (supabase) {
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user) {
      const proState = await getProfileProState(supabase, user.id);
      if (proState.isPro) {
        const cookieStore = await cookies();
        const cookieCount = readSignedProQuota(
          cookieStore.get(PRO_QUOTA_COOKIE)?.value,
          user.id,
          today
        );
        const memEntry = proUserDailyScans.get(user.id);
        const memCount =
          memEntry && memEntry.date === today ? memEntry.count : 0;
        const currentProCount = Math.max(cookieCount, memCount);

        if (currentProCount >= PRO_DAILY_SCAN_LIMIT) {
          return NextResponse.json(
            {
              error: `Daily limit of ${PRO_DAILY_SCAN_LIMIT} scans reached for Pro accounts.`,
              scansUsed: currentProCount,
              scanLimit: PRO_DAILY_SCAN_LIMIT,
            },
            { status: 429 }
          );
        }

        const nextCount = currentProCount + 1;
        proUserDailyScans.set(user.id, { date: today, count: nextCount });
        proQuotaCookieValue = encodeSignedProQuota(user.id, today, nextCount);
      } else if (!TEMP_BYPASS_FREE_SCAN_LIMIT) {
        // Free accounts follow FREE_DAILY_SCAN_LIMIT when TEMP_BYPASS_FREE_SCAN_LIMIT is false
        const freeQuotaCount = proUserDailyScans.get(`free:${user.id}`);
        const used =
          freeQuotaCount && freeQuotaCount.date === today
            ? freeQuotaCount.count
            : 0;
        if (used >= FREE_DAILY_SCAN_LIMIT) {
          return NextResponse.json(
            {
              error: `Free daily limit of ${FREE_DAILY_SCAN_LIMIT} scans reached.`,
              scansUsed: used,
              scanLimit: FREE_DAILY_SCAN_LIMIT,
            },
            { status: 429 }
          );
        }
        proUserDailyScans.set(`free:${user.id}`, {
          date: today,
          count: used + 1,
        });
      }
    }
  }

  const withProQuotaCookie = (res: NextResponse) => {
    if (proQuotaCookieValue) {
      res.cookies.set(PRO_QUOTA_COOKIE, proQuotaCookieValue, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: 60 * 60 * 24,
      });
    }
    return res;
  };

  const mode: ScaleMode = body.mode === "feminine" ? "feminine" : "masculine";
  const locale = body.locale || "en";
  const parsedImage = parseDataUrl(body.imageDataUrl);

  if (!parsedImage) {
    // Still gracefully fall back to recalibrated MediaPipe if image missing/oversized
    const local = calibratePslScores(body.metrics, mode, locale);
    const payload = buildFinalPayload(
      local.categories,
      mode,
      "mediapipe-fallback"
    );
    return withProQuotaCookie(NextResponse.json({ ...payload, cached: false }));
  }

  const cacheKey = createHash("sha256")
    .update("v13:")
    .update(parsedImage.bytes)
    .update(`:${mode}`)
    .digest("hex");

  const cached = getCached(cacheKey);
  if (cached) {
    return withProQuotaCookie(NextResponse.json({ ...cached, cached: true }));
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
      return withProQuotaCookie(
        NextResponse.json({ ...flashResult, cached: false })
      );
    } catch {
      try {
        const decisionResult = await scoreWithDecisionApiFallback(
          apiKey,
          parsedImage,
          body.metrics,
          mode
        );
        setCached(cacheKey, decisionResult);
        return withProQuotaCookie(
          NextResponse.json({ ...decisionResult, cached: false })
        );
      } catch {
        // Proceed to MediaPipe fallback below
      }
    }
  }

  const local = calibratePslScores(body.metrics, mode, locale);
  const fallbackResult = buildFinalPayload(
    local.categories,
    mode,
    "mediapipe-fallback"
  );
  setCached(cacheKey, fallbackResult);
  return withProQuotaCookie(
    NextResponse.json({ ...fallbackResult, cached: false })
  );
}
