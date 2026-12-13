"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  Award,
  Check,
  CheckCircle2,
  Crown,
  Droplets,
  Dumbbell,
  Eye,
  FileText,
  History,
  Loader2,
  Lock,
  Moon,
  ScanFace,
  Scissors,
  ShieldCheck,
  Sparkles,
  Sun,
  TrendingDown,
  TrendingUp,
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
  PslTierKey,
  ScaleMode,
  ZoneVisualFeedback,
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
  proPlan?: string | null;
  proExpiresAt?: string | null;
  serverCurrency?: BillingCurrency | null;
  savedScans: Array<Record<string, unknown>>;
  reports: Array<Record<string, unknown>>;
  upgradeModalOpen: boolean;
  onCloseUpgradeModal: () => void;
  onRequireAuthForUnlock: () => void;
  onPaymentVerified: (info?: {
    planId?: ProPlanId;
    proExpiresAt?: string | null;
  }) => void;
  onReportCreated: (report: CoachingReport, savedScanId?: string | null) => void;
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

function PercentileBellCurveCard({
  tenScore,
  percentile,
  tierKey,
  scaleMode,
  summary,
}: {
  tenScore: number;
  percentile: number;
  tierKey: PslTierKey;
  scaleMode: ScaleMode;
  summary: string;
}) {
  const t = useTranslations("coaching");
  const topPercent = Math.max(0.1, 100 - percentile).toFixed(1);
  const tierLabel = getTierLabel(tierKey, scaleMode);

  // Build SVG Gaussian bell curve across 0..10 (mean 5.0, sigma 1.25)
  const { curvePath, areaPath, markerX, markerY } = useMemo(() => {
    const svgW = 600;
    const padX = 24;
    const baseY = 148;
    const amp = 114;
    const mean = 5.0;
    const sigma = 1.25;

    const toX = (s: number) =>
      padX + (Math.min(10, Math.max(0, s)) / 10) * (svgW - padX * 2);
    const gaussianY = (s: number) => {
      const z = (s - mean) / sigma;
      return baseY - amp * Math.exp(-0.5 * z * z);
    };

    const pts: string[] = [];
    const fillPts: string[] = [`M ${toX(0).toFixed(1)} ${baseY}`];
    const clampedScore = Math.min(10, Math.max(0, tenScore));

    for (let s = 0; s <= 10.001; s += 0.2) {
      const px = toX(s).toFixed(1);
      const py = gaussianY(s).toFixed(1);
      pts.push(`${s === 0 ? "M" : "L"} ${px} ${py}`);
      if (s <= clampedScore + 0.05) {
        fillPts.push(`L ${px} ${py}`);
      }
    }

    const mx = toX(clampedScore);
    const my = gaussianY(clampedScore);
    fillPts.push(`L ${mx.toFixed(1)} ${my.toFixed(1)}`);
    fillPts.push(`L ${mx.toFixed(1)} ${baseY} Z`);

    return {
      curvePath: pts.join(" "),
      areaPath: fillPts.join(" "),
      markerX: mx,
      markerY: my,
    };
  }, [tenScore]);

  return (
    <div className="rounded-2xl border border-[#D4AF37]/35 bg-gradient-to-br from-[#D4AF37]/[0.08] via-zinc-50 to-white p-5 sm:p-6 dark:border-[#D4AF37]/30 dark:from-[#D4AF37]/[0.08] dark:via-[#0D0F14] dark:to-[#0A0B0E]">
      <div className="grid items-center gap-6 lg:grid-cols-[1fr_1.2fr]">
        <div className="space-y-3">
          <div className="inline-flex items-center gap-2 rounded-full border border-[#D4AF37]/40 bg-[#D4AF37]/15 px-3 py-1 font-mono text-[11px] font-semibold text-[#8B670B] uppercase dark:text-[#F6D365]">
            <Crown aria-hidden="true" className="h-3.5 w-3.5" />
            <span>{t("bellCurve.eyebrow")}</span>
          </div>

          <div className="flex flex-wrap items-baseline gap-3">
            <span className="font-mono text-3xl font-bold tracking-tight text-zinc-950 tabular-nums sm:text-4xl dark:text-[#F6D365]">
              {t("bellCurve.topBadge", { topPercent })}
            </span>
            <span className="rounded-full border border-zinc-300 bg-white px-2.5 py-0.5 font-mono text-xs font-semibold text-zinc-900 dark:border-white/15 dark:bg-white/[0.06] dark:text-zinc-100">
              {tenScore.toFixed(1)} / 10 · {tierLabel}
            </span>
          </div>

          <p className="text-sm leading-relaxed text-zinc-700 dark:text-zinc-300">
            {summary}
          </p>
        </div>

        <div className="rounded-xl border border-zinc-200 bg-white/90 p-3 dark:border-white/10 dark:bg-[#07080B]">
          <svg
            viewBox="0 0 600 182"
            role="img"
            aria-label={t("bellCurve.eyebrow")}
            className="h-auto w-full overflow-visible"
          >
            <defs>
              <linearGradient id="fprBellFill" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#D4AF37" stopOpacity="0.12" />
                <stop offset="100%" stopColor="#F6D365" stopOpacity="0.42" />
              </linearGradient>
              <filter id="fprMarkerGlow" x="-50%" y="-50%" width="200%" height="200%">
                <feGaussianBlur stdDeviation="4" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {/* Baseline */}
            <line
              x1="24"
              y1="148"
              x2="576"
              y2="148"
              stroke="currentColor"
              className="text-zinc-300 dark:text-white/15"
              strokeWidth="1.5"
            />

            {/* Filled percentile area */}
            <path d={areaPath} fill="url(#fprBellFill)" />

            {/* Curve outline */}
            <path
              d={curvePath}
              fill="none"
              stroke="#D4AF37"
              strokeWidth="2.5"
              strokeLinecap="round"
            />

            {/* Vertical guide + glowing marker */}
            <line
              x1={markerX}
              y1={markerY}
              x2={markerX}
              y2="148"
              stroke="#D4AF37"
              strokeWidth="1.5"
              strokeDasharray="4 4"
            />
            <circle
              cx={markerX}
              cy={markerY}
              r="11"
              fill="#F6D365"
              fillOpacity="0.28"
            />
            <circle
              cx={markerX}
              cy={markerY}
              r="5.5"
              fill="#F6D365"
              stroke="#0A0B0E"
              strokeWidth="1.5"
              filter="url(#fprMarkerGlow)"
            />

            {/* Callout pill near marker */}
            <g
              transform={`translate(${Math.min(
                492,
                Math.max(54, markerX)
              )}, ${Math.max(18, markerY - 22)})`}
            >
              <rect
                x="-46"
                y="-11"
                width="92"
                height="20"
                rx="10"
                fill="#D4AF37"
              />
              <text
                x="0"
                y="3"
                textAnchor="middle"
                fontSize="10.5"
                fontWeight="700"
                fontFamily="ui-monospace, monospace"
                fill="#0A0B0E"
              >
                {tenScore.toFixed(1)} / 10
              </text>
            </g>

            {/* X-axis markers */}
            {[
              { s: 3.1, label: "LTN" },
              { s: 5.0, label: "Avg" },
              { s: 6.9, label: "Chadlite" },
              { s: 8.5, label: "Chad" },
              { s: 9.6, label: "9.6+" },
            ].map((tick) => {
              const tx = 24 + (tick.s / 10) * (600 - 48);
              return (
                <g key={tick.label} transform={`translate(${tx}, 166)`}>
                  <text
                    textAnchor="middle"
                    fontSize="10"
                    fontFamily="ui-monospace, monospace"
                    className="fill-zinc-500 dark:fill-zinc-400"
                  >
                    {tick.label}
                  </text>
                </g>
              );
            })}
          </svg>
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
  upgradeModalOpen,
  onCloseUpgradeModal,
  onRequireAuthForUnlock,
  onPaymentVerified,
  onReportCreated,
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
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeReport, setActiveReport] = useState<CoachingReport | null>(null);
  const [checkedRoutine, setCheckedRoutine] = useState<Record<string, boolean>>({});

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
    sleepAndHydration: "6–7h sleep · 1.5–2.5L water · mild morning puffiness",
    skinAndInflammation: "Combination skin · occasional blemishes or uneven tone",
    bodyCompositionAndJaw: "Moderate fullness (15–20% BF) · 2–3 workouts/wk",
    dietAndRestrictions: "Standard diet · moderate salt & sugar intake",
  });

  const activePlanTitle =
    proPlan === "pro_1m"
      ? t("plans.pro_1m.title")
      : proPlan === "pro_1y"
        ? t("plans.pro_1y.title")
        : proPlan === "pro_lifetime"
          ? t("plans.pro_lifetime.title")
          : "FPR+ PRO";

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

  const handleGenerateGuide = async (e: FormEvent) => {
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
      setCheckedRoutine({});
      onReportCreated(data.report, data.scanDbId ?? currentScanDbId);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("errors.coachingFailed"));
    } finally {
      setGenerating(false);
    }
  };

  // Resolve active report: explicit generated/selected report, or matching report for active scan, or latest saved report
  const matchedScanReport = useMemo(() => {
    if (currentScanDbId) {
      const hit = reports.find((r) => String(r.scan_id) === currentScanDbId);
      if (hit?.report_json) return hit.report_json as CoachingReport;
    }
    return (reports[0]?.report_json as CoachingReport | undefined) || null;
  }, [reports, currentScanDbId]);

  const latestSavedReport = activeReport || matchedScanReport;

  // Match telemetry for Bell Curve card
  const bellCurveTarget = useMemo(() => {
    if (currentScan) {
      return {
        tenScore: currentScan.tenScore ?? pslToTenScale(currentScan.pslScore),
        percentile: currentScan.percentile,
        tierKey: currentScan.tierKey,
        scaleMode: currentScan.scaleMode,
      };
    }
    const linkedScan = latestSavedReport?.scanId
      ? savedScans.find((s) => String(s.id) === latestSavedReport.scanId)
      : savedScans[0];
    if (linkedScan) {
      const psl = Number(linkedScan.psl_score) || 4.5;
      return {
        tenScore: pslToTenScale(psl),
        percentile: Number(linkedScan.percentile) || 50,
        tierKey: (String(linkedScan.tier_key || classifyTier(psl)) as PslTierKey),
        scaleMode: (linkedScan.scale_mode === "feminine" ? "feminine" : "masculine") as ScaleMode,
      };
    }
    return {
      tenScore: 6.2,
      percentile: 82,
      tierKey: "htn" as PslTierKey,
      scaleMode: "masculine" as ScaleMode,
    };
  }, [currentScan, latestSavedReport, savedScans]);

  // Normalize zone breakdown across new structured reports and any older saved rows
  const normalizedZones = useMemo(() => {
    if (!latestSavedReport) return null;
    if (latestSavedReport.zones) return latestSavedReport.zones;
    const legacyHarmony = latestSavedReport.facialStructureAndHarmony || [];
    const legacyHair = latestSavedReport.haircutAndGrooming || [];
    const legacySkin = latestSavedReport.skincareProtocol || [];
    return {
      eyesAndBrows: {
        halos: (currentScan?.halos || []).slice(0, 2),
        fixes: legacyHarmony.slice(0, 2),
      },
      jawAndNeck: {
        halos: [],
        fixes: legacyHarmony.slice(2, 4),
      },
      skinAndUnderEyes: {
        halos: [],
        fixes: legacySkin,
      },
      hairAndGrooming: {
        halos: [],
        fixes: legacyHair,
      },
    };
  }, [latestSavedReport, currentScan]);

  const normalizedRoutine = useMemo(() => {
    if (!latestSavedReport) return null;
    if (latestSavedReport.routine) return latestSavedReport.routine;
    const list = latestSavedReport.thirtyDayChecklist || [];
    return {
      morning: list.slice(0, Math.ceil(list.length / 2)),
      night: list.slice(Math.ceil(list.length / 2)),
    };
  }, [latestSavedReport]);

  const reportScanIds = useMemo(
    () => new Set(reports.map((r) => String(r.scan_id))),
    [reports]
  );

  const handleOpenSavedCard = (row: Record<string, unknown>) => {
    onSelectSavedScan(row);
    const linked = reports.find((r) => String(r.scan_id) === String(row.id));
    if (linked?.report_json) {
      setActiveReport(linked.report_json as CoachingReport);
    } else {
      setActiveReport(null);
    }
    document.getElementById("scanner")?.scrollIntoView({ behavior: "smooth" });
  };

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
          <div className="space-y-8 rounded-2xl border border-[#D4AF37]/30 bg-white p-6 shadow-sm sm:p-8 dark:border-[#D4AF37]/30 dark:bg-[#0A0B0E]">
            {/* FPR+ PRO Header Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 pb-5 dark:border-white/10">
              <div>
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
                </div>
                <h2 className="mt-3 text-2xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
                  {t("quizTitle")}
                </h2>
                <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
                  {t("quizSubtitle")}
                </p>
              </div>

              <span className="rounded-full border border-[#D4AF37]/40 bg-[#D4AF37]/10 px-3 py-1 font-mono text-[11px] font-medium text-[#8B670B] dark:text-[#D4AF37]">
                {t("proBenefitsTag")}
              </span>
            </div>

            {/* 4-Step Personal Health & De-Bloating Quiz Cards */}
            <form onSubmit={handleGenerateGuide} className="space-y-5">
              <div className="grid gap-4 sm:grid-cols-2">
                {/* Step 01: Sleep & Hydration */}
                <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-4 dark:border-white/10 dark:bg-white/[0.02]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-zinc-200 bg-white text-[#9E7812] dark:border-white/10 dark:bg-white/[0.04] dark:text-[#D4AF37]">
                        <Droplets aria-hidden="true" className="h-3.5 w-3.5" />
                      </span>
                      <span>{t("healthQuiz.step1Title")}</span>
                    </span>
                    <span className="font-mono text-[10px] text-zinc-400">01</span>
                  </div>
                  <p className="mt-1.5 text-xs text-zinc-600 dark:text-zinc-400">
                    {t("healthQuiz.step1Desc")}
                  </p>
                  <select
                    id="quiz-sleep-hydration"
                    aria-label={t("healthQuiz.step1Title")}
                    value={quiz.sleepAndHydration}
                    onChange={(e) =>
                      setQuiz((q) => ({ ...q, sleepAndHydration: e.target.value }))
                    }
                    className="mt-3 h-10 w-full rounded-lg border border-zinc-300 bg-white px-3 text-sm text-zinc-950 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none dark:border-white/10 dark:bg-[#09090b] dark:text-zinc-100"
                  >
                    <option value="<6h sleep · <1.5L water · noticeable morning puffiness">
                      {t("healthQuiz.s1Opt1")}
                    </option>
                    <option value="6–7h sleep · 1.5–2.5L water · mild morning puffiness">
                      {t("healthQuiz.s1Opt2")}
                    </option>
                    <option value="7.5–9h sleep · 3L+ water · minimal facial puffiness">
                      {t("healthQuiz.s1Opt3")}
                    </option>
                  </select>
                </div>

                {/* Step 02: Skin & Inflammation */}
                <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-4 dark:border-white/10 dark:bg-white/[0.02]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-zinc-200 bg-white text-[#9E7812] dark:border-white/10 dark:bg-white/[0.04] dark:text-[#D4AF37]">
                        <Sparkles aria-hidden="true" className="h-3.5 w-3.5" />
                      </span>
                      <span>{t("healthQuiz.step2Title")}</span>
                    </span>
                    <span className="font-mono text-[10px] text-zinc-400">02</span>
                  </div>
                  <p className="mt-1.5 text-xs text-zinc-600 dark:text-zinc-400">
                    {t("healthQuiz.step2Desc")}
                  </p>
                  <select
                    id="quiz-skin-inflammation"
                    aria-label={t("healthQuiz.step2Title")}
                    value={quiz.skinAndInflammation}
                    onChange={(e) =>
                      setQuiz((q) => ({ ...q, skinAndInflammation: e.target.value }))
                    }
                    className="mt-3 h-10 w-full rounded-lg border border-zinc-300 bg-white px-3 text-sm text-zinc-950 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none dark:border-white/10 dark:bg-[#09090b] dark:text-zinc-100"
                  >
                    <option value="Oily skin · active acne or clogged pores">
                      {t("healthQuiz.s2Opt1")}
                    </option>
                    <option value="Combination skin · occasional blemishes or uneven tone">
                      {t("healthQuiz.s2Opt2")}
                    </option>
                    <option value="Under-eye dark circles · vascular shadowing or thin skin">
                      {t("healthQuiz.s2Opt3")}
                    </option>
                    <option value="Dry or sensitive · facial redness or irritation">
                      {t("healthQuiz.s2Opt4")}
                    </option>
                  </select>
                </div>

                {/* Step 03: Body Composition & Jawline */}
                <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-4 dark:border-white/10 dark:bg-white/[0.02]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-zinc-200 bg-white text-[#9E7812] dark:border-white/10 dark:bg-white/[0.04] dark:text-[#D4AF37]">
                        <Dumbbell aria-hidden="true" className="h-3.5 w-3.5" />
                      </span>
                      <span>{t("healthQuiz.step3Title")}</span>
                    </span>
                    <span className="font-mono text-[10px] text-zinc-400">03</span>
                  </div>
                  <p className="mt-1.5 text-xs text-zinc-600 dark:text-zinc-400">
                    {t("healthQuiz.step3Desc")}
                  </p>
                  <select
                    id="quiz-body-jaw"
                    aria-label={t("healthQuiz.step3Title")}
                    value={quiz.bodyCompositionAndJaw}
                    onChange={(e) =>
                      setQuiz((q) => ({ ...q, bodyCompositionAndJaw: e.target.value }))
                    }
                    className="mt-3 h-10 w-full rounded-lg border border-zinc-300 bg-white px-3 text-sm text-zinc-950 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none dark:border-white/10 dark:bg-[#09090b] dark:text-zinc-100"
                  >
                    <option value="Higher fullness (21%+ BF) · 0–1 workouts/wk">
                      {t("healthQuiz.s3Opt1")}
                    </option>
                    <option value="Moderate fullness (15–20% BF) · 2–3 workouts/wk">
                      {t("healthQuiz.s3Opt2")}
                    </option>
                    <option value="Lean (<14% BF) · 4+ workouts/wk">
                      {t("healthQuiz.s3Opt3")}
                    </option>
                  </select>
                </div>

                {/* Step 04: Diet & Restrictions */}
                <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-4 dark:border-white/10 dark:bg-white/[0.02]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-zinc-200 bg-white text-[#9E7812] dark:border-white/10 dark:bg-white/[0.04] dark:text-[#D4AF37]">
                        <Utensils aria-hidden="true" className="h-3.5 w-3.5" />
                      </span>
                      <span>{t("healthQuiz.step4Title")}</span>
                    </span>
                    <span className="font-mono text-[10px] text-zinc-400">04</span>
                  </div>
                  <p className="mt-1.5 text-xs text-zinc-600 dark:text-zinc-400">
                    {t("healthQuiz.step4Desc")}
                  </p>
                  <select
                    id="quiz-diet-restrictions"
                    aria-label={t("healthQuiz.step4Title")}
                    value={quiz.dietAndRestrictions}
                    onChange={(e) =>
                      setQuiz((q) => ({ ...q, dietAndRestrictions: e.target.value }))
                    }
                    className="mt-3 h-10 w-full rounded-lg border border-zinc-300 bg-white px-3 text-sm text-zinc-950 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none dark:border-white/10 dark:bg-[#09090b] dark:text-zinc-100"
                  >
                    <option value="Standard diet · high salt & processed takeout">
                      {t("healthQuiz.s4Opt1")}
                    </option>
                    <option value="Standard diet · moderate salt & sugar intake">
                      {t("healthQuiz.s4Opt2")}
                    </option>
                    <option value="Vegetarian (no meat/fish) · de-bloating focus">
                      {t("healthQuiz.s4Opt3")}
                    </option>
                    <option value="Halal / No-Pork · clean high-potassium whole foods">
                      {t("healthQuiz.s4Opt4")}
                    </option>
                    <option value="Dairy-Free & low refined sugar">
                      {t("healthQuiz.s4Opt5")}
                    </option>
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="submit"
                  disabled={generating || !currentScan}
                  className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#F6D365] via-[#D4AF37] to-[#B88B22] px-6 text-sm font-semibold text-[#0A0B0E] shadow-xs transition-opacity hover:opacity-95 disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none"
                >
                  {generating ? (
                    <>
                      <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
                      <span>{t("generating")}</span>
                    </>
                  ) : (
                    <>
                      <Sparkles aria-hidden="true" className="h-4 w-4" />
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
              <p className="text-xs text-red-600 dark:text-red-400" aria-live="polite">
                {error}
              </p>
            ) : null}

            {/* Pure Visual Report Cards */}
            {latestSavedReport && normalizedZones ? (
              <div className="space-y-6 border-t border-zinc-200 pt-8 dark:border-white/10">
                {/* 1. Exact Percentile Bell Curve */}
                <PercentileBellCurveCard
                  tenScore={bellCurveTarget.tenScore}
                  percentile={bellCurveTarget.percentile}
                  tierKey={bellCurveTarget.tierKey}
                  scaleMode={bellCurveTarget.scaleMode}
                  summary={latestSavedReport.summary}
                />

                {/* 2. Zone-by-Zone Visual Breakdown (4 Cards) */}
                <div>
                  <h3 className="font-mono text-xs font-semibold tracking-wider text-[#8B670B] uppercase dark:text-[#D4AF37]">
                    {t("sections.zonesHeading")}
                  </h3>
                  <div className="mt-3 grid gap-4 md:grid-cols-2">
                    {(
                      [
                        {
                          key: "eyesAndBrows",
                          title: t("sections.zoneEyes"),
                          icon: Eye,
                          data: normalizedZones.eyesAndBrows,
                        },
                        {
                          key: "jawAndNeck",
                          title: t("sections.zoneJaw"),
                          icon: ScanFace,
                          data: normalizedZones.jawAndNeck,
                        },
                        {
                          key: "skinAndUnderEyes",
                          title: t("sections.zoneSkin"),
                          icon: Droplets,
                          data: normalizedZones.skinAndUnderEyes,
                        },
                        {
                          key: "hairAndGrooming",
                          title: t("sections.zoneHair"),
                          icon: Scissors,
                          data: normalizedZones.hairAndGrooming,
                        },
                      ] as Array<{
                        key: string;
                        title: string;
                        icon: typeof Eye;
                        data: ZoneVisualFeedback;
                      }>
                    ).map((zone) => {
                      const ZoneIcon = zone.icon;
                      return (
                        <div
                          key={zone.key}
                          className="rounded-xl border border-zinc-200 bg-zinc-50 p-5 dark:border-white/10 dark:bg-white/[0.02]"
                        >
                          <div className="flex items-center gap-2.5">
                            <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-200 bg-white text-[#9E7812] dark:border-white/10 dark:bg-white/[0.04] dark:text-[#D4AF37]">
                              <ZoneIcon aria-hidden="true" className="h-4 w-4" />
                            </span>
                            <h4 className="font-semibold text-zinc-950 dark:text-zinc-100">
                              {zone.title}
                            </h4>
                          </div>

                          <div className="mt-4 space-y-3">
                            {zone.data.halos.length > 0 ? (
                              <div>
                                <span className="inline-flex items-center rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-700 uppercase dark:text-emerald-300">
                                  {t("sections.whatsWorking")}
                                </span>
                                <ul className="mt-2 space-y-1.5 text-sm text-zinc-700 dark:text-zinc-300">
                                  {zone.data.halos.map((h, i) => (
                                    <li key={i} className="flex items-start gap-2">
                                      <Check
                                        aria-hidden="true"
                                        className="mt-1 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
                                      />
                                      <span>{h}</span>
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            ) : null}

                            {zone.data.fixes.length > 0 ? (
                              <div>
                                <span className="inline-flex items-center rounded-full border border-amber-500/40 bg-amber-500/10 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-amber-800 uppercase dark:text-[#F6D365]">
                                  {t("sections.priorityFixes")}
                                </span>
                                <ul className="mt-2 space-y-1.5 text-sm text-zinc-700 dark:text-zinc-300">
                                  {zone.data.fixes.map((f, i) => (
                                    <li key={i} className="flex items-start gap-2">
                                      <span className="font-bold text-[#9E7812] dark:text-[#F6D365]">
                                        •
                                      </span>
                                      <span>{f}</span>
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            ) : null}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* 3. Personal Health & De-Bloating Protocol ("What to Eat vs. Avoid") */}
                <div className="space-y-4">
                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/[0.06] p-5 dark:border-emerald-500/25">
                      <h4 className="flex items-center gap-2 font-semibold text-emerald-800 dark:text-emerald-300">
                        <CheckCircle2 aria-hidden="true" className="h-4 w-4" />
                        <span>{t("sections.eat")}</span>
                      </h4>
                      <ul className="mt-3 space-y-2 text-sm text-zinc-800 dark:text-zinc-200">
                        {latestSavedReport.dietAndDebloating.eat.map((item, i) => (
                          <li key={i} className="flex items-start gap-2">
                            <span className="font-bold text-emerald-600 dark:text-emerald-400">
                              +
                            </span>
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="rounded-xl border border-red-500/35 bg-red-500/[0.06] p-5 dark:border-red-500/25">
                      <h4 className="flex items-center gap-2 font-semibold text-red-800 dark:text-red-300">
                        <X aria-hidden="true" className="h-4 w-4" />
                        <span>{t("sections.avoid")}</span>
                      </h4>
                      <ul className="mt-3 space-y-2 text-sm text-zinc-800 dark:text-zinc-200">
                        {latestSavedReport.dietAndDebloating.avoid.map((item, i) => (
                          <li key={i} className="flex items-start gap-2">
                            <span className="font-bold text-red-600 dark:text-red-400">
                              −
                            </span>
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  {latestSavedReport.dietAndDebloating.dailyHabits.length > 0 ? (
                    <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-4 dark:border-white/10 dark:bg-white/[0.02]">
                      <p className="font-mono text-[11px] font-semibold text-[#8B670B] uppercase dark:text-[#D4AF37]">
                        {t("sections.habits")}
                      </p>
                      <div className="mt-2.5 flex flex-wrap gap-2">
                        {latestSavedReport.dietAndDebloating.dailyHabits.map(
                          (habit, i) => (
                            <span
                              key={i}
                              className="rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs text-zinc-800 dark:border-white/10 dark:bg-[#09090b] dark:text-zinc-200"
                            >
                              {habit}
                            </span>
                          )
                        )}
                      </div>
                    </div>
                  ) : null}
                </div>

                {/* 4. Daily Visual Routine (Morning & Night Checklist Cards) */}
                {normalizedRoutine ? (
                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-5 dark:border-white/10 dark:bg-white/[0.02]">
                      <h4 className="flex items-center gap-2 font-semibold text-zinc-950 dark:text-zinc-100">
                        <Sun
                          aria-hidden="true"
                          className="h-4 w-4 text-[#9E7812] dark:text-[#F6D365]"
                        />
                        <span>{t("sections.morningRoutine")}</span>
                      </h4>
                      <ul className="mt-3 space-y-2">
                        {normalizedRoutine.morning.map((step, i) => {
                          const key = `am-${i}`;
                          const done = Boolean(checkedRoutine[key]);
                          return (
                            <li key={key}>
                              <button
                                type="button"
                                onClick={() =>
                                  setCheckedRoutine((prev) => ({
                                    ...prev,
                                    [key]: !prev[key],
                                  }))
                                }
                                className="flex w-full items-start gap-2.5 rounded-lg p-1.5 text-start text-sm text-zinc-800 transition-colors hover:bg-zinc-200/60 dark:text-zinc-200 dark:hover:bg-white/[0.04]"
                              >
                                <span
                                  className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                                    done
                                      ? "border-[#D4AF37] bg-[#D4AF37] text-[#0A0B0E]"
                                      : "border-zinc-400 dark:border-white/25"
                                  }`}
                                >
                                  {done ? (
                                    <Check aria-hidden="true" className="h-3 w-3 stroke-[3]" />
                                  ) : null}
                                </span>
                                <span className={done ? "line-through opacity-60" : ""}>
                                  {step}
                                </span>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </div>

                    <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-5 dark:border-white/10 dark:bg-white/[0.02]">
                      <h4 className="flex items-center gap-2 font-semibold text-zinc-950 dark:text-zinc-100">
                        <Moon
                          aria-hidden="true"
                          className="h-4 w-4 text-[#9E7812] dark:text-[#F6D365]"
                        />
                        <span>{t("sections.nightRoutine")}</span>
                      </h4>
                      <ul className="mt-3 space-y-2">
                        {normalizedRoutine.night.map((step, i) => {
                          const key = `pm-${i}`;
                          const done = Boolean(checkedRoutine[key]);
                          return (
                            <li key={key}>
                              <button
                                type="button"
                                onClick={() =>
                                  setCheckedRoutine((prev) => ({
                                    ...prev,
                                    [key]: !prev[key],
                                  }))
                                }
                                className="flex w-full items-start gap-2.5 rounded-lg p-1.5 text-start text-sm text-zinc-800 transition-colors hover:bg-zinc-200/60 dark:text-zinc-200 dark:hover:bg-white/[0.04]"
                              >
                                <span
                                  className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                                    done
                                      ? "border-[#D4AF37] bg-[#D4AF37] text-[#0A0B0E]"
                                      : "border-zinc-400 dark:border-white/25"
                                  }`}
                                >
                                  {done ? (
                                    <Check aria-hidden="true" className="h-3 w-3 stroke-[3]" />
                                  ) : null}
                                </span>
                                <span className={done ? "line-through opacity-60" : ""}>
                                  {step}
                                </span>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        )}

        {/* Saved Scans History (Progress Tracking + Reopen Past Reports & Cards) */}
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
                      onClick={() => handleOpenSavedCard(row)}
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
