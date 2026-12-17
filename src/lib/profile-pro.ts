import type { SupabaseClient } from "@supabase/supabase-js";
import {
  isLifetimeProProfile,
  isProProfileActive,
  TRIAL_DURATION_HOURS,
  type ProPlanId,
} from "@/lib/plans";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

export interface ProfileProState {
  fullName: string | null;
  isPro: boolean;
  isLifetimePro: boolean;
  proPlan: ProPlanId | string | null;
  proExpiresAt: string | null;
  trialStartedAt: string | null;
  trialExpiresAt: string | null;
  isTrialActive: boolean;
}

export async function getProfileProState(
  supabase: SupabaseClient,
  userId: string
): Promise<ProfileProState> {
  // Caller must pass a verified user.id from supabase.auth.getUser().
  // Prefer admin client for authoritative read/trial grant so RLS or edge cache lags never interfere.
  const admin = getSupabaseAdminClient();
  const reader = admin ?? supabase;

  const { data, error } = await reader
    .from("profiles")
    .select(
      "full_name, is_pro, pro_plan, pro_expires_at, trial_started_at, trial_expires_at"
    )
    .eq("id", userId)
    .maybeSingle();

  if (!error) {
    const isPro = isProProfileActive(data);
    const isLifetimePro = isLifetimeProProfile(data);
    let trialStartedAt = (data?.trial_started_at as string | null) ?? null;
    let trialExpiresAt = (data?.trial_expires_at as string | null) ?? null;

    // Auto-grant one-time 24-hour rolling trial on first sign-in (only if never granted & not already paid Pro)
    if (!isPro && !trialStartedAt && admin) {
      const now = new Date();
      const nowIso = now.toISOString();
      const expiresIso = new Date(
        now.getTime() + TRIAL_DURATION_HOURS * 60 * 60 * 1000
      ).toISOString();

      if (data) {
        const { data: granted } = await admin
          .from("profiles")
          .update({
            trial_started_at: nowIso,
            trial_expires_at: expiresIso,
            updated_at: nowIso,
          })
          .eq("id", userId)
          .is("trial_started_at", null)
          .select("trial_started_at, trial_expires_at")
          .maybeSingle();

        if (granted?.trial_started_at) {
          trialStartedAt = granted.trial_started_at as string;
          trialExpiresAt = (granted.trial_expires_at as string | null) ?? null;
        } else {
          const { data: reRead } = await admin
            .from("profiles")
            .select("trial_started_at, trial_expires_at")
            .eq("id", userId)
            .maybeSingle();
          trialStartedAt = (reRead?.trial_started_at as string | null) ?? null;
          trialExpiresAt = (reRead?.trial_expires_at as string | null) ?? null;
        }
      } else {
        await admin.from("profiles").upsert(
          {
            id: userId,
            trial_started_at: nowIso,
            trial_expires_at: expiresIso,
            updated_at: nowIso,
          },
          { onConflict: "id", ignoreDuplicates: true }
        );
        const { data: reRead } = await admin
          .from("profiles")
          .select("trial_started_at, trial_expires_at")
          .eq("id", userId)
          .maybeSingle();
        trialStartedAt = (reRead?.trial_started_at as string | null) ?? null;
        trialExpiresAt = (reRead?.trial_expires_at as string | null) ?? null;
      }
    }

    const isTrialActive =
      !isPro &&
      Boolean(trialExpiresAt) &&
      Date.now() < new Date(trialExpiresAt as string).getTime();

    return {
      fullName: (data?.full_name as string | null) ?? null,
      isPro,
      isLifetimePro,
      proPlan: (data?.pro_plan as string | null) ?? null,
      proExpiresAt: (data?.pro_expires_at as string | null) ?? null,
      trialStartedAt,
      trialExpiresAt,
      isTrialActive,
    };
  }

  // Fallback when schema migration for trial columns has not run yet
  const { data: proColsData, error: proColsErr } = await reader
    .from("profiles")
    .select("full_name, is_pro, pro_plan, pro_expires_at")
    .eq("id", userId)
    .maybeSingle();

  if (!proColsErr) {
    return {
      fullName: (proColsData?.full_name as string | null) ?? null,
      isPro: isProProfileActive(proColsData),
      isLifetimePro: isLifetimeProProfile(proColsData),
      proPlan: (proColsData?.pro_plan as string | null) ?? null,
      proExpiresAt: (proColsData?.pro_expires_at as string | null) ?? null,
      trialStartedAt: null,
      trialExpiresAt: null,
      isTrialActive: false,
    };
  }

  // Legacy fallback when pro_plan / pro_expires_at columns have not run yet
  const { data: legacyData, error: legacyErr } = await reader
    .from("profiles")
    .select("full_name, is_pro")
    .eq("id", userId)
    .maybeSingle();

  if (legacyErr) {
    console.error("[profile-pro] Failed to read profile Pro state:", {
      userId,
      primaryError: error.message,
      legacyError: legacyErr.message,
    });
  }

  const legacyIsPro = Boolean(legacyData?.is_pro);
  return {
    fullName: (legacyData?.full_name as string | null) ?? null,
    isPro: legacyIsPro,
    isLifetimePro: legacyIsPro,
    proPlan: null,
    proExpiresAt: null,
    trialStartedAt: null,
    trialExpiresAt: null,
    isTrialActive: false,
  };
}
