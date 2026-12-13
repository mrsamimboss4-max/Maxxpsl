"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Ban,
  Check,
  CheckCircle2,
  Crown,
  Droplets,
  Dumbbell,
  FileText,
  HelpCircle,
  History,
  Loader2,
  Lock,
  Moon,
  Scissors,
  Send,
  Sparkles,
  Sun,
  TrendingDown,
  TrendingUp,
  Utensils,
} from "lucide-react";
import { AuthModal } from "@/components/AuthModal";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { Link } from "@/i18n/navigation";
import {
  readActiveGuideScanSession,
  rebuildScanFromDbRow,
} from "@/lib/guide-session";
import {
  classifyTier,
  getTierLabel,
  pslToPercentIndex,
  pslToTenScale,
} from "@/lib/psl-engine";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import type {
  CoachingReport,
  DietQuizAnswers,
  PslScanResult,
  ReportDoubtItem,
  ReportTableData,
} from "@/types/psl";

const MAX_DAILY_PRO_REPORTS = 3;
const MAX_DOUBTS_PER_REPORT = 3;
const OTHER_VALUE = "__other__";

interface GuideWorkspaceProps {
  initialScanId?: string | null;
}

interface OptionChoice {
  value: string;
  label: string;
}

function SurveyOptionGroup({
  label,
  options,
  value,
  otherText,
  onSelect,
  onChangeOther,
  otherLabel,
  otherPlaceholder,
  columns = 1,
}: {
  label: string;
  options: OptionChoice[];
  value: string;
  otherText: string;
  onSelect: (val: string) => void;
  onChangeOther: (txt: string) => void;
  otherLabel: string;
  otherPlaceholder: string;
  columns?: 1 | 2;
}) {
  const isOther = value === OTHER_VALUE;

  return (
    <div>
      <p className="text-[11px] font-medium text-zinc-700 dark:text-zinc-300">
        {label}
      </p>
      <div
        className={`mt-1.5 grid gap-1.5 ${
          columns === 2 ? "grid-cols-2" : "grid-cols-1"
        }`}
      >
        {options.map((opt) => {
          const active = value === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              aria-pressed={active}
              onClick={() => onSelect(opt.value)}
              className={`rounded-lg border px-3 py-2 text-start text-xs transition-colors focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none ${
                active
                  ? "border-[#D4AF37] bg-[#D4AF37]/15 font-medium text-zinc-950 dark:text-zinc-50"
                  : "border-zinc-200 bg-white text-zinc-700 hover:border-zinc-300 dark:border-white/10 dark:bg-[#09090b] dark:text-zinc-300 dark:hover:border-white/25"
              }`}
            >
              {opt.label}
            </button>
          );
        })}

        <button
          type="button"
          aria-pressed={isOther}
          onClick={() => onSelect(OTHER_VALUE)}
          className={`rounded-lg border px-3 py-2 text-start text-xs transition-colors focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none ${
            columns === 2 ? "col-span-2" : ""
          } ${
            isOther
              ? "border-[#D4AF37] bg-[#D4AF37]/15 font-medium text-zinc-950 dark:text-zinc-50"
              : "border-dashed border-zinc-300 bg-white/80 text-zinc-700 hover:border-zinc-400 dark:border-white/15 dark:bg-[#09090b] dark:text-zinc-300 dark:hover:border-white/30"
          }`}
        >
          {otherLabel}
        </button>
      </div>

      {isOther ? (
        <div className="mt-2">
          <div className="flex items-center gap-2">
            <input
              type="text"
              maxLength={150}
              value={otherText}
              onChange={(e) => onChangeOther(e.target.value.slice(0, 150))}
              placeholder={otherPlaceholder}
              className="h-9 flex-1 rounded-lg border border-[#D4AF37]/50 bg-white px-3 text-xs text-zinc-950 placeholder:text-zinc-400 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none dark:bg-[#09090b] dark:text-zinc-100 dark:placeholder:text-zinc-500"
            />
            <span className="font-mono text-[10px] text-zinc-500 tabular-nums">
              {otherText.length}/150
            </span>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function isGroupComplete(val: string, otherText: string): boolean {
  if (!val) return false;
  if (val === OTHER_VALUE) return otherText.trim().length >= 2;
  return true;
}

function resolveGroupAnswer(val: string, otherText: string): string {
  if (val === OTHER_VALUE) {
    return `Other: ${otherText.trim().slice(0, 150)}`;
  }
  return val;
}

export function GuideWorkspace({ initialScanId = null }: GuideWorkspaceProps) {
  const t = useTranslations("coaching");
  const tRes = useTranslations("results");
  const locale = useLocale();

  const [loading, setLoading] = useState(true);
  const [authOpen, setAuthOpen] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [userName, setUserName] = useState<string | null>(null);
  const [userAvatarUrl, setUserAvatarUrl] = useState<string | null>(null);
  const [isPro, setIsPro] = useState(false);
  const [proPlan, setProPlan] = useState<string | null>(null);
  const [proExpiresAt, setProExpiresAt] = useState<string | null>(null);

  const [savedScans, setSavedScans] = useState<Array<Record<string, unknown>>>([]);
  const [reports, setReports] = useState<Array<Record<string, unknown>>>([]);
  const [reportsUsedTodayServer, setReportsUsedTodayServer] = useState(0);
  const [reportsUsedTodayOverride, setReportsUsedTodayOverride] = useState<
    number | null
  >(null);

  const [currentScan, setCurrentScan] = useState<PslScanResult | null>(null);
  const [currentScanDbId, setCurrentScanDbId] = useState<string | null>(
    initialScanId
  );

  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeReport, setActiveReport] = useState<CoachingReport | null>(null);
  const [checkedRoutine, setCheckedRoutine] = useState<Record<string, boolean>>(
    {}
  );

  const [doubtQuestion, setDoubtQuestion] = useState("");
  const [askingDoubt, setAskingDoubt] = useState(false);
  const [doubtError, setDoubtError] = useState<string | null>(null);

  // 5-Section Interactive Survey state (zero pre-selected defaults; every question supports "Other")
  const [surveyState, setSurveyState] = useState({
    groomingA: "",
    groomingAOther: "",
    groomingB: "",
    groomingBOther: "",
    gutA: "",
    gutAOther: "",
    gutB: "",
    gutBOther: "",
    sleepA: "",
    sleepAOther: "",
    sleepB: "",
    sleepBOther: "",
    bodyA: "",
    bodyAOther: "",
    bodyB: "",
    bodyBOther: "",
    selfDescription: "",
  });

  const refreshAccountState = useCallback(async () => {
    try {
      const res = await fetch("/api/scans", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as {
        user: {
          id: string;
          email: string;
          fullName?: string | null;
          avatarUrl?: string | null;
        } | null;
        isPro: boolean;
        proPlan?: string | null;
        proExpiresAt?: string | null;
        scans: Array<Record<string, unknown>>;
        reports: Array<Record<string, unknown>>;
        reportsUsedToday?: number;
      };

      setUserId(data.user?.id ?? null);
      setUserEmail(data.user?.email ?? null);
      setUserName(data.user?.fullName ?? null);
      setUserAvatarUrl(data.user?.avatarUrl ?? null);
      setIsPro(Boolean(data.isPro));
      setProPlan(data.proPlan ?? null);
      setProExpiresAt(data.proExpiresAt ?? null);
      setSavedScans(data.scans || []);
      setReports(data.reports || []);
      if (typeof data.reportsUsedToday === "number") {
        setReportsUsedTodayServer(data.reportsUsedToday);
      }

      const sessionStored = readActiveGuideScanSession();
      const targetDbId = initialScanId || sessionStored?.scanDbId || null;

      if (targetDbId && Array.isArray(data.scans)) {
        const hit = data.scans.find((s) => String(s.id) === targetDbId);
        if (hit) {
          const rebuilt = rebuildScanFromDbRow(hit, {
            isPro: Boolean(data.isPro),
            locale,
          });
          if (rebuilt) {
            if (
              sessionStored?.scan?.photoDataUrl &&
              (sessionStored.scanDbId === targetDbId ||
                sessionStored.scan.localId === rebuilt.localId)
            ) {
              rebuilt.photoDataUrl = sessionStored.scan.photoDataUrl;
            }
            setCurrentScan((prev) => prev || rebuilt);
            setCurrentScanDbId((prev) => prev || String(hit.id));
            return;
          }
        }
      }

      if (sessionStored?.scan) {
        setCurrentScan((prev) => prev || sessionStored.scan);
        setCurrentScanDbId((prev) => prev || sessionStored.scanDbId);
      } else if (Array.isArray(data.scans) && data.scans.length > 0) {
        const latestRow = data.scans[0];
        const rebuilt = rebuildScanFromDbRow(latestRow, {
          isPro: Boolean(data.isPro),
          locale,
        });
        if (rebuilt) {
          setCurrentScan((prev) => prev || rebuilt);
          setCurrentScanDbId((prev) => prev || String(latestRow.id));
        }
      }
    } catch {
      // Ignore transient network errors
    } finally {
      setLoading(false);
    }
  }, [initialScanId, locale]);

  useEffect(() => {
    const sessionStored = readActiveGuideScanSession();
    if (sessionStored?.scan && !initialScanId) {
      setCurrentScan(sessionStored.scan);
      setCurrentScanDbId(sessionStored.scanDbId);
    }
    refreshAccountState();
  }, [refreshAccountState, initialScanId]);

  useEffect(() => {
    if (!userId) return;
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    const channel = supabase
      .channel(`psl-guide-${userId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "coaching_reports",
          filter: `user_id=eq.${userId}`,
        },
        () => {
          refreshAccountState();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [userId, refreshAccountState]);

  const handleSignOut = async () => {
    const supabase = getSupabaseBrowserClient();
    if (supabase) await supabase.auth.signOut();
    setUserId(null);
    setUserEmail(null);
    setUserName(null);
    setUserAvatarUrl(null);
    setIsPro(false);
    setProPlan(null);
    setProExpiresAt(null);
    setSavedScans([]);
    setReports([]);
    setActiveReport(null);
  };

  const step1Done =
    isGroupComplete(surveyState.groomingA, surveyState.groomingAOther) &&
    isGroupComplete(surveyState.groomingB, surveyState.groomingBOther);
  const step2Done =
    isGroupComplete(surveyState.gutA, surveyState.gutAOther) &&
    isGroupComplete(surveyState.gutB, surveyState.gutBOther);
  const step3Done =
    isGroupComplete(surveyState.sleepA, surveyState.sleepAOther) &&
    isGroupComplete(surveyState.sleepB, surveyState.sleepBOther);
  const step4Done =
    isGroupComplete(surveyState.bodyA, surveyState.bodyAOther) &&
    isGroupComplete(surveyState.bodyB, surveyState.bodyBOther);
  const step5Done = surveyState.selfDescription.trim().length >= 3;

  const completedSurveySteps =
    (step1Done ? 1 : 0) +
    (step2Done ? 1 : 0) +
    (step3Done ? 1 : 0) +
    (step4Done ? 1 : 0) +
    (step5Done ? 1 : 0);
  const isSurveyComplete = completedSurveySteps === 5;

  const reportsUsedToday = useMemo(() => {
    const utcDayPrefix = new Date().toISOString().slice(0, 10);
    const localCount = reports.filter((r) => {
      const created = typeof r.created_at === "string" ? r.created_at : "";
      return created.slice(0, 10) === utcDayPrefix;
    }).length;
    return Math.max(
      reportsUsedTodayServer,
      localCount,
      reportsUsedTodayOverride ?? 0
    );
  }, [reports, reportsUsedTodayServer, reportsUsedTodayOverride]);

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

  const handleGenerateGuide = async (e: FormEvent) => {
    e.preventDefault();
    if (!currentScan || !isSurveyComplete || reportsRemainingToday <= 0) return;

    setGenerating(true);
    setError(null);
    setDoubtError(null);

    const quizPayload: DietQuizAnswers = {
      groomingRoutine: `${resolveGroupAnswer(
        surveyState.groomingA,
        surveyState.groomingAOther
      )} · ${resolveGroupAnswer(
        surveyState.groomingB,
        surveyState.groomingBOther
      )}`,
      gutAndBloating: `${resolveGroupAnswer(
        surveyState.gutA,
        surveyState.gutAOther
      )} · ${resolveGroupAnswer(surveyState.gutB, surveyState.gutBOther)}`,
      sleepAndHydration: `${resolveGroupAnswer(
        surveyState.sleepA,
        surveyState.sleepAOther
      )} · ${resolveGroupAnswer(
        surveyState.sleepB,
        surveyState.sleepBOther
      )}`,
      bodyCompositionAndTraining: `${resolveGroupAnswer(
        surveyState.bodyA,
        surveyState.bodyAOther
      )} · Diet: ${resolveGroupAnswer(
        surveyState.bodyB,
        surveyState.bodyBOther
      )}`,
      selfDescription: surveyState.selfDescription.trim().slice(0, 300),
    };

    try {
      const res = await fetch("/api/coaching", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scan: currentScan,
          scanDbId: currentScanDbId,
          quiz: quizPayload,
          locale,
          photoDataUrl: currentScan.photoDataUrl,
        }),
      });

      const data = (await res.json()) as {
        report?: CoachingReport;
        scanDbId?: string | null;
        reportsUsedToday?: number;
        error?: string;
      };

      if (typeof data.reportsUsedToday === "number") {
        setReportsUsedTodayOverride(data.reportsUsedToday);
      }

      if (!res.ok || !data.report) {
        throw new Error(data.error || t("errors.coachingFailed"));
      }

      if (data.scanDbId) {
        setCurrentScanDbId(data.scanDbId);
      }
      setActiveReport(data.report);
      setCheckedRoutine({});
      setDoubtQuestion("");
      refreshAccountState();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("errors.coachingFailed"));
    } finally {
      setGenerating(false);
    }
  };

  const matchedReportRow = useMemo(() => {
    if (currentScanDbId) {
      const hit = reports.find((r) => String(r.scan_id) === currentScanDbId);
      if (hit?.report_json) return hit;
    }
    return reports[0] || null;
  }, [reports, currentScanDbId]);

  const matchedScanReport = useMemo(() => {
    if (!matchedReportRow?.report_json) return null;
    const rawJson = matchedReportRow.report_json as CoachingReport;
    const rowDoubts = Array.isArray(matchedReportRow.doubts)
      ? (matchedReportRow.doubts as ReportDoubtItem[])
      : rawJson.doubts || [];
    return {
      ...rawJson,
      id:
        rawJson.id ||
        (matchedReportRow.id ? String(matchedReportRow.id) : undefined),
      scanId:
        rawJson.scanId ||
        (matchedReportRow.scan_id ? String(matchedReportRow.scan_id) : undefined),
      doubts: rowDoubts,
    };
  }, [matchedReportRow]);

  const latestSavedReport = useMemo(() => {
    if (activeReport) {
      const syncedRow = activeReport.id
        ? reports.find((r) => String(r.id) === String(activeReport.id))
        : matchedReportRow;
      if (syncedRow) {
        const syncedDoubts = Array.isArray(syncedRow.doubts)
          ? (syncedRow.doubts as ReportDoubtItem[])
          : (syncedRow.report_json as CoachingReport | undefined)?.doubts;
        if (
          Array.isArray(syncedDoubts) &&
          syncedDoubts.length > (activeReport.doubts?.length ?? 0)
        ) {
          return { ...activeReport, doubts: syncedDoubts };
        }
      }
      return activeReport;
    }
    return matchedScanReport;
  }, [activeReport, matchedScanReport, matchedReportRow, reports]);

  const normalizedTable = useMemo<ReportTableData | null>(() => {
    if (!latestSavedReport) return null;
    if (
      latestSavedReport.reportTable &&
      (latestSavedReport.reportTable.whatsGreat.length > 0 ||
        latestSavedReport.reportTable.whatsGood.length > 0 ||
        latestSavedReport.reportTable.whatToAvoid.length > 0)
    ) {
      return latestSavedReport.reportTable;
    }
    // Synthesize 3-column table gracefully for legacy saved reports
    const zones = latestSavedReport.zones;
    const great = [
      ...(zones?.eyesAndBrows.halos || []),
      ...(zones?.jawAndNeck.halos || []),
      ...(zones?.skinAndUnderEyes.halos || []),
      ...(zones?.hairAndGrooming.halos || []),
    ].slice(0, 6);
    const good = [
      ...(zones?.eyesAndBrows.fixes || []),
      ...(zones?.jawAndNeck.fixes || []),
      ...(zones?.skinAndUnderEyes.fixes || []),
      ...(zones?.hairAndGrooming.fixes || []),
    ].slice(0, 6);
    const avoid = [...(latestSavedReport.dietAndDebloating?.avoid || [])].slice(
      0,
      6
    );
    return { whatsGreat: great, whatsGood: good, whatToAvoid: avoid };
  }, [latestSavedReport]);

  const activeDoubts = useMemo(
    () =>
      Array.isArray(latestSavedReport?.doubts)
        ? latestSavedReport.doubts
        : [],
    [latestSavedReport]
  );
  const doubtsRemaining = Math.max(
    0,
    MAX_DOUBTS_PER_REPORT - activeDoubts.length
  );

  const handleAskDoubt = async (e: FormEvent) => {
    e.preventDefault();
    const reportId = latestSavedReport?.id;
    const trimmed = doubtQuestion.trim();
    if (
      !reportId ||
      trimmed.length < 3 ||
      doubtsRemaining <= 0 ||
      askingDoubt
    ) {
      return;
    }

    setAskingDoubt(true);
    setDoubtError(null);

    try {
      const res = await fetch("/api/coaching/doubt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reportId,
          question: trimmed.slice(0, 250),
          locale,
        }),
      });

      const data = (await res.json()) as {
        doubts?: ReportDoubtItem[];
        error?: string;
      };

      if (!res.ok || !Array.isArray(data.doubts)) {
        if (Array.isArray(data.doubts) && latestSavedReport) {
          setActiveReport({ ...latestSavedReport, doubts: data.doubts });
        }
        throw new Error(data.error || t("doubts.errorFailed"));
      }

      if (latestSavedReport) {
        setActiveReport({ ...latestSavedReport, doubts: data.doubts });
        refreshAccountState();
      }
      setDoubtQuestion("");
    } catch (err) {
      setDoubtError(
        err instanceof Error ? err.message : t("doubts.errorFailed")
      );
    } finally {
      setAskingDoubt(false);
    }
  };

  const reportScanIds = useMemo(
    () => new Set(reports.map((r) => String(r.scan_id))),
    [reports]
  );

  return (
    <div className="flex min-h-screen flex-col bg-[#f8fafc] text-zinc-950 transition-colors dark:bg-[#09090b] dark:text-zinc-50">
      <SiteHeader
        userEmail={userEmail}
        userName={userName}
        userAvatarUrl={userAvatarUrl}
        isPro={isPro}
        proPlan={proPlan}
        onOpenAuth={() => setAuthOpen(true)}
        onSignOut={handleSignOut}
      />

      <main className="mx-auto w-full max-w-6xl flex-1 space-y-8 px-4 py-10 sm:px-6 sm:py-12">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/"
            className="inline-flex items-center gap-2 rounded-full border border-zinc-200 bg-white px-4 py-2 text-xs font-medium text-zinc-800 transition-colors hover:border-[#D4AF37]/50 hover:text-zinc-950 dark:border-white/10 dark:bg-[#0A0B0E] dark:text-zinc-200 dark:hover:text-white"
          >
            <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" />
            <span>{t("guidePage.backToScanner")}</span>
          </Link>

          {currentScan ? (
            <div className="inline-flex items-center gap-2 rounded-full border border-[#D4AF37]/40 bg-[#D4AF37]/10 px-3.5 py-1.5 font-mono text-xs text-[#8B670B] dark:text-[#F6D365]">
              <span>
                {(
                  currentScan.tenScore ?? pslToTenScale(currentScan.pslScore)
                ).toFixed(1)}{" "}
                / 10
              </span>
              <span>·</span>
              <span>
                {getTierLabel(currentScan.tierKey, currentScan.scaleMode)}
              </span>
              <span>·</span>
              <span>
                Top {Math.max(0.1, 100 - currentScan.percentile).toFixed(1)}%
              </span>
            </div>
          ) : null}
        </div>

        {loading ? (
          <div className="flex min-h-[260px] items-center justify-center rounded-2xl border border-zinc-200 bg-white dark:border-white/10 dark:bg-[#0A0B0E]">
            <Loader2
              aria-hidden="true"
              className="h-6 w-6 animate-spin text-[#D4AF37]"
            />
          </div>
        ) : !userEmail ? (
          <div className="rounded-2xl border border-zinc-200 bg-white p-8 text-center shadow-sm dark:border-white/10 dark:bg-[#0A0B0E]">
            <Crown
              aria-hidden="true"
              className="mx-auto h-8 w-8 text-[#9E7812] dark:text-[#D4AF37]"
            />
            <h1 className="mt-4 text-2xl font-semibold text-zinc-950 dark:text-zinc-50">
              {t("guidePage.signInHeading")}
            </h1>
            <p className="mx-auto mt-2 max-w-lg text-sm text-zinc-600 dark:text-zinc-400">
              {t("guidePage.signInDesc")}
            </p>
            <button
              type="button"
              onClick={() => setAuthOpen(true)}
              className="mt-5 inline-flex h-11 items-center gap-2 rounded-xl bg-gradient-to-r from-[#F6D365] via-[#D4AF37] to-[#B88B22] px-6 text-sm font-semibold text-[#0A0B0E]"
            >
              <span>{t("guidePage.signInCta")}</span>
              <ArrowRight aria-hidden="true" className="h-4 w-4" />
            </button>
          </div>
        ) : !isPro ? (
          <div className="rounded-2xl border border-[#D4AF37]/40 bg-white p-8 text-center shadow-sm dark:bg-[#0A0B0E]">
            <Lock
              aria-hidden="true"
              className="mx-auto h-8 w-8 text-[#9E7812] dark:text-[#D4AF37]"
            />
            <h1 className="mt-4 text-2xl font-semibold text-zinc-950 dark:text-zinc-50">
              {t("guidePage.proRequiredHeading")}
            </h1>
            <p className="mx-auto mt-2 max-w-lg text-sm text-zinc-600 dark:text-zinc-400">
              {t("guidePage.proRequiredDesc")}
            </p>
            <Link
              href="/#pro-plans"
              className="mt-5 inline-flex h-11 items-center gap-2 rounded-xl bg-gradient-to-r from-[#F6D365] via-[#D4AF37] to-[#B88B22] px-6 text-sm font-semibold text-[#0A0B0E]"
            >
              <Crown aria-hidden="true" className="h-4 w-4" />
              <span>{t("guidePage.proRequiredCta")}</span>
            </Link>
          </div>
        ) : (
          <>
            {/* Dedicated Pro Survey Workspace */}
            <section className="space-y-7 rounded-2xl border border-[#D4AF37]/30 bg-white p-6 shadow-sm sm:p-8 dark:border-[#D4AF37]/30 dark:bg-[#0A0B0E]">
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
                  <h1 className="mt-3 text-2xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
                    {t("quizTitle")}
                  </h1>
                  <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
                    {t("quizSubtitle")}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full border border-[#D4AF37]/40 bg-[#D4AF37]/10 px-3 py-1 font-mono text-[11px] font-medium text-[#8B670B] dark:text-[#D4AF37]">
                    {t("reportsQuotaBadge", {
                      remaining: reportsRemainingToday,
                      total: MAX_DAILY_PRO_REPORTS,
                    })}
                  </span>
                </div>
              </div>

              {/* 5-Section Interactive Survey with "Other" input on every question */}
              <form onSubmit={handleGenerateGuide} className="space-y-5">
                <div className="rounded-xl border border-zinc-200 bg-zinc-50/80 p-4 dark:border-white/10 dark:bg-white/[0.02]">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-mono font-semibold tracking-wider text-[#8B670B] uppercase dark:text-[#D4AF37]">
                      {t("survey.progressLabel", {
                        completed: completedSurveySteps,
                        total: 5,
                      })}
                    </span>
                    <span className="text-zinc-600 dark:text-zinc-400">
                      {isSurveyComplete
                        ? t("survey.readyUnlock")
                        : t("survey.completeAllHint")}
                    </span>
                  </div>
                  <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-white/10">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#F6D365] via-[#D4AF37] to-[#B88B22] transition-all duration-300"
                      style={{ width: `${(completedSurveySteps / 5) * 100}%` }}
                    />
                  </div>
                </div>

                <div className="grid gap-4 lg:grid-cols-2">
                  {/* 01. Grooming & Daily Routine */}
                  <div
                    className={`rounded-xl border p-4 transition-colors ${
                      step1Done
                        ? "border-[#D4AF37]/50 bg-[#D4AF37]/[0.04] dark:border-[#D4AF37]/40"
                        : "border-zinc-200 bg-zinc-50/70 dark:border-white/10 dark:bg-white/[0.02]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                        <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-zinc-200 bg-white text-[#9E7812] dark:border-white/10 dark:bg-white/[0.04] dark:text-[#D4AF37]">
                          <Scissors aria-hidden="true" className="h-3.5 w-3.5" />
                        </span>
                        <span>{t("survey.step1Title")}</span>
                      </span>
                      <span className="font-mono text-[10px] text-zinc-500">
                        {step1Done ? "✓ 01" : "01"}
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs text-zinc-600 dark:text-zinc-400">
                      {t("survey.step1Desc")}
                    </p>

                    <div className="mt-3 space-y-3">
                      <SurveyOptionGroup
                        label={t("survey.s1SubA")}
                        value={surveyState.groomingA}
                        otherText={surveyState.groomingAOther}
                        onSelect={(v) =>
                          setSurveyState((s) => ({ ...s, groomingA: v }))
                        }
                        onChangeOther={(txt) =>
                          setSurveyState((s) => ({ ...s, groomingAOther: txt }))
                        }
                        otherLabel={t("survey.otherLabel")}
                        otherPlaceholder={t("survey.otherPlaceholder")}
                        options={[
                          {
                            value: "No skincare actives · irregular haircuts",
                            label: t("survey.s1AOpt1"),
                          },
                          {
                            value: "Basic cleanser & SPF · monthly haircut",
                            label: t("survey.s1AOpt2"),
                          },
                          {
                            value:
                              "Full skincare actives (retinoid/SPF) · sharp cut every 2–3 weeks",
                            label: t("survey.s1AOpt3"),
                          },
                        ]}
                      />

                      <SurveyOptionGroup
                        label={t("survey.s1SubB")}
                        value={surveyState.groomingB}
                        otherText={surveyState.groomingBOther}
                        onSelect={(v) =>
                          setSurveyState((s) => ({ ...s, groomingB: v }))
                        }
                        onChangeOther={(txt) =>
                          setSurveyState((s) => ({ ...s, groomingBOther: txt }))
                        }
                        otherLabel={t("survey.otherLabel")}
                        otherPlaceholder={t("survey.otherPlaceholder")}
                        options={[
                          {
                            value:
                              "Untrimmed brows/stubble · occasional mouth breathing/forward posture",
                            label: t("survey.s1BOpt1"),
                          },
                          {
                            value:
                              "Clean shave or trimmed beard · mostly nasal breathing",
                            label: t("survey.s1BOpt2"),
                          },
                          {
                            value:
                              "Groomed brows & sculpted jawline trim · strict nasal posture",
                            label: t("survey.s1BOpt3"),
                          },
                        ]}
                      />
                    </div>
                  </div>

                  {/* 02. Gut & Bloating System */}
                  <div
                    className={`rounded-xl border p-4 transition-colors ${
                      step2Done
                        ? "border-[#D4AF37]/50 bg-[#D4AF37]/[0.04] dark:border-[#D4AF37]/40"
                        : "border-zinc-200 bg-zinc-50/70 dark:border-white/10 dark:bg-white/[0.02]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                        <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-zinc-200 bg-white text-[#9E7812] dark:border-white/10 dark:bg-white/[0.04] dark:text-[#D4AF37]">
                          <Utensils aria-hidden="true" className="h-3.5 w-3.5" />
                        </span>
                        <span>{t("survey.step2Title")}</span>
                      </span>
                      <span className="font-mono text-[10px] text-zinc-500">
                        {step2Done ? "✓ 02" : "02"}
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs text-zinc-600 dark:text-zinc-400">
                      {t("survey.step2Desc")}
                    </p>

                    <div className="mt-3 space-y-3">
                      <SurveyOptionGroup
                        label={t("survey.s2SubA")}
                        value={surveyState.gutA}
                        otherText={surveyState.gutAOther}
                        onSelect={(v) =>
                          setSurveyState((s) => ({ ...s, gutA: v }))
                        }
                        onChangeOther={(txt) =>
                          setSurveyState((s) => ({ ...s, gutAOther: txt }))
                        }
                        otherLabel={t("survey.otherLabel")}
                        otherPlaceholder={t("survey.otherPlaceholder")}
                        options={[
                          {
                            value: "Frequent post-meal bloating · irregular digestion",
                            label: t("survey.s2AOpt1"),
                          },
                          {
                            value:
                              "Occasional bloating after heavy carbs or restaurant food",
                            label: t("survey.s2AOpt2"),
                          },
                          {
                            value: "Smooth digestion & regularity · rare post-meal bloat",
                            label: t("survey.s2AOpt3"),
                          },
                        ]}
                      />

                      <SurveyOptionGroup
                        label={t("survey.s2SubB")}
                        value={surveyState.gutB}
                        otherText={surveyState.gutBOther}
                        onSelect={(v) =>
                          setSurveyState((s) => ({ ...s, gutB: v }))
                        }
                        onChangeOther={(txt) =>
                          setSurveyState((s) => ({ ...s, gutBOther: txt }))
                        }
                        otherLabel={t("survey.otherLabel")}
                        otherPlaceholder={t("survey.otherPlaceholder")}
                        options={[
                          {
                            value:
                              "Dairy/gluten/spicy triggers · frequent late-night eating",
                            label: t("survey.s2BOpt1"),
                          },
                          {
                            value: "Moderate spicy/salty intake · occasional late dinner",
                            label: t("survey.s2BOpt2"),
                          },
                          {
                            value:
                              "Low food triggers · finishes eating 3+ hours before sleep",
                            label: t("survey.s2BOpt3"),
                          },
                        ]}
                      />
                    </div>
                  </div>

                  {/* 03. Sleep, Hydration & Morning Puffiness */}
                  <div
                    className={`rounded-xl border p-4 transition-colors ${
                      step3Done
                        ? "border-[#D4AF37]/50 bg-[#D4AF37]/[0.04] dark:border-[#D4AF37]/40"
                        : "border-zinc-200 bg-zinc-50/70 dark:border-white/10 dark:bg-white/[0.02]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                        <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-zinc-200 bg-white text-[#9E7812] dark:border-white/10 dark:bg-white/[0.04] dark:text-[#D4AF37]">
                          <Droplets aria-hidden="true" className="h-3.5 w-3.5" />
                        </span>
                        <span>{t("survey.step3Title")}</span>
                      </span>
                      <span className="font-mono text-[10px] text-zinc-500">
                        {step3Done ? "✓ 03" : "03"}
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs text-zinc-600 dark:text-zinc-400">
                      {t("survey.step3Desc")}
                    </p>

                    <div className="mt-3 space-y-3">
                      <SurveyOptionGroup
                        label={t("survey.s3SubA")}
                        value={surveyState.sleepA}
                        otherText={surveyState.sleepAOther}
                        onSelect={(v) =>
                          setSurveyState((s) => ({ ...s, sleepA: v }))
                        }
                        onChangeOther={(txt) =>
                          setSurveyState((s) => ({ ...s, sleepAOther: txt }))
                        }
                        otherLabel={t("survey.otherLabel")}
                        otherPlaceholder={t("survey.otherPlaceholder")}
                        options={[
                          {
                            value: "<6h sleep · <1.5L water/day",
                            label: t("survey.s3AOpt1"),
                          },
                          {
                            value: "6–7h sleep · 1.5–2.5L water/day",
                            label: t("survey.s3AOpt2"),
                          },
                          {
                            value: "7.5–9h sleep · 3L+ water/day",
                            label: t("survey.s3AOpt3"),
                          },
                        ]}
                      />

                      <SurveyOptionGroup
                        label={t("survey.s3SubB")}
                        value={surveyState.sleepB}
                        otherText={surveyState.sleepBOther}
                        onSelect={(v) =>
                          setSurveyState((s) => ({ ...s, sleepB: v }))
                        }
                        onChangeOther={(txt) =>
                          setSurveyState((s) => ({ ...s, sleepBOther: txt }))
                        }
                        otherLabel={t("survey.otherLabel")}
                        otherPlaceholder={t("survey.otherPlaceholder")}
                        options={[
                          {
                            value:
                              "Noticeable morning under-eye/cheek puffiness · frequent caffeine/sugar/alcohol",
                            label: t("survey.s3BOpt1"),
                          },
                          {
                            value:
                              "Mild morning puffiness · moderate coffee or sugar",
                            label: t("survey.s3BOpt2"),
                          },
                          {
                            value:
                              "Minimal morning puffiness · low sugar & rare/no alcohol",
                            label: t("survey.s3BOpt3"),
                          },
                        ]}
                      />
                    </div>
                  </div>

                  {/* 04. Body Composition & Training */}
                  <div
                    className={`rounded-xl border p-4 transition-colors ${
                      step4Done
                        ? "border-[#D4AF37]/50 bg-[#D4AF37]/[0.04] dark:border-[#D4AF37]/40"
                        : "border-zinc-200 bg-zinc-50/70 dark:border-white/10 dark:bg-white/[0.02]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                        <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-zinc-200 bg-white text-[#9E7812] dark:border-white/10 dark:bg-white/[0.04] dark:text-[#D4AF37]">
                          <Dumbbell aria-hidden="true" className="h-3.5 w-3.5" />
                        </span>
                        <span>{t("survey.step4Title")}</span>
                      </span>
                      <span className="font-mono text-[10px] text-zinc-500">
                        {step4Done ? "✓ 04" : "04"}
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs text-zinc-600 dark:text-zinc-400">
                      {t("survey.step4Desc")}
                    </p>

                    <div className="mt-3 space-y-3">
                      <SurveyOptionGroup
                        label={t("survey.s4SubA")}
                        value={surveyState.bodyA}
                        otherText={surveyState.bodyAOther}
                        onSelect={(v) =>
                          setSurveyState((s) => ({ ...s, bodyA: v }))
                        }
                        onChangeOther={(txt) =>
                          setSurveyState((s) => ({ ...s, bodyAOther: txt }))
                        }
                        otherLabel={t("survey.otherLabel")}
                        otherPlaceholder={t("survey.otherPlaceholder")}
                        options={[
                          {
                            value: "Higher cheek/jaw fullness · 0–1 workouts/week",
                            label: t("survey.s4AOpt1"),
                          },
                          {
                            value:
                              "Moderate fullness · 2–3 workouts + cardio/week",
                            label: t("survey.s4AOpt2"),
                          },
                          {
                            value:
                              "Lean build · 4+ training/cardio sessions/week",
                            label: t("survey.s4AOpt3"),
                          },
                        ]}
                      />

                      <SurveyOptionGroup
                        label={t("survey.s4SubB")}
                        columns={2}
                        value={surveyState.bodyB}
                        otherText={surveyState.bodyBOther}
                        onSelect={(v) =>
                          setSurveyState((s) => ({ ...s, bodyB: v }))
                        }
                        onChangeOther={(txt) =>
                          setSurveyState((s) => ({ ...s, bodyBOther: txt }))
                        }
                        otherLabel={t("survey.otherLabel")}
                        otherPlaceholder={t("survey.otherPlaceholder")}
                        options={[
                          { value: "Standard", label: t("survey.s4BOpt1") },
                          { value: "Vegetarian", label: t("survey.s4BOpt2") },
                          {
                            value: "Halal / No-Pork",
                            label: t("survey.s4BOpt3"),
                          },
                          { value: "Dairy-Free", label: t("survey.s4BOpt4") },
                        ]}
                      />
                    </div>
                  </div>
                </div>

                {/* 05. Self-Description (max 300 chars) */}
                <div
                  className={`rounded-xl border p-4 transition-colors ${
                    step5Done
                      ? "border-[#D4AF37]/50 bg-[#D4AF37]/[0.04] dark:border-[#D4AF37]/40"
                      : "border-zinc-200 bg-zinc-50/70 dark:border-white/10 dark:bg-white/[0.02]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="guide-self-description"
                      className="inline-flex items-center gap-2 text-xs font-semibold text-zinc-900 dark:text-zinc-100"
                    >
                      <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-zinc-200 bg-white text-[#9E7812] dark:border-white/10 dark:bg-white/[0.04] dark:text-[#D4AF37]">
                        <Sparkles aria-hidden="true" className="h-3.5 w-3.5" />
                      </span>
                      <span>{t("survey.step5Title")}</span>
                    </label>
                    <span className="font-mono text-[11px] text-zinc-500 tabular-nums">
                      {surveyState.selfDescription.length} / 300
                    </span>
                  </div>
                  <textarea
                    id="guide-self-description"
                    rows={3}
                    maxLength={300}
                    value={surveyState.selfDescription}
                    onChange={(e) =>
                      setSurveyState((s) => ({
                        ...s,
                        selfDescription: e.target.value.slice(0, 300),
                      }))
                    }
                    placeholder={t("survey.step5Placeholder")}
                    className="mt-2.5 w-full resize-none rounded-lg border border-zinc-300 bg-white p-3 text-sm text-zinc-950 placeholder:text-zinc-400 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none dark:border-white/10 dark:bg-[#09090b] dark:text-zinc-100 dark:placeholder:text-zinc-500"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="submit"
                    disabled={
                      generating ||
                      !currentScan ||
                      !isSurveyComplete ||
                      reportsRemainingToday <= 0
                    }
                    className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#F6D365] via-[#D4AF37] to-[#B88B22] px-6 text-sm font-semibold text-[#0A0B0E] shadow-xs transition-opacity hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-45 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none"
                  >
                    {generating ? (
                      <>
                        <Loader2
                          aria-hidden="true"
                          className="h-4 w-4 animate-spin"
                        />
                        <span>{t("generating")}</span>
                      </>
                    ) : !isSurveyComplete ? (
                      <>
                        <Lock aria-hidden="true" className="h-4 w-4" />
                        <span>{t("generatePlanLocked")}</span>
                      </>
                    ) : (
                      <>
                        <Sparkles aria-hidden="true" className="h-4 w-4" />
                        <span>{t("generatePlan")}</span>
                      </>
                    )}
                  </button>

                  {!currentScan ? (
                    <Link
                      href="/"
                      className="text-xs font-medium text-[#8B670B] underline underline-offset-2 dark:text-[#F6D365]"
                    >
                      {t("runScanFirst")}
                    </Link>
                  ) : reportsRemainingToday <= 0 ? (
                    <p className="text-xs text-amber-700 dark:text-amber-400">
                      {t("reportsLimitReached")}
                    </p>
                  ) : null}
                </div>
              </form>

              {error ? (
                <p
                  className="text-xs text-red-600 dark:text-red-400"
                  aria-live="polite"
                >
                  {error}
                </p>
              ) : null}

              {/* Crisp Structured Table Report Output */}
              {latestSavedReport && normalizedTable ? (
                <div className="space-y-6 border-t border-zinc-200 pt-8 dark:border-white/10">
                  {latestSavedReport.summary ? (
                    <div className="rounded-xl border border-[#D4AF37]/30 bg-zinc-50 p-4 text-sm leading-relaxed text-zinc-800 dark:bg-white/[0.02] dark:text-zinc-200">
                      <p className="font-mono text-[11px] font-semibold text-[#8B670B] uppercase dark:text-[#F6D365]">
                        {t("sections.summary")}
                      </p>
                      <p className="mt-1.5">{latestSavedReport.summary}</p>
                    </div>
                  ) : null}

                  {/* 3-Column Structured Table Report */}
                  <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white dark:border-white/10 dark:bg-[#0D0F14]">
                    <table className="w-full border-collapse text-start max-md:block">
                      <thead className="border-b border-zinc-200 dark:border-white/10 max-md:hidden">
                        <tr className="grid-cols-3 bg-zinc-50 dark:bg-white/[0.03]">
                          <th className="w-1/3 border-e border-zinc-200 px-5 py-3.5 text-start font-mono text-xs font-semibold tracking-wider text-emerald-700 uppercase dark:border-white/10 dark:text-emerald-300">
                            <span className="inline-flex items-center gap-2">
                              <CheckCircle2
                                aria-hidden="true"
                                className="h-4 w-4"
                              />
                              <span>{t("table.whatsGreat")}</span>
                            </span>
                          </th>
                          <th className="w-1/3 border-e border-zinc-200 px-5 py-3.5 text-start font-mono text-xs font-semibold tracking-wider text-[#8B670B] uppercase dark:border-white/10 dark:text-[#F6D365]">
                            <span className="inline-flex items-center gap-2">
                              <Sparkles aria-hidden="true" className="h-4 w-4" />
                              <span>{t("table.whatsGood")}</span>
                            </span>
                          </th>
                          <th className="w-1/3 px-5 py-3.5 text-start font-mono text-xs font-semibold tracking-wider text-red-700 uppercase dark:text-red-300">
                            <span className="inline-flex items-center gap-2">
                              <Ban aria-hidden="true" className="h-4 w-4" />
                              <span>{t("table.whatToAvoid")}</span>
                            </span>
                          </th>
                        </tr>
                      </thead>

                      <tbody className="max-md:block">
                        <tr className="align-top max-md:grid max-md:grid-cols-1 max-md:divide-y max-md:divide-zinc-200 dark:max-md:divide-white/10">
                          <td className="w-1/3 border-e border-zinc-200 p-5 max-md:block max-md:w-full max-md:border-e-0 dark:border-white/10">
                            <div className="mb-3 flex items-center gap-2 font-mono text-xs font-semibold tracking-wider text-emerald-700 uppercase md:hidden dark:text-emerald-300">
                              <CheckCircle2
                                aria-hidden="true"
                                className="h-4 w-4"
                              />
                              <span>{t("table.whatsGreat")}</span>
                            </div>
                            <ul className="space-y-2.5 text-sm text-zinc-800 dark:text-zinc-200">
                              {normalizedTable.whatsGreat.map((item, i) => (
                                <li key={i} className="flex items-start gap-2">
                                  <Check
                                    aria-hidden="true"
                                    className="mt-1 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
                                  />
                                  <span>{item}</span>
                                </li>
                              ))}
                            </ul>
                          </td>

                          <td className="w-1/3 border-e border-zinc-200 p-5 max-md:block max-md:w-full max-md:border-e-0 dark:border-white/10">
                            <div className="mb-3 flex items-center gap-2 font-mono text-xs font-semibold tracking-wider text-[#8B670B] uppercase md:hidden dark:text-[#F6D365]">
                              <Sparkles aria-hidden="true" className="h-4 w-4" />
                              <span>{t("table.whatsGood")}</span>
                            </div>
                            <ul className="space-y-2.5 text-sm text-zinc-800 dark:text-zinc-200">
                              {normalizedTable.whatsGood.map((item, i) => (
                                <li key={i} className="flex items-start gap-2">
                                  <span className="font-bold text-[#9E7812] dark:text-[#F6D365]">
                                    •
                                  </span>
                                  <span>{item}</span>
                                </li>
                              ))}
                            </ul>
                          </td>

                          <td className="w-1/3 p-5 max-md:block max-md:w-full">
                            <div className="mb-3 flex items-center gap-2 font-mono text-xs font-semibold tracking-wider text-red-700 uppercase md:hidden dark:text-red-300">
                              <Ban aria-hidden="true" className="h-4 w-4" />
                              <span>{t("table.whatToAvoid")}</span>
                            </div>
                            <ul className="space-y-2.5 text-sm text-zinc-800 dark:text-zinc-200">
                              {normalizedTable.whatToAvoid.map((item, i) => (
                                <li key={i} className="flex items-start gap-2">
                                  <span className="font-bold text-red-600 dark:text-red-400">
                                    −
                                  </span>
                                  <span>{item}</span>
                                </li>
                              ))}
                            </ul>
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>

                  {/* Highlighted Universal Tip Tag Right Under Every Report */}
                  <div className="flex justify-center">
                    <div className="inline-flex items-center gap-2 rounded-full border border-[#D4AF37]/60 bg-gradient-to-r from-[#D4AF37]/15 via-[#F6D365]/20 to-[#D4AF37]/15 px-5 py-2 text-xs font-semibold tracking-wide text-[#8B670B] shadow-2xs dark:text-[#F6D365]">
                      <Crown aria-hidden="true" className="h-3.5 w-3.5" />
                      <span>{t("table.universalTip")}</span>
                    </div>
                  </div>

                  {/* Habit vs. Face Audit Cards */}
                  {Array.isArray(latestSavedReport.whatWasHoldingYouBack) &&
                  latestSavedReport.whatWasHoldingYouBack.length > 0 ? (
                    <div className="rounded-xl border border-amber-500/35 bg-gradient-to-br from-amber-500/[0.07] via-white to-white p-5 dark:border-[#D4AF37]/35 dark:from-[#D4AF37]/[0.08] dark:via-[#0D0F14] dark:to-[#0A0B0E]">
                      <div className="flex items-center gap-2">
                        <AlertTriangle
                          aria-hidden="true"
                          className="h-4 w-4 text-amber-600 dark:text-[#F6D365]"
                        />
                        <h3 className="font-mono text-xs font-semibold tracking-wider text-amber-800 uppercase dark:text-[#F6D365]">
                          {t("sections.auditHeading")}
                        </h3>
                      </div>

                      <div className="mt-4 grid gap-3 md:grid-cols-2">
                        {latestSavedReport.whatWasHoldingYouBack.map(
                          (item, idx) => (
                            <div
                              key={idx}
                              className="rounded-xl border border-zinc-200 bg-white/90 p-4 dark:border-white/10 dark:bg-black/30"
                            >
                              <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-red-700 dark:text-red-300">
                                <span>{item.habitTrigger}</span>
                                <ArrowRight
                                  aria-hidden="true"
                                  className="h-3.5 w-3.5 shrink-0 text-zinc-400"
                                />
                                <span className="text-amber-800 dark:text-[#F6D365]">
                                  {item.facialImpact}
                                </span>
                              </div>
                              <p className="mt-2 flex items-start gap-1.5 text-xs leading-relaxed text-emerald-800 dark:text-emerald-300">
                                <Check
                                  aria-hidden="true"
                                  className="mt-0.5 h-3.5 w-3.5 shrink-0"
                                />
                                <span>{item.fixAction}</span>
                              </p>
                            </div>
                          )
                        )}
                      </div>
                    </div>
                  ) : null}

                  {/* Morning & Night Visual Routine Checklists */}
                  {latestSavedReport.routine ? (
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
                          {latestSavedReport.routine.morning.map((step, i) => {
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
                                      <Check
                                        aria-hidden="true"
                                        className="h-3 w-3 stroke-[3]"
                                      />
                                    ) : null}
                                  </span>
                                  <span
                                    className={
                                      done ? "line-through opacity-60" : ""
                                    }
                                  >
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
                          {latestSavedReport.routine.night.map((step, i) => {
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
                                      <Check
                                        aria-hidden="true"
                                        className="h-3 w-3 stroke-[3]"
                                      />
                                    ) : null}
                                  </span>
                                  <span
                                    className={
                                      done ? "line-through opacity-60" : ""
                                    }
                                  >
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

                  {/* Report Doubts (3 Questions Included) */}
                  <div className="rounded-xl border border-zinc-200 bg-zinc-50/90 p-5 dark:border-white/10 dark:bg-white/[0.02]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <HelpCircle
                          aria-hidden="true"
                          className="h-4 w-4 text-[#9E7812] dark:text-[#D4AF37]"
                        />
                        <h3 className="font-semibold text-zinc-950 dark:text-zinc-100">
                          {t("doubts.heading")}
                        </h3>
                      </div>
                      <span className="rounded-full border border-[#D4AF37]/40 bg-[#D4AF37]/10 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#8B670B] dark:text-[#F6D365]">
                        {t("doubts.remainingBadge", {
                          remaining: doubtsRemaining,
                          total: MAX_DOUBTS_PER_REPORT,
                        })}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">
                      {t("doubts.subtitle")}
                    </p>

                    {activeDoubts.length > 0 ? (
                      <div className="mt-4 space-y-3">
                        {activeDoubts.map((d) => (
                          <div
                            key={d.id}
                            className="rounded-xl border border-zinc-200 bg-white p-3.5 dark:border-white/10 dark:bg-[#09090b]"
                          >
                            <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                              {d.question}
                            </p>
                            <p className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-zinc-700 dark:text-zinc-300">
                              {d.answer}
                            </p>
                          </div>
                        ))}
                      </div>
                    ) : null}

                    <form onSubmit={handleAskDoubt} className="mt-4 space-y-2">
                      <div className="flex flex-col gap-2 sm:flex-row">
                        <input
                          type="text"
                          maxLength={250}
                          disabled={
                            askingDoubt ||
                            doubtsRemaining <= 0 ||
                            !latestSavedReport?.id
                          }
                          value={doubtQuestion}
                          onChange={(e) =>
                            setDoubtQuestion(e.target.value.slice(0, 250))
                          }
                          placeholder={
                            doubtsRemaining <= 0
                              ? t("doubts.exhaustedNote")
                              : t("doubts.placeholder")
                          }
                          className="h-11 flex-1 rounded-xl border border-zinc-300 bg-white px-3.5 text-sm text-zinc-950 placeholder:text-zinc-400 disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none dark:border-white/10 dark:bg-[#09090b] dark:text-zinc-100 dark:placeholder:text-zinc-500"
                        />
                        <button
                          type="submit"
                          disabled={
                            askingDoubt ||
                            doubtsRemaining <= 0 ||
                            !latestSavedReport?.id ||
                            doubtQuestion.trim().length < 3
                          }
                          className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#F6D365] via-[#D4AF37] to-[#B88B22] px-5 text-sm font-semibold text-[#0A0B0E] transition-opacity hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-45 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none"
                        >
                          {askingDoubt ? (
                            <Loader2
                              aria-hidden="true"
                              className="h-4 w-4 animate-spin"
                            />
                          ) : (
                            <Send aria-hidden="true" className="h-4 w-4" />
                          )}
                          <span>{t("doubts.askCta")}</span>
                        </button>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-zinc-500">
                        <span>{doubtError || ""}</span>
                        <span className="font-mono tabular-nums">
                          {doubtQuestion.length} / 250
                        </span>
                      </div>
                    </form>
                  </div>
                </div>
              ) : null}
            </section>

            {/* Saved Scans & Reports Switcher */}
            {savedScans.length > 0 ? (
              <section className="rounded-2xl border border-zinc-200 bg-white p-5 sm:p-6 dark:border-white/10 dark:bg-[#0A0B0E]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <History
                      aria-hidden="true"
                      className="h-4 w-4 text-[#9E7812] dark:text-[#D4AF37]"
                    />
                    <h2 className="text-base font-semibold text-zinc-950 dark:text-zinc-100">
                      {t("historyTitle")}
                    </h2>
                  </div>
                  <span className="text-xs text-zinc-500 dark:text-zinc-400">
                    {t("reopenHint")}
                  </span>
                </div>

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
                          const rebuilt = rebuildScanFromDbRow(row, {
                            isPro,
                            locale,
                          });
                          if (rebuilt) {
                            setCurrentScan(rebuilt);
                            setCurrentScanDbId(rowId);
                            setActiveReport(null);
                            setDoubtError(null);
                            setDoubtQuestion("");
                          }
                        }}
                        className={`rounded-xl border p-3.5 text-start transition-all focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none ${
                          isActive
                            ? "border-[#D4AF37] bg-[#D4AF37]/10"
                            : "border-zinc-200 bg-zinc-50 hover:border-[#D4AF37]/50 dark:border-white/10 dark:bg-white/[0.02] dark:hover:border-[#D4AF37]/45"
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
                                  <TrendingUp
                                    aria-hidden="true"
                                    className="h-3 w-3"
                                  />
                                ) : (
                                  <TrendingDown
                                    aria-hidden="true"
                                    className="h-3 w-3"
                                  />
                                )}
                                {delta > 0 ? "+" : ""}
                                {delta.toFixed(1)}
                              </span>
                            ) : null}

                            {hasReport ? (
                              <span className="inline-flex items-center gap-1 rounded bg-[#D4AF37]/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#8B670B] dark:text-[#F6D365]">
                                <FileText
                                  aria-hidden="true"
                                  className="h-2.5 w-2.5"
                                />
                                {t("guideSavedTag")}
                              </span>
                            ) : null}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            ) : null}
          </>
        )}
      </main>

      <SiteFooter />

      <AuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        onAuthenticated={async () => {
          setAuthOpen(false);
          await refreshAccountState();
        }}
      />
    </div>
  );
}
