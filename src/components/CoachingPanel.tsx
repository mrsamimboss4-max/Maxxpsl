"use client";

import { useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  ArrowRight,
  Award,
  Check,
  Crown,
  FileText,
  History,
  Loader2,
  Lock,
  ScanFace,
  ShieldCheck,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Utensils,
  X,
} from "lucide-react";
import { Link } from "@/i18n/navigation";
import { saveActiveGuideScanSession } from "@/lib/guide-session";
import {
  detectFallbackTimezoneCurrency,
  getPlanAmountForCurrency,
  PRO_DAILY_SCAN_LIMIT,
  PRO_PLAN_ORDER,
  PRO_PLANS,
  type BillingCurrency,
  type ProPlanId,
} from "@/lib/plans";
import {
  classifyTier,
  getTierLabel,
  pslToPercentIndex,
  pslToTenScale,
} from "@/lib/psl-engine";
import type { PslScanResult } from "@/types/psl";

const MAX_DAILY_PRO_REPORTS = 3;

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
      icon: Utensils,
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
        role="radiogroup"
        aria-label={t("plansLabel")}
        className="grid gap-3.5 md:grid-cols-3"
      >
        {PRO_PLAN_ORDER.map((planId) => {
          const meta = planMeta[planId];
          const isSelected = selectedPlan === planId;
          const money = getPlanAmountForCurrency(planId, currency);
          const features = [
            t("plans.featureScans", { limit: PRO_DAILY_SCAN_LIMIT }),
            t("plans.featureGuide"),
            t("plans.featureCards"),
          ];

          return (
            <button
              key={planId}
              type="button"
              role="radio"
              aria-checked={isSelected}
              onClick={() => onSelectPlan(planId)}
              className={`relative flex flex-col justify-between rounded-xl border p-5 text-start transition-all focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none ${
                isSelected
                  ? "border-[#D4AF37] bg-[#D4AF37]/10 shadow-[0_0_28px_-12px_rgba(212,175,55,0.45)] dark:bg-[#D4AF37]/[0.07]"
                  : "border-zinc-200 bg-zinc-50/70 hover:border-zinc-300 hover:bg-zinc-100/70 dark:border-white/10 dark:bg-white/[0.02] dark:hover:border-white/25 dark:hover:bg-white/[0.04]"
              }`}
            >
              {meta.badge ? (
                <span className="absolute -top-2.5 right-4 rounded-full bg-[#D4AF37] px-2.5 py-0.5 font-mono text-[10px] font-bold tracking-wider text-[#0A0B0E] uppercase">
                  {meta.badge}
                </span>
              ) : null}

              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    {meta.title}
                  </span>
                  <span
                    className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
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

                <div className="mt-3 flex items-baseline gap-2">
                  <span className="font-mono text-2xl font-bold tracking-tight text-zinc-950 tabular-nums dark:text-zinc-50">
                    {money.displayPrice}
                  </span>
                </div>

                <p className="mt-1 font-mono text-[11px] font-medium text-[#8B670B] dark:text-[#D4AF37]">
                  {meta.duration}
                </p>

                <ul className="mt-4 space-y-2 border-t border-zinc-200 pt-3.5 text-xs text-zinc-700 dark:border-white/10 dark:text-zinc-300">
                  {features.map((feat, fIdx) => (
                    <li key={fIdx} className="flex items-start gap-2">
                      <Check
                        aria-hidden="true"
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#9E7812] dark:text-[#D4AF37]"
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
  proPlan = null,
  proExpiresAt = null,
  serverCurrency = null,
  savedScans,
  reports,
  reportsUsedToday: reportsUsedTodayProp,
  upgradeModalOpen,
  onCloseUpgradeModal,
  onRequireAuthForUnlock,
  onPaymentVerified,
  onSelectSavedScan,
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

  const reportsRemainingToday = Math.max(
    0,
    MAX_DAILY_PRO_REPORTS - reportsUsedToday
  );

  const activePlanTitle =
    proPlan === "pro_1m"
      ? t("plans.pro_1m.title")
      : proPlan === "pro_1y"
        ? t("plans.pro_1y.title")
        : proPlan === "pro_lifetime"
          ? t("plans.pro_lifetime.title")
          : "FPR+ PRO";

  const guideHref = currentScanDbId
    ? `/guide?scanId=${encodeURIComponent(currentScanDbId)}`
    : "/guide";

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

  const reportScanIds = useMemo(
    () => new Set(reports.map((r) => String(r.scan_id))),
    [reports]
  );

  return (
    <section
      id="coaching"
      className="scroll-mt-20 border-t border-zinc-200 py-14 sm:py-16 dark:border-white/10"
    >
      <div
        id="pro-plans"
        className="scroll-mt-24 mx-auto max-w-6xl space-y-6 px-4 sm:px-6"
      >
        {!isPro ? (
          <div className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-xl sm:p-10 dark:border-white/10 dark:bg-[#0A0B0E] dark:shadow-2xl">
            <UpgradeOfferContent
              selectedPlan={selectedPlan}
              onSelectPlan={setSelectedPlan}
              currency={currency}
              paying={paying}
              verifying={verifying}
              error={error}
              onCheckout={handleCheckout}
            />
          </div>
        ) : (
          /* Sleek Compact Pro Banner on Home Page (/) */
          <div className="rounded-2xl border border-[#D4AF37]/40 bg-gradient-to-br from-white via-zinc-50 to-[#D4AF37]/[0.06] p-6 shadow-sm sm:p-8 dark:from-[#0D0F14] dark:via-[#0A0B0E] dark:to-[#D4AF37]/[0.08]">
            <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
              <div className="max-w-2xl space-y-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#F6D365] via-[#D4AF37] to-[#B88B22] px-3 py-1 font-mono text-[11px] font-bold text-[#0A0B0E] uppercase shadow-2xs">
                    <Crown aria-hidden="true" className="h-3.5 w-3.5" />
                    <span translate="no">FPR+ PRO</span>
                  </span>
                  <span className="rounded-full border border-[#D4AF37]/40 bg-[#D4AF37]/10 px-2.5 py-0.5 font-mono text-[11px] font-medium text-[#8B670B] dark:text-[#F6D365]">
                    {activePlanTitle}
                    {proExpiresAt
                      ? ` · ${new Intl.DateTimeFormat(locale, {
                          dateStyle: "medium",
                        }).format(new Date(proExpiresAt))}`
                      : ""}
                  </span>
                  <span className="rounded-full border border-zinc-200 bg-white/80 px-2.5 py-0.5 font-mono text-[11px] font-medium text-zinc-700 dark:border-white/10 dark:bg-white/[0.04] dark:text-zinc-300">
                    {t("reportsQuotaBadge", {
                      remaining: reportsRemainingToday,
                      total: MAX_DAILY_PRO_REPORTS,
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
                  onClick={() =>
                    saveActiveGuideScanSession(currentScan, currentScanDbId)
                  }
                  className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#F6D365] via-[#D4AF37] to-[#B88B22] px-6 text-sm font-semibold text-[#0A0B0E] shadow-xs transition-opacity hover:opacity-95 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none"
                >
                  <Sparkles aria-hidden="true" className="h-4 w-4" />
                  <span>{t("banner.takeSurveyCta")}</span>
                  <ArrowRight aria-hidden="true" className="h-4 w-4" />
                </Link>

                {reportsUsedToday > 0 ? (
                  <Link
                    href={guideHref}
                    onClick={() =>
                      saveActiveGuideScanSession(currentScan, currentScanDbId)
                    }
                    className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-zinc-300 bg-white px-4 text-xs font-semibold text-zinc-800 transition-colors hover:border-[#D4AF37]/60 hover:text-zinc-950 dark:border-white/15 dark:bg-white/[0.03] dark:text-zinc-200 dark:hover:border-[#D4AF37]/50 dark:hover:text-white"
                  >
                    <FileText
                      aria-hidden="true"
                      className="h-3.5 w-3.5 text-[#9E7812] dark:text-[#F6D365]"
                    />
                    <span>
                      {t("banner.viewReportsLink", {
                        remaining: reportsRemainingToday,
                        total: MAX_DAILY_PRO_REPORTS,
                      })}
                    </span>
                  </Link>
                ) : null}
              </div>
            </div>
          </div>
        )}

        {/* Saved Scans History (Progress Tracking + Reopen Past Cards) */}
        {userEmail ? (
          <div className="rounded-2xl border border-zinc-200 bg-white p-5 sm:p-6 dark:border-white/10 dark:bg-[#0A0B0E]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <History
                  aria-hidden="true"
                  className="h-4 w-4 text-[#9E7812] dark:text-[#D4AF37]"
                />
                <h3 className="text-base font-semibold text-zinc-950 dark:text-zinc-100">
                  {t("historyTitle")}
                </h3>
              </div>
              {savedScans.length > 0 ? (
                <span className="text-xs text-zinc-500 dark:text-zinc-400">
                  {t("reopenHint")}
                </span>
              ) : null}
            </div>

            {savedScans.length === 0 ? (
              <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
                {t("noHistory")}
              </p>
            ) : (
              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {savedScans.slice(0, 8).map((row, idx) => {
                  const rowId = String(row.id);
                  const rawPsl = Number(row.psl_score);
                  const tenVal = pslToTenScale(rawPsl);
                  const pctVal = pslToPercentIndex(rawPsl);
                  const prevRow = savedScans[idx + 1];
                  const delta =
                    prevRow && typeof prevRow.psl_score !== "undefined"
                      ? tenVal - pslToTenScale(Number(prevRow.psl_score))
                      : null;
                  const hasReport = reportScanIds.has(rowId);
                  const isActive = currentScanDbId === rowId;

                  return (
                    <button
                      key={rowId}
                      type="button"
                      onClick={() => {
                        onSelectSavedScan(row);
                        document
                          .getElementById("scanner")
                          ?.scrollIntoView({ behavior: "smooth" });
                      }}
                      className={`group rounded-xl border p-3.5 text-start transition-all focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none ${
                        isActive
                          ? "border-[#D4AF37] bg-[#D4AF37]/10"
                          : "border-zinc-200 bg-zinc-50 hover:border-[#D4AF37]/50 hover:bg-zinc-100 dark:border-white/10 dark:bg-white/[0.02] dark:hover:border-[#D4AF37]/45 dark:hover:bg-white/[0.04]"
                      }`}
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="font-mono text-lg font-bold text-[#8B670B] tabular-nums dark:text-[#D4AF37]">
                          {tenVal.toFixed(1)} / 10 · {pctVal}%
                        </span>
                        <span className="font-mono text-[11px] text-zinc-500 uppercase">
                          {getTierLabel(classifyTier(rawPsl))}
                        </span>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5 text-xs">
                        <span className="text-zinc-600 dark:text-zinc-400">
                          {new Intl.DateTimeFormat(locale, {
                            dateStyle: "medium",
                          }).format(new Date(String(row.created_at)))}
                        </span>

                        <span className="flex items-center gap-1.5">
                          {delta !== null && Math.abs(delta) >= 0.05 ? (
                            <span
                              className={`inline-flex items-center gap-0.5 font-mono text-[11px] font-semibold ${
                                delta > 0
                                  ? "text-emerald-600 dark:text-emerald-400"
                                  : "text-amber-600 dark:text-amber-400"
                              }`}
                            >
                              {delta > 0 ? (
                                <TrendingUp aria-hidden="true" className="h-3 w-3" />
                              ) : (
                                <TrendingDown aria-hidden="true" className="h-3 w-3" />
                              )}
                              {delta > 0 ? "+" : ""}
                              {delta.toFixed(1)}
                            </span>
                          ) : null}

                          {hasReport ? (
                            <span className="inline-flex items-center gap-1 rounded bg-[#D4AF37]/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#8B670B] dark:text-[#F6D365]">
                              <FileText aria-hidden="true" className="h-2.5 w-2.5" />
                              {t("guideSavedTag")}
                            </span>
                          ) : null}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        ) : null}
      </div>

      {/* Institutional Checkout Modal */}
      {upgradeModalOpen && !isPro ? (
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
