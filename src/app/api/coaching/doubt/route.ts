import { randomUUID } from "node:crypto";
import { Type, type GenerateContentConfig } from "@google/genai";
import { NextResponse } from "next/server";
import {
  GUIDE_LANGUAGE_NAMES,
  MAX_DOUBTS_PER_REPORT,
  generateGuideJsonWithFallback,
} from "@/lib/guide-ai";
import { getProfileProState } from "@/lib/profile-pro";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import type { CoachingReport, ReportDoubtItem } from "@/types/psl";

export const dynamic = "force-dynamic";

interface DbReportRow {
  id: string;
  scan_id: string;
  quiz_answers?: unknown;
  report_json: CoachingReport;
  doubts?: unknown;
}

function normalizeDoubtsList(raw: unknown): ReportDoubtItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map<ReportDoubtItem | null>((item) => {
      if (!item || typeof item !== "object") return null;
      const obj = item as Partial<ReportDoubtItem>;
      if (typeof obj.question !== "string" || typeof obj.answer !== "string") {
        return null;
      }
      const next: ReportDoubtItem = {
        id: typeof obj.id === "string" && obj.id ? obj.id : randomUUID(),
        question: obj.question,
        answer: obj.answer,
        ...(typeof obj.modelUsed === "string" ? { modelUsed: obj.modelUsed } : {}),
        createdAt:
          typeof obj.createdAt === "string"
            ? obj.createdAt
            : new Date().toISOString(),
      };
      return next;
    })
    .filter((x): x is ReportDoubtItem => x !== null);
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
    reportId?: string;
    question?: string;
    locale?: string;
  } | null;

  const reportId = body?.reportId?.trim();
  const question = (body?.question || "").trim();

  if (!reportId) {
    return NextResponse.json(
      { error: "Missing reportId." },
      { status: 400 }
    );
  }

  if (question.length < 3 || question.length > 250) {
    return NextResponse.json(
      { error: "Question must be between 3 and 250 characters." },
      { status: 400 }
    );
  }

  const admin = getSupabaseAdminClient();
  const db = admin ?? supabase;

  let reportRow: DbReportRow | null = null;

  const { data: withDoubtsCol, error: doubtsColErr } = await db
    .from("coaching_reports")
    .select("id, scan_id, quiz_answers, report_json, doubts")
    .eq("id", reportId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!doubtsColErr && withDoubtsCol) {
    reportRow = withDoubtsCol as unknown as DbReportRow;
  } else if (doubtsColErr) {
    const { data: fallbackRow } = await db
      .from("coaching_reports")
      .select("id, scan_id, quiz_answers, report_json")
      .eq("id", reportId)
      .eq("user_id", user.id)
      .maybeSingle();
    reportRow = (fallbackRow as unknown as DbReportRow | null) ?? null;
  }

  if (!reportRow) {
    return NextResponse.json(
      { error: "Saved report not found for this account." },
      { status: 404 }
    );
  }

  const existingDoubts = normalizeDoubtsList(
    Array.isArray(reportRow.doubts) && reportRow.doubts.length > 0
      ? reportRow.doubts
      : reportRow.report_json?.doubts
  );

  if (existingDoubts.length >= MAX_DOUBTS_PER_REPORT) {
    return NextResponse.json(
      {
        error: `All ${MAX_DOUBTS_PER_REPORT} follow-up doubts for this report have been used.`,
        doubts: existingDoubts,
        doubtsRemaining: 0,
      },
      { status: 429 }
    );
  }

  const { data: linkedScan } = await db
    .from("scans")
    .select("scale_mode, psl_score, tier_key, percentile, metrics_json")
    .eq("id", reportRow.scan_id)
    .eq("user_id", user.id)
    .maybeSingle();

  const targetLanguage = GUIDE_LANGUAGE_NAMES[body?.locale || "en"] || "English";

  const prompt = `You are a concise facial aesthetics, grooming, gut health, skincare, and de-bloating specialist answering ONE focused follow-up doubt about the user's saved Free PSL Ratings report.

Strict Scope Guard:
- Answer ONLY questions connected to this user's facial features, PSL analysis, skincare, grooming/haircut, posture, sleep, hydration, gut health, or What-to-Eat/Avoid diet plan.
- If the user asks about anything off-topic (coding, math, politics, random trivia, recipes unrelated to facial/gut goals, or general chitchat), set "onTopic" to false and politely decline in ${targetLanguage}, explaining in 1 short sentence that you only clarify questions about their facial aesthetics, grooming, gut health, and de-bloating plan.
- If on-topic, set "onTopic" to true and give a crisp, practical answer (3–5 short sentences or concise lines max, zero fluff, zero conversational filler) tailored directly to their report and restrictions below.
- Return ONLY valid JSON in ${targetLanguage} with keys: { "onTopic": boolean, "answer": string }.

Saved Scan Context: ${JSON.stringify(linkedScan || {})}
Saved Survey Context: ${JSON.stringify(reportRow.quiz_answers || {})}
Saved Visual Report: ${JSON.stringify({
    summary: reportRow.report_json?.summary,
    whatWasHoldingYouBack: reportRow.report_json?.whatWasHoldingYouBack,
    zones: reportRow.report_json?.zones,
    dietAndDebloating: reportRow.report_json?.dietAndDebloating,
    routine: reportRow.report_json?.routine,
  })}
Previous Doubts on This Report: ${JSON.stringify(
    existingDoubts.map((d) => ({ q: d.question, a: d.answer }))
  )}

User's Question (max 250 chars): "${question}"`;

  const schema: GenerateContentConfig["responseSchema"] = {
    type: Type.OBJECT,
    properties: {
      onTopic: { type: Type.BOOLEAN },
      answer: { type: Type.STRING },
    },
    required: ["onTopic", "answer"],
  };

  let parsed: { onTopic?: boolean; answer?: string };
  let modelUsed = "";

  try {
    const generated = await generateGuideJsonWithFallback<typeof parsed>({
      geminiKey,
      parts: [{ text: prompt }],
      schema,
      temperature: 0.25,
    });
    parsed = generated.data;
    modelUsed = generated.modelUsed;
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.message
        : "Unable to answer right now. Please retry.";
    return NextResponse.json({ error: msg }, { status: 502 });
  }

  const answerText =
    typeof parsed.answer === "string" && parsed.answer.trim().length > 0
      ? parsed.answer.trim()
      : "I can clarify questions strictly about your facial report, skincare, grooming, gut triggers, or de-bloating plan.";

  const newDoubt: ReportDoubtItem = {
    id: randomUUID(),
    question,
    answer: answerText,
    modelUsed,
    createdAt: new Date().toISOString(),
  };

  const nextDoubts = [...existingDoubts, newDoubt];
  const nextReportJson: CoachingReport = {
    ...reportRow.report_json,
    id: reportRow.id,
    doubts: nextDoubts,
  };

  const { error: updateErr } = await db
    .from("coaching_reports")
    .update({
      doubts: nextDoubts,
      report_json: nextReportJson,
    })
    .eq("id", reportRow.id)
    .eq("user_id", user.id);

  if (updateErr) {
    // Fallback if doubts column has not been migrated in live DB yet
    const { error: fallbackUpdateErr } = await db
      .from("coaching_reports")
      .update({
        report_json: nextReportJson,
      })
      .eq("id", reportRow.id)
      .eq("user_id", user.id);

    if (fallbackUpdateErr) {
      return NextResponse.json(
        { error: `Failed to save follow-up answer: ${fallbackUpdateErr.message}` },
        { status: 500 }
      );
    }
  }

  return NextResponse.json({
    doubt: newDoubt,
    doubts: nextDoubts,
    doubtsRemaining: Math.max(0, MAX_DOUBTS_PER_REPORT - nextDoubts.length),
  });
}
