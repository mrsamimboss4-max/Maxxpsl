export type ProPlanId = "pro_1m" | "pro_1y" | "pro_lifetime";

export type BillingCurrency = "USD" | "INR";

export const PRO_DAILY_SCAN_LIMIT = 100;

export interface ProPlanConfig {
  id: ProPlanId;
  usdDisplay: string;
  inrDisplay: string;
  usdCents: number;
  inrPaise: number;
  durationDays: number | null; // null = lifetime permanent access
  isBestValue?: boolean;
}

export const PRO_PLANS: Record<ProPlanId, ProPlanConfig> = {
  pro_1m: {
    id: "pro_1m",
    usdDisplay: "$5.99",
    inrDisplay: "₹299",
    usdCents: 599,
    inrPaise: 29900,
    durationDays: 30,
  },
  pro_1y: {
    id: "pro_1y",
    usdDisplay: "$12.99",
    inrDisplay: "₹699",
    usdCents: 1299,
    inrPaise: 69900,
    durationDays: 365,
  },
  pro_lifetime: {
    id: "pro_lifetime",
    usdDisplay: "$19.00",
    inrDisplay: "₹999",
    usdCents: 1900,
    inrPaise: 99900,
    durationDays: null,
    isBestValue: true,
  },
};

export const PRO_PLAN_ORDER: ProPlanId[] = ["pro_1m", "pro_1y", "pro_lifetime"];

export function isValidProPlanId(val: unknown): val is ProPlanId {
  return val === "pro_1m" || val === "pro_1y" || val === "pro_lifetime";
}

export function getPlanAmountForCurrency(
  planId: ProPlanId,
  currency: BillingCurrency
): { amount: number; currency: BillingCurrency; displayPrice: string } {
  const plan = PRO_PLANS[planId];
  if (currency === "INR") {
    return {
      amount: plan.inrPaise,
      currency: "INR",
      displayPrice: plan.inrDisplay,
    };
  }
  return {
    amount: plan.usdCents,
    currency: "USD",
    displayPrice: plan.usdDisplay,
  };
}

export function computeProExpiresAt(
  planId: ProPlanId,
  fromDate: Date = new Date()
): string | null {
  const plan = PRO_PLANS[planId];
  if (plan.durationDays === null) return null;
  return new Date(
    fromDate.getTime() + plan.durationDays * 24 * 60 * 60 * 1000
  ).toISOString();
}

export function isProProfileActive(
  profile: { is_pro?: boolean | null; pro_expires_at?: string | null } | null | undefined
): boolean {
  if (!profile?.is_pro) return false;
  if (!profile.pro_expires_at) return true;
  const expiresMs = new Date(profile.pro_expires_at).getTime();
  if (!Number.isFinite(expiresMs)) return true;
  return expiresMs > Date.now();
}

export function detectClientCurrency(locale?: string): BillingCurrency {
  if (locale === "hi" || locale === "bn") return "INR";
  if (typeof window === "undefined") return "USD";
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
    if (tz === "Asia/Kolkata" || tz === "Asia/Calcutta") {
      return "INR";
    }
    const lang = navigator.language || "";
    if (lang.toUpperCase().endsWith("-IN")) {
      return "INR";
    }
  } catch {
    // Ignore Intl lookup errors
  }
  return "USD";
}
