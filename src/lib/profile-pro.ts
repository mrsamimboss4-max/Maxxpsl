import type { SupabaseClient } from "@supabase/supabase-js";
import { isProProfileActive, type ProPlanId } from "@/lib/plans";

export interface ProfileProState {
  fullName: string | null;
  isPro: boolean;
  proPlan: ProPlanId | string | null;
  proExpiresAt: string | null;
}

export async function getProfileProState(
  supabase: SupabaseClient,
  userId: string
): Promise<ProfileProState> {
  const { data, error } = await supabase
    .from("profiles")
    .select("full_name, is_pro, pro_plan, pro_expires_at")
    .eq("id", userId)
    .maybeSingle();

  if (!error) {
    return {
      fullName: (data?.full_name as string | null) ?? null,
      isPro: isProProfileActive(data),
      proPlan: (data?.pro_plan as string | null) ?? null,
      proExpiresAt: (data?.pro_expires_at as string | null) ?? null,
    };
  }

  // Fallback when schema migration for pro_plan / pro_expires_at has not run yet
  const { data: legacyData } = await supabase
    .from("profiles")
    .select("full_name, is_pro")
    .eq("id", userId)
    .maybeSingle();

  return {
    fullName: (legacyData?.full_name as string | null) ?? null,
    isPro: Boolean(legacyData?.is_pro),
    proPlan: null,
    proExpiresAt: null,
  };
}
