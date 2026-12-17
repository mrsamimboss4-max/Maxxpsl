"use client";

import { useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  ArrowRight,
  Award,
  Check,
  Crown,
  FileText,
  Loader2,
  Lock,
  ScanFace,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  X,
} from "lucide-react";
import { Link } from "@/i18n/navigation";
import {
  detectFallbackTimezoneCurrency,
  getPlanAmountForCurrency,
  PRO_DAILY_COMPARISON_LIMIT,
  PRO_DAILY_SCAN_LIMIT,
  PRO_DAILY_SHARE_LIMIT,
  PRO_PLAN_ORDER,
  PRO_PLANS,
  TRIAL_COMPARISON_LIMIT,
  type BillingCurrency,
  type ProPlanId,
} from "@/lib/plans";
import type { PslScanResult } from "@/types/psl";

const MAX_DAILY_PRO_REPORTS = PRO_DAILY_COMPARISON_LIMIT;

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => {
      open: () => void;
    };
  }
}

interface CoachingPanelProps {
  currentScan: PslScanResult | null;
  currentScanDbId: string | null;
  userEmail: string | null;
  isPro: boolean;
  isLifetimePro?: boolean;
  isTrialActive?: boolean;
  trialExpiresAt?: string | null;
  proPlan?: string | null;
  proExpiresAt?: string | null;
  serverCurrency?: BillingCurrency | null;
  savedScans: Array<Record<string, unknown>>;
  reports: Array<Record<string, unknown>>;
  reportsUsedToday?: number;
  upgradeModalOpen: boolean;
  onCloseUpgradeModal: () => void;
  onRequireAuthForUnlock: () => void;
  onPaymentVerified: (info?: {
    planId?: ProPlanId;
    proExpiresAt?: string | null;
  }) => void;
  onSelectSavedScan: (scanRow: Record<string, unknown>) => void;
}

function loadRazorpayScript(): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof window === "undefined") {
      resolve(false);
      return;
    }
    if (window.Razorpay) {
      resolve(true);
      return;
    }
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

interface UpgradeOfferContentProps {
  selectedPlan: ProPlanId;
  currentProPlan?: string | null;
  onSelectPlan: (plan: ProPlanId) => void;
  currency: BillingCurrency;
  paying: boolean;
  verifying: boolean;
  error: string | null;
  onCheckout: () => void;
  onCloseModal?: () => void;
  isModal?: boolean;
}

function UpgradeOfferContent({
  selectedPlan,
  currentProPlan = null,
  onSelectPlan,
  currency,
  paying,
  verifying,
  error,
  onCheckout,
  onCloseModal,
  isModal = false,
}: UpgradeOfferContentProps) {
  const t = useTranslations("coaching");
  const selectedPrice = getPlanAmountForCurrency(
    selectedPlan,
    currency
  ).displayPrice;

  const valueRows = [
    {
      icon: Award,
      title: t("valueRows.percentileTitle"),
      desc: t("valueRows.percentileDesc"),
    },
    {
      icon: ScanFace,
      title: t("valueRows.zonesTitle"),
      desc: t("valueRows.zonesDesc"),
    },
    {
      icon: TrendingUp,
      title: t("valueRows.guideTitle"),
      desc: t("valueRows.guideDesc"),
    },
    {
      icon: ShieldCheck,
      title: t("valueRows.scansTitle"),
      desc: t("valueRows.scansDesc"),
    },
  ];

  const planMeta: Record<
    ProPlanId,
    { title: string; duration: string; badge?: string }
  > = {
    pro_1m: {
      title: t("plans.pro_1m.title"),
      duration: t("plans.pro_1m.duration"),
    },
    pro_1y: {
      title: t("plans.pro_1y.title"),
      duration: t("plans.pro_1y.duration"),
    },
    pro_lifetime: {
      title: t("plans.pro_lifetime.title"),
      duration: t("plans.pro_lifetime.duration"),
      badge: t("plans.bestValue"),
    },
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="relative pr-8">
        {isModal && onCloseModal ? (
          <button
            type="button"
            onClick={onCloseModal}
            aria-label={t("closeModal")}
            className="absolute top-0 right-0 rounded-lg border border-zinc-200 bg-zinc-100 p-2 text-zinc-600 transition-colors hover:border-zinc-300 hover:text-zinc-950 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none dark:border-white/10 dark:bg-white/[0.03] dark:text-zinc-400 dark:hover:border-white/25 dark:hover:text-zinc-100"
          >
            <X aria-hidden="true" className="h-4 w-4" />
          </button>
        ) : null}

        <div className="inline-flex items-center gap-2 rounded-full border border-[#D4AF37]/40 bg-[#D4AF37]/10 px-3 py-1 font-mono text-[11px] tracking-[0.14em] text-[#8B670B] uppercase dark:border-[#D4AF37]/30 dark:text-[#D4AF37]">
          <Crown aria-hidden="true" className="h-3.5 w-3.5" />
          <span>{t("stageTag")}</span>
        </div>

        <h2
          id={isModal ? "pro-upgrade-modal-title" : undefined}
          className="mt-4 max-w-3xl text-2xl font-semibold tracking-tight text-zinc-950 text-balance sm:text-3xl dark:text-zinc-50"
        >
          {t("unlockTitle")}
        </h2>
        <p className="mt-2.5 max-w-2xl text-sm leading-relaxed text-zinc-600 sm:text-base dark:text-zinc-400">
          {t("unlockDesc")}
        </p>
      </div>

      {/* 4 Value Rows */}
      <div className="grid gap-3.5 sm:grid-cols-2">
        {valueRows.map((row, idx) => {
          const Icon = row.icon;
          return (
            <div
              key={idx}
              className="flex items-start gap-3.5 rounded-xl border border-zinc-200 bg-zinc-50/80 p-4 dark:border-white/10 dark:bg-white/[0.02]"
            >
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-zinc-200 bg-white text-[#9E7812] dark:border-white/10 dark:bg-white/[0.04] dark:text-[#D4AF37]">
                <Icon aria-hidden="true" className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  {row.title}
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
                  {row.desc}
                </p>
              </div>
            </div>
          );
        })}
      </div>

      {/* 3-Plan Selector */}
      <div
        id={!isModal ? "pro-plan-cards" : undefined}
        role="radiogroup"
        aria-label={t("plansLabel")}
        className="scroll-mt-20 grid gap-2.5 md:grid-cols-3 md:gap-3.5"
      >
        {PRO_PLAN_ORDER.map((planId) => {
          const meta = planMeta[planId];
          const isCurrentPlan = Boolean(currentProPlan && currentProPlan === planId);
          const isLowerThanActive =
            currentProPlan === "pro_1y" && planId === "pro_1m";
          const isDisabled = isCurrentPlan || isLowerThanActive;
          const isSelected = !isDisabled && selectedPlan === planId;
          const money = getPlanAmountForCurrency(planId, currency);
          const features = [
            t("plans.featureScans", { limit: PRO_DAILY_SCAN_LIMIT }),
            t("plans.featureCards", { limit: PRO_DAILY_SHARE_LIMIT }),
            t("plans.featureGuide", { limit: PRO_DAILY_COMPARISON_LIMIT }),
            t("plans.featurePercentile"),
          ];

          return (
            <button
              key={planId}
              type="button"
              role="radio"
              aria-checked={isSelected}
              disabled={isDisabled}
              onClick={() => {
                if (!isDisabled) onSelectPlan(planId);
              }}
              className={`relative flex flex-col justify-between rounded-xl border p-3 text-start transition-all focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none md:p-5 ${
                isDisabled
                  ? "cursor-not-allowed border-emerald-500/35 bg-emerald-500/[0.06] opacity-75 dark:border-emerald-500/30 dark:bg-emerald-500/[0.05]"
                  : isSelected
                    ? "border-[#D4AF37] bg-[#D4AF37]/10 shadow-[0_0_28px_-12px_rgba(212,175,55,0.45)] dark:bg-[#D4AF37]/[0.07]"
                    : "border-zinc-200 bg-zinc-50/70 hover:border-zinc-300 hover:bg-zinc-100/70 dark:border-white/10 dark:bg-white/[0.02] dark:hover:border-white/25 dark:hover:bg-white/[0.04]"
              }`}
            >
              {isCurrentPlan ? (
                <span className="absolute -top-2.5 right-3 rounded-full bg-emerald-500 px-2 py-0.5 font-mono text-[10px] font-bold tracking-wider text-[#0A0B0E] uppercase md:right-4 md:px-2.5">
                  {t("plans.currentPlanBadge")}
                </span>
              ) : isLowerThanActive ? (
                <span className="absolute -top-2.5 right-3 rounded-full border border-zinc-400/50 bg-zinc-800 px-2 py-0.5 font-mono text-[10px] font-bold tracking-wider text-zinc-200 uppercase md:right-4 md:px-2.5">
                  {t("plans.includedInHigherTier")}
                </span>
              ) : meta.badge ? (
                <span className="absolute -top-2.5 right-3 rounded-full bg-[#D4AF37] px-2 py-0.5 font-mono text-[10px] font-bold tracking-wider text-[#0A0B0E] uppercase md:right-4 md:px-2.5">
                  {meta.badge}
                </span>
              ) : null}

              <div>
                {/* Mobile: single compact header row (left: title + duration, right: price + radio). Desktop: classic vertical stack */}
                <div className="grid grid-cols-[1fr_auto_auto] items-center gap-x-2 md:grid-cols-[1fr_auto] md:items-start">
                  <span className="col-start-1 row-start-1 min-w-0 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    {meta.title}
                  </span>

                  <p className="col-start-1 row-start-2 font-mono text-[11px] leading-tight font-medium text-[#8B670B] md:col-span-2 md:row-start-3 md:mt-1 dark:text-[#D4AF37]">
                    {meta.duration}
                  </p>

                  <span className="col-start-2 row-span-2 row-start-1 self-center font-mono text-lg font-bold tracking-tight text-zinc-950 tabular-nums md:col-start-1 md:col-span-2 md:row-span-1 md:row-start-2 md:mt-3 md:text-2xl dark:text-zinc-50">
                    {money.displayPrice}
                  </span>

                  <span
                    className={`col-start-3 row-span-2 row-start-1 flex h-4 w-4 shrink-0 items-center justify-center self-center rounded-full border md:col-start-2 md:row-span-1 md:row-start-1 ${
                      isSelected
                        ? "border-[#D4AF37] bg-[#D4AF37] text-[#0A0B0E]"
                        : "border-zinc-400 bg-transparent dark:border-white/25"
                    }`}
                  >
                    {isSelected ? (
                      <Check aria-hidden="true" className="h-3 w-3 stroke-[3]" />
                    ) : null}
                  </span>
                </div>

                <ul className="my-1.5 grid grid-cols-2 gap-x-2.5 gap-y-1 border-t border-zinc-200 pt-1.5 text-[11px] leading-tight text-zinc-700 md:my-0 md:mt-4 md:grid-cols-1 md:gap-2 md:pt-3.5 md:text-xs md:leading-normal dark:border-white/10 dark:text-zinc-300">
                  {features.map((feat, fIdx) => (
                    <li key={fIdx} className="flex items-start gap-1.5 md:gap-2">
                      <Check
                        aria-hidden="true"
                        className="mt-0.5 h-3 w-3 shrink-0 text-[#9E7812] md:h-3.5 md:w-3.5 dark:text-[#D4AF37]"
                      />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </button>
          );
        })}
      </div>

      {/* CTA & Trust Footer */}
      <div className="space-y-4 border-t border-zinc-200 pt-6 text-center dark:border-white/10">
        <button
          type="button"
          disabled={paying || verifying}
          onClick={onCheckout}
          className="inline-flex h-12 w-full items-center justify-center gap-2.5 rounded-xl bg-[#D4AF37] px-8 text-sm font-semibold text-[#0A0B0E] transition-colors hover:bg-[#E5C158] disabled:opacity-60 sm:w-auto sm:min-w-[320px] focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none"
        >
          {verifying ? (
            <>
              <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
              <span>{t("verifyingPayment")}</span>
            </>
          ) : paying ? (
            <>
              <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
              <span>{t("processing")}</span>
            </>
          ) : (
            <>
              <Crown aria-hidden="true" className="h-4 w-4" />
              <span>{t("payCta", { price: selectedPrice })}</span>
            </>
          )}
        </button>

        {error ? (
          <p className="text-xs text-red-600 dark:text-red-400" aria-live="polite">
            {error}
          </p>
        ) : null}

        <div className="space-y-1.5 text-xs">
          <p className="font-medium text-zinc-800 dark:text-zinc-200">
            {t("oneTimeNote")}
          </p>
          <p className="text-zinc-600 dark:text-zinc-400">
            {t("noRefundNote")}{" "}
            <Link
              href="/refund-policy"
              className="font-medium text-[#8B670B] underline underline-offset-4 transition-colors hover:text-[#6e5107] dark:text-[#D4AF37] dark:hover:text-[#E5C158]"
            >
              {t("refundLinkText")}
            </Link>
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          <span className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-zinc-100 px-2.5 py-1 font-mono text-[11px] text-zinc-600 dark:border-white/10 dark:bg-white/[0.03] dark:text-zinc-400">
            <Lock aria-hidden="true" className="h-3 w-3 text-[#9E7812] dark:text-[#D4AF37]" />
            <span>{t("paymentBadges")}</span>
          </span>
        </div>
      </div>
    </div>
  );
}

export function CoachingPanel({
  currentScan,
  currentScanDbId,
  userEmail,
  isPro,
  isLifetimePro = false,
  isTrialActive = false,
  proPlan = null,
  proExpiresAt = null,
  serverCurrency = null,
  reports,
  reportsUsedToday: reportsUsedTodayProp,
  upgradeModalOpen,
  onCloseUpgradeModal,
  onRequireAuthForUnlock,
  onPaymentVerified,
}: CoachingPanelProps) {
  const t = useTranslations("coaching");
  const locale = useLocale();

  const [selectedPlan, setSelectedPlan] = useState<ProPlanId>("pro_lifetime");
  const [currency, setCurrency] = useState<BillingCurrency>(
    serverCurrency ?? "USD"
  );
  const [paying, setPaying] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Ensure active non-Lifetime holders never stay stuck with their active plan selected
  useEffect(() => {
    if (!isPro) return;
    if (proPlan === "pro_1m" && selectedPlan === "pro_1m") {
      setSelectedPlan("pro_lifetime");
    } else if (
      proPlan === "pro_1y" &&
      (selectedPlan === "pro_1y" || selectedPlan === "pro_1m")
    ) {
      setSelectedPlan("pro_lifetime");
    }
  }, [isPro, proPlan, selectedPlan]);

  useEffect(() => {
    if (serverCurrency) {
      setCurrency(serverCurrency);
      return;
    }
    setCurrency(detectFallbackTimezoneCurrency());
  }, [serverCurrency]);

  useEffect(() => {
    if (!upgradeModalOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseUpgradeModal();
    };
    window.addEventListener("keydown", handleEsc);
    return () => window.removeEventListener("keydown", handleEsc);
  }, [upgradeModalOpen, onCloseUpgradeModal]);

  const reportsUsedToday = useMemo(() => {
    const utcDayPrefix = new Date().toISOString().slice(0, 10);
    const localCount = reports.filter((r) => {
      const created = typeof r.created_at === "string" ? r.created_at : "";
      return created.slice(0, 10) === utcDayPrefix;
    }).length;
    return Math.max(reportsUsedTodayProp ?? 0, localCount);
  }, [reports, reportsUsedTodayProp]);

  const activeComparisonLimit = isPro
    ? MAX_DAILY_PRO_REPORTS
    : TRIAL_COMPARISON_LIMIT;

  const reportsRemainingToday = Math.max(
    0,
    activeComparisonLimit - reportsUsedToday
  );

  const hasComparisonAccess = isPro || isTrialActive;
  const resolvedEffectiveLifetime =
    isLifetimePro || (isPro && proPlan === "pro_lifetime");

  const activePlanTitle =
    proPlan === "pro_1m"
      ? t("plans.pro_1m.title")
      : proPlan === "pro_1y"
        ? t("plans.pro_1y.title")
        : proPlan === "pro_lifetime"
          ? t("plans.pro_lifetime.title")
          : "FPR+ PRO";

  const guideHref = "/guide";

  const handleCheckout = async () => {
    if (!userEmail) {
      onCloseUpgradeModal();
      onRequireAuthForUnlock();
      return;
    }

    setPaying(true);
    setVerifying(false);
    setError(null);

    try {
      const loaded = await loadRazorpayScript();
      if (!loaded || !window.Razorpay) {
        throw new Error(t("errors.checkoutScript"));
      }

      const timeZone =
        typeof Intl !== "undefined"
          ? Intl.DateTimeFormat().resolvedOptions().timeZone
          : undefined;

      const res = await fetch("/api/razorpay/create-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          plan_id: selectedPlan,
          timeZone,
          scanId: currentScanDbId || "",
          locale,
        }),
      });

      const data = (await res.json()) as {
        orderId?: string;
        amount?: number;
        currency?: string;
        keyId?: string;
        planId?: ProPlanId;
        error?: string;
      };

      const checkoutKey = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || data.keyId;

      if (!res.ok || !data.orderId || !checkoutKey) {
        throw new Error(data.error || t("errors.createOrder"));
      }

      const activePlanId = data.planId || selectedPlan;

      const rzp = new window.Razorpay({
        key: checkoutKey,
        amount: data.amount,
        currency: data.currency,
        name: "Free PSL Ratings",
        description: t("checkoutDescription"),
        order_id: data.orderId,
        prefill: {
          email: userEmail,
        },
        theme: {
          color: "#D4AF37",
        },
        handler: async (response: {
          razorpay_order_id?: string;
          razorpay_payment_id?: string;
          razorpay_signature?: string;
        }) => {
          setVerifying(true);
          setError(null);
          try {
            const verifyRes = await fetch("/api/razorpay/verify", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                plan_id: activePlanId,
                timeZone,
                razorpay_order_id: response.razorpay_order_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_signature: response.razorpay_signature,
              }),
            });

            const verifyData = (await verifyRes.json().catch(() => ({}))) as {
              verified?: boolean;
              isPro?: boolean;
              planId?: ProPlanId;
              proExpiresAt?: string | null;
              error?: string;
            };

            if (!verifyRes.ok || (!verifyData.verified && !verifyData.isPro)) {
              throw new Error(verifyData.error || t("errors.verifyFailed"));
            }

            onCloseUpgradeModal();
            onPaymentVerified({
              planId: verifyData.planId || activePlanId,
              proExpiresAt: verifyData.proExpiresAt ?? null,
            });
          } catch (verifyErr) {
            setError(
              verifyErr instanceof Error
                ? verifyErr.message
                : t("errors.verifyFailed")
            );
          } finally {
            setVerifying(false);
            setPaying(false);
          }
        },
        modal: {
          ondismiss: () => {
            setPaying(false);
            setVerifying(false);
          },
        },
      });

      rzp.open();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("errors.paymentGeneric"));
      setPaying(false);
      setVerifying(false);
    }
  };

  return (
    <section
      id="coaching"
      className="scroll-mt-20 border-t border-zinc-200 py-14 sm:py-16 dark:border-white/10"
    >
      <div className="mx-auto max-w-6xl space-y-6 px-4 sm:px-6">
        {hasComparisonAccess ? (
          /* Sleek Compact Pro / Trial Banner on Home Page (/) */
          <div className="rounded-2xl border border-[#D4AF37]/40 bg-gradient-to-br from-white via-zinc-50 to-[#D4AF37]/[0.06] p-6 shadow-sm sm:p-8 dark:from-[#0D0F14] dark:via-[#0A0B0E] dark:to-[#D4AF37]/[0.08]">
            <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
              <div className="max-w-2xl space-y-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#F6D365] via-[#D4AF37] to-[#B88B22] px-3 py-1 font-mono text-[11px] font-bold text-[#0A0B0E] uppercase shadow-2xs">
                    <Crown aria-hidden="true" className="h-3.5 w-3.5" />
                    <span translate="no">
                      {isPro ? "FPR+ PRO" : t("trialBannerTag")}
                    </span>
                  </span>
                  {isPro ? (
                    <span className="rounded-full border border-[#D4AF37]/40 bg-[#D4AF37]/10 px-2.5 py-0.5 font-mono text-[11px] font-medium text-[#8B670B] dark:text-[#F6D365]">
                      {activePlanTitle}
                      {proExpiresAt
                        ? ` · ${new Intl.DateTimeFormat(locale, {
                            dateStyle: "medium",
                          }).format(new Date(proExpiresAt))}`
                        : ""}
                    </span>
                  ) : null}
                  <span className="rounded-full border border-zinc-200 bg-white/80 px-2.5 py-0.5 font-mono text-[11px] font-medium text-zinc-700 dark:border-white/10 dark:bg-white/[0.04] dark:text-zinc-300">
                    {isPro
                      ? t("reportsQuotaBadge", {
                          remaining: reportsRemainingToday,
                          total: activeComparisonLimit,
                        })
                      : t("trialReportsQuotaBadge", {
                          remaining: reportsRemainingToday,
                          total: activeComparisonLimit,
                        })}
                  </span>
                </div>

                <h2 className="text-xl font-semibold tracking-tight text-zinc-950 sm:text-2xl dark:text-zinc-50">
                  {t("banner.title")}
                </h2>
                <p className="text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
                  {t("banner.subtitle")}
                </p>
              </div>

              <div className="flex flex-col items-stretch gap-2.5 sm:flex-row sm:items-center lg:shrink-0">
                <Link
                  href={guideHref}
                  className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#F6D365] via-[#D4AF37] to-[#B88B22] px-6 text-sm font-semibold text-[#0A0B0E] shadow-xs transition-opacity hover:opacity-95 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none"
                >
                  <Sparkles aria-hidden="true" className="h-4 w-4" />
                  <span>{t("banner.compareCta")}</span>
                  <ArrowRight aria-hidden="true" className="h-4 w-4" />
                </Link>

                {reportsUsedToday > 0 ? (
                  <Link
                    href={guideHref}
                    className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-zinc-300 bg-white px-4 text-xs font-semibold text-zinc-800 transition-colors hover:border-[#D4AF37]/60 hover:text-zinc-950 dark:border-white/15 dark:bg-white/[0.03] dark:text-zinc-200 dark:hover:border-[#D4AF37]/50 dark:hover:text-white"
                  >
                    <FileText
                      aria-hidden="true"
                      className="h-3.5 w-3.5 text-[#9E7812] dark:text-[#F6D365]"
                    />
                    <span>
                      {t("banner.viewReportsLink", {
                        remaining: reportsRemainingToday,
                        total: activeComparisonLimit,
                      })}
                    </span>
                  </Link>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}

        {/* Upgrade Plans: visible to Free, Trial, and non-Lifetime Pro users; hidden ONLY for Lifetime Pro */}
        {!resolvedEffectiveLifetime ? (
          <div
            id="pro-plans"
            className="scroll-mt-24 rounded-2xl border border-zinc-200 bg-white p-6 shadow-xl sm:p-10 dark:border-white/10 dark:bg-[#0A0B0E] dark:shadow-2xl"
          >
            <UpgradeOfferContent
              selectedPlan={selectedPlan}
              currentProPlan={isPro ? proPlan : null}
              onSelectPlan={setSelectedPlan}
              currency={currency}
              paying={paying}
              verifying={verifying}
              error={error}
              onCheckout={handleCheckout}
            />
          </div>
        ) : (
          <div id="pro-plans" className="scroll-mt-24" />
        )}
      </div>

      {/* Institutional Checkout Modal (hidden ONLY for Lifetime Pro) */}
      {upgradeModalOpen && !resolvedEffectiveLifetime ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pro-upgrade-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) onCloseUpgradeModal();
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm overscroll-contain"
        >
          <div className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xl sm:p-8 dark:border-white/10 dark:bg-[#0A0B0E]">
            <UpgradeOfferContent
              selectedPlan={selectedPlan}
              currentProPlan={isPro ? proPlan : null}
              onSelectPlan={setSelectedPlan}
              currency={currency}
              paying={paying}
              verifying={verifying}
              error={error}
              onCheckout={handleCheckout}
              onCloseModal={onCloseUpgradeModal}
              isModal
            />
          </div>
        </div>
      ) : null}
    </section>
  );
}
