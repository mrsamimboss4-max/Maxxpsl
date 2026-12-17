import { NextResponse } from "next/server";
import { MAX_DAILY_PRO_REPORTS } from "@/lib/guide-ai";
import { TRIAL_COMPARISON_LIMIT } from "@/lib/plans";
import { getProfileProState } from "@/lib/profile-pro";
import { tenScaleToPsl } from "@/lib/psl-engine";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import type { PslScanResult } from "@/types/psl";

export const dynamic = "force-dynamic";

export async function GET() {
  const supabase = await getSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json({
      configured: false,
      user: null,
      isPro: false,
      scans: [],
      reports: [],
    });
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({
      configured: true,
      user: null,
      isPro: false,
      scans: [],
      reports: [],
    });
  }

  const [proState, { data: scans }, { data: reports }] =
    await Promise.all([
      getProfileProState(supabase, user.id),
      supabase
        .from("scans")
        .select("*")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(20),
      supabase
        .from("coaching_reports")
        .select("*")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(10),
    ]);

  const userMeta = (user.user_metadata || {}) as Record<string, unknown>;
  const resolvedFullName =
    proState.fullName ||
    (typeof userMeta.full_name === "string" && userMeta.full_name.trim()) ||
    (typeof userMeta.name === "string" && userMeta.name.trim()) ||
    null;
  const resolvedAvatarUrl =
    (typeof userMeta.avatar_url === "string" && userMeta.avatar_url.trim()) ||
    (typeof userMeta.picture === "string" && userMeta.picture.trim()) ||
    null;

  const normalizedReports: Array<Record<string, unknown>> = (reports ?? []).map((row) => {
    const r = row as Record<string, unknown>;
    const rawJson =
      r.report_json && typeof r.report_json === "object"
        ? (r.report_json as Record<string, unknown>)
        : {};
    const resolvedDoubts =
      Array.isArray(r.doubts) && r.doubts.length > 0
        ? r.doubts
        : Array.isArray(rawJson.doubts)
          ? rawJson.doubts
          : [];
    return {
      ...r,
      doubts: resolvedDoubts,
      report_json: {
        ...rawJson,
        id: r.id,
        scanId: r.scan_id,
        doubts: resolvedDoubts,
      },
    };
  });

  const utcDayPrefix = new Date().toISOString().slice(0, 10);
  const reportsUsedToday = normalizedReports.filter((r) => {
    const created = typeof r.created_at === "string" ? r.created_at : "";
    return created.slice(0, 10) === utcDayPrefix;
  }).length;

  const trialComparisonsUsed =
    !proState.isPro && proState.isTrialActive && proState.trialStartedAt
      ? normalizedReports.filter((r) => {
          const created = typeof r.created_at === "string" ? r.created_at : "";
          return created >= proState.trialStartedAt!;
        }).length
      : 0;

  return NextResponse.json({
    configured: true,
    user: {
      id: user.id,
      email: user.email,
      fullName: resolvedFullName,
      avatarUrl: resolvedAvatarUrl,
    },
    isPro: proState.isPro,
    isLifetimePro: proState.isLifetimePro,
    proPlan: proState.proPlan,
    proExpiresAt: proState.proExpiresAt,
    isTrialActive: proState.isTrialActive,
    trialExpiresAt: proState.trialExpiresAt,
    scans: scans ?? [],
    reports: normalizedReports,
    reportsUsedToday:
      !proState.isPro && proState.isTrialActive
        ? trialComparisonsUsed
        : reportsUsedToday,
    reportDailyLimit: proState.isPro
      ? MAX_DAILY_PRO_REPORTS
      : proState.isTrialActive
        ? TRIAL_COMPARISON_LIMIT
        : 0,
  });
}

export async function POST(request: Request) {
  const supabase = await getSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Supabase is not configured" },
      { status: 503 }
    );
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const scan = (await request.json().catch(() => null)) as PslScanResult | null;
  if (!scan || typeof scan.pslScore !== "number") {
    return NextResponse.json({ error: "Invalid scan payload" }, { status: 400 });
  }

  const proState = await getProfileProState(supabase, user.id);
  const isPro = proState.isPro;

  if (scan.localId) {
    const { data: existing } = await supabase
      .from("scans")
      .select("*")
      .eq("user_id", user.id)
      .eq("guest_token", scan.localId)
      .maybeSingle();
    if (existing) {
      return NextResponse.json({ scan: existing, isPro, deduplicated: true });
    }
  }

  const toDbPsl = (score10: number) =>
    Math.min(8, Math.max(1, tenScaleToPsl(score10)));

  const { data, error } = await supabase
    .from("scans")
    .insert({
      user_id: user.id,
      guest_token: scan.localId ?? null,
      locale: scan.locale || "en",
      scale_mode: scan.scaleMode || "masculine",
      psl_score: Math.min(8, Math.max(1, scan.pslScore)),
      tier_key: scan.tierKey,
      percentile: scan.percentile,
      harmony_score: toDbPsl(scan.categories.harmony),
      dimorphism_score: toDbPsl(scan.categories.dimorphism),
      angularity_score: toDbPsl(scan.categories.angularity),
      misc_score: toDbPsl(scan.categories.miscellaneous),
      metrics_json: {
        ...scan.metrics,
        ...(scan.halos ? { halos: scan.halos } : {}),
        ...(scan.failos ? { failos: scan.failos } : {}),
        ...(scan.anatomicalSummary
          ? { anatomicalSummary: scan.anatomicalSummary }
          : {}),
      },
      is_unlocked: isPro,
    })
    .select("*")
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ scan: data, isPro });
}
