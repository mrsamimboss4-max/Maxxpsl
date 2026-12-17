import { NextResponse } from "next/server";
import { TEMP_BYPASS_ALL_LIMITS } from "@/lib/plans";
import {
  attachQuotaCookie,
  consumeFromSnapshot,
  consumeTrialGuide,
  readServerQuotaSnapshot,
} from "@/lib/server-quota";

export const dynamic = "force-dynamic";

export async function GET() {
  const snapshot = await readServerQuotaSnapshot();
  const scope = snapshot.userId ? `user:${snapshot.userId}` : "guest";

  return NextResponse.json(
    {
      date: snapshot.date,
      resetAtUtc: "00:00 UTC",
      scope,
      isAuthenticated: Boolean(snapshot.userId),
      isPro: snapshot.isPro,
      isLifetimePro: snapshot.isLifetimePro,
      proPlan: snapshot.proPlan,
      proExpiresAt: snapshot.proExpiresAt,
      isTrialActive: snapshot.isTrialActive,
      trialExpiresAt: snapshot.trialExpiresAt,
      scansUsed: snapshot.scansUsed,
      sharesUsed: snapshot.sharesUsed,
      guidesUsed: snapshot.guidesUsed,
      scanLimit: snapshot.scanLimit,
      shareLimit: snapshot.shareLimit,
      comparisonLimit: snapshot.comparisonLimit,
      guideLimit: snapshot.guideLimit,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as {
    action?: "scan" | "share" | "guide";
  };

  const snapshot = await readServerQuotaSnapshot();
  const scope = snapshot.userId ? `user:${snapshot.userId}` : "guest";

  if (body.action === "guide") {
    if (TEMP_BYPASS_ALL_LIMITS) {
      return NextResponse.json({
        allowed: true,
        scope,
        isPro: snapshot.isPro,
        isLifetimePro: snapshot.isLifetimePro,
        isTrialActive: snapshot.isTrialActive,
        trialExpiresAt: snapshot.trialExpiresAt,
        guidesUsed: snapshot.guidesUsed,
        guideLimit: snapshot.guideLimit,
      });
    }
    const guideRes = await consumeTrialGuide(snapshot);
    return NextResponse.json(
      {
        allowed: guideRes.allowed,
        scope,
        isPro: snapshot.isPro,
        isLifetimePro: snapshot.isLifetimePro,
        isTrialActive: snapshot.isTrialActive,
        trialExpiresAt: snapshot.trialExpiresAt,
        guidesUsed: guideRes.guidesUsed,
        guideLimit: guideRes.guideLimit,
      },
      { status: guideRes.allowed ? 200 : 429 }
    );
  }

  const action = body.action === "share" ? "share" : "scan";
  if (TEMP_BYPASS_ALL_LIMITS) {
    return NextResponse.json({
      allowed: true,
      scope,
      isPro: snapshot.isPro,
      isLifetimePro: snapshot.isLifetimePro,
      isTrialActive: snapshot.isTrialActive,
      trialExpiresAt: snapshot.trialExpiresAt,
      scansUsed: snapshot.scansUsed,
      sharesUsed: snapshot.sharesUsed,
      guidesUsed: snapshot.guidesUsed,
      scanLimit: snapshot.scanLimit,
      shareLimit: snapshot.shareLimit,
      comparisonLimit: snapshot.comparisonLimit,
      guideLimit: snapshot.guideLimit,
    });
  }

  const result = await consumeFromSnapshot(snapshot, action);

  if (!result.allowed) {
    return NextResponse.json(
      {
        allowed: false,
        scope,
        isPro: snapshot.isPro,
        isLifetimePro: snapshot.isLifetimePro,
        isTrialActive: snapshot.isTrialActive,
        trialExpiresAt: snapshot.trialExpiresAt,
        scansUsed: result.scansUsed,
        sharesUsed: result.sharesUsed,
        guidesUsed: snapshot.guidesUsed,
        scanLimit: snapshot.scanLimit,
        shareLimit: snapshot.shareLimit,
        comparisonLimit: snapshot.comparisonLimit,
        guideLimit: snapshot.guideLimit,
      },
      { status: 429 }
    );
  }

  const response = NextResponse.json({
    allowed: true,
    scope,
    isPro: snapshot.isPro,
    isLifetimePro: snapshot.isLifetimePro,
    isTrialActive: snapshot.isTrialActive,
    trialExpiresAt: snapshot.trialExpiresAt,
    scansUsed: result.scansUsed,
    sharesUsed: result.sharesUsed,
    guidesUsed: snapshot.guidesUsed,
    scanLimit: snapshot.scanLimit,
    shareLimit: snapshot.shareLimit,
    comparisonLimit: snapshot.comparisonLimit,
    guideLimit: snapshot.guideLimit,
  });

  return attachQuotaCookie(response, result.cookiePayload);
}
