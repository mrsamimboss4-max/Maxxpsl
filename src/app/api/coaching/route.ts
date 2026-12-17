import {
  createPartFromBase64,
  GoogleGenAI,
  PartMediaResolutionLevel,
  Type,
  type GenerateContentConfig,
  type Part,
} from "@google/genai";
import { NextResponse } from "next/server";
import {
  type CanonicalFaceScorePayload,
  parseFaceImageDataUrl,
  scoreSingleFaceCanonical,
} from "@/lib/face-scorer";
import {
  GUIDE_LANGUAGE_NAMES,
  MAX_DAILY_PRO_REPORTS,
  extractJsonObject,
} from "@/lib/guide-ai";
import {
  TEMP_BYPASS_ALL_LIMITS,
  TRIAL_COMPARISON_LIMIT,
} from "@/lib/plans";
import { getProfileProState } from "@/lib/profile-pro";
import { tenScaleToPsl } from "@/lib/psl-engine";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import type {
  FaceSnapshotAssessment,
  FacialMetrics,
  PastPresentComparisonReport,
  ScaleMode,
} from "@/types/psl";

export const dynamic = "force-dynamic";

const AUDIT_PRIMARY_MODEL = "gemini-3.1-flash-lite";
const AUDIT_FALLBACK_MODEL = "gemini-3.5-flash-lite";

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

function toSnapshotAssessment(
  payload: CanonicalFaceScorePayload
): FaceSnapshotAssessment {
  return {
    score10: payload.tenScore,
    psl: payload.pslScore,
    tier: payload.tierLabel,
    tierKey: payload.tierKey,
    harmony: payload.categories.harmony,
    dimorphism: payload.categories.dimorphism,
    angularity: payload.categories.angularity,
    misc: payload.categories.miscellaneous,
    halos: payload.halos,
    failos: payload.failos,
  };
}

function formatLockedTelemetryBlock(
  label: string,
  s: FaceSnapshotAssessment
): string {
  return `${label}:
- Locked Overall Score: ${s.score10.toFixed(1)} / 10 (${s.tier} · ${s.psl.toFixed(2)} PSL)
- Locked Pillars: Harmony ${s.harmony.toFixed(1)}, Dimorphism ${s.dimorphism.toFixed(1)}, Angularity ${s.angularity.toFixed(1)}, Misc ${s.misc.toFixed(1)}
- Identified Halos: ${s.halos.length > 0 ? s.halos.join("; ") : "None highlighted"}
- Identified Failos: ${s.failos.length > 0 ? s.failos.join("; ") : "None highlighted"}`;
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
  if (!proState.isPro && !proState.isTrialActive) {
    return NextResponse.json(
      { error: "Pro membership or active 24h trial required." },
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

  const pastImg = parseFaceImageDataUrl(body?.pastImageDataUrl);
  const presentImg = parseFaceImageDataUrl(body?.presentImageDataUrl);

  if (!pastImg || !presentImg) {
    return NextResponse.json(
      { error: "Both Past Self and Present Self face photos are required." },
      { status: 400 }
    );
  }

  const admin = getSupabaseAdminClient();
  const dbReader = admin ?? supabase;

  const activeComparisonLimit = proState.isPro
    ? MAX_DAILY_PRO_REPORTS
    : TRIAL_COMPARISON_LIMIT;
  const windowStart =
    !proState.isPro && proState.isTrialActive && proState.trialStartedAt
      ? proState.trialStartedAt
      : `${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`;

  const { count: todayCount, error: countErr } = await dbReader
    .from("coaching_reports")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id)
    .gte("created_at", windowStart);

  if (countErr) {
    console.error("[coaching] Daily comparison count error:", countErr.message);
  }

  const reportsUsedToday = typeof todayCount === "number" ? todayCount : 0;
  if (!TEMP_BYPASS_ALL_LIMITS && reportsUsedToday >= activeComparisonLimit) {
    return NextResponse.json(
      {
        error: proState.isPro
          ? `Daily limit of ${MAX_DAILY_PRO_REPORTS} Past vs. Present comparisons reached today. Resets at 00:00 UTC.`
          : `All ${TRIAL_COMPARISON_LIMIT} Past vs. Present trial comparisons have been used. Upgrade to FPR+ Pro for 5/day.`,
        reportsUsedToday,
        reportDailyLimit: activeComparisonLimit,
      },
      { status: 429 }
    );
  }

  const mode: ScaleMode = body?.mode === "feminine" ? "feminine" : "masculine";
  const locale = body?.locale || "en";
  const targetLanguage = GUIDE_LANGUAGE_NAMES[locale] || "English";

  // 1. Score BOTH portraits independently in parallel using the exact shared single-face scorer
  const [pastScored, presentScored] = await Promise.all([
    scoreSingleFaceCanonical({
      apiKey: geminiKey,
      parsedImage: pastImg,
      metrics: body?.pastMetrics,
      mode,
      locale,
    }),
    scoreSingleFaceCanonical({
      apiKey: geminiKey,
      parsedImage: presentImg,
      metrics: body?.presentMetrics,
      mode,
      locale,
    }),
  ]);

  const past = toSnapshotAssessment(pastScored.payload);
  const present = toSnapshotAssessment(presentScored.payload);

  // 2. Compute exact progression % strictly in code from the two locked scores
  const progressionPercent =
    Math.round(
      ((present.score10 - past.score10) / Math.max(0.1, past.score10)) * 1000
    ) / 10;

  // 3. Single concise side-by-side audit call (maxOutputTokens: 1400) referencing both locked ratings
  const auditPrompt = `You are a blunt, objective human PSL facial aesthetics analyst writing a concise **Past vs. Present Transformation Audit** in ${targetLanguage}.
- IMAGE 1 = PAST SELF
- IMAGE 2 = PRESENT SELF

Both photos have ALREADY been scored independently by our canonical PSL engine—NEVER change or question these locked scores:
${formatLockedTelemetryBlock("PAST SELF (Locked)", past)}

${formatLockedTelemetryBlock("PRESENT SELF (Locked)", present)}

Computed Progression: ${progressionPercent > 0 ? "+" : ""}${progressionPercent.toFixed(1)}%

Compare IMAGE 1 directly against IMAGE 2 visually alongside the locked pillars/halos/failos (inspect jawline contour/bloat vs. leanness, under-eye freshness, skin clarity, eyebrow/hair framing, facial harmony), then output clean JSON strictly in ${targetLanguage}:
- "summary": 2 sharp sentences explaining the real transformation delta and how the scores moved from Past (${past.score10.toFixed(1)}) to Present (${present.score10.toFixed(1)}).
- "whatImproved": 3–4 concrete items visibly better in Present vs. Past (or what held steady if nothing improved).
- "whatLacksOrRegressed": 3–4 blunt, honest areas where Present still lacks or regressed vs. Past.
- "exactFixesNextTier": 3–4 concrete, high-ROI actionable steps to elevate Present Self to the next PSL tier.`;

  const auditSchema: GenerateContentConfig["responseSchema"] = {
    type: Type.OBJECT,
    properties: {
      summary: { type: Type.STRING },
      whatImproved: { type: Type.ARRAY, items: { type: Type.STRING } },
      whatLacksOrRegressed: { type: Type.ARRAY, items: { type: Type.STRING } },
      exactFixesNextTier: { type: Type.ARRAY, items: { type: Type.STRING } },
    },
    required: [
      "summary",
      "whatImproved",
      "whatLacksOrRegressed",
      "exactFixesNextTier",
    ],
  };

  const baseAuditConfig: GenerateContentConfig = {
    responseMimeType: "application/json",
    responseSchema: auditSchema,
    temperature: 0.25,
    maxOutputTokens: 1400,
  };

  const highResPast = createPartFromBase64(
    pastImg.base64,
    pastImg.mimeType,
    PartMediaResolutionLevel.MEDIA_RESOLUTION_HIGH
  );
  const highResPresent = createPartFromBase64(
    presentImg.base64,
    presentImg.mimeType,
    PartMediaResolutionLevel.MEDIA_RESOLUTION_HIGH
  );
  const plainPast: Part = {
    inlineData: { mimeType: pastImg.mimeType, data: pastImg.base64 },
  };
  const plainPresent: Part = {
    inlineData: { mimeType: presentImg.mimeType, data: presentImg.base64 },
  };

  const client = new GoogleGenAI({ apiKey: geminiKey });

  const auditAttempts: Array<{ model: string; parts: Part[] }> = [
    { model: AUDIT_PRIMARY_MODEL, parts: [{ text: auditPrompt }, highResPast, highResPresent] },
    { model: AUDIT_PRIMARY_MODEL, parts: [{ text: auditPrompt }, plainPast, plainPresent] },
    { model: AUDIT_FALLBACK_MODEL, parts: [{ text: auditPrompt }, plainPast, plainPresent] },
  ];

  let auditParsed: {
    summary?: string;
    whatImproved?: unknown;
    whatLacksOrRegressed?: unknown;
    exactFixesNextTier?: unknown;
  } = {};
  let auditModelUsed = AUDIT_PRIMARY_MODEL;

  for (let i = 0; i < auditAttempts.length; i++) {
    const attempt = auditAttempts[i];
    try {
      const res = await client.models.generateContent({
        model: attempt.model,
        contents: [{ role: "user", parts: attempt.parts }],
        config: baseAuditConfig,
      });
      auditParsed = JSON.parse(extractJsonObject(res.text || "{}"));
      auditModelUsed = attempt.model;
      break;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const isRateLimit =
        /429|RESOURCE_EXHAUSTED|quota|rate limit|TPM|RPM|503|unavailable/i.test(
          msg
        );
      if (isRateLimit && attempt.model === AUDIT_PRIMARY_MODEL) {
        i = auditAttempts.length - 2;
      }
    }
  }

  let resolvedScanId = body?.scanDbId || null;

  if (admin && !resolvedScanId) {
    const { data: insertedScan } = await admin
      .from("scans")
      .insert({
        user_id: user.id,
        locale,
        scale_mode: mode,
        psl_score: Math.min(8, Math.max(1, present.psl)),
        tier_key: present.tierKey,
        percentile: presentScored.payload.percentile,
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
    summary:
      typeof auditParsed.summary === "string" ? auditParsed.summary.trim() : "",
    past,
    present,
    progressionPercent,
    comparisonAudit: {
      whatImproved: toStrArray(auditParsed.whatImproved),
      whatLacksOrRegressed: toStrArray(auditParsed.whatLacksOrRegressed),
      exactFixesNextTier: toStrArray(auditParsed.exactFixesNextTier),
    },
    modelUsed: `${presentScored.payload.engine}+${auditModelUsed}`,
    createdAt: new Date().toISOString(),
  };

  if (admin && resolvedScanId) {
    const insertPayload: Record<string, unknown> = {
      scan_id: resolvedScanId,
      user_id: user.id,
      locale,
      quiz_answers: { type: "past_vs_present_v2", mode },
      report_json: report,
      doubts: [],
      model_used: report.modelUsed,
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
    reportDailyLimit: activeComparisonLimit,
  });
}
