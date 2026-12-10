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
import { pslToPercentIndex, pslToTenScale } from "@/lib/psl-engine";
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
  onReportCreated: (report: CoachingReport) => void;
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
  onReportCreated,
}: CoachingPanelProps) {
  const t = useTranslations("coaching");
  const locale = useLocale();

  const [paying, setPaying] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeReport, setActiveReport] = useState<CoachingReport | null>(null);

  const [quiz, setQuiz] = useState<DietQuizAnswers>({
    sleepHours: "6–7 hours",
    waterIntake: "1.5–2.5 L/day",
    sodiumLevel: "Moderate",
    bodyFatEstimate: "Slightly bloated / 16–20%",
    primaryGoal: "Reduce facial bloat & sharpen jawline",
    skinType: "Combination",
  });

  const handleCheckout = async () => {
    if (!userEmail) {
      onRequireAuthForUnlock();
      return;
    }

    setPaying(true);
    setError(null);

    try {
      const loaded = await loadRazorpayScript();
      if (!loaded || !window.Razorpay) {
        throw new Error("Could not load Razorpay Checkout script.");
      }

      const res = await fetch("/api/payments/create-order", {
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

      if (!res.ok || !data.orderId || !data.keyId) {
        throw new Error(data.error || "Unable to create Razorpay order.");
      }

      const rzp = new window.Razorpay({
        key: data.keyId,
        amount: data.amount,
        currency: data.currency,
        name: "Free PSL Ratings",
        description: "AI #2 Personal Looksmaxxing Coaching + Unlimited Scans",
        order_id: data.orderId,
        prefill: {
          email: userEmail,
        },
        theme: {
          color: "#f5c451",
        },
        handler: () => {
          // Webhook unlocks profiles.is_pro -> Supabase Realtime updates isPro live
          setPaying(false);
        },
        modal: {
          ondismiss: () => setPaying(false),
        },
      });

      rzp.open();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Payment error.");
      setPaying(false);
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
        error?: string;
      };

      if (!res.ok || !data.report) {
        throw new Error(data.error || "Failed to generate coaching plan.");
      }

      setActiveReport(data.report);
      onReportCreated(data.report);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Coaching error.");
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
                  <span>STAGE 2 · GEMINI-4-HYDROGEN + RAZORPAY</span>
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
                disabled={paying}
                onClick={handleCheckout}
                className="inline-flex h-12 shrink-0 items-center justify-center gap-2 rounded-full bg-[#f5c451] px-7 text-sm font-semibold text-[#09090b] transition-colors hover:bg-[#e5b842] disabled:opacity-60 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
              >
                {paying ? (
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
            <div className="flex items-center gap-2 font-mono text-xs text-[#f5c451]">
              <Sparkles aria-hidden="true" className="h-4 w-4" />
              <span>AI #2 PERSONAL COACHING ENGINE</span>
            </div>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-zinc-50">
              {t("quizTitle")}
            </h2>
            <p className="mt-1 text-sm text-zinc-400">{t("quizSubtitle")}</p>

            <form
              onSubmit={handleGenerateCoaching}
              className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
            >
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
                  <option value="<6 hours">&lt;6 hours</option>
                  <option value="6–7 hours">6–7 hours</option>
                  <option value="7.5–9 hours">7.5–9 hours</option>
                </select>
              </div>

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
                  <option value="<1.5 L/day">&lt;1.5 L/day</option>
                  <option value="1.5–2.5 L/day">1.5–2.5 L/day</option>
                  <option value="3+ L/day">3+ L/day</option>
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
                  <option value="Low (whole foods)">Low (whole foods)</option>
                  <option value="Moderate">Moderate</option>
                  <option value="High (takeout / salty snacks)">
                    High (takeout / salty snacks)
                  </option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="quiz-bf"
                  className="mb-1.5 block text-xs font-medium text-zinc-300"
                >
                  {t("bodyFatLabel")}
                </label>
                <select
                  id="quiz-bf"
                  value={quiz.bodyFatEstimate}
                  onChange={(e) =>
                    setQuiz((q) => ({ ...q, bodyFatEstimate: e.target.value }))
                  }
                  className="h-10 w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3 text-sm text-zinc-100 focus-visible:ring-2 focus-visible:ring-[#f5c451] focus-visible:outline-none"
                >
                  <option value="Lean / <13%">Lean / &lt;13%</option>
                  <option value="Slightly bloated / 16–20%">
                    Slightly bloated / 16–20%
                  </option>
                  <option value="Higher fullness / 21%+">
                    Higher fullness / 21%+
                  </option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="quiz-goal"
                  className="mb-1.5 block text-xs font-medium text-zinc-300"
                >
                  {t("goalLabel")}
                </label>
                <select
                  id="quiz-goal"
                  value={quiz.primaryGoal}
                  onChange={(e) =>
                    setQuiz((q) => ({ ...q, primaryGoal: e.target.value }))
                  }
                  className="h-10 w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3 text-sm text-zinc-100 focus-visible:ring-2 focus-visible:ring-[#f5c451] focus-visible:outline-none"
                >
                  <option value="Reduce facial bloat & sharpen jawline">
                    Reduce facial bloat &amp; sharpen jawline
                  </option>
                  <option value="Clear skin & fix under-eye circles">
                    Clear skin &amp; fix under-eye circles
                  </option>
                  <option value="Optimize haircut, brows & facial framing">
                    Optimize haircut, brows &amp; facial framing
                  </option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="quiz-skin"
                  className="mb-1.5 block text-xs font-medium text-zinc-300"
                >
                  {t("skinLabel")}
                </label>
                <select
                  id="quiz-skin"
                  value={quiz.skinType}
                  onChange={(e) =>
                    setQuiz((q) => ({ ...q, skinType: e.target.value }))
                  }
                  className="h-10 w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3 text-sm text-zinc-100 focus-visible:ring-2 focus-visible:ring-[#f5c451] focus-visible:outline-none"
                >
                  <option value="Oily / Acne-prone">Oily / Acne-prone</option>
                  <option value="Combination">Combination</option>
                  <option value="Dry / Sensitive">Dry / Sensitive</option>
                </select>
              </div>

              <div className="sm:col-span-2 lg:col-span-3">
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
                          {String(row.tier_key).replace(/_/g, " ")}
                        </span>
                      </div>
                      <p className="mt-0.5 font-mono text-[10px] text-zinc-500 tabular-nums">
                        PSL {rawPsl.toFixed(2)} / 8.00
                      </p>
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
