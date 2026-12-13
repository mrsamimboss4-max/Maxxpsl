import { createHmac } from "node:crypto";
import { cookies, headers } from "next/headers";
import { NextResponse } from "next/server";
import {
  FREE_DAILY_SCAN_LIMIT,
  FREE_DAILY_SHARE_LIMIT,
} from "@/lib/psl-engine";
import { PRO_DAILY_SCAN_LIMIT } from "@/lib/plans";
import { getProfileProState } from "@/lib/profile-pro";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { TEMP_BYPASS_FREE_SCAN_LIMIT } from "@/lib/usage-limits";

export const dynamic = "force-dynamic";

const COOKIE_NAME = "freepsl_quota";
const SECRET =
  process.env.RAZORPAY_WEBHOOK_SECRET ||
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  "freepsl-local-quota-salt";

interface QuotaPayload {
  date: string;
  scans: number;
  shares: number;
}

// Lightweight per-instance IP map to pair with signed httpOnly cookie
const ipDailyCounters = new Map<string, QuotaPayload>();

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function sign(data: string): string {
  return createHmac("sha256", SECRET).update(data).digest("hex").slice(0, 24);
}

function encodeQuota(payload: QuotaPayload): string {
  const raw = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  return `${raw}.${sign(raw)}`;
}

function decodeQuota(cookieVal: string | undefined): QuotaPayload {
  const today = todayKey();
  if (!cookieVal) return { date: today, scans: 0, shares: 0 };
  const [raw, sig] = cookieVal.split(".");
  if (!raw || !sig || sign(raw) !== sig) {
    return { date: today, scans: 0, shares: 0 };
  }
  try {
    const parsed = JSON.parse(
      Buffer.from(raw, "base64url").toString("utf8")
    ) as Partial<QuotaPayload>;
    if (parsed.date !== today) {
      return { date: today, scans: 0, shares: 0 };
    }
    return {
      date: today,
      scans: Number(parsed.scans) || 0,
      shares: Number(parsed.shares) || 0,
    };
  } catch {
    return { date: today, scans: 0, shares: 0 };
  }
}

async function getClientIp(): Promise<string> {
  const h = await headers();
  const forwarded = h.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return h.get("cf-connecting-ip") || h.get("x-real-ip") || "unknown";
}

export async function GET() {
  const today = todayKey();
  const cookieStore = await cookies();
  const cookieState = decodeQuota(cookieStore.get(COOKIE_NAME)?.value);
  const ip = await getClientIp();
  const ipEntry = ipDailyCounters.get(ip);
  const ipState =
    ipEntry && ipEntry.date === today ? ipEntry : { date: today, scans: 0, shares: 0 };

  const supabase = await getSupabaseServerClient();
  let isPro = false;
  let proPlan: string | null = null;
  let proExpiresAt: string | null = null;
  if (supabase) {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) {
      const proState = await getProfileProState(supabase, user.id);
      isPro = proState.isPro;
      proPlan = proState.proPlan;
      proExpiresAt = proState.proExpiresAt;
    }
  }

  return NextResponse.json({
    date: today,
    isPro,
    proPlan,
    proExpiresAt,
    scansUsed: Math.max(cookieState.scans, ipState.scans),
    sharesUsed: Math.max(cookieState.shares, ipState.shares),
    scanLimit: isPro ? PRO_DAILY_SCAN_LIMIT : FREE_DAILY_SCAN_LIMIT,
    shareLimit: isPro ? null : FREE_DAILY_SHARE_LIMIT,
  });
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as {
    action?: "scan" | "share";
  };
  const action = body.action === "share" ? "share" : "scan";
  const today = todayKey();

  const cookieStore = await cookies();
  const cookieState = decodeQuota(cookieStore.get(COOKIE_NAME)?.value);
  const ip = await getClientIp();
  const existingIp = ipDailyCounters.get(ip);
  const ipState =
    existingIp && existingIp.date === today
      ? existingIp
      : { date: today, scans: 0, shares: 0 };

  const currentScans = Math.max(cookieState.scans, ipState.scans);
  const currentShares = Math.max(cookieState.shares, ipState.shares);

  const supabase = await getSupabaseServerClient();
  if (supabase) {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) {
      const proState = await getProfileProState(supabase, user.id);
      if (proState.isPro) {
        if (action === "scan" && currentScans >= PRO_DAILY_SCAN_LIMIT) {
          return NextResponse.json(
            {
              allowed: false,
              isPro: true,
              scansUsed: currentScans,
              sharesUsed: currentShares,
              scanLimit: PRO_DAILY_SCAN_LIMIT,
            },
            { status: 429 }
          );
        }

        const proNextState: QuotaPayload = {
          date: today,
          scans: action === "scan" ? currentScans + 1 : currentScans,
          shares: currentShares,
        };
        if (ip !== "unknown") {
          ipDailyCounters.set(ip, proNextState);
        }
        const proRes = NextResponse.json({
          allowed: true,
          isPro: true,
          scansUsed: proNextState.scans,
          sharesUsed: proNextState.shares,
          scanLimit: PRO_DAILY_SCAN_LIMIT,
        });
        proRes.cookies.set(COOKIE_NAME, encodeQuota(proNextState), {
          httpOnly: true,
          sameSite: "lax",
          secure: process.env.NODE_ENV === "production",
          path: "/",
          maxAge: 60 * 60 * 24,
        });
        return proRes;
      }
    }
  }

    if (
      !TEMP_BYPASS_FREE_SCAN_LIMIT &&
      action === "scan" &&
      currentScans >= FREE_DAILY_SCAN_LIMIT
    ) {
      return NextResponse.json(
        {
          allowed: false,
          scansUsed: currentScans,
          sharesUsed: currentShares,
        },
        { status: 429 }
      );
    }

    if (action === "share" && currentShares >= FREE_DAILY_SHARE_LIMIT) {
      return NextResponse.json(
        {
          allowed: false,
          scansUsed: currentScans,
          sharesUsed: currentShares,
        },
        { status: 429 }
      );
    }

    const nextState: QuotaPayload = {
      date: today,
      scans:
        action === "scan" && !TEMP_BYPASS_FREE_SCAN_LIMIT
          ? currentScans + 1
          : currentScans,
      shares: action === "share" ? currentShares + 1 : currentShares,
    };

    if (ip !== "unknown") {
      ipDailyCounters.set(ip, nextState);
    }

    const response = NextResponse.json({
      allowed: true,
      scansUsed: nextState.scans,
      sharesUsed: nextState.shares,
    });

    response.cookies.set(COOKIE_NAME, encodeQuota(nextState), {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24,
    });

    return response;
  }
