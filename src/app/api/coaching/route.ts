import { Type, type GenerateContentConfig, type Part } from "@google/genai";
import { NextResponse } from "next/server";
import {
  GUIDE_LANGUAGE_NAMES,
  MAX_DAILY_PRO_REPORTS,
  generateGuideJsonWithFallback,
} from "@/lib/guide-ai";
import { getProfileProState } from "@/lib/profile-pro";
import {
  pslToTenScale,
  tenScaleToPercentIndex,
  tenScaleToPsl,
} from "@/lib/psl-engine";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import type {
  CoachingReport,
  DietQuizAnswers,
  HabitVsFaceAuditItem,
  PslScanResult,
  ReportTableData,
  ZoneVisualFeedback,
} from "@/types/psl";

export const dynamic = "force-dynamic";

function extractBase64Image(dataUrl?: string): {
  mimeType: string;
  data: string;
} | null {
  if (!dataUrl || !dataUrl.startsWith("data:image/")) return null;
  const [header, base64] = dataUrl.split(",");
  if (!header || !base64) return null;
  const mimeMatch = header.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64$/);
  if (!mimeMatch) return null;
  return {
    mimeType: mimeMatch[1],
    data: base64,
  };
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

function normalizeZone(raw: unknown): ZoneVisualFeedback {
  const obj = (raw && typeof raw === "object" ? raw : {}) as {
    halos?: unknown;
    fixes?: unknown;
  };
  return {
    halos: toStrArray(obj.halos),
    fixes: toStrArray(obj.fixes),
  };
}

function normalizeAuditItems(raw: unknown): HabitVsFaceAuditItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => {
      if (!item || typeof item !== "object") return null;
      const obj = item as {
        habitTrigger?: unknown;
        facialImpact?: unknown;
        fixAction?: unknown;
      };
      const habitTrigger =
        typeof obj.habitTrigger === "string" ? obj.habitTrigger.trim() : "";
      const facialImpact =
        typeof obj.facialImpact === "string" ? obj.facialImpact.trim() : "";
      const fixAction =
        typeof obj.fixAction === "string" ? obj.fixAction.trim() : "";
      if (!habitTrigger && !facialImpact && !fixAction) return null;
      return { habitTrigger, facialImpact, fixAction };
    })
    .filter((x): x is HabitVsFaceAuditItem => x !== null)
    .slice(0, 4);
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
    scan?: PslScanResult;
    scanDbId?: string;
    quiz?: DietQuizAnswers;
    locale?: string;
    photoDataUrl?: string;
  } | null;

  if (!body?.scan || !body?.quiz) {
    return NextResponse.json(
      { error: "Missing scan telemetry or health survey answers." },
      { status: 400 }
    );
  }

  const gutAndDiet =
    (body.quiz.gutAndDiet || body.quiz.gutAndBloating || "").trim();
  const sleepBreathingStress =
    (body.quiz.sleepBreathingStress || body.quiz.sleepAndHydration || "").trim();
  const hydrationAndSubstances =
    (body.quiz.hydrationAndSubstances || body.quiz.groomingRoutine || "").trim();
  const dailyRoutineAndTraining =
    (
      body.quiz.dailyRoutineAndTraining ||
      body.quiz.bodyCompositionAndTraining ||
      ""
    ).trim();
  const selfDescription = (body.quiz.selfDescription || "").trim().slice(0, 300);

  if (
    !gutAndDiet ||
    !sleepBreathingStress ||
    !hydrationAndSubstances ||
    !dailyRoutineAndTraining ||
    selfDescription.length < 3
  ) {
    return NextResponse.json(
      { error: "Please complete all 5 survey sections before generating your report." },
      { status: 400 }
    );
  }

  const admin = getSupabaseAdminClient();
  const dbReader = admin ?? supabase;

  // Enforce strict 3 personal reports/day limit per paid user (UTC day)
  const utcDayStart = `${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`;
  const { count: todayReportCount, error: countErr } = await dbReader
    .from("coaching_reports")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id)
    .gte("created_at", utcDayStart);

  if (countErr) {
    console.error("[coaching] Daily report count lookup error:", countErr.message);
  }

  const reportsUsedToday = typeof todayReportCount === "number" ? todayReportCount : 0;
  if (reportsUsedToday >= MAX_DAILY_PRO_REPORTS) {
    return NextResponse.json(
      {
        error: `Daily limit of ${MAX_DAILY_PRO_REPORTS} personalized reports reached for today. Your quota resets tomorrow.`,
        reportsUsedToday,
        reportDailyLimit: MAX_DAILY_PRO_REPORTS,
      },
      { status: 429 }
    );
  }

  const targetLanguage = GUIDE_LANGUAGE_NAMES[body.locale || "en"] || "English";
  const imageData = extractBase64Image(body.photoDataUrl || body.scan.photoDataUrl);
  const tenScore = body.scan.tenScore ?? pslToTenScale(body.scan.pslScore);
  const topPercent = Math.max(0.1, 100 - body.scan.percentile).toFixed(1);

  const sanitizedQuiz: DietQuizAnswers = {
    gutAndDiet,
    sleepBreathingStress,
    hydrationAndSubstances,
    dailyRoutineAndTraining,
    selfDescription,
  };

  const systemPrompt = `You are an encouraging, sharp facial aesthetics, gut health, sleep/posture, and grooming analyst creating a crisp, structured Visual Table Report (zero chat filler—scannable bullets only).

Tone & Core Mission:
- Write in a **positive, constructive, motivating tone**—never harsh or fatalistic. Celebrate genuine bone/feature strengths first, then frame improvements as unlocked potential!
- The user ONLY answered questions about **hidden daily habits, gut/diet triggers, breathing, sleep, hydration, and routines** because you ALREADY see their face from the scan telemetry and attached portrait.
- **CONNECT THE DOTS explicitly** between visible facial scan findings (any puffiness, under-eye circles, acne/breakouts, uneven skin texture, facial softness, ` +
    "`halos[]`, `failos[]`, `anatomicalSummary`" +
    `) and the hidden daily habits below—explaining the exact biological/lifestyle root cause and how shifting that habit sharpens their look!

Critical Directives:
- In "reportTable", organize your core findings into a sharp 3-column Table Report:
  1. "whatsGreat": 4 to 6 strong facial halos visible on the scan + positive hidden habits already working in their favor.
  2. "whatsGood": 4 to 6 visible areas with strong upgrade upside—explicitly connecting each hidden-habit root cause (e.g., salty late dinners, mouth breathing, dirty pillowcase, sugar spikes, forward neck posture) to its actionable fix!
  3. "whatToAvoid": 4 to 6 specific hidden gut/diet triggers, substance habits (excess caffeine/alcohol/vaping/sugar), and lifestyle bottlenecks holding back their facial aesthetics.
- In "whatWasHoldingYouBack", output 3 to 4 concrete root-cause cards linking one specific hidden survey habit directly to its visible facial impact, plus one motivating fix.
- Strictly obey any dietary preference or restriction (e.g., Vegetarian, Halal/No-Pork, Dairy-Free) across every food bullet.
- Keep every bullet crisp and scannable (8–18 words per item).
- Return ONLY valid raw JSON written entirely in ${targetLanguage}. Required keys:
  - summary (string, 1–2 encouraging executive sentences connecting their top hidden habit levers to their visible potential)
  - reportTable: { whatsGreat: string[], whatsGood: string[], whatToAvoid: string[] }
  - whatWasHoldingYouBack (array of { habitTrigger, facialImpact, fixAction })
  - zones: { eyesAndBrows: { halos, fixes }, jawAndNeck: { halos, fixes }, skinAndUnderEyes: { halos, fixes }, hairAndGrooming: { halos, fixes } }
  - dietAndDebloating: { eat: string[], avoid: string[], dailyHabits: string[] }
  - routine: { morning: string[], night: string[] }

Scan Telemetry & Visible Face Findings:
- Calibration Mode: ${body.scan.scaleMode}
- FPR Score: ${tenScore.toFixed(1)} / 10 (${tenScaleToPercentIndex(tenScore)}% Index · Top ${topPercent}%)
- PSL Equivalent: ${body.scan.pslScore.toFixed(2)} / 8.00 (${body.scan.tierKey})
- Pillar Ratings (0–10): Harmony ${body.scan.categories.harmony.toFixed(1)}, ${body.scan.scaleMode === "feminine" ? "Femininity" : "Masculinity"} ${body.scan.categories.dimorphism.toFixed(1)}, Angularity ${body.scan.categories.angularity.toFixed(1)}, Miscellaneous ${body.scan.categories.miscellaneous.toFixed(1)}
- Visual Face Telemetry Signals: Skin Evenness ${body.scan.metrics.skinEvenness}/100, Under-Eye Freshness ${body.scan.metrics.underEyeContrast}/100, Jawline Definition ${body.scan.metrics.jawlineShadowDef}/100
- Detected Halos: ${JSON.stringify(body.scan.halos ?? [])}
- Detected Failos: ${JSON.stringify(body.scan.failos ?? [])}
- Anatomical Summary: ${body.scan.anatomicalSummary || "N/A"}

5-Section Hidden Habits & Lifestyle Triggers Survey:
1. Gut, Diet & Bloat Triggers: ${gutAndDiet}
2. Sleep, Breathing & Stress: ${sleepBreathingStress}
3. Hydration & Substances: ${hydrationAndSubstances}
4. Hidden Daily Routine & Training: ${dailyRoutineAndTraining}
5. Hidden Habits Self-Note from User: "${selfDescription}"`;

  const zoneSchema = {
    type: Type.OBJECT,
    properties: {
      halos: { type: Type.ARRAY, items: { type: Type.STRING } },
      fixes: { type: Type.ARRAY, items: { type: Type.STRING } },
    },
    required: ["halos", "fixes"],
  };

  const schema: GenerateContentConfig["responseSchema"] = {
    type: Type.OBJECT,
    properties: {
      summary: { type: Type.STRING },
      reportTable: {
        type: Type.OBJECT,
        properties: {
          whatsGreat: { type: Type.ARRAY, items: { type: Type.STRING } },
          whatsGood: { type: Type.ARRAY, items: { type: Type.STRING } },
          whatToAvoid: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: ["whatsGreat", "whatsGood", "whatToAvoid"],
      },
      whatWasHoldingYouBack: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            habitTrigger: { type: Type.STRING },
            facialImpact: { type: Type.STRING },
            fixAction: { type: Type.STRING },
          },
          required: ["habitTrigger", "facialImpact", "fixAction"],
        },
      },
      zones: {
        type: Type.OBJECT,
        properties: {
          eyesAndBrows: zoneSchema,
          jawAndNeck: zoneSchema,
          skinAndUnderEyes: zoneSchema,
          hairAndGrooming: zoneSchema,
        },
        required: [
          "eyesAndBrows",
          "jawAndNeck",
          "skinAndUnderEyes",
          "hairAndGrooming",
        ],
      },
      dietAndDebloating: {
        type: Type.OBJECT,
        properties: {
          eat: { type: Type.ARRAY, items: { type: Type.STRING } },
          avoid: { type: Type.ARRAY, items: { type: Type.STRING } },
          dailyHabits: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: ["eat", "avoid", "dailyHabits"],
      },
      routine: {
        type: Type.OBJECT,
        properties: {
          morning: { type: Type.ARRAY, items: { type: Type.STRING } },
          night: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: ["morning", "night"],
      },
    },
    required: [
      "summary",
      "reportTable",
      "whatWasHoldingYouBack",
      "zones",
      "dietAndDebloating",
      "routine",
    ],
  };

  const parts: Part[] = [{ text: systemPrompt }];
  if (imageData) {
    parts.push({ inlineData: imageData });
  }

  let parsed: {
    summary?: string;
    reportTable?: {
      whatsGreat?: unknown;
      whatsGood?: unknown;
      whatToAvoid?: unknown;
    };
    whatWasHoldingYouBack?: unknown;
    zones?: {
      eyesAndBrows?: unknown;
      jawAndNeck?: unknown;
      skinAndUnderEyes?: unknown;
      hairAndGrooming?: unknown;
    };
    dietAndDebloating?: {
      eat?: unknown;
      avoid?: unknown;
      dailyHabits?: unknown;
    };
    routine?: {
      morning?: unknown;
      night?: unknown;
    };
  };
  let modelUsed = "";

  try {
    const generated = await generateGuideJsonWithFallback<typeof parsed>({
      geminiKey,
      parts,
      schema,
      temperature: 0.35,
    });
    parsed = generated.data;
    modelUsed = generated.modelUsed;
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Visual guide engine failed. Please retry.";
    return NextResponse.json({ error: msg }, { status: 502 });
  }

  let resolvedScanId = body.scanDbId || null;

  if (admin && !resolvedScanId) {
    const toDbPsl = (score10: number) =>
      Math.min(8, Math.max(1, tenScaleToPsl(score10)));

    if (body.scan.localId) {
      const { data: existingScan } = await admin
        .from("scans")
        .select("id")
        .eq("user_id", user.id)
        .eq("guest_token", body.scan.localId)
        .maybeSingle();
      if (existingScan?.id) {
        resolvedScanId = existingScan.id;
      }
    }

    if (!resolvedScanId) {
      const { data: insertedScan } = await admin
        .from("scans")
        .insert({
          user_id: user.id,
          guest_token: body.scan.localId ?? null,
          locale: body.scan.locale || body.locale || "en",
          scale_mode: body.scan.scaleMode || "masculine",
          psl_score: Math.min(8, Math.max(1, body.scan.pslScore)),
          tier_key: body.scan.tierKey,
          percentile: body.scan.percentile,
          harmony_score: toDbPsl(body.scan.categories.harmony),
          dimorphism_score: toDbPsl(body.scan.categories.dimorphism),
          angularity_score: toDbPsl(body.scan.categories.angularity),
          misc_score: toDbPsl(body.scan.categories.miscellaneous),
          metrics_json: {
            ...body.scan.metrics,
            ...(body.scan.halos ? { halos: body.scan.halos } : {}),
            ...(body.scan.failos ? { failos: body.scan.failos } : {}),
            ...(body.scan.anatomicalSummary
              ? { anatomicalSummary: body.scan.anatomicalSummary }
              : {}),
          },
          is_unlocked: true,
        })
        .select("id")
        .single();

      if (insertedScan?.id) {
        resolvedScanId = insertedScan.id;
      }
    }
  }

  const normalizedTable: ReportTableData = {
    whatsGreat: toStrArray(parsed.reportTable?.whatsGreat),
    whatsGood: toStrArray(parsed.reportTable?.whatsGood),
    whatToAvoid: toStrArray(parsed.reportTable?.whatToAvoid),
  };

  const report: CoachingReport = {
    scanId: resolvedScanId || undefined,
    summary: typeof parsed.summary === "string" ? parsed.summary.trim() : "",
    reportTable: normalizedTable,
    whatWasHoldingYouBack: normalizeAuditItems(parsed.whatWasHoldingYouBack),
    zones: {
      eyesAndBrows: normalizeZone(parsed.zones?.eyesAndBrows),
      jawAndNeck: normalizeZone(parsed.zones?.jawAndNeck),
      skinAndUnderEyes: normalizeZone(parsed.zones?.skinAndUnderEyes),
      hairAndGrooming: normalizeZone(parsed.zones?.hairAndGrooming),
    },
    dietAndDebloating: {
      eat: toStrArray(parsed.dietAndDebloating?.eat),
      avoid: toStrArray(parsed.dietAndDebloating?.avoid),
      dailyHabits: toStrArray(parsed.dietAndDebloating?.dailyHabits),
    },
    routine: {
      morning: toStrArray(parsed.routine?.morning),
      night: toStrArray(parsed.routine?.night),
    },
    doubts: [],
    modelUsed,
    createdAt: new Date().toISOString(),
  };

  if (admin && resolvedScanId) {
    const insertPayload: Record<string, unknown> = {
      scan_id: resolvedScanId,
      user_id: user.id,
      locale: body.locale || "en",
      quiz_answers: sanitizedQuiz,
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
      // Fallback if doubts column has not been migrated in live DB yet
      delete insertPayload.doubts;
      const { data: legacySavedRow, error: legacySaveErr } = await admin
        .from("coaching_reports")
        .insert(insertPayload)
        .select("id")
        .single();
      if (!legacySaveErr && legacySavedRow?.id) {
        report.id = legacySavedRow.id;
      } else if (legacySaveErr) {
        console.error("[coaching] Failed saving report row:", legacySaveErr.message);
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
