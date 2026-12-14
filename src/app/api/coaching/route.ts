import {
  createPartFromBase64,
  GoogleGenAI,
  PartMediaResolutionLevel,
  ThinkingLevel,
  Type,
  type GenerateContentConfig,
  type Part,
} from "@google/genai";
import { NextResponse } from "next/server";
import {
  GUIDE_LANGUAGE_NAMES,
  MAX_DAILY_PRO_REPORTS,
  extractJsonObject,
} from "@/lib/guide-ai";
import { getProfileProState } from "@/lib/profile-pro";
import {
  classifyTierFromTen,
  computePercentileFromTen,
  computeWeightedTenScore,
  getTierLabel,
  tenScaleToPsl,
} from "@/lib/psl-engine";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import type {
  FaceSnapshotAssessment,
  FacialMetrics,
  PastPresentComparisonReport,
  PslCategoryScores,
  ScaleMode,
} from "@/types/psl";

export const dynamic = "force-dynamic";

const COMPARISON_PRIMARY_MODEL = "gemini-3.1-flash-lite";
const COMPARISON_FALLBACK_MODEL = "gemini-3.5-flash-lite";

function parseBase64Image(dataUrl?: string): {
  mimeType: "image/jpeg" | "image/webp" | "image/png";
  data: string;
} | null {
  if (!dataUrl || !dataUrl.startsWith("data:image/")) return null;
  const commaIdx = dataUrl.indexOf(",");
  if (commaIdx === -1) return null;
  const header = dataUrl.slice(0, commaIdx);
  const data = dataUrl.slice(commaIdx + 1);
  if (!header.includes(";base64") || !data) return null;
  const mimeType: "image/jpeg" | "image/webp" | "image/png" = header.includes(
    "image/webp"
  )
    ? "image/webp"
    : header.includes("image/png")
      ? "image/png"
      : "image/jpeg";
  return { mimeType, data };
}

function clampTen(val: number): number {
  if (!Number.isFinite(val)) return 5.0;
  return Math.round(Math.min(10, Math.max(0, val)) * 10) / 10;
}

function toStrArray(val: unknown): string[] {
  return Array.isArray(val)
    ? val
        .filter(
          (item): item is string =>
            typeof item === "string" && item.trim().length > 0
        )
        .map((item) => item.trim())
    : [];
}

function formatSnapshotMetrics(
  label: string,
  metrics?: FacialMetrics,
  mode: ScaleMode = "masculine"
): string {
  if (!metrics) return `${label}: No geometric notes.`;
  return `${label} Telemetry (${mode} · ${
    metrics.isAngledPose
      ? `ANGLED POSE yaw=${metrics.yawDeg}°, roll=${metrics.rollDeg}° — do NOT penalize`
      : "straight-on"
  }): ${
    metrics.isAngledPose
      ? ""
      : `fWHR=${metrics.facialWidthToHeightRatio}, symmetry=${metrics.symmetryIndex}%, `
  }canthalTilt=${metrics.canthalTiltDeg}°, midfaceRatio=${metrics.midfaceRatio}, skinEvenness=${metrics.skinEvenness}/100, underEyeFreshness=${metrics.underEyeContrast}/100`;
}

function buildSnapshotAssessment(
  raw: {
    harmony?: number;
    dimorphism?: number;
    angularity?: number;
    misc?: number;
    halos?: unknown;
    failos?: unknown;
  } | undefined,
  mode: ScaleMode
): FaceSnapshotAssessment {
  const categories: PslCategoryScores = {
    harmony: clampTen(Number(raw?.harmony ?? 5.0)),
    dimorphism: clampTen(Number(raw?.dimorphism ?? 5.0)),
    angularity: clampTen(Number(raw?.angularity ?? 5.0)),
    miscellaneous: clampTen(Number(raw?.misc ?? 5.0)),
  };

  const score10 = computeWeightedTenScore(categories);
  const psl = Number(tenScaleToPsl(score10).toFixed(2));
  const tierKey = classifyTierFromTen(score10);
  const tier = getTierLabel(tierKey, mode);

  return {
    score10,
    psl,
    tier,
    tierKey,
    harmony: categories.harmony,
    dimorphism: categories.dimorphism,
    angularity: categories.angularity,
    misc: categories.miscellaneous,
    halos: toStrArray(raw?.halos),
    failos: toStrArray(raw?.failos),
  };
}

export async function POST(request: Request) {
  const supabase = await getSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Supabase is not configured." },
      { status: 503 }
    );
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const proState = await getProfileProState(supabase, user.id);
  if (!proState.isPro) {
    return NextResponse.json(
      { error: "Pro membership unlock required." },
      { status: 403 }
    );
  }

  const geminiKey = process.env.GEMINI_API_KEY;
  if (!geminiKey) {
    return NextResponse.json(
      { error: "GEMINI_API_KEY is not configured on the server." },
      { status: 503 }
    );
  }

  const body = (await request.json().catch(() => null)) as {
    pastImageDataUrl?: string;
    presentImageDataUrl?: string;
    pastMetrics?: FacialMetrics;
    presentMetrics?: FacialMetrics;
    mode?: ScaleMode;
    locale?: string;
    scanDbId?: string | null;
  } | null;

  const pastImg = parseBase64Image(body?.pastImageDataUrl);
  const presentImg = parseBase64Image(body?.presentImageDataUrl);

  if (!pastImg || !presentImg) {
    return NextResponse.json(
      { error: "Both Past Self and Present Self face photos are required." },
      { status: 400 }
    );
  }

  const admin = getSupabaseAdminClient();
  const dbReader = admin ?? supabase;

  // Enforce strict 3 comparisons/day cap per Pro user (00:00 UTC reset)
  const utcDayStart = `${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`;
  const { count: todayCount, error: countErr } = await dbReader
    .from("coaching_reports")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id)
    .gte("created_at", utcDayStart);

  if (countErr) {
    console.error("[coaching] Daily comparison count error:", countErr.message);
  }

  const reportsUsedToday = typeof todayCount === "number" ? todayCount : 0;
  if (reportsUsedToday >= MAX_DAILY_PRO_REPORTS) {
    return NextResponse.json(
      {
        error: `Daily limit of ${MAX_DAILY_PRO_REPORTS} Past vs. Present comparisons reached today. Resets at 00:00 UTC.`,
        reportsUsedToday,
        reportDailyLimit: MAX_DAILY_PRO_REPORTS,
      },
      { status: 429 }
    );
  }

  const mode: ScaleMode = body?.mode === "feminine" ? "feminine" : "masculine";
  const locale = body?.locale || "en";
  const targetLanguage = GUIDE_LANGUAGE_NAMES[locale] || "English";

  const prompt = `Act as an elite, strictly calibrated human PSL facial aesthetics evaluator ("Smart Human Eye") performing a **Side-by-Side Past vs. Present Transformation Audit** on TWO portraits of the same person:
- IMAGE 1 = **PAST SELF**
- IMAGE 2 = **PRESENT SELF**

Evaluate BOTH portraits with the EXACT SAME strict PSL 0.0–10.0 bell-curve rubric so their scores can be compared directly on identical standards:

STEP 1 — IDENTICAL STRICT PSL 0.0–10.0 CALIBRATION FOR BOTH PAST AND PRESENT:
- Score each of the 4 pillars ("harmony", "dimorphism", "angularity", "misc") on 0.0–10.0 (1 decimal) for **past** AND **present**.
- Overall 0–10 is computed cleanly as: 0.35*harmony + 0.25*dimorphism + 0.25*angularity + 0.15*misc.
- Do NOT penalize angled poses, slight filters, or plain backgrounds—judge pure facial aesthetics, bone definition, facial leanness/bloat, eye area, skin clarity, and hair/grooming presentation.
- ${
    mode === "masculine"
      ? "MASCULINITY GATE: Evaluate bigonial jaw width, vertical ramus, chin breadth, and brow ridge strictly. High-appeal prettyboys without heavy bone mass stay in Chadlite (6.9–8.4 / 10); reserve Chad (8.5–9.5 / 10) for elite bone mass across every pillar."
      : "FEMININITY GATE: Evaluate feminine neoteny, soft-bone harmony, zygomatic balance, eye framing, and lower-third delicacy."
  }
- Tier cutoffs: <3.1 Very Low Range · 3.1–4.3 LTN · 4.4–5.5 MTN (5.0 avg) · 5.6–6.8 HTN · 6.9–8.4 Chadlite · 8.5–9.5 Chad · 9.6–10.0 True Adam ceiling.

STEP 2 — GENUINE, BLUNT, CONSTRUCTIVE SIDE-BY-SIDE AUDIT:
Compare IMAGE 1 (Past) directly against IMAGE 2 (Present) with zero sycophancy or filler. Note real visual deltas (facial bloat/water retention vs hollow cheeks, gonial jawline sharpness, skin acne/texture clarity, under-eye fatigue/dark circles, eyebrow/hair framing, facial leanness, posture/camera framing):
- "summary": 2 sharp sentences summarizing the real transformation delta and what stands out most between Past and Present.
- "comparisonAudit":
  - "whatImproved": 3–5 concrete things visibly better in Present vs. Past (or if nothing improved, clearly note what held steady).
  - "whatLacksOrRegressed": 3–5 blunt, honest areas where Present still lacks or regressed compared to Past (e.g., jawline softness/bloat, skin congestion, under-eye hollows/fatigue, unoptimized haircut/brows).
  - "exactFixesNextTier": 3–5 concrete, high-ROI actionable steps to elevate Present Self to the next PSL tier.

Write ALL text fields ("summary", "halos", "failos", "whatImproved", "whatLacksOrRegressed", "exactFixesNextTier") strictly in ${targetLanguage}.

${formatSnapshotMetrics("IMAGE 1 (Past)", body?.pastMetrics, mode)}
${formatSnapshotMetrics("IMAGE 2 (Present)", body?.presentMetrics, mode)}`;

  const snapshotSchema = {
    type: Type.OBJECT,
    properties: {
      halos: { type: Type.ARRAY, items: { type: Type.STRING } },
      failos: { type: Type.ARRAY, items: { type: Type.STRING } },
      harmony: { type: Type.NUMBER },
      dimorphism: { type: Type.NUMBER },
      angularity: { type: Type.NUMBER },
      misc: { type: Type.NUMBER },
    },
    required: ["halos", "failos", "harmony", "dimorphism", "angularity", "misc"],
  };

  const schema: GenerateContentConfig["responseSchema"] = {
    type: Type.OBJECT,
    properties: {
      summary: { type: Type.STRING },
      past: snapshotSchema,
      present: snapshotSchema,
      comparisonAudit: {
        type: Type.OBJECT,
        properties: {
          whatImproved: { type: Type.ARRAY, items: { type: Type.STRING } },
          whatLacksOrRegressed: { type: Type.ARRAY, items: { type: Type.STRING } },
          exactFixesNextTier: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: ["whatImproved", "whatLacksOrRegressed", "exactFixesNextTier"],
      },
    },
    required: ["summary", "past", "present", "comparisonAudit"],
  };

  const baseConfig: GenerateContentConfig = {
    responseMimeType: "application/json",
    responseSchema: schema,
    temperature: 0.25,
  };

  const highResPast = createPartFromBase64(
    pastImg.data,
    pastImg.mimeType,
    PartMediaResolutionLevel.MEDIA_RESOLUTION_HIGH
  );
  const highResPresent = createPartFromBase64(
    presentImg.data,
    presentImg.mimeType,
    PartMediaResolutionLevel.MEDIA_RESOLUTION_HIGH
  );
  const plainPast: Part = { inlineData: { mimeType: pastImg.mimeType, data: pastImg.data } };
  const plainPresent: Part = {
    inlineData: { mimeType: presentImg.mimeType, data: presentImg.data },
  };

  const client = new GoogleGenAI({ apiKey: geminiKey });

  const attempts: Array<{ model: string; parts: Part[]; config: GenerateContentConfig }> = [
    {
      model: COMPARISON_PRIMARY_MODEL,
      parts: [{ text: prompt }, highResPast, highResPresent],
      config: {
        ...baseConfig,
        thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
      },
    },
    {
      model: COMPARISON_PRIMARY_MODEL,
      parts: [{ text: prompt }, plainPast, plainPresent],
      config: {
        ...baseConfig,
        thinkingConfig: { thinkingBudget: 1024 },
      },
    },
    {
      model: COMPARISON_PRIMARY_MODEL,
      parts: [{ text: prompt }, plainPast, plainPresent],
      config: baseConfig,
    },
    {
      model: COMPARISON_FALLBACK_MODEL,
      parts: [{ text: prompt }, plainPast, plainPresent],
      config: baseConfig,
    },
  ];

  let rawText = "";
  let modelUsed = COMPARISON_PRIMARY_MODEL;
  let lastError: unknown;

  for (let i = 0; i < attempts.length; i++) {
    const attempt = attempts[i];
    try {
      const result = await client.models.generateContent({
        model: attempt.model,
        contents: [{ role: "user", parts: attempt.parts }],
        config: attempt.config,
      });
      rawText = result.text || "";
      modelUsed = attempt.model;
      lastError = undefined;
      break;
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isRateLimit = /429|RESOURCE_EXHAUSTED|quota|rate limit|TPM|RPM|503|unavailable/i.test(
        msg
      );
      if (isRateLimit && attempt.model === COMPARISON_PRIMARY_MODEL) {
        // Jump straight to gemini-3.5-flash-lite 429 fallback
        i = attempts.length - 2;
      }
    }
  }

  if (lastError) {
    const msg =
      lastError instanceof Error
        ? lastError.message
        : "Comparison engine unavailable. Please retry.";
    return NextResponse.json({ error: msg }, { status: 502 });
  }

  let parsed: {
    summary?: string;
    past?: {
      harmony?: number;
      dimorphism?: number;
      angularity?: number;
      misc?: number;
      halos?: unknown;
      failos?: unknown;
    };
    present?: {
      harmony?: number;
      dimorphism?: number;
      angularity?: number;
      misc?: number;
      halos?: unknown;
      failos?: unknown;
    };
    comparisonAudit?: {
      whatImproved?: unknown;
      whatLacksOrRegressed?: unknown;
      exactFixesNextTier?: unknown;
    };
  };

  try {
    parsed = JSON.parse(extractJsonObject(rawText || "{}"));
  } catch {
    return NextResponse.json(
      { error: "Comparison engine returned malformed JSON. Please retry." },
      { status: 502 }
    );
  }

  const past = buildSnapshotAssessment(parsed.past, mode);
  const present = buildSnapshotAssessment(parsed.present, mode);
  const progressionPercent =
    Math.round(
      ((present.score10 - past.score10) / Math.max(0.1, past.score10)) * 1000
    ) / 10;

  let resolvedScanId = body?.scanDbId || null;

  if (admin && !resolvedScanId) {
    const presentPercentile = computePercentileFromTen(present.score10);
    const { data: insertedScan } = await admin
      .from("scans")
      .insert({
        user_id: user.id,
        locale,
        scale_mode: mode,
        psl_score: Math.min(8, Math.max(1, present.psl)),
        tier_key: present.tierKey,
        percentile: presentPercentile,
        harmony_score: Math.min(8, Math.max(1, tenScaleToPsl(present.harmony))),
        dimorphism_score: Math.min(8, Math.max(1, tenScaleToPsl(present.dimorphism))),
        angularity_score: Math.min(8, Math.max(1, tenScaleToPsl(present.angularity))),
        misc_score: Math.min(8, Math.max(1, tenScaleToPsl(present.misc))),
        metrics_json: {
          ...(body?.presentMetrics || {}),
          halos: present.halos,
          failos: present.failos,
        },
        is_unlocked: true,
      })
      .select("id")
      .single();

    if (insertedScan?.id) {
      resolvedScanId = insertedScan.id;
    }
  }

  const report: PastPresentComparisonReport = {
    scanId: resolvedScanId || undefined,
    mode,
    summary: typeof parsed.summary === "string" ? parsed.summary.trim() : "",
    past,
    present,
    progressionPercent,
    comparisonAudit: {
      whatImproved: toStrArray(parsed.comparisonAudit?.whatImproved),
      whatLacksOrRegressed: toStrArray(
        parsed.comparisonAudit?.whatLacksOrRegressed
      ),
      exactFixesNextTier: toStrArray(
        parsed.comparisonAudit?.exactFixesNextTier
      ),
    },
    doubts: [],
    modelUsed,
    createdAt: new Date().toISOString(),
  };

  if (admin && resolvedScanId) {
    const insertPayload: Record<string, unknown> = {
      scan_id: resolvedScanId,
      user_id: user.id,
      locale,
      quiz_answers: { type: "past_vs_present_v1", mode },
      report_json: report,
      doubts: [],
      model_used: modelUsed,
    };

    const { data: savedRow, error: saveErr } = await admin
      .from("coaching_reports")
      .insert(insertPayload)
      .select("id")
      .single();

    if (!saveErr && savedRow?.id) {
      report.id = savedRow.id;
    } else if (saveErr) {
      delete insertPayload.doubts;
      const { data: legacySavedRow, error: legacyErr } = await admin
        .from("coaching_reports")
        .insert(insertPayload)
        .select("id")
        .single();
      if (!legacyErr && legacySavedRow?.id) {
        report.id = legacySavedRow.id;
      } else if (legacyErr) {
        console.error("[coaching] Failed saving comparison report:", legacyErr.message);
      }
    }
  }

  return NextResponse.json({
    report,
    scanDbId: resolvedScanId,
    reportsUsedToday: reportsUsedToday + 1,
    reportDailyLimit: MAX_DAILY_PRO_REPORTS,
  });
}
