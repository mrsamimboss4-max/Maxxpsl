import { NextResponse } from "next/server";
import { TEMP_BYPASS_ALL_LIMITS } from "@/lib/plans";
import {
  attachQuotaCookie,
  consumeFromSnapshot,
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
      isPro: snapshot.isPro,
      proPlan: snapshot.proPlan,
      proExpiresAt: snapshot.proExpiresAt,
      scansUsed: snapshot.scansUsed,
      sharesUsed: snapshot.sharesUsed,
      scanLimit: snapshot.scanLimit,
      shareLimit: snapshot.shareLimit,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as {
    action?: "scan" | "share";
  };
  const action = body.action === "share" ? "share" : "scan";

  const snapshot = await readServerQuotaSnapshot();
  const scope = snapshot.userId ? `user:${snapshot.userId}` : "guest";
  if (TEMP_BYPASS_ALL_LIMITS) {
    return NextResponse.json({
      allowed: true,
      scope,
      isPro: snapshot.isPro,
      scansUsed: snapshot.scansUsed,
      sharesUsed: snapshot.sharesUsed,
      scanLimit: snapshot.scanLimit,
      shareLimit: snapshot.shareLimit,
    });
  }

  const result = await consumeFromSnapshot(snapshot, action);

  if (!result.allowed) {
    return NextResponse.json(
      {
        allowed: false,
        scope,
        isPro: snapshot.isPro,
        scansUsed: result.scansUsed,
        sharesUsed: result.sharesUsed,
        scanLimit: snapshot.scanLimit,
        shareLimit: snapshot.shareLimit,
      },
      { status: 429 }
    );
  }

  const response = NextResponse.json({
    allowed: true,
    scope,
    isPro: snapshot.isPro,
    scansUsed: result.scansUsed,
    sharesUsed: result.sharesUsed,
    scanLimit: snapshot.scanLimit,
    shareLimit: snapshot.shareLimit,
  });

  return attachQuotaCookie(response, result.cookiePayload);
}
