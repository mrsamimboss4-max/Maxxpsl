"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  Award,
  Check,
  CheckCircle2,
  Crown,
  Loader2,
  Lock,
  ScanFace,
  ShieldCheck,
  Sparkles,
  Utensils,
  X,
} from "lucide-react";
import { Link } from "@/i18n/navigation";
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
import type {
  CoachingReport,
  DietQuizAnswers,
  PslScanResult,
} from "@/types/psl";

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
  serverCurrency?: BillingCurrency | null;
  savedScans: Array<Record<string, unknown>>;
  reports: Array<Record<string, unknown>>;
  upgradeModalOpen: boolean;
  onCloseUpgradeModal: () => void;
  onRequireAuthForUnlock: () => void;
  onPaymentVerified: () => void;
  onReportCreated: (report: CoachingReport, savedScanId?: string | null) => void;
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
              className={`relative flex flex-col justify-between rounded-xl border p-5 text-start transition-all focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none ${isSelected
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
                    className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${isSelected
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
  serverCurrency = null,
  savedScans,
  reports,
  upgradeModalOpen,
  onCloseUpgradeModal,
  onRequireAuthForUnlock,
  onPaymentVerified,
  onReportCreated,
}: CoachingPanelProps) {
  const t = useTranslations("coaching");
  const locale = useLocale();

  const [selectedPlan, setSelectedPlan] = useState<ProPlanId>("pro_lifetime");
  const [currency, setCurrency] = useState<BillingCurrency>(
    serverCurrency ?? "USD"
  );
  const [paying, setPaying] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeReport, setActiveReport] = useState<CoachingReport | null>(null);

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

  const [quiz, setQuiz] = useState<DietQuizAnswers>({
    waterIntake: "1.5–2.5 L/day",
    sodiumLevel: "Moderate",
    sleepHours: "6–7 hours",
    debloatPriority: "Flush morning facial bloat & sharpen jawline",
  });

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
              error?: string;
            };

            if (!verifyRes.ok || !verifyData.verified) {
              throw new Error(verifyData.error || t("errors.verifyFailed"));
            }

            onCloseUpgradeModal();
            onPaymentVerified();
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

  const handleGenerateCoaching = async (e: FormEvent) => {
    e.preventDefault();
    if (!currentScan) return;

    setGenerating(true);
    setError(null);

    try {
      const res = await fetch("/api/coaching", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scan: currentScan,
          scanDbId: currentScanDbId,
          quiz,
          locale,
          photoDataUrl: currentScan.photoDataUrl,
        }),
      });

      const data = (await res.json()) as {
        report?: CoachingReport;
        scanDbId?: string | null;
        error?: string;
      };

      if (!res.ok || !data.report) {
        throw new Error(data.error || t("errors.coachingFailed"));
      }

      setActiveReport(data.report);
      onReportCreated(data.report, data.scanDbId ?? currentScanDbId);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("errors.coachingFailed"));
    } finally {
      setGenerating(false);
    }
  };

  const latestSavedReport =
    activeReport ||
    (reports[0]?.report_json as CoachingReport | undefined) ||
    null;

  return (
    <section
      id="coaching"
      className="scroll-mt-20 border-t border-zinc-200 py-14 sm:py-16 dark:border-white/10"
    >
      <div
        id="pro-plans"
        className="scroll-mt-24 mx-auto max-w-6xl space-y-8 px-4 sm:px-6"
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
          <div className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm sm:p-8 dark:border-white/10 dark:bg-[#0A0B0E]">
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs text-[#8B670B] dark:text-[#D4AF37]">
              <span className="inline-flex items-center gap-2">
                <Sparkles aria-hidden="true" className="h-4 w-4" />
                <span>{t("proEngineTag")}</span>
              </span>
              <span className="rounded-full border border-[#D4AF37]/40 bg-[#D4AF37]/10 px-2.5 py-0.5 text-[11px]">
                {t("proBenefitsTag")}
              </span>
            </div>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
              {t("quizTitle")}
            </h2>
            <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
              {t("quizSubtitle")}
            </p>

            <form
              onSubmit={handleGenerateCoaching}
              className="mt-6 grid gap-4 sm:grid-cols-2"
            >
              <div>
                <label
                  htmlFor="quiz-water"
                  className="mb-1.5 block text-xs font-medium text-zinc-700 dark:text-zinc-300"
                >
                  {t("waterLabel")}
                </label>
                <select
                  id="quiz-water"
                  value={quiz.waterIntake}
                  onChange={(e) =>
                    setQuiz((q) => ({ ...q, waterIntake: e.target.value }))
                  }
                  className="h-10 w-full rounded-lg border border-zinc-300 bg-zinc-50 px-3 text-sm text-zinc-950 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none dark:border-white/10 dark:bg-[#09090b] dark:text-zinc-100"
                >
                  <option value="<1.5 L/day">{t("quizOptions.waterLow")}</option>
                  <option value="1.5–2.5 L/day">{t("quizOptions.waterMedium")}</option>
                  <option value="3+ L/day">{t("quizOptions.waterHigh")}</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="quiz-sodium"
                  className="mb-1.5 block text-xs font-medium text-zinc-700 dark:text-zinc-300"
                >
                  {t("sodiumLabel")}
                </label>
                <select
                  id="quiz-sodium"
                  value={quiz.sodiumLevel}
                  onChange={(e) =>
                    setQuiz((q) => ({ ...q, sodiumLevel: e.target.value }))
                  }
                  className="h-10 w-full rounded-lg border border-zinc-300 bg-zinc-50 px-3 text-sm text-zinc-950 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none dark:border-white/10 dark:bg-[#09090b] dark:text-zinc-100"
                >
                  <option value="Low (whole foods)">{t("quizOptions.sodiumLow")}</option>
                  <option value="Moderate">{t("quizOptions.sodiumMedium")}</option>
                  <option value="High (takeout / salty snacks)">
                    {t("quizOptions.sodiumHigh")}
                  </option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="quiz-sleep"
                  className="mb-1.5 block text-xs font-medium text-zinc-700 dark:text-zinc-300"
                >
                  {t("sleepLabel")}
                </label>
                <select
                  id="quiz-sleep"
                  value={quiz.sleepHours}
                  onChange={(e) =>
                    setQuiz((q) => ({ ...q, sleepHours: e.target.value }))
                  }
                  className="h-10 w-full rounded-lg border border-zinc-300 bg-zinc-50 px-3 text-sm text-zinc-950 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none dark:border-white/10 dark:bg-[#09090b] dark:text-zinc-100"
                >
                  <option value="<6 hours">{t("quizOptions.sleepLow")}</option>
                  <option value="6–7 hours">{t("quizOptions.sleepMedium")}</option>
                  <option value="7.5–9 hours">{t("quizOptions.sleepHigh")}</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="quiz-priority"
                  className="mb-1.5 block text-xs font-medium text-zinc-700 dark:text-zinc-300"
                >
                  {t("debloatPriorityLabel")}
                </label>
                <select
                  id="quiz-priority"
                  value={quiz.debloatPriority}
                  onChange={(e) =>
                    setQuiz((q) => ({ ...q, debloatPriority: e.target.value }))
                  }
                  className="h-10 w-full rounded-lg border border-zinc-300 bg-zinc-50 px-3 text-sm text-zinc-950 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none dark:border-white/10 dark:bg-[#09090b] dark:text-zinc-100"
                >
                  <option value="Flush morning facial bloat & sharpen jawline">
                    {t("quizOptions.priorityJawline")}
                  </option>
                  <option value="Reduce under-eye puffiness & dark circles">
                    {t("quizOptions.priorityEyes")}
                  </option>
                  <option value="Clear skin & lean definition">
                    {t("quizOptions.prioritySkin")}
                  </option>
                  <option value="Optimize haircut, brows & facial framing">
                    {t("quizOptions.priorityGrooming")}
                  </option>
                </select>
              </div>

              <div className="sm:col-span-2 flex flex-wrap items-center gap-3">
                <button
                  type="submit"
                  disabled={generating || !currentScan}
                  className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-[#D4AF37] px-6 text-sm font-semibold text-[#0A0B0E] transition-colors hover:bg-[#E5C158] disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none"
                >
                  {generating ? (
                    <>
                      <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
                      <span>{t("generating")}</span>
                    </>
                  ) : (
                    <>
                      <Utensils aria-hidden="true" className="h-4 w-4" />
                      <span>{t("generatePlan")}</span>
                    </>
                  )}
                </button>
                {!currentScan ? (
                  <p className="text-xs text-zinc-600 dark:text-zinc-400">
                    {t("runScanFirst")}
                  </p>
                ) : null}
              </div>
            </form>

            {error ? (
              <p className="mt-3 text-xs text-red-600 dark:text-red-400" aria-live="polite">
                {error}
              </p>
            ) : null}

            {latestSavedReport ? (
              <div className="mt-8 space-y-6 border-t border-zinc-200 pt-6 dark:border-white/10">
                <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-5 dark:border-white/10 dark:bg-white/[0.02]">
                  <h3 className="font-mono text-xs font-semibold text-[#8B670B] uppercase dark:text-[#D4AF37]">
                    {t("sections.summary")}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-zinc-800 dark:text-zinc-200">
                    {latestSavedReport.summary}
                  </p>
                </div>

                <div className="grid gap-4 md:grid-cols-3">
                  <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-5 dark:border-white/10 dark:bg-white/[0.02]">
                    <h4 className="font-semibold text-zinc-950 dark:text-zinc-100">
                      {t("sections.harmony")}
                    </h4>
                    <ul className="mt-3 space-y-2 text-sm text-zinc-700 dark:text-zinc-300">
                      {latestSavedReport.facialStructureAndHarmony.map((item, i) => (
                        <li key={i} className="flex gap-2">
                          <span className="text-[#9E7812] dark:text-[#D4AF37]">•</span>
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-5 dark:border-white/10 dark:bg-white/[0.02]">
                    <h4 className="font-semibold text-zinc-950 dark:text-zinc-100">
                      {t("sections.haircut")}
                    </h4>
                    <ul className="mt-3 space-y-2 text-sm text-zinc-700 dark:text-zinc-300">
                      {latestSavedReport.haircutAndGrooming.map((item, i) => (
                        <li key={i} className="flex gap-2">
                          <span className="text-[#9E7812] dark:text-[#D4AF37]">•</span>
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-5 dark:border-white/10 dark:bg-white/[0.02]">
                    <h4 className="font-semibold text-zinc-950 dark:text-zinc-100">
                      {t("sections.skincare")}
                    </h4>
                    <ul className="mt-3 space-y-2 text-sm text-zinc-700 dark:text-zinc-300">
                      {latestSavedReport.skincareProtocol.map((item, i) => (
                        <li key={i} className="flex gap-2">
                          <span className="text-[#9E7812] dark:text-[#D4AF37]">•</span>
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="grid gap-4 md:grid-cols-3">
                  <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-5 dark:border-emerald-500/25 dark:bg-emerald-500/5">
                    <h4 className="font-semibold text-emerald-800 dark:text-emerald-300">
                      {t("sections.eat")}
                    </h4>
                    <ul className="mt-3 space-y-1.5 text-sm text-zinc-800 dark:text-zinc-300">
                      {latestSavedReport.dietAndDebloating.eat.map((item, i) => (
                        <li key={i}>+ {item}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-5 dark:border-red-500/25 dark:bg-red-500/5">
                    <h4 className="font-semibold text-red-800 dark:text-red-300">
                      {t("sections.avoid")}
                    </h4>
                    <ul className="mt-3 space-y-1.5 text-sm text-zinc-800 dark:text-zinc-300">
                      {latestSavedReport.dietAndDebloating.avoid.map((item, i) => (
                        <li key={i}>− {item}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-5 dark:border-white/10 dark:bg-white/[0.02]">
                    <h4 className="font-semibold text-zinc-950 dark:text-zinc-100">
                      {t("sections.habits")}
                    </h4>
                    <ul className="mt-3 space-y-1.5 text-sm text-zinc-700 dark:text-zinc-300">
                      {latestSavedReport.dietAndDebloating.dailyHabits.map(
                        (item, i) => (
                          <li key={i}>• {item}</li>
                        )
                      )}
                    </ul>
                  </div>
                </div>

                <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-5 dark:border-white/10 dark:bg-white/[0.02]">
                  <h4 className="font-semibold text-zinc-950 dark:text-zinc-100">
                    {t("sections.checklist")}
                  </h4>
                  <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                    {latestSavedReport.thirtyDayChecklist.map((step, i) => (
                      <li
                        key={i}
                        className="flex items-start gap-2 text-sm text-zinc-700 dark:text-zinc-300"
                      >
                        <CheckCircle2
                          aria-hidden="true"
                          className="mt-0.5 h-4 w-4 shrink-0 text-[#9E7812] dark:text-[#D4AF37]"
                        />
                        <span>{step}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            ) : null}
          </div>
        )}

        {userEmail ? (
          <div className="rounded-2xl border border-zinc-200 bg-white p-5 sm:p-6 dark:border-white/10 dark:bg-[#0A0B0E]">
            <h3 className="text-base font-semibold text-zinc-950 dark:text-zinc-100">
              {t("historyTitle")}
            </h3>
            {savedScans.length === 0 ? (
              <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
                {t("noHistory")}
              </p>
            ) : (
              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {savedScans.slice(0, 8).map((row) => {
                  const rawPsl = Number(row.psl_score);
                  const tenVal = pslToTenScale(rawPsl).toFixed(1);
                  const pctVal = pslToPercentIndex(rawPsl);
                  return (
                    <div
                      key={String(row.id)}
                      className="rounded-xl border border-zinc-200 bg-zinc-50 p-3.5 dark:border-white/10 dark:bg-white/[0.02]"
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="font-mono text-xl font-bold text-[#8B670B] tabular-nums dark:text-[#D4AF37]">
                          {tenVal} / 10 · {pctVal}%
                        </span>
                        <span className="font-mono text-[11px] text-zinc-500 uppercase">
                          {getTierLabel(classifyTier(rawPsl))}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">
                        {new Intl.DateTimeFormat(locale, {
                          dateStyle: "medium",
                        }).format(new Date(String(row.created_at)))}
                      </p>
                    </div>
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
