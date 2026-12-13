"use client";

import { useState, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  CheckCircle2,
  Crown,
  Loader2,
  Lock,
  Sparkles,
  Utensils,
} from "lucide-react";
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
  savedScans: Array<Record<string, unknown>>;
  reports: Array<Record<string, unknown>>;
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

export function CoachingPanel({
  currentScan,
  currentScanDbId,
  userEmail,
  isPro,
  savedScans,
  reports,
  onRequireAuthForUnlock,
  onPaymentVerified,
  onReportCreated,
}: CoachingPanelProps) {
  const t = useTranslations("coaching");
  const locale = useLocale();

  const [paying, setPaying] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeReport, setActiveReport] = useState<CoachingReport | null>(null);

  const [quiz, setQuiz] = useState<DietQuizAnswers>({
    waterIntake: "1.5–2.5 L/day",
    sodiumLevel: "Moderate",
    sleepHours: "6–7 hours",
    debloatPriority: "Flush morning facial bloat & sharpen jawline",
  });

  const handleCheckout = async () => {
    if (!userEmail) {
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

      const res = await fetch("/api/razorpay/create-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scanId: currentScanDbId || "",
          locale,
        }),
      });

      const data = (await res.json()) as {
        orderId?: string;
        amount?: number;
        currency?: string;
        keyId?: string;
        error?: string;
      };

      const checkoutKey = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || data.keyId;

      if (!res.ok || !data.orderId || !checkoutKey) {
        throw new Error(data.error || t("errors.createOrder"));
      }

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
          color: "#f5c451",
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
      className="scroll-mt-20 border-t border-zinc-800/80 py-14 sm:py-16"
    >
      <div className="mx-auto max-w-6xl space-y-8 px-4 sm:px-6">
        {!isPro ? (
          <div className="rounded-2xl border border-[#f5c451]/40 bg-gradient-to-br from-[#f5c451]/12 via-[#111113] to-[#111113] p-6 sm:p-8">
            <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
              <div className="max-w-2xl">
                <div className="inline-flex items-center gap-2 font-mono text-xs text-[#f5c451]">
                  <Lock aria-hidden="true" className="h-3.5 w-3.5" />
                  <span>{t("stageTag")}</span>
                </div>
                <h2 className="mt-2 text-2xl font-semibold tracking-tight text-zinc-50 text-balance">
                  {t("unlockTitle")}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-zinc-300">
                  {t("unlockDesc")}
                </p>
              </div>

              <button
                type="button"
                disabled={paying || verifying}
                onClick={handleCheckout}
                className="inline-flex h-12 shrink-0 items-center justify-center gap-2 rounded-full bg-[#f5c451] px-7 text-sm font-semibold text-[#09090b] transition-colors hover:bg-[#e5b842] disabled:opacity-60 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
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
                    <span>{t("payCta")}</span>
                  </>
                )}
              </button>
            </div>
            {error ? (
              <p className="mt-3 text-xs text-red-400" aria-live="polite">
                {error}
              </p>
            ) : null}
          </div>
        ) : (
          <div className="rounded-2xl border border-[#f5c451]/40 bg-[#111113] p-6 sm:p-8">
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs text-[#f5c451]">
              <span className="inline-flex items-center gap-2">
                <Sparkles aria-hidden="true" className="h-4 w-4" />
                <span>{t("proEngineTag")}</span>
              </span>
              <span className="rounded-full border border-[#f5c451]/35 bg-[#f5c451]/10 px-2.5 py-0.5 text-[11px]">
                {t("proBenefitsTag")}
              </span>
            </div>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-zinc-50">
              {t("quizTitle")}
            </h2>
            <p className="mt-1 text-sm text-zinc-400">{t("quizSubtitle")}</p>

            <form
              onSubmit={handleGenerateCoaching}
              className="mt-6 grid gap-4 sm:grid-cols-2"
            >
              <div>
                <label
                  htmlFor="quiz-water"
                  className="mb-1.5 block text-xs font-medium text-zinc-300"
                >
                  {t("waterLabel")}
                </label>
                <select
                  id="quiz-water"
                  value={quiz.waterIntake}
                  onChange={(e) =>
                    setQuiz((q) => ({ ...q, waterIntake: e.target.value }))
                  }
                  className="h-10 w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3 text-sm text-zinc-100 focus-visible:ring-2 focus-visible:ring-[#f5c451] focus-visible:outline-none"
                >
                  <option value="<1.5 L/day">{t("quizOptions.waterLow")}</option>
                  <option value="1.5–2.5 L/day">{t("quizOptions.waterMedium")}</option>
                  <option value="3+ L/day">{t("quizOptions.waterHigh")}</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="quiz-sodium"
                  className="mb-1.5 block text-xs font-medium text-zinc-300"
                >
                  {t("sodiumLabel")}
                </label>
                <select
                  id="quiz-sodium"
                  value={quiz.sodiumLevel}
                  onChange={(e) =>
                    setQuiz((q) => ({ ...q, sodiumLevel: e.target.value }))
                  }
                  className="h-10 w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3 text-sm text-zinc-100 focus-visible:ring-2 focus-visible:ring-[#f5c451] focus-visible:outline-none"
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
                  className="mb-1.5 block text-xs font-medium text-zinc-300"
                >
                  {t("sleepLabel")}
                </label>
                <select
                  id="quiz-sleep"
                  value={quiz.sleepHours}
                  onChange={(e) =>
                    setQuiz((q) => ({ ...q, sleepHours: e.target.value }))
                  }
                  className="h-10 w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3 text-sm text-zinc-100 focus-visible:ring-2 focus-visible:ring-[#f5c451] focus-visible:outline-none"
                >
                  <option value="<6 hours">{t("quizOptions.sleepLow")}</option>
                  <option value="6–7 hours">{t("quizOptions.sleepMedium")}</option>
                  <option value="7.5–9 hours">{t("quizOptions.sleepHigh")}</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="quiz-priority"
                  className="mb-1.5 block text-xs font-medium text-zinc-300"
                >
                  {t("debloatPriorityLabel")}
                </label>
                <select
                  id="quiz-priority"
                  value={quiz.debloatPriority}
                  onChange={(e) =>
                    setQuiz((q) => ({ ...q, debloatPriority: e.target.value }))
                  }
                  className="h-10 w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3 text-sm text-zinc-100 focus-visible:ring-2 focus-visible:ring-[#f5c451] focus-visible:outline-none"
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
                  className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-[#f5c451] px-6 text-sm font-semibold text-[#09090b] transition-colors hover:bg-[#e5b842] disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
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
                  <p className="text-xs text-zinc-400">{t("runScanFirst")}</p>
                ) : null}
              </div>
            </form>

            {error ? (
              <p className="mt-3 text-xs text-red-400" aria-live="polite">
                {error}
              </p>
            ) : null}

            {latestSavedReport ? (
              <div className="mt-8 space-y-6 border-t border-zinc-800 pt-6">
                <div className="rounded-xl border border-zinc-800 bg-[#09090b] p-5">
                  <h3 className="font-mono text-xs font-semibold text-[#f5c451] uppercase">
                    {t("sections.summary")}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-zinc-200">
                    {latestSavedReport.summary}
                  </p>
                </div>

                <div className="grid gap-4 md:grid-cols-3">
                  <div className="rounded-xl border border-zinc-800 bg-[#09090b] p-5">
                    <h4 className="font-semibold text-zinc-100">
                      {t("sections.harmony")}
                    </h4>
                    <ul className="mt-3 space-y-2 text-sm text-zinc-300">
                      {latestSavedReport.facialStructureAndHarmony.map((item, i) => (
                        <li key={i} className="flex gap-2">
                          <span className="text-[#f5c451]">•</span>
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="rounded-xl border border-zinc-800 bg-[#09090b] p-5">
                    <h4 className="font-semibold text-zinc-100">
                      {t("sections.haircut")}
                    </h4>
                    <ul className="mt-3 space-y-2 text-sm text-zinc-300">
                      {latestSavedReport.haircutAndGrooming.map((item, i) => (
                        <li key={i} className="flex gap-2">
                          <span className="text-[#f5c451]">•</span>
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="rounded-xl border border-zinc-800 bg-[#09090b] p-5">
                    <h4 className="font-semibold text-zinc-100">
                      {t("sections.skincare")}
                    </h4>
                    <ul className="mt-3 space-y-2 text-sm text-zinc-300">
                      {latestSavedReport.skincareProtocol.map((item, i) => (
                        <li key={i} className="flex gap-2">
                          <span className="text-[#f5c451]">•</span>
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="grid gap-4 md:grid-cols-3">
                  <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-5">
                    <h4 className="font-semibold text-emerald-300">
                      {t("sections.eat")}
                    </h4>
                    <ul className="mt-3 space-y-1.5 text-sm text-zinc-300">
                      {latestSavedReport.dietAndDebloating.eat.map((item, i) => (
                        <li key={i}>+ {item}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="rounded-xl border border-red-500/25 bg-red-500/5 p-5">
                    <h4 className="font-semibold text-red-300">
                      {t("sections.avoid")}
                    </h4>
                    <ul className="mt-3 space-y-1.5 text-sm text-zinc-300">
                      {latestSavedReport.dietAndDebloating.avoid.map((item, i) => (
                        <li key={i}>− {item}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="rounded-xl border border-zinc-800 bg-[#09090b] p-5">
                    <h4 className="font-semibold text-zinc-100">
                      {t("sections.habits")}
                    </h4>
                    <ul className="mt-3 space-y-1.5 text-sm text-zinc-300">
                      {latestSavedReport.dietAndDebloating.dailyHabits.map(
                        (item, i) => (
                          <li key={i}>• {item}</li>
                        )
                      )}
                    </ul>
                  </div>
                </div>

                <div className="rounded-xl border border-zinc-800 bg-[#09090b] p-5">
                  <h4 className="font-semibold text-zinc-100">
                    {t("sections.checklist")}
                  </h4>
                  <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                    {latestSavedReport.thirtyDayChecklist.map((step, i) => (
                      <li
                        key={i}
                        className="flex items-start gap-2 text-sm text-zinc-300"
                      >
                        <CheckCircle2
                          aria-hidden="true"
                          className="mt-0.5 h-4 w-4 shrink-0 text-[#f5c451]"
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
          <div className="rounded-2xl border border-zinc-800 bg-[#111113] p-5 sm:p-6">
            <h3 className="text-base font-semibold text-zinc-100">
              {t("historyTitle")}
            </h3>
            {savedScans.length === 0 ? (
              <p className="mt-2 text-sm text-zinc-400">{t("noHistory")}</p>
            ) : (
              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {savedScans.slice(0, 8).map((row) => {
                  const rawPsl = Number(row.psl_score);
                  const tenVal = pslToTenScale(rawPsl).toFixed(1);
                  const pctVal = pslToPercentIndex(rawPsl);
                  return (
                    <div
                      key={String(row.id)}
                      className="rounded-xl border border-zinc-800 bg-[#09090b] p-3.5"
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="font-mono text-xl font-bold text-[#f5c451] tabular-nums">
                          {tenVal} / 10 · {pctVal}%
                        </span>
                        <span className="font-mono text-[11px] text-zinc-500 uppercase">
                          {getTierLabel(classifyTier(rawPsl))}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-zinc-400">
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
    </section>
  );
}
