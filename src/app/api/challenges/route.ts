import { NextResponse } from "next/server";
import { createMogChallenge } from "@/lib/challenges";
import { getProfileProState } from "@/lib/profile-pro";
import {
  classifyTierFromTen,
  getTierLabel,
  pslToTenScale,
  tenScaleToPsl,
} from "@/lib/psl-engine";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import type { PslCategoryScores, ScaleMode } from "@/types/psl";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as {
    challengerName?: string;
    scaleMode?: ScaleMode;
    score10?: number;
    pslScore?: number;
    percentile?: number;
    categories?: PslCategoryScores;
    locale?: string;
  } | null;

  if (!body || !body.categories || typeof body.pslScore !== "number") {
    return NextResponse.json(
      { error: "Missing scorecard data for challenge creation." },
      { status: 400 }
    );
  }

  let resolvedName = "Challenger";
  let resolvedPro = false;

  const supabase = await getSupabaseServerClient();
  if (supabase) {
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user) {
      const proState = await getProfileProState(supabase, user.id);
      resolvedPro = proState.isPro;
      const meta = (user.user_metadata || {}) as Record<string, unknown>;
      const rawMetaName =
        proState.fullName ||
        (typeof meta.full_name === "string" && meta.full_name.trim()) ||
        (typeof meta.name === "string" && meta.name.trim()) ||
        (user.email ? user.email.split("@")[0] : "");
      if (rawMetaName) resolvedName = rawMetaName;
    }
  } else if (body.challengerName?.trim()) {
    resolvedName = body.challengerName.trim();
  }

  if (resolvedName === "Challenger" && body.challengerName?.trim()) {
    resolvedName = body.challengerName.trim();
  }

  const scaleMode: ScaleMode =
    body.scaleMode === "feminine" ? "feminine" : "masculine";
  const score10 =
    typeof body.score10 === "number" && Number.isFinite(body.score10)
      ? Number(body.score10.toFixed(1))
      : pslToTenScale(body.pslScore);
  const pslScore =
    Number.isFinite(body.pslScore) ? body.pslScore : tenScaleToPsl(score10);
  const tierKey = classifyTierFromTen(score10);
  const tierLabel = getTierLabel(tierKey, scaleMode);

  const challenge = await createMogChallenge({
    challengerName: resolvedName,
    scaleMode,
    score10,
    pslScore,
    tierKey,
    tierLabel,
    percentile: typeof body.percentile === "number" ? body.percentile : 50,
    categories: body.categories,
    isPro: resolvedPro,
  });

  const locale = body.locale || "en";
  const url = `https://freepslrating.com/${locale}/c/${challenge.id}`;

  return NextResponse.json({
    id: challenge.id,
    url,
    challenge,
  });
}
