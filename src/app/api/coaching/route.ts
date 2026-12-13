import {
  GoogleGenAI,
  ThinkingLevel,
  Type,
  type GenerateContentConfig,
  type Part,
} from "@google/genai";
import { NextResponse } from "next/server";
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
  PslScanResult,
  ZoneVisualFeedback,
} from "@/types/psl";

const MODEL_ID = "gemini-3.1-flash-lite";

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

function normalizeZone(raw: unknown): ZoneVisualFeedback {
  const obj = (raw && typeof raw === "object" ? raw : {}) as {
    halos?: unknown;
    fixes?: unknown;
  };
  const toList = (val: unknown) =>
    Array.isArray(val)
      ? val
          .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
          .map((item) => item.trim())
      : [];
  return {
    halos: toList(obj.halos),
    fixes: toList(obj.fixes),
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
    scan?: PslScanResult;
    scanDbId?: string;
    quiz?: DietQuizAnswers;
    locale?: string;
    photoDataUrl?: string;
  } | null;

  if (!body?.scan || !body?.quiz) {
    return NextResponse.json(
      { error: "Missing scan telemetry or health quiz answers." },
      { status: 400 }
    );
  }

  const targetLanguage = LANGUAGE_NAMES[body.locale || "en"] || "English";
  const imageData = extractBase64Image(body.photoDataUrl || body.scan.photoDataUrl);
  const tenScore = body.scan.tenScore ?? pslToTenScale(body.scan.pslScore);
  const topPercent = Math.max(0.1, 100 - body.scan.percentile).toFixed(1);

  const systemPrompt = `You are an elite facial aesthetics, grooming, skincare, and de-bloating analyst creating a concise, high-impact Visual Looksmaxxing & Health Guide (NOT conversational text—strictly crisp visual card bullets).

Analyze ALL THREE inputs carefully:
1. The scan telemetry below (including identified Halos, Failos, anatomical summary, and 4 pillar ratings).
2. The attached facial photograph (if provided) for eyes/brows, jaw/neck contour, skin texture, under-eye hollowness/darkness, and facial hair/haircut framing.
3. The user's 4-part Personal Health & De-Bloating Quiz answers (strictly obey dietary restrictions such as Vegetarian, Halal/No-Pork, or Dairy-free in What to Eat / Avoid!).

Keep every bullet crisp, specific, and scannable (6–14 words per item, zero fluff, zero conversational filler).
Respond ONLY in valid JSON written entirely in ${targetLanguage}.

Scan Telemetry & Anatomical Findings:
- Calibration Mode: ${body.scan.scaleMode}
- FPR Score: ${tenScore.toFixed(1)} / 10 (${tenScaleToPercentIndex(tenScore)}% Index · Top ${topPercent}%)
- PSL Equivalent: ${body.scan.pslScore.toFixed(2)} / 8.00 (${body.scan.tierKey})
- Pillar Ratings (0–10): Harmony ${body.scan.categories.harmony.toFixed(1)}, ${body.scan.scaleMode === "feminine" ? "Femininity" : "Masculinity"} ${body.scan.categories.dimorphism.toFixed(1)}, Angularity ${body.scan.categories.angularity.toFixed(1)}, Miscellaneous ${body.scan.categories.miscellaneous.toFixed(1)}
- Detected Halos: ${JSON.stringify(body.scan.halos ?? [])}
- Detected Failos: ${JSON.stringify(body.scan.failos ?? [])}
- Anatomical Summary: ${body.scan.anatomicalSummary || "N/A"}

Personal Health & De-Bloating Quiz Answers:
- Sleep & Hydration: ${body.quiz.sleepAndHydration || body.quiz.sleepHours || "Balanced"}
- Skin & Inflammation: ${body.quiz.skinAndInflammation || body.quiz.skinType || "Mixed"}
- Body Composition & Jawline: ${body.quiz.bodyCompositionAndJaw || body.quiz.bodyFatEstimate || "Average"}
- Diet & Restrictions: ${body.quiz.dietAndRestrictions || body.quiz.sodiumLevel || "Standard"}`;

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
    required: ["summary", "zones", "dietAndDebloating", "routine"],
  };

  const baseConfig: GenerateContentConfig = {
    responseMimeType: "application/json",
    responseSchema: schema,
    temperature: 0.35,
  };

  const ai = new GoogleGenAI({ apiKey: geminiKey });

  const parts: Part[] = [{ text: systemPrompt }];
  if (imageData) {
    parts.push({ inlineData: imageData });
  }

  const attempts: GenerateContentConfig[] = [
    { ...baseConfig, thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM } },
    { ...baseConfig, thinkingConfig: { thinkingBudget: 1024 } },
    baseConfig,
  ];

  let rawText = "";
  let lastErr: unknown;
  for (let i = 0; i < attempts.length; i++) {
    try {
      const result = await ai.models.generateContent({
        model: MODEL_ID,
        contents: [{ role: "user", parts }],
        config: attempts[i],
      });
      rawText = result.text || "";
      lastErr = undefined;
      break;
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isThinkingUnsupported =
        /400|INVALID_ARGUMENT|unknown name|not supported|thinking/i.test(msg);
      if (!isThinkingUnsupported || i === attempts.length - 1) {
        return NextResponse.json(
          { error: msg || "Visual guide engine failed. Please retry." },
          { status: 502 }
        );
      }
    }
  }

  if (lastErr) {
    return NextResponse.json(
      { error: "Visual guide engine unavailable. Please retry." },
      { status: 502 }
    );
  }

  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```$/i, "")
    .trim();

  let parsed: {
    summary?: string;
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

  try {
    parsed = JSON.parse(cleaned || "{}");
  } catch {
    return NextResponse.json(
      { error: "Guide engine returned malformed JSON. Please retry." },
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

  const toStrArray = (v: unknown) =>
    Array.isArray(v)
      ? v
          .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
          .map((item) => item.trim())
      : [];

  const report: CoachingReport = {
    scanId: resolvedScanId || undefined,
    summary: typeof parsed.summary === "string" ? parsed.summary.trim() : "",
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
