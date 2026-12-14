import {
  GoogleGenAI,
  type GenerateContentConfig,
  type Part,
} from "@google/genai";

import { PRO_DAILY_COMPARISON_LIMIT } from "@/lib/plans";

export const GUIDE_PRIMARY_MODEL = "gemma-4-26b-a4b-it";
export const GUIDE_FALLBACK_MODEL = "gemini-3.5-flash-lite";

export const MAX_DAILY_PRO_REPORTS = PRO_DAILY_COMPARISON_LIMIT;
export const MAX_DOUBTS_PER_REPORT = 3;

export const GUIDE_LANGUAGE_NAMES: Record<string, string> = {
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

export function extractJsonObject(raw: string): string {
  const cleaned = raw
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```$/i, "")
    .trim();

  if (cleaned.startsWith("{") && cleaned.endsWith("}")) {
    return cleaned;
  }

  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return cleaned.slice(firstBrace, lastBrace + 1);
  }
  return cleaned;
}

export async function generateGuideJsonWithFallback<T>(params: {
  geminiKey: string;
  parts: Part[];
  schema?: GenerateContentConfig["responseSchema"];
  temperature?: number;
}): Promise<{ data: T; modelUsed: string }> {
  const ai = new GoogleGenAI({ apiKey: params.geminiKey });
  const temp = params.temperature ?? 0.35;

  const textOnlyParts = params.parts.filter((p) => !("inlineData" in p && p.inlineData));
  const hasImage = params.parts.length !== textOnlyParts.length;

  const modelQueue: Array<{
    model: string;
    config: GenerateContentConfig;
    parts: Part[];
  }> = [
    // 1. Primary: Gemma 4 26B A4B IT with structured JSON schema
    {
      model: GUIDE_PRIMARY_MODEL,
      parts: params.parts,
      config: {
        ...(params.schema
          ? {
              responseMimeType: "application/json",
              responseSchema: params.schema,
            }
          : { responseMimeType: "application/json" }),
        temperature: temp,
      },
    },
    // 2. Primary retry without strict schema/MIME (preserving image parts if Gemma rejects JSON schema mode)
    {
      model: GUIDE_PRIMARY_MODEL,
      parts: params.parts,
      config: {
        temperature: temp,
      },
    },
    ...(hasImage
      ? [
          {
            model: GUIDE_PRIMARY_MODEL,
            parts: textOnlyParts,
            config: { temperature: temp },
          },
        ]
      : []),
    // 3. Fallback: Gemini 3.5 Flash Lite (keeps 3.1-flash-lite reserved exclusively for /api/analyze-face)
    {
      model: GUIDE_FALLBACK_MODEL,
      parts: params.parts,
      config: {
        ...(params.schema
          ? {
              responseMimeType: "application/json",
              responseSchema: params.schema,
            }
          : { responseMimeType: "application/json" }),
        temperature: temp,
      },
    },
  ];

  let lastError: unknown;

  for (let i = 0; i < modelQueue.length; i++) {
    const attempt = modelQueue[i];
    try {
      const result = await ai.models.generateContent({
        model: attempt.model,
        contents: [{ role: "user", parts: attempt.parts }],
        config: attempt.config,
      });

      const rawText = result.text || "";
      const jsonStr = extractJsonObject(rawText);
      const parsed = JSON.parse(jsonStr) as T;
      return {
        data: parsed,
        modelUsed: attempt.model,
      };
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isRateOrQuota =
        /429|RESOURCE_EXHAUSTED|quota|rate limit|TPM|RPM|overloaded|503|unavailable/i.test(
          msg
        );

      // If Gemma hit a rate/quota limit, jump directly to gemini-3.5-flash-lite fallback
      if (attempt.model === GUIDE_PRIMARY_MODEL && isRateOrQuota) {
        i = modelQueue.length - 2; // loop increments to last item (GUIDE_FALLBACK_MODEL)
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("Visual guide AI engine failed. Please retry.");
}
