"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
} from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Crown,
  GitCompare,
  HelpCircle,
  History,
  ImagePlus,
  Loader2,
  Lock,
  RefreshCw,
  Send,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { AuthModal } from "@/components/AuthModal";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { Link } from "@/i18n/navigation";
import {
  verifyAndCropFaceFromFile,
  type VerifiedFacePayload,
} from "@/lib/face-verify";
import { readActiveGuideScanSession } from "@/lib/guide-session";
import { classifyTierFromTen, getTierLabel } from "@/lib/psl-engine";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import type {
  PastPresentComparisonReport,
  ReportDoubtItem,
  ScaleMode,
} from "@/types/psl";

const MAX_DAILY_PRO_COMPARISONS = 3;
const MAX_DOUBTS_PER_REPORT = 3;

interface GuideWorkspaceProps {
  initialScanId?: string | null;
}

function asComparisonReport(
  row: Record<string, unknown>
): PastPresentComparisonReport | null {
  const raw = row.report_json as Partial<PastPresentComparisonReport> | null;
  if (!raw || !raw.past || !raw.present || !raw.comparisonAudit) {
    return null;
  }

  const rowDoubts = Array.isArray(row.doubts)
    ? (row.doubts as ReportDoubtItem[])
    : Array.isArray(raw.doubts)
      ? raw.doubts
      : [];

  return {
    id: raw.id || (row.id ? String(row.id) : undefined),
    scanId: raw.scanId || (row.scan_id ? String(row.scan_id) : undefined),
    mode: raw.mode === "feminine" ? "feminine" : "masculine",
    summary: String(raw.summary || ""),
    past: raw.past,
    present: raw.present,
    progressionPercent:
      typeof raw.progressionPercent === "number" ? raw.progressionPercent : 0,
    comparisonAudit: {
      whatImproved: Array.isArray(raw.comparisonAudit.whatImproved)
        ? raw.comparisonAudit.whatImproved
        : [],
      whatLacksOrRegressed: Array.isArray(
        raw.comparisonAudit.whatLacksOrRegressed
      )
        ? raw.comparisonAudit.whatLacksOrRegressed
        : [],
      exactFixesNextTier: Array.isArray(raw.comparisonAudit.exactFixesNextTier)
        ? raw.comparisonAudit.exactFixesNextTier
        : [],
    },
    doubts: rowDoubts,
    modelUsed: String(raw.modelUsed || "gemini-3.1-flash-lite"),
    createdAt:
      raw.createdAt ||
      (typeof row.created_at === "string"
        ? row.created_at
        : new Date().toISOString()),
  };
}

interface PhotoSlotUploaderProps {
  badge: string;
  title: string;
  hint: string;
  chooseLabel: string;
  replaceLabel: string;
  verifiedLabel: string;
  loadingLabel: string;
  face: VerifiedFacePayload | null;
  busy: boolean;
  dragOver: boolean;
  error: string | null;
  accent: "past" | "present";
  inputRef: React.RefObject<HTMLInputElement | null>;
  onSelectFile: (file: File) => void;
  onDragState: (over: boolean) => void;
}

function PhotoSlotUploader({
  badge,
  title,
  hint,
  chooseLabel,
  replaceLabel,
  verifiedLabel,
  loadingLabel,
  face,
  busy,
  dragOver,
  error,
  accent,
  inputRef,
  onSelectFile,
  onDragState,
}: PhotoSlotUploaderProps) {
  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    onDragState(false);
    if (busy) return;
    const droppedFile = e.dataTransfer?.files?.[0];
    if (droppedFile && droppedFile.type.startsWith("image/")) {
      onSelectFile(droppedFile);
    }
  };

  const borderClasses = dragOver
    ? "border-[#D4AF37] bg-[#D4AF37]/10 ring-2 ring-[#D4AF37]/40"
    : face
      ? accent === "present"
        ? "border-emerald-500/50 bg-zinc-50 dark:border-emerald-500/40 dark:bg-[#09090b]"
        : "border-[#D4AF37]/50 bg-zinc-50 dark:border-[#D4AF37]/40 dark:bg-[#09090b]"
      : "border-dashed border-zinc-300 bg-zinc-50/70 hover:border-[#D4AF37]/60 dark:border-white/15 dark:bg-white/[0.02] dark:hover:border-[#D4AF37]/50";

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-mono text-[11px] font-semibold uppercase ${
            accent === "present"
              ? "border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
              : "border border-zinc-300 bg-zinc-100 text-zinc-700 dark:border-white/15 dark:bg-white/[0.06] dark:text-zinc-200"
          }`}
        >
          {badge}
        </span>

        {face ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => inputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-[11px] font-medium text-zinc-700 transition-colors hover:border-[#D4AF37]/60 hover:text-zinc-950 disabled:opacity-50 dark:border-white/10 dark:bg-white/[0.03] dark:text-zinc-300 dark:hover:text-white"
          >
            <RefreshCw aria-hidden="true" className="h-3 w-3" />
            <span>{replaceLabel}</span>
          </button>
        ) : null}
      </div>

      <div
        role="button"
        tabIndex={0}
        onClick={() => {
          if (!busy) inputRef.current?.click();
        }}
        onKeyDown={(e) => {
          if ((e.key === "Enter" || e.key === " ") && !busy) {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        onDragOver={(e) => {
          e.preventDefault();
          onDragState(true);
        }}
        onDragLeave={() => onDragState(false)}
        onDrop={handleDrop}
        className={`relative flex h-[270px] w-full cursor-pointer flex-col items-center justify-center overflow-hidden rounded-2xl border transition-all focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none sm:h-[300px] ${borderClasses}`}
      >
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          className="sr-only"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onSelectFile(file);
            e.currentTarget.value = "";
          }}
        />

        {face ? (
          <>
            <img
              src={face.previewUrl}
              alt={title}
              className="h-full w-full object-contain"
            />
            <div className="pointer-events-none absolute inset-x-3 bottom-3 flex items-center justify-center">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-black/75 px-3 py-1 font-mono text-[11px] font-medium text-emerald-300 backdrop-blur-sm">
                <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5" />
                <span>{verifiedLabel}</span>
              </span>
            </div>
          </>
        ) : (
          <div className="pointer-events-none flex max-w-xs flex-col items-center px-5 text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl border border-zinc-200 bg-white text-[#9E7812] shadow-2xs dark:border-white/10 dark:bg-white/[0.05] dark:text-[#F6D365]">
              <ImagePlus aria-hidden="true" className="h-5 w-5" />
            </span>
            <p className="mt-3 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              {title}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
              {hint}
            </p>
            <span className="mt-4 inline-flex items-center gap-1.5 rounded-xl border border-zinc-300 bg-white px-3.5 py-2 text-xs font-semibold text-zinc-900 shadow-2xs dark:border-white/15 dark:bg-white/[0.06] dark:text-zinc-100">
              {chooseLabel}
            </span>
          </div>
        )}

        {busy ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-white/80 backdrop-blur-xs dark:bg-[#09090b]/85">
            <Loader2
              aria-hidden="true"
              className="h-6 w-6 animate-spin text-[#D4AF37]"
            />
            <span className="font-mono text-xs font-medium text-zinc-800 dark:text-zinc-200">
              {loadingLabel}
            </span>
          </div>
        ) : null}
      </div>

      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-300"
        >
          <AlertTriangle aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}
    </div>
  );
}

export function GuideWorkspace({ initialScanId = null }: GuideWorkspaceProps) {
  const t = useTranslations("coaching");
  const tScanner = useTranslations("scanner");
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

  const [reports, setReports] = useState<Array<Record<string, unknown>>>([]);
  const [reportsUsedTodayServer, setReportsUsedTodayServer] = useState(0);
  const [reportsUsedTodayOverride, setReportsUsedTodayOverride] = useState<
    number | null
  >(null);

  const [mode, setMode] = useState<ScaleMode>("masculine");
  const landmarkerRef = useRef<unknown>(null);

  const pastInputRef = useRef<HTMLInputElement | null>(null);
  const presentInputRef = useRef<HTMLInputElement | null>(null);

  const [pastFace, setPastFace] = useState<VerifiedFacePayload | null>(null);
  const [pastBusy, setPastBusy] = useState(false);
  const [pastStage, setPastStage] = useState<
    "idle" | "loadingModel" | "analyzing"
  >("idle");
  const [pastError, setPastError] = useState<string | null>(null);
  const [pastDragOver, setPastDragOver] = useState(false);

  const [presentFace, setPresentFace] = useState<VerifiedFacePayload | null>(
    null
  );
  const [presentBusy, setPresentBusy] = useState(false);
  const [presentStage, setPresentStage] = useState<
    "idle" | "loadingModel" | "analyzing"
  >("idle");
  const [presentError, setPresentError] = useState<string | null>(null);
  const [presentDragOver, setPresentDragOver] = useState(false);

  const [comparing, setComparing] = useState(false);
  const [compareError, setCompareError] = useState<string | null>(null);
  const [activeReport, setActiveReport] =
    useState<PastPresentComparisonReport | null>(null);

  const [doubtQuestion, setDoubtQuestion] = useState("");
  const [askingDoubt, setAskingDoubt] = useState(false);
  const [doubtError, setDoubtError] = useState<string | null>(null);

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
      setReports(data.reports || []);
      if (typeof data.reportsUsedToday === "number") {
        setReportsUsedTodayServer(data.reportsUsedToday);
      }
    } catch {
      // Ignore transient network errors
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const sessionStored = readActiveGuideScanSession();
    if (sessionStored?.scan?.scaleMode) {
      setMode(sessionStored.scan.scaleMode);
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
    setReports([]);
    setActiveReport(null);
  };

  const comparisonsUsedToday = useMemo(() => {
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

  const comparisonsRemainingToday = Math.max(
    0,
    MAX_DAILY_PRO_COMPARISONS - comparisonsUsedToday
  );

  const activePlanTitle =
    proPlan === "pro_1m"
      ? t("plans.pro_1m.title")
      : proPlan === "pro_1y"
        ? t("plans.pro_1y.title")
        : proPlan === "pro_lifetime"
          ? t("plans.pro_lifetime.title")
          : "FPR+ PRO";

  const processSlotFile = useCallback(
    async (slot: "past" | "present", file: File) => {
      const setBusy = slot === "past" ? setPastBusy : setPresentBusy;
      const setStage = slot === "past" ? setPastStage : setPresentStage;
      const setSlotError = slot === "past" ? setPastError : setPresentError;
      const setFace = slot === "past" ? setPastFace : setPresentFace;

      setBusy(true);
      setStage("loadingModel");
      setSlotError(null);
      setCompareError(null);

      try {
        const verified = await verifyAndCropFaceFromFile({
          file,
          landmarkerRef,
          noFaceMessage: tScanner("noFaceError"),
          onStage: (stage) => setStage(stage),
        });
        setFace(verified);
      } catch (err) {
        setFace(null);
        setSlotError(
          err instanceof Error ? err.message : tScanner("noFaceError")
        );
      } finally {
        setBusy(false);
        setStage("idle");
      }
    },
    [tScanner]
  );

  const handleCompareSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (
      !pastFace ||
      !presentFace ||
      comparing ||
      comparisonsRemainingToday <= 0
    ) {
      return;
    }

    setComparing(true);
    setCompareError(null);
    setDoubtError(null);

    try {
      const res = await fetch("/api/coaching", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pastImageDataUrl: pastFace.apiDataUrl,
          presentImageDataUrl: presentFace.apiDataUrl,
          pastMetrics: pastFace.metrics,
          presentMetrics: presentFace.metrics,
          mode,
          locale,
        }),
      });

      const data = (await res.json()) as {
        report?: PastPresentComparisonReport;
        reportsUsedToday?: number;
        error?: string;
      };

      if (typeof data.reportsUsedToday === "number") {
        setReportsUsedTodayOverride(data.reportsUsedToday);
      }

      if (!res.ok || !data.report) {
        throw new Error(data.error || t("errors.coachingFailed"));
      }

      setActiveReport(data.report);
      setDoubtQuestion("");
      refreshAccountState();
    } catch (err) {
      setCompareError(
        err instanceof Error ? err.message : t("errors.coachingFailed")
      );
    } finally {
      setComparing(false);
    }
  };

  const savedComparisons = useMemo(
    () =>
      reports
        .map((row) => asComparisonReport(row))
        .filter((r): r is PastPresentComparisonReport => Boolean(r)),
    [reports]
  );

  const displayedReport = useMemo(() => {
    if (activeReport) {
      if (activeReport.id) {
        const synced = savedComparisons.find((r) => r.id === activeReport.id);
        if (synced && (synced.doubts?.length ?? 0) > (activeReport.doubts?.length ?? 0)) {
          return { ...activeReport, doubts: synced.doubts };
        }
      }
      return activeReport;
    }
    return savedComparisons[0] || null;
  }, [activeReport, savedComparisons]);

  const activeDoubts = useMemo(
    () =>
      Array.isArray(displayedReport?.doubts) ? displayedReport.doubts : [],
    [displayedReport]
  );

  const doubtsRemaining = Math.max(
    0,
    MAX_DOUBTS_PER_REPORT - activeDoubts.length
  );

  const handleAskDoubt = async (e: FormEvent) => {
    e.preventDefault();
    const reportId = displayedReport?.id;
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
        if (Array.isArray(data.doubts) && displayedReport) {
          setActiveReport({ ...displayedReport, doubts: data.doubts });
        }
        throw new Error(data.error || t("doubts.errorFailed"));
      }

      if (displayedReport) {
        setActiveReport({ ...displayedReport, doubts: data.doubts });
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

  const chartMetrics = useMemo(() => {
    if (!displayedReport) return [];
    const dimLabel =
      displayedReport.mode === "feminine"
        ? tRes("categories.femininity")
        : tRes("categories.masculinity");

    return [
      {
        key: "overall",
        label: t("compare.overallLabel"),
        pastVal: displayedReport.past.score10,
        presentVal: displayedReport.present.score10,
      },
      {
        key: "harmony",
        label: tRes("categories.harmony"),
        pastVal: displayedReport.past.harmony,
        presentVal: displayedReport.present.harmony,
      },
      {
        key: "dimorphism",
        label: dimLabel,
        pastVal: displayedReport.past.dimorphism,
        presentVal: displayedReport.present.dimorphism,
      },
      {
        key: "angularity",
        label: tRes("categories.angularity"),
        pastVal: displayedReport.past.angularity,
        presentVal: displayedReport.present.angularity,
      },
      {
        key: "misc",
        label: tRes("categories.miscellaneous"),
        pastVal: displayedReport.past.misc,
        presentVal: displayedReport.present.misc,
      },
    ];
  }, [displayedReport, t, tRes]);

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

          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#D4AF37]/40 bg-[#D4AF37]/10 px-3 py-1 font-mono text-[11px] font-medium text-[#8B670B] dark:text-[#F6D365]">
            <GitCompare aria-hidden="true" className="h-3.5 w-3.5" />
            <span>{t("compare.eyebrow")}</span>
          </span>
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
            {/* Past vs Present Dual-Photo Uploader & Comparison Engine */}
            <section className="space-y-7 rounded-2xl border border-[#D4AF37]/30 bg-white p-6 shadow-sm sm:p-8 dark:border-[#D4AF37]/30 dark:bg-[#0A0B0E]">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-zinc-200 pb-5 dark:border-white/10">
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
                  <p className="mt-1 max-w-2xl text-sm text-zinc-600 dark:text-zinc-400">
                    {t("quizSubtitle")}
                  </p>
                </div>

                <div className="flex flex-col items-start gap-2.5 sm:items-end">
                  <span className="rounded-full border border-[#D4AF37]/40 bg-[#D4AF37]/10 px-3 py-1 font-mono text-[11px] font-medium text-[#8B670B] dark:text-[#D4AF37]">
                    {t("reportsQuotaBadge", {
                      remaining: comparisonsRemainingToday,
                      total: MAX_DAILY_PRO_COMPARISONS,
                    })}
                  </span>

                  {/* Calibration Mode Toggle */}
                  <div
                    role="group"
                    aria-label={tScanner("modeLabel")}
                    className="inline-flex rounded-xl border border-zinc-200 bg-zinc-100 p-1 dark:border-white/10 dark:bg-white/[0.04]"
                  >
                    {(["masculine", "feminine"] as const).map((m) => {
                      const active = mode === m;
                      return (
                        <button
                          key={m}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setMode(m)}
                          className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-all focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none ${
                            active
                              ? "bg-[#D4AF37] text-[#0A0B0E] shadow-2xs"
                              : "text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white"
                          }`}
                        >
                          {tScanner(m)}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <form onSubmit={handleCompareSubmit} className="space-y-6">
                <div className="grid gap-5 md:grid-cols-2">
                  <PhotoSlotUploader
                    badge={t("compare.pastBadge")}
                    title={t("compare.pastTitle")}
                    hint={t("compare.pastHint")}
                    chooseLabel={t("compare.choosePast")}
                    replaceLabel={t("compare.replacePhoto")}
                    verifiedLabel={t("compare.faceVerified")}
                    loadingLabel={
                      pastStage === "loadingModel"
                        ? tScanner("modelLoading")
                        : tScanner("analyzing")
                    }
                    face={pastFace}
                    busy={pastBusy}
                    dragOver={pastDragOver}
                    error={pastError}
                    accent="past"
                    inputRef={pastInputRef}
                    onSelectFile={(f) => processSlotFile("past", f)}
                    onDragState={setPastDragOver}
                  />

                  <PhotoSlotUploader
                    badge={t("compare.presentBadge")}
                    title={t("compare.presentTitle")}
                    hint={t("compare.presentHint")}
                    chooseLabel={t("compare.choosePresent")}
                    replaceLabel={t("compare.replacePhoto")}
                    verifiedLabel={t("compare.faceVerified")}
                    loadingLabel={
                      presentStage === "loadingModel"
                        ? tScanner("modelLoading")
                        : tScanner("analyzing")
                    }
                    face={presentFace}
                    busy={presentBusy}
                    dragOver={presentDragOver}
                    error={presentError}
                    accent="present"
                    inputRef={presentInputRef}
                    onSelectFile={(f) => processSlotFile("present", f)}
                    onDragState={setPresentDragOver}
                  />
                </div>

                {compareError ? (
                  <div
                    role="alert"
                    className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-700 dark:text-red-300"
                  >
                    {compareError}
                  </div>
                ) : null}

                {comparisonsRemainingToday <= 0 ? (
                  <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300">
                    {t("reportsLimitReached")}
                  </div>
                ) : null}

                <div className="flex flex-col items-stretch justify-between gap-3 sm:flex-row sm:items-center">
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    {pastFace && presentFace
                      ? t("compare.readyStatus")
                      : t("compare.lockedHint")}
                  </p>

                  <button
                    type="submit"
                    disabled={
                      comparing ||
                      pastBusy ||
                      presentBusy ||
                      !pastFace ||
                      !presentFace ||
                      comparisonsRemainingToday <= 0
                    }
                    className="inline-flex h-12 shrink-0 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#F6D365] via-[#D4AF37] to-[#B88B22] px-7 text-sm font-semibold text-[#0A0B0E] shadow-xs transition-opacity hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-45 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none"
                  >
                    {comparing ? (
                      <>
                        <Loader2
                          aria-hidden="true"
                          className="h-4 w-4 animate-spin"
                        />
                        <span>{t("generating")}</span>
                      </>
                    ) : (
                      <>
                        <GitCompare aria-hidden="true" className="h-4 w-4" />
                        <span>
                          {!pastFace || !presentFace
                            ? t("generatePlanLocked")
                            : t("generatePlan")}
                        </span>
                      </>
                    )}
                  </button>
                </div>
              </form>

              {/* Visual Comparison Output */}
              {displayedReport ? (
                <div className="space-y-6 border-t border-zinc-200 pt-7 dark:border-white/10">
                  {/* 1. Hero Progression Banner */}
                  {(() => {
                    const prog = displayedReport.progressionPercent;
                    const deltaTen =
                      displayedReport.present.score10 -
                      displayedReport.past.score10;
                    const isPositive = prog > 0.05;
                    const isNegative = prog < -0.05;
                    const pastTierLabel = getTierLabel(
                      displayedReport.past.tierKey ??
                        classifyTierFromTen(displayedReport.past.score10),
                      displayedReport.mode
                    );
                    const presentTierLabel = getTierLabel(
                      displayedReport.present.tierKey ??
                        classifyTierFromTen(displayedReport.present.score10),
                      displayedReport.mode
                    );

                    return (
                      <div className="rounded-2xl border border-[#D4AF37]/35 bg-gradient-to-br from-zinc-50 via-white to-[#D4AF37]/[0.07] p-5 sm:p-6 dark:from-[#0D0F14] dark:via-[#0A0B0E] dark:to-[#D4AF37]/[0.08]">
                        <div className="flex flex-wrap items-center justify-between gap-4">
                          <div className="flex flex-wrap items-center gap-4 sm:gap-6">
                            {/* Past Score */}
                            <div>
                              <span className="font-mono text-[10px] font-semibold tracking-wider text-zinc-500 uppercase dark:text-zinc-400">
                                {t("compare.pastBadge")}
                              </span>
                              <div className="mt-0.5 flex items-baseline gap-2">
                                <span className="font-mono text-2xl font-bold text-zinc-800 tabular-nums sm:text-3xl dark:text-zinc-200">
                                  {displayedReport.past.score10.toFixed(1)}
                                </span>
                                <span className="text-xs text-zinc-500">
                                  / 10
                                </span>
                              </div>
                              <p className="mt-0.5 font-mono text-[11px] text-zinc-600 dark:text-zinc-400">
                                {pastTierLabel} · PSL{" "}
                                {displayedReport.past.psl.toFixed(2)}
                              </p>
                            </div>

                            <ArrowRight
                              aria-hidden="true"
                              className="h-5 w-5 text-[#9E7812] dark:text-[#D4AF37]"
                            />

                            {/* Present Score */}
                            <div>
                              <span className="font-mono text-[10px] font-semibold tracking-wider text-[#8B670B] uppercase dark:text-[#F6D365]">
                                {t("compare.presentBadge")}
                              </span>
                              <div className="mt-0.5 flex items-baseline gap-2">
                                <span className="font-mono text-2xl font-bold text-zinc-950 tabular-nums sm:text-3xl dark:text-white">
                                  {displayedReport.present.score10.toFixed(1)}
                                </span>
                                <span className="text-xs text-zinc-500">
                                  / 10
                                </span>
                              </div>
                              <p className="mt-0.5 font-mono text-[11px] font-medium text-[#8B670B] dark:text-[#F6D365]">
                                {presentTierLabel} · PSL{" "}
                                {displayedReport.present.psl.toFixed(2)}
                              </p>
                            </div>
                          </div>

                          {/* Progression % Badge */}
                          <div className="flex flex-col items-start gap-1 sm:items-end">
                            <span
                              className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 font-mono text-sm font-bold tabular-nums ${
                                isPositive
                                  ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                  : isNegative
                                    ? "border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300"
                                    : "border-zinc-300 bg-zinc-100 text-zinc-700 dark:border-white/15 dark:bg-white/[0.06] dark:text-zinc-300"
                              }`}
                            >
                              {isPositive ? (
                                <TrendingUp
                                  aria-hidden="true"
                                  className="h-4 w-4"
                                />
                              ) : isNegative ? (
                                <TrendingDown
                                  aria-hidden="true"
                                  className="h-4 w-4"
                                />
                              ) : null}
                              <span>
                                {prog > 0 ? "+" : ""}
                                {prog.toFixed(1)}%{" "}
                                {isPositive
                                  ? t("compare.improvedWord")
                                  : isNegative
                                    ? t("compare.regressedWord")
                                    : t("compare.steadyWord")}
                              </span>
                            </span>
                            <span className="font-mono text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                              {deltaTen > 0 ? "+" : ""}
                              {deltaTen.toFixed(1)} / 10{" "}
                              {t("compare.deltaSuffix")}
                            </span>
                          </div>
                        </div>

                        {displayedReport.summary ? (
                          <div className="mt-4 border-t border-zinc-200/80 pt-4 dark:border-white/10">
                            <p className="font-mono text-[10px] font-semibold tracking-wider text-[#8B670B] uppercase dark:text-[#D4AF37]">
                              {t("sections.summary")}
                            </p>
                            <p className="mt-1.5 text-sm leading-relaxed text-zinc-700 dark:text-zinc-300">
                              {displayedReport.summary}
                            </p>
                          </div>
                        ) : null}
                      </div>
                    );
                  })()}

                  {/* 2. Visual Side-by-Side Dual-Bar Chart */}
                  <div className="rounded-2xl border border-zinc-200 bg-zinc-50/80 p-5 sm:p-6 dark:border-white/10 dark:bg-white/[0.02]">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h3 className="text-base font-semibold text-zinc-950 dark:text-zinc-100">
                          {t("compare.chartTitle")}
                        </h3>
                        <p className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-400">
                          {t("compare.chartSubtitle")}
                        </p>
                      </div>

                      <div className="flex items-center gap-4 font-mono text-[11px]">
                        <span className="inline-flex items-center gap-1.5 text-zinc-600 dark:text-zinc-400">
                          <span className="h-2.5 w-2.5 rounded-sm bg-zinc-400 dark:bg-zinc-500" />
                          <span>{t("compare.pastBadge")}</span>
                        </span>
                        <span className="inline-flex items-center gap-1.5 font-semibold text-zinc-900 dark:text-zinc-100">
                          <span className="h-2.5 w-2.5 rounded-sm bg-gradient-to-r from-[#F6D365] to-[#10B981]" />
                          <span>{t("compare.presentBadge")}</span>
                        </span>
                      </div>
                    </div>

                    <div className="mt-5 space-y-4">
                      {chartMetrics.map((m) => {
                        const delta = m.presentVal - m.pastVal;
                        const pastPct = Math.max(
                          4,
                          Math.min(100, (m.pastVal / 10) * 100)
                        );
                        const presentPct = Math.max(
                          4,
                          Math.min(100, (m.presentVal / 10) * 100)
                        );
                        const improved = delta > 0.05;
                        const dropped = delta < -0.05;

                        return (
                          <div
                            key={m.key}
                            className="rounded-xl border border-zinc-200 bg-white p-3.5 dark:border-white/10 dark:bg-[#09090b]"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                                {m.label}
                              </span>
                              <div className="flex items-center gap-2 font-mono text-xs tabular-nums">
                                <span className="text-zinc-500 dark:text-zinc-400">
                                  {m.pastVal.toFixed(1)}
                                </span>
                                <ArrowRight
                                  aria-hidden="true"
                                  className="h-3 w-3 text-zinc-400"
                                />
                                <span className="font-semibold text-zinc-950 dark:text-white">
                                  {m.presentVal.toFixed(1)}
                                </span>
                                <span
                                  className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                                    improved
                                      ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                      : dropped
                                        ? "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                                        : "bg-zinc-200/80 text-zinc-600 dark:bg-white/10 dark:text-zinc-400"
                                  }`}
                                >
                                  {delta > 0 ? "+" : ""}
                                  {delta.toFixed(1)}
                                </span>
                              </div>
                            </div>

                            <div className="mt-2.5 space-y-1.5">
                              {/* Past bar */}
                              <div className="flex items-center gap-2">
                                <span className="w-12 shrink-0 font-mono text-[10px] text-zinc-500 uppercase">
                                  {t("compare.pastShort")}
                                </span>
                                <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-zinc-200 dark:bg-white/10">
                                  <div
                                    className="h-full rounded-full bg-zinc-400 transition-all duration-700 dark:bg-zinc-500"
                                    style={{ width: `${pastPct}%` }}
                                  />
                                </div>
                              </div>

                              {/* Present bar */}
                              <div className="flex items-center gap-2">
                                <span className="w-12 shrink-0 font-mono text-[10px] font-semibold text-[#8B670B] uppercase dark:text-[#F6D365]">
                                  {t("compare.presentShort")}
                                </span>
                                <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-zinc-200 dark:bg-white/10">
                                  <div
                                    className={`h-full rounded-full transition-all duration-700 ${
                                      dropped
                                        ? "bg-gradient-to-r from-amber-500 to-rose-500"
                                        : "bg-gradient-to-r from-[#D4AF37] to-emerald-500"
                                    }`}
                                    style={{ width: `${presentPct}%` }}
                                  />
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* 3. Genuine Detailed Table Report */}
                  <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white dark:border-white/10 dark:bg-[#09090b]">
                    <div className="grid divide-y divide-zinc-200 md:grid-cols-3 md:divide-x md:divide-y-0 dark:divide-white/10">
                      {/* Column 1: What Improved */}
                      <div className="flex flex-col">
                        <div className="border-b border-zinc-200 bg-emerald-500/[0.08] px-4 py-3 dark:border-white/10 dark:bg-emerald-500/[0.12]">
                          <h3 className="flex items-center gap-2 text-xs font-bold tracking-wider text-emerald-700 uppercase dark:text-emerald-300">
                            <CheckCircle2 aria-hidden="true" className="h-4 w-4" />
                            <span>{t("table.whatImproved")}</span>
                          </h3>
                        </div>
                        <ul className="flex-1 space-y-2.5 p-4 text-sm text-zinc-800 dark:text-zinc-200">
                          {displayedReport.comparisonAudit.whatImproved.map(
                            (item, idx) => (
                              <li key={idx} className="flex items-start gap-2">
                                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
                                <span className="leading-relaxed">{item}</span>
                              </li>
                            )
                          )}
                        </ul>
                      </div>

                      {/* Column 2: What Lacks / Regressed */}
                      <div className="flex flex-col">
                        <div className="border-b border-zinc-200 bg-rose-500/[0.08] px-4 py-3 dark:border-white/10 dark:bg-rose-500/[0.12]">
                          <h3 className="flex items-center gap-2 text-xs font-bold tracking-wider text-rose-700 uppercase dark:text-rose-300">
                            <AlertTriangle aria-hidden="true" className="h-4 w-4" />
                            <span>{t("table.whatLacks")}</span>
                          </h3>
                        </div>
                        <ul className="flex-1 space-y-2.5 p-4 text-sm text-zinc-800 dark:text-zinc-200">
                          {displayedReport.comparisonAudit.whatLacksOrRegressed.map(
                            (item, idx) => (
                              <li key={idx} className="flex items-start gap-2">
                                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-rose-500" />
                                <span className="leading-relaxed">{item}</span>
                              </li>
                            )
                          )}
                        </ul>
                      </div>

                      {/* Column 3: Exact Fixes to Reach Next Tier */}
                      <div className="flex flex-col">
                        <div className="border-b border-zinc-200 bg-[#D4AF37]/[0.12] px-4 py-3 dark:border-white/10 dark:bg-[#D4AF37]/[0.14]">
                          <h3 className="flex items-center gap-2 text-xs font-bold tracking-wider text-[#8B670B] uppercase dark:text-[#F6D365]">
                            <Sparkles aria-hidden="true" className="h-4 w-4" />
                            <span>{t("table.exactFixes")}</span>
                          </h3>
                        </div>
                        <ul className="flex-1 space-y-2.5 p-4 text-sm text-zinc-800 dark:text-zinc-200">
                          {displayedReport.comparisonAudit.exactFixesNextTier.map(
                            (item, idx) => (
                              <li key={idx} className="flex items-start gap-2">
                                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#D4AF37]" />
                                <span className="leading-relaxed">{item}</span>
                              </li>
                            )
                          )}
                        </ul>
                      </div>
                    </div>
                  </div>

                  {/* Past vs Present Halos & Failos Breakdown */}
                  <div className="grid gap-4 md:grid-cols-2">
                    {[
                      {
                        label: t("compare.pastSnapshotTitle"),
                        snap: displayedReport.past,
                      },
                      {
                        label: t("compare.presentSnapshotTitle"),
                        snap: displayedReport.present,
                      },
                    ].map((side, sideIdx) => (
                      <div
                        key={sideIdx}
                        className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-4 dark:border-white/10 dark:bg-white/[0.02]"
                      >
                        <p className="font-mono text-[11px] font-semibold tracking-wider text-zinc-700 uppercase dark:text-zinc-300">
                          {side.label}
                        </p>
                        <div className="mt-2.5 space-y-2 text-xs">
                          {side.snap.halos.length > 0 ? (
                            <div>
                              <span className="font-semibold text-emerald-700 dark:text-emerald-300">
                                {t("compare.halosLabel")}:
                              </span>{" "}
                              <span className="text-zinc-700 dark:text-zinc-300">
                                {side.snap.halos.join(" · ")}
                              </span>
                            </div>
                          ) : null}
                          {side.snap.failos.length > 0 ? (
                            <div>
                              <span className="font-semibold text-amber-700 dark:text-amber-300">
                                {t("compare.failosLabel")}:
                              </span>{" "}
                              <span className="text-zinc-700 dark:text-zinc-300">
                                {side.snap.failos.join(" · ")}
                              </span>
                            </div>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Universal Highlighted Tip */}
                  <div className="flex items-center justify-center">
                    <div className="inline-flex items-center gap-2 rounded-full border border-[#D4AF37]/50 bg-gradient-to-r from-[#F6D365]/20 via-[#D4AF37]/15 to-[#B88B22]/20 px-4 py-2 text-xs font-semibold text-[#8B670B] shadow-2xs dark:text-[#F6D365]">
                      <Sparkles aria-hidden="true" className="h-3.5 w-3.5" />
                      <span>{t("table.universalTip")}</span>
                    </div>
                  </div>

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
                            !displayedReport?.id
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
                            !displayedReport?.id ||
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

            {/* Past Comparisons History Switcher */}
            {savedComparisons.length > 0 ? (
              <section className="rounded-2xl border border-zinc-200 bg-white p-5 sm:p-6 dark:border-white/10 dark:bg-[#0A0B0E]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <History
                      aria-hidden="true"
                      className="h-4 w-4 text-[#9E7812] dark:text-[#D4AF37]"
                    />
                    <h2 className="text-base font-semibold text-zinc-950 dark:text-zinc-100">
                      {t("compare.historyHeading")}
                    </h2>
                  </div>
                  <span className="text-xs text-zinc-500 dark:text-zinc-400">
                    {t("compare.historyHint")}
                  </span>
                </div>

                <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {savedComparisons.slice(0, 8).map((item, idx) => {
                    const key = item.id || `cmp-${idx}`;
                    const isActive = displayedReport?.id === item.id;
                    const prog = item.progressionPercent;
                    const pos = prog > 0.05;
                    const neg = prog < -0.05;

                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => {
                          setActiveReport(item);
                          setDoubtError(null);
                          setDoubtQuestion("");
                        }}
                        className={`rounded-xl border p-3.5 text-start transition-all focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none ${
                          isActive
                            ? "border-[#D4AF37] bg-[#D4AF37]/10"
                            : "border-zinc-200 bg-zinc-50 hover:border-[#D4AF37]/50 dark:border-white/10 dark:bg-white/[0.02] dark:hover:border-[#D4AF37]/45"
                        }`}
                      >
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="font-mono text-sm font-bold text-zinc-900 tabular-nums dark:text-zinc-100">
                            {item.past.score10.toFixed(1)} →{" "}
                            {item.present.score10.toFixed(1)}
                          </span>
                          <span
                            className={`font-mono text-xs font-semibold tabular-nums ${
                              pos
                                ? "text-emerald-600 dark:text-emerald-400"
                                : neg
                                  ? "text-rose-600 dark:text-rose-400"
                                  : "text-zinc-500 dark:text-zinc-400"
                            }`}
                          >
                            {prog > 0 ? "+" : ""}
                            {prog.toFixed(1)}%
                          </span>
                        </div>
                        <div className="mt-2 flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
                          <span>
                            {new Intl.DateTimeFormat(locale, {
                              dateStyle: "medium",
                            }).format(new Date(item.createdAt))}
                          </span>
                          <span className="font-mono text-[10px] uppercase">
                            {getTierLabel(
                              item.present.tierKey ??
                                classifyTierFromTen(item.present.score10),
                              item.mode
                            )}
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
