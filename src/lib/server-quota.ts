import { createHmac } from "node:crypto";
import { cookies, headers } from "next/headers";
import type { NextResponse } from "next/server";
import {
  PRO_DAILY_SCAN_LIMIT,
  PRO_DAILY_SHARE_LIMIT,
} from "@/lib/plans";
import { getProfileProState } from "@/lib/profile-pro";
import {
  FREE_DAILY_SCAN_LIMIT,
  FREE_DAILY_SHARE_LIMIT,
} from "@/lib/psl-engine";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { getUtcTodayKey } from "@/lib/usage-limits";

export const QUOTA_COOKIE_NAME = "freepsl_quota";

const QUOTA_SECRET =
  process.env.RAZORPAY_WEBHOOK_SECRET ||
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  "freepsl-local-quota-salt";

interface QuotaCookiePayload {
  date: string;
  tier: "free" | "pro";
  scans: number;
  shares: number;
}

const subjectDailyCounters = new Map<
  string,
  { date: string; scans: number; shares: number }
>();

function signQuota(data: string): string {
  return createHmac("sha256", QUOTA_SECRET)
    .update(data)
    .digest("hex")
    .slice(0, 24);
}

export function encodeQuotaCookie(payload: QuotaCookiePayload): string {
  const raw = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  return `${raw}.${signQuota(raw)}`;
}

export function decodeQuotaCookie(
  cookieVal: string | undefined,
  expectedTier: "free" | "pro",
  today: string
): { scans: number; shares: number } {
  if (!cookieVal) return { scans: 0, shares: 0 };
  const [raw, sig] = cookieVal.split(".");
  if (!raw || !sig || signQuota(raw) !== sig) {
    return { scans: 0, shares: 0 };
  }
  try {
    const parsed = JSON.parse(
      Buffer.from(raw, "base64url").toString("utf8")
    ) as Partial<QuotaCookiePayload>;
    if (parsed.date !== today) return { scans: 0, shares: 0 };
    if (parsed.tier && parsed.tier !== expectedTier) {
      return { scans: 0, shares: 0 };
    }
    return {
      scans: Number(parsed.scans) || 0,
      shares: Number(parsed.shares) || 0,
    };
  } catch {
    return { scans: 0, shares: 0 };
  }
}

export async function getRequestClientIp(): Promise<string> {
  const h = await headers();
  const forwarded = h.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return h.get("cf-connecting-ip") || h.get("x-real-ip") || "unknown";
}

export function attachQuotaCookie(
  response: NextResponse,
  payload: QuotaCookiePayload
): NextResponse {
  response.cookies.set(QUOTA_COOKIE_NAME, encodeQuotaCookie(payload), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24,
  });
  return response;
}

export interface QuotaSnapshot {
  date: string;
  tier: "free" | "pro";
  isPro: boolean;
  proPlan: string | null;
  proExpiresAt: string | null;
  subjectKey: string;
  scansUsed: number;
  sharesUsed: number;
  scanLimit: number;
  shareLimit: number;
}

export async function readServerQuotaSnapshot(): Promise<QuotaSnapshot> {
  const today = getUtcTodayKey();
  const cookieStore = await cookies();
  const ip = await getRequestClientIp();

  let userId: string | null = null;
  let isPro = false;
  let proPlan: string | null = null;
  let proExpiresAt: string | null = null;

  const supabase = await getSupabaseServerClient();
  if (supabase) {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) {
      userId = user.id;
      const proState = await getProfileProState(supabase, user.id);
      isPro = proState.isPro;
      proPlan = proState.proPlan;
      proExpiresAt = proState.proExpiresAt;
    }
  }

  const tier: "free" | "pro" = isPro ? "pro" : "free";
  const subjectKey = userId ? `user:${userId}:${tier}` : `ip:${ip}:free`;

  const cookieState = decodeQuotaCookie(
    cookieStore.get(QUOTA_COOKIE_NAME)?.value,
    tier,
    today
  );
  const memEntry = subjectDailyCounters.get(subjectKey);
  const memState =
    memEntry && memEntry.date === today ? memEntry : { scans: 0, shares: 0 };

  return {
    date: today,
    tier,
    isPro,
    proPlan,
    proExpiresAt,
    subjectKey,
    scansUsed: Math.max(cookieState.scans, memState.scans),
    sharesUsed: Math.max(cookieState.shares, memState.shares),
    scanLimit: isPro ? PRO_DAILY_SCAN_LIMIT : FREE_DAILY_SCAN_LIMIT,
    shareLimit: isPro ? PRO_DAILY_SHARE_LIMIT : FREE_DAILY_SHARE_LIMIT,
  };
}

export function consumeFromSnapshot(
  snapshot: QuotaSnapshot,
  action: "scan" | "share"
): {
  allowed: boolean;
  scansUsed: number;
  sharesUsed: number;
  cookiePayload: QuotaCookiePayload;
} {
  if (action === "scan" && snapshot.scansUsed >= snapshot.scanLimit) {
    return {
      allowed: false,
      scansUsed: snapshot.scansUsed,
      sharesUsed: snapshot.sharesUsed,
      cookiePayload: {
        date: snapshot.date,
        tier: snapshot.tier,
        scans: snapshot.scansUsed,
        shares: snapshot.sharesUsed,
      },
    };
  }

  if (action === "share" && snapshot.sharesUsed >= snapshot.shareLimit) {
    return {
      allowed: false,
      scansUsed: snapshot.scansUsed,
      sharesUsed: snapshot.sharesUsed,
      cookiePayload: {
        date: snapshot.date,
        tier: snapshot.tier,
        scans: snapshot.scansUsed,
        shares: snapshot.sharesUsed,
      },
    };
  }

  const nextScans =
    action === "scan" ? snapshot.scansUsed + 1 : snapshot.scansUsed;
  const nextShares =
    action === "share" ? snapshot.sharesUsed + 1 : snapshot.sharesUsed;

  subjectDailyCounters.set(snapshot.subjectKey, {
    date: snapshot.date,
    scans: nextScans,
    shares: nextShares,
  });

  return {
    allowed: true,
    scansUsed: nextScans,
    sharesUsed: nextShares,
    cookiePayload: {
      date: snapshot.date,
      tier: snapshot.tier,
      scans: nextScans,
      shares: nextShares,
    },
  };
}
