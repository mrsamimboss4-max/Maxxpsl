import { createHash, createHmac } from "node:crypto";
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
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { getUtcTodayKey } from "@/lib/usage-limits";

export const QUOTA_COOKIE_NAME = "freepsl_quota";

const QUOTA_SECRET =
  process.env.RAZORPAY_WEBHOOK_SECRET ||
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  "freepsl-local-quota-salt";

interface QuotaCookiePayload {
  date: string;
  subjectKey: string;
  tier: "free" | "pro";
  scans: number;
  shares: number;
}

const subjectDailyCounters = new Map<
  string,
  { date: string; scans: number; shares: number }
>();

function hashClientIp(ip: string): string {
  return createHash("sha256").update(ip).digest("hex");
}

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
  expectedSubjectKey: string,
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
    if (parsed.subjectKey !== expectedSubjectKey) {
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
  userId: string | null;
  subjectKey: string;
  scansUsed: number;
  sharesUsed: number;
  scanLimit: number;
  shareLimit: number;
}

async function readDbQuotaRow(
  subjectKey: string,
  usageDate: string
): Promise<{ scans: number; shares: number }> {
  const admin = getSupabaseAdminClient();
  if (!admin) return { scans: 0, shares: 0 };

  try {
    const { data, error } = await admin
      .from("daily_usage")
      .select("scans_used, shares_used")
      .eq("subject_key", subjectKey)
      .eq("usage_date", usageDate)
      .maybeSingle();

    if (error || !data) return { scans: 0, shares: 0 };

    return {
      scans: Number(data.scans_used) || 0,
      shares: Number(data.shares_used) || 0,
    };
  } catch {
    return { scans: 0, shares: 0 };
  }
}

export async function readServerQuotaSnapshot(): Promise<QuotaSnapshot> {
  const today = getUtcTodayKey();
  const cookieStore = await cookies();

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
  // Authenticated accounts strictly use user:${userId}; guests strictly use ip:${ipHash}
  const subjectKey = userId
    ? `user:${userId}`
    : `ip:${hashClientIp(await getRequestClientIp())}`;

  const cookieState = decodeQuotaCookie(
    cookieStore.get(QUOTA_COOKIE_NAME)?.value,
    subjectKey,
    today
  );
  const memEntry = subjectDailyCounters.get(subjectKey);
  const memState =
    memEntry && memEntry.date === today ? memEntry : { scans: 0, shares: 0 };
  const dbState = await readDbQuotaRow(subjectKey, today);

  return {
    date: today,
    tier,
    isPro,
    proPlan,
    proExpiresAt,
    userId,
    subjectKey,
    scansUsed: Math.max(dbState.scans, cookieState.scans, memState.scans),
    sharesUsed: Math.max(dbState.shares, cookieState.shares, memState.shares),
    scanLimit: isPro ? PRO_DAILY_SCAN_LIMIT : FREE_DAILY_SCAN_LIMIT,
    shareLimit: isPro ? PRO_DAILY_SHARE_LIMIT : FREE_DAILY_SHARE_LIMIT,
  };
}

export async function consumeFromSnapshot(
  snapshot: QuotaSnapshot,
  action: "scan" | "share"
): Promise<{
  allowed: boolean;
  scansUsed: number;
  sharesUsed: number;
  cookiePayload: QuotaCookiePayload;
}> {
  // Refresh latest DB state to prevent cross-device or concurrent-tab races
  const latestDb = await readDbQuotaRow(snapshot.subjectKey, snapshot.date);
  const effectiveScans = Math.max(snapshot.scansUsed, latestDb.scans);
  const effectiveShares = Math.max(snapshot.sharesUsed, latestDb.shares);

  if (action === "scan" && effectiveScans >= snapshot.scanLimit) {
    return {
      allowed: false,
      scansUsed: effectiveScans,
      sharesUsed: effectiveShares,
      cookiePayload: {
        date: snapshot.date,
        subjectKey: snapshot.subjectKey,
        tier: snapshot.tier,
        scans: effectiveScans,
        shares: effectiveShares,
      },
    };
  }

  if (action === "share" && effectiveShares >= snapshot.shareLimit) {
    return {
      allowed: false,
      scansUsed: effectiveScans,
      sharesUsed: effectiveShares,
      cookiePayload: {
        date: snapshot.date,
        subjectKey: snapshot.subjectKey,
        tier: snapshot.tier,
        scans: effectiveScans,
        shares: effectiveShares,
      },
    };
  }

  const nextScans =
    action === "scan" ? effectiveScans + 1 : effectiveScans;
  const nextShares =
    action === "share" ? effectiveShares + 1 : effectiveShares;

  subjectDailyCounters.set(snapshot.subjectKey, {
    date: snapshot.date,
    scans: nextScans,
    shares: nextShares,
  });

  const admin = getSupabaseAdminClient();
  if (admin) {
    try {
      await admin.from("daily_usage").upsert(
        {
          subject_key: snapshot.subjectKey,
          usage_date: snapshot.date,
          scans_used: nextScans,
          shares_used: nextShares,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "subject_key,usage_date" }
      );
    } catch {
      // Secondary cookie + in-memory layers still protect quota if DB write fails
    }
  }

  return {
    allowed: true,
    scansUsed: nextScans,
    sharesUsed: nextShares,
    cookiePayload: {
      date: snapshot.date,
      subjectKey: snapshot.subjectKey,
      tier: snapshot.tier,
      scans: nextScans,
      shares: nextShares,
    },
  };
}
