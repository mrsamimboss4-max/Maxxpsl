import { NextResponse } from "next/server";
import {
  buildCanonicalPayload,
  parseFaceImageDataUrl,
  scoreSingleFaceCanonical,
} from "@/lib/face-scorer";
import { TEMP_BYPASS_ALL_LIMITS } from "@/lib/plans";
import { calibratePslScores } from "@/lib/psl-engine";
import {
  attachQuotaCookie,
  consumeFromSnapshot,
  readServerQuotaSnapshot,
} from "@/lib/server-quota";
import type { FacialMetrics, ScaleMode } from "@/types/psl";

export const dynamic = "force-dynamic";

interface AnalyzeFaceRequestBody {
  imageDataUrl?: string;
  metrics?: FacialMetrics;
  mode?: ScaleMode;
  locale?: string;
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as AnalyzeFaceRequestBody | null;
  if (!body?.metrics) {
    return NextResponse.json(
      { error: "Missing facial metrics." },
      { status: 400 }
    );
  }

  const snapshot = await readServerQuotaSnapshot();
  const limitErrMessage = snapshot.isPro
    ? `Daily limit of ${snapshot.scanLimit} scans reached for Pro accounts. Resets at 00:00 UTC.`
    : snapshot.isTrialActive
      ? `Daily limit of ${snapshot.scanLimit} trial scans reached. Upgrade to FPR+ Pro for 100 scans/day or wait until 00:00 UTC.`
      : `Free daily limit of ${snapshot.scanLimit} scans reached. Unlock Pro for 100 scans/day or wait until 00:00 UTC.`;

  if (!TEMP_BYPASS_ALL_LIMITS && snapshot.scansUsed >= snapshot.scanLimit) {
    return NextResponse.json(
      {
        error: limitErrMessage,
        isTrialActive: snapshot.isTrialActive,
        trialExpiresAt: snapshot.trialExpiresAt,
        scansUsed: snapshot.scansUsed,
        sharesUsed: snapshot.sharesUsed,
        scanLimit: snapshot.scanLimit,
        shareLimit: snapshot.shareLimit,
      },
      { status: 429 }
    );
  }

  const consumed = !TEMP_BYPASS_ALL_LIMITS
    ? await consumeFromSnapshot(snapshot, "scan")
    : {
        allowed: true,
        scansUsed: snapshot.scansUsed,
        sharesUsed: snapshot.sharesUsed,
        cookiePayload: {
          date: snapshot.date,
          subjectKey: snapshot.subjectKey,
          tier: snapshot.tier,
          scans: snapshot.scansUsed,
          shares: snapshot.sharesUsed,
        },
      };

  if (!TEMP_BYPASS_ALL_LIMITS && !consumed.allowed) {
    return NextResponse.json(
      {
        error: limitErrMessage,
        isTrialActive: snapshot.isTrialActive,
        trialExpiresAt: snapshot.trialExpiresAt,
        scansUsed: consumed.scansUsed,
        sharesUsed: consumed.sharesUsed,
        scanLimit: snapshot.scanLimit,
        shareLimit: snapshot.shareLimit,
      },
      { status: 429 }
    );
  }

  const respondWithQuota = (
    payload: ReturnType<typeof buildCanonicalPayload>,
    isCached: boolean
  ) => {
    const res = NextResponse.json({
      ...payload,
      cached: isCached,
      scope: snapshot.userId ? `user:${snapshot.userId}` : "guest",
      scansUsed: consumed.scansUsed,
      sharesUsed: consumed.sharesUsed,
      scanLimit: snapshot.scanLimit,
      shareLimit: snapshot.shareLimit,
    });
    return attachQuotaCookie(res, consumed.cookiePayload);
  };

  const mode: ScaleMode = body.mode === "feminine" ? "feminine" : "masculine";
  const locale = body.locale || "en";
  const parsedImage = parseFaceImageDataUrl(body.imageDataUrl);

  if (!parsedImage) {
    const local = calibratePslScores(body.metrics, mode, locale);
    const payload = buildCanonicalPayload(
      local.categories,
      mode,
      "mediapipe-fallback"
    );
    return respondWithQuota(payload, false);
  }

  const { payload, cached } = await scoreSingleFaceCanonical({
    apiKey: process.env.GEMINI_API_KEY,
    parsedImage,
    metrics: body.metrics,
    mode,
    locale,
  });

  return respondWithQuota(payload, cached);
}
