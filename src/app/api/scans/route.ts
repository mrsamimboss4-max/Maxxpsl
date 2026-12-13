import { NextResponse } from "next/server";
import { tenScaleToPsl } from "@/lib/psl-engine";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import type { PslScanResult } from "@/types/psl";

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

  const [{ data: profile }, { data: scans }, { data: reports }] =
    await Promise.all([
      supabase
        .from("profiles")
        .select("id, email, full_name, is_pro, pro_unlocked_at")
        .eq("id", user.id)
        .maybeSingle(),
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

  return NextResponse.json({
    configured: true,
    user: {
      id: user.id,
      email: user.email,
      fullName: profile?.full_name ?? null,
    },
    isPro: Boolean(profile?.is_pro),
    scans: scans ?? [],
    reports: reports ?? [],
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

  const { data: profile } = await supabase
    .from("profiles")
    .select("is_pro")
    .eq("id", user.id)
    .maybeSingle();

  const isPro = Boolean(profile?.is_pro);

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
