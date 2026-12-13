import { GoogleGenAI } from "@google/genai";
import { NextResponse } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  pslToTenScale,
  tenScaleToPercentIndex,
  tenScaleToPsl,
} from "@/lib/psl-engine";
import type {
  CoachingReport,
  DietQuizAnswers,
  PslScanResult,
} from "@/types/psl";

const MODEL_ID = "gemini-4-hydrogen";

const LANGUAGE_NAMES: Record<string, string> = {
  en: "English",
  zh: "Simplified Chinese",
  hi: "Hindi",
  es: "Spanish",
  fr: "French",
  ar: "Arabic",
  bn: "Bengali",
  pt: "Portuguese",
  ru: "Russian",
  id: "Indonesian",
};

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

  const { data: profile } = await supabase
    .from("profiles")
    .select("is_pro")
    .eq("id", user.id)
    .maybeSingle();

  if (!profile?.is_pro) {
    return NextResponse.json(
      { error: "Pro coaching unlock required via Razorpay." },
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
      { error: "Missing scan measurements or quiz answers." },
      { status: 400 }
    );
  }

  const targetLanguage = LANGUAGE_NAMES[body.locale || "en"] || "English";
  const imageData = extractBase64Image(body.photoDataUrl);

  const systemPrompt = `You are an elite facial aesthetics, grooming, skincare, and de-bloating looksmaxxing coach.
Analyze BOTH:
1. The exact 478-point geometric and pixel telemetry from AI #1 below.
2. The attached facial photograph (if provided) for bone structure framing, hair texture/density, facial hair, skin quality, under-eye hollowness, and water-retention bloat.
3. The user's Diet & De-Bloating Quiz answers.

Respond ONLY in valid JSON (no markdown fences) written entirely in ${targetLanguage} matching this exact schema:
{
  "summary": "2-3 sentence realistic assessment linking their PSL score and highest-ROI soft-maxxing levers",
  "facialStructureAndHarmony": ["3-4 specific geometric & visual observations and posture/mewing/framing tips"],
  "haircutAndGrooming": ["3-4 concrete hairstyle, eyebrow, and facial hair recommendations matching their face shape"],
  "skincareProtocol": ["3-4 AM/PM evidence-based skincare steps targeting their skin evenness and under-eye contrast"],
  "dietAndDebloating": {
    "eat": ["5 specific potassium-rich, anti-inflammatory whole foods"],
    "avoid": ["5 specific high-sodium, refined sugar, or bloating triggers"],
    "dailyHabits": ["4 actionable hydration, sleep, and lymphatic de-bloating habits"]
  },
  "thirtyDayChecklist": ["5 concrete weekly/daily milestones for the next 30 days"]
}

AI #1 Telemetry & Deep Observations:
- Scale Mode: ${body.scan.scaleMode}
- Primary Display Rating: ${(body.scan.tenScore ?? pslToTenScale(body.scan.pslScore)).toFixed(1)} / 10 (${tenScaleToPercentIndex(body.scan.tenScore ?? pslToTenScale(body.scan.pslScore))}% Index)
- PSL Equivalent: ${body.scan.pslScore.toFixed(2)} / 8.00 (${body.scan.tierKey}, ${body.scan.percentile.toFixed(1)}th percentile)
- Categories (0–10 / %): Harmony ${body.scan.categories.harmony.toFixed(1)} (${tenScaleToPercentIndex(body.scan.categories.harmony)}%), ${body.scan.scaleMode === "feminine" ? "Femininity" : "Masculinity"} ${body.scan.categories.dimorphism.toFixed(1)} (${tenScaleToPercentIndex(body.scan.categories.dimorphism)}%), Angularity ${body.scan.categories.angularity.toFixed(1)} (${tenScaleToPercentIndex(body.scan.categories.angularity)}%), Miscellaneous ${body.scan.categories.miscellaneous.toFixed(1)} (${tenScaleToPercentIndex(body.scan.categories.miscellaneous)}%)
- Identified Halos: ${JSON.stringify(body.scan.halos ?? [])}
- Identified Failos: ${JSON.stringify(body.scan.failos ?? [])}
- Anatomical Summary: ${body.scan.anatomicalSummary || "N/A"}
- Geometric Metrics: ${JSON.stringify(body.scan.metrics)}
- Diet & De-Bloating Quiz Answers: ${JSON.stringify(body.quiz)}

Address the user's specific Halos, Failos, and category bottlenecks directly in every section, tailoring the Diet & De-Bloating "What to Eat" vs. "What to Avoid" plan strictly to their quiz answers.`;

  const ai = new GoogleGenAI({ apiKey: geminiKey });

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [
    { text: systemPrompt },
  ];
  if (imageData) {
    parts.push({ inlineData: imageData });
  }

  const result = await ai.models.generateContent({
    model: MODEL_ID,
    contents: [{ role: "user", parts }],
    config: {
      responseMimeType: "application/json",
      temperature: 0.45,
    },
  });

  const rawText = (result.text || "{}")
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```$/i, "")
    .trim();
  let parsed: Omit<CoachingReport, "modelUsed" | "createdAt">;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return NextResponse.json(
      { error: "AI #2 returned malformed JSON. Please retry." },
      { status: 502 }
    );
  }

  let resolvedScanId = body.scanDbId || null;
  const admin = getSupabaseAdminClient();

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

  const report: CoachingReport = {
    scanId: resolvedScanId || undefined,
    summary: parsed.summary || "",
    facialStructureAndHarmony: parsed.facialStructureAndHarmony || [],
    haircutAndGrooming: parsed.haircutAndGrooming || [],
    skincareProtocol: parsed.skincareProtocol || [],
    dietAndDebloating: {
      eat: parsed.dietAndDebloating?.eat || [],
      avoid: parsed.dietAndDebloating?.avoid || [],
      dailyHabits: parsed.dietAndDebloating?.dailyHabits || [],
    },
    thirtyDayChecklist: parsed.thirtyDayChecklist || [],
    modelUsed: MODEL_ID,
    createdAt: new Date().toISOString(),
  };

  if (admin && resolvedScanId) {
    const { data: savedRow } = await admin
      .from("coaching_reports")
      .insert({
        scan_id: resolvedScanId,
        user_id: user.id,
        locale: body.locale || "en",
        quiz_answers: body.quiz,
        report_json: report,
        model_used: MODEL_ID,
      })
      .select("id")
      .single();
    if (savedRow?.id) {
      report.id = savedRow.id;
    }
  }

  return NextResponse.json({ report, scanDbId: resolvedScanId });
}
