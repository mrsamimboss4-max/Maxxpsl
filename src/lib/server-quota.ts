import { createHash, createHmac } from "node:crypto";
import { cookies, headers } from "next/headers";
import type { NextResponse } from "next/server";
import {
  PRO_DAILY_COMPARISON_LIMIT,
  PRO_DAILY_SCAN_LIMIT,
  TRIAL_COMPARISON_LIMIT,
  TRIAL_DAILY_SCAN_LIMIT,
  TRIAL_DAILY_SHARE_LIMIT,
  TRIAL_GUIDE_LIMIT,
} from "@/lib/plans";
import { getProfileProState } from "@/lib/profile-pro";
import { FREE_DAILY_SCAN_LIMIT } from "@/lib/psl-engine";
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
  tier: "free" | "trial" | "pro";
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
  tier: "free" | "trial" | "pro";
  isPro: boolean;
  isLifetimePro: boolean;
  proPlan: string | null;
  proExpiresAt: string | null;
  isTrialActive: boolean;
  trialStartedAt: string | null;
  trialExpiresAt: string | null;
  userId: string | null;
  subjectKey: string;
  scansUsed: number;
  sharesUsed: number;
  guidesUsed: number;
  scanLimit: number;
  shareLimit: number | null; // null = unlimited (Standard cards for all; Golden cards for Paid Pro)
  comparisonLimit: number;
  guideLimit: number;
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
  let isLifetimePro = false;
  let proPlan: string | null = null;
  let proExpiresAt: string | null = null;
  let isTrialActive = false;
  let trialStartedAt: string | null = null;
  let trialExpiresAt: string | null = null;

  const supabase = await getSupabaseServerClient();
  if (supabase) {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) {
      userId = user.id;
      const proState = await getProfileProState(supabase, user.id);
      isPro = proState.isPro;
      isLifetimePro = proState.isLifetimePro;
      proPlan = proState.proPlan;
      proExpiresAt = proState.proExpiresAt;
      isTrialActive = proState.isTrialActive;
      trialStartedAt = proState.trialStartedAt;
      trialExpiresAt = proState.trialExpiresAt;
    }
  }

  const tier: "free" | "trial" | "pro" = isPro
    ? "pro"
    : isTrialActive
      ? "trial"
      : "free";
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

  let guidesUsed = 0;
  if (userId && isTrialActive) {
    const guideKey = `trial_guide:${userId}`;
    const guideMem = subjectDailyCounters.get(guideKey);
    const guideDb = await readDbQuotaRow(guideKey, "trial");
    guidesUsed = Math.max(guideDb.scans, guideMem?.scans ?? 0);
  }

  const scanLimit = isPro
    ? PRO_DAILY_SCAN_LIMIT
    : isTrialActive
      ? TRIAL_DAILY_SCAN_LIMIT
      : FREE_DAILY_SCAN_LIMIT;
  // Standard Mog Cards (Free/Guest) and Golden Pro Mog Cards (Paid Pro) are unlimited (null);
  // 24h Trial Golden Mog Cards remain capped at 3/day.
  const shareLimit: number | null =
    !isPro && isTrialActive ? TRIAL_DAILY_SHARE_LIMIT : null;
  const comparisonLimit = isPro
    ? PRO_DAILY_COMPARISON_LIMIT
    : isTrialActive
      ? TRIAL_COMPARISON_LIMIT
      : 0;
  const guideLimit = isPro
    ? PRO_DAILY_COMPARISON_LIMIT
    : isTrialActive
      ? TRIAL_GUIDE_LIMIT
      : 0;

  return {
    date: today,
    tier,
    isPro,
    isLifetimePro,
    proPlan,
    proExpiresAt,
    isTrialActive,
    trialStartedAt,
    trialExpiresAt,
    userId,
    subjectKey,
    scansUsed: Math.max(dbState.scans, cookieState.scans, memState.scans),
    sharesUsed: Math.max(dbState.shares, cookieState.shares, memState.shares),
    guidesUsed,
    scanLimit,
    shareLimit,
    comparisonLimit,
    guideLimit,
  };
}

export async function consumeTrialGuide(snapshot: QuotaSnapshot): Promise<{
  allowed: boolean;
  guidesUsed: number;
  guideLimit: number;
}> {
  if (!snapshot.userId || (!snapshot.isTrialActive && !snapshot.isPro)) {
    return {
      allowed: false,
      guidesUsed: snapshot.guidesUsed,
      guideLimit: snapshot.guideLimit,
    };
  }

  if (snapshot.isPro) {
    return {
      allowed: true,
      guidesUsed: snapshot.guidesUsed,
      guideLimit: snapshot.guideLimit,
    };
  }

  const guideKey = `trial_guide:${snapshot.userId}`;
  const latestDb = await readDbQuotaRow(guideKey, "trial");
  const mem = subjectDailyCounters.get(guideKey);
  const current = Math.max(snapshot.guidesUsed, latestDb.scans, mem?.scans ?? 0);

  if (current >= TRIAL_GUIDE_LIMIT) {
    return {
      allowed: false,
      guidesUsed: current,
      guideLimit: TRIAL_GUIDE_LIMIT,
    };
  }

  const next = current + 1;
  subjectDailyCounters.set(guideKey, {
    date: "trial",
    scans: next,
    shares: 0,
  });

  const admin = getSupabaseAdminClient();
  if (admin) {
    try {
      await admin.from("daily_usage").upsert(
        {
          subject_key: guideKey,
          usage_date: "trial",
          scans_used: next,
          shares_used: 0,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "subject_key,usage_date" }
      );
    } catch {
      // Secondary memory map protects guide limit if DB write fails
    }
  }

  return {
    allowed: true,
    guidesUsed: next,
    guideLimit: TRIAL_GUIDE_LIMIT,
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

  if (
    action === "share" &&
    snapshot.shareLimit !== null &&
    effectiveShares >= snapshot.shareLimit
  ) {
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
