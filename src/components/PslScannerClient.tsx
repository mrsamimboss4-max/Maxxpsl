"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  AlertTriangle,
  Camera,
  Check,
  ChevronDown,
  Clock,
  Crown,
  Info,
  Loader2,
  Lock,
  RefreshCw,
  Share2,
  Shield,
  Sparkles,
  Trophy,
  Upload,
  X,
} from "lucide-react";
import { Link } from "@/i18n/navigation";
import { AuthModal } from "@/components/AuthModal";
import { CoachingPanel } from "@/components/CoachingPanel";
import { MogShareCard } from "@/components/MogShareCard";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { TierListSection } from "@/components/TierListSection";
import {
  verifyAndCropFaceFromImage,
  type VerifiedFacePayload,
} from "@/lib/face-verify";
import {
  rebuildScanFromDbRow,
  saveActiveGuideScanSession,
} from "@/lib/guide-session";
import {
  createChallengeLink,
  getChallengeShareMetadata,
  shareOrCopyChallengeUrl,
} from "@/lib/share-challenge";
import {
  PRO_DAILY_COMPARISON_LIMIT,
  PRO_DAILY_SCAN_LIMIT,
  TEMP_BYPASS_ALL_LIMITS,
  TRIAL_COMPARISON_LIMIT,
  TRIAL_DAILY_SCAN_LIMIT,
  TRIAL_DAILY_SHARE_LIMIT,
  TRIAL_GUIDE_LIMIT,
  isProProfileActive,
  type BillingCurrency,
  type ProPlanId,
} from "@/lib/plans";
import {
  FREE_DAILY_SCAN_LIMIT,
  calibratePslScores,
  getScoreBarGradient,
  getTierLabel,
  getTierMeta,
  pslToTenScale,
  tenScaleToPercentIndex,
} from "@/lib/psl-engine";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import {
  TEMP_BYPASS_FREE_SCAN_LIMIT,
  canPerformFreeScan,
  readLocalDailyUsage,
  saveLocalDailyUsage,
} from "@/lib/usage-limits";
import type {
  DailyUsageState,
  FacialMetrics,
  MogChallengeData,
  PslScanResult,
  ScaleMode,
} from "@/types/psl";

interface PslScannerClientProps {
  challengeScore?: string | null;
  activeChallenge?: MogChallengeData | null;
  serverCurrency?: BillingCurrency | null;
  seoAndFaqSlot: React.ReactNode;
}

export function PslScannerClient({
  challengeScore,
  activeChallenge = null,
  serverCurrency = null,
  seoAndFaqSlot,
}: PslScannerClientProps) {
  const tHero = useTranslations("hero");
  const tScan = useTranslations("scanner");
  const tRes = useTranslations("results");
  const tChallenge = useTranslations("challenge");
  const tShare = useTranslations("shareCard");
  const tTrialModal = useTranslations("trialModal");
  const locale = useLocale();

  const [scaleMode, setScaleMode] = useState<ScaleMode>("masculine");
  const [expandedCategory, setExpandedCategory] = useState<
    keyof PslScanResult["categories"] | null
  >(null);
  const [counterSharing, setCounterSharing] = useState(false);
  const [counterCopied, setCounterCopied] = useState(false);
  const [usage, setUsage] = useState<DailyUsageState>({
    date: "",
    scansUsed: 0,
    sharesUsed: 0,
  });
  const [scanResult, setScanResult] = useState<PslScanResult | null>(null);
  const resultCardRef = useRef<HTMLDivElement | null>(null);
  const [verifiedFace, setVerifiedFace] = useState<VerifiedFacePayload | null>(null);
  const [scanDbId, setScanDbId] = useState<string | null>(null);
  const [savedFlag, setSavedFlag] = useState(false);

  const [scanning, setScanning] = useState(false);
  const [scoring, setScoring] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const landmarkerRef = useRef<unknown>(null);

  const [authOpen, setAuthOpen] = useState(false);
  const [guestLimitModalOpen, setGuestLimitModalOpen] = useState(false);
  const [guestTrialLoading, setGuestTrialLoading] = useState(false);
  const [guestTrialError, setGuestTrialError] = useState<string | null>(null);
  const [upgradeModalOpen, setUpgradeModalOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<"save" | "unlock" | null>(
    null
  );
  const [userId, setUserId] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [userName, setUserName] = useState<string | null>(null);
  const [userAvatarUrl, setUserAvatarUrl] = useState<string | null>(null);
  const [isPro, setIsPro] = useState(false);
  const [isLifetimePro, setIsLifetimePro] = useState(false);
  const [isTrialActive, setIsTrialActive] = useState(false);
  const [trialExpiresAt, setTrialExpiresAt] = useState<string | null>(null);
  const [trialTimeLeftText, setTrialTimeLeftText] = useState<string>("");
  const [guidesUsed, setGuidesUsed] = useState<number>(0);
  const [guideUnlocking, setGuideUnlocking] = useState(false);
  const [revealedGuideScanId, setRevealedGuideScanId] = useState<string | null>(
    null
  );
  const [proPlan, setProPlan] = useState<string | null>(null);
  const [proExpiresAt, setProExpiresAt] = useState<string | null>(null);
  const justUnlockedAtRef = useRef<number>(0);
  const [savedScans, setSavedScans] = useState<Array<Record<string, unknown>>>([]);
  const [reports, setReports] = useState<Array<Record<string, unknown>>>([]);
  const [reportsUsedToday, setReportsUsedToday] = useState<number>(0);

  const PENDING_GUEST_STORAGE_KEY = "freepsl_pending_guest_auth_v1";

  const persistPendingGuestToStorage = useCallback(
    (scan: PslScanResult | null, action: "save" | "unlock" | null) => {
      if (typeof window === "undefined" || !scan) return;
      const payload = {
        scan,
        pendingAction: action,
        savedAt: Date.now(),
      };
      try {
        window.localStorage.setItem(
          PENDING_GUEST_STORAGE_KEY,
          JSON.stringify(payload)
        );
      } catch {
        // Retry without photoDataUrl if browser storage quota is tight
        try {
          window.localStorage.setItem(
            PENDING_GUEST_STORAGE_KEY,
            JSON.stringify({
              scan: { ...scan, photoDataUrl: undefined },
              pendingAction: action,
              savedAt: Date.now(),
            })
          );
        } catch {
          // Ignore storage unavailability
        }
      }
    },
    []
  );

  const persistScanToAccount = useCallback(
    async (scan: PslScanResult) => {
      const res = await fetch("/api/scans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(scan),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          scan?: { id?: string };
          isPro?: boolean;
        };
        if (data.scan?.id) setScanDbId(data.scan.id);
        if (typeof data.isPro === "boolean") setIsPro(data.isPro);
        setSavedFlag(true);
      }
    },
    []
  );

  const refreshAccountState = useCallback(async (): Promise<{
    isPro: boolean;
  } | null> => {
    try {
      const res = await fetch("/api/scans", { cache: "no-store" });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        user: {
          id: string;
          email: string;
          fullName?: string | null;
          avatarUrl?: string | null;
        } | null;
        isPro: boolean;
        isLifetimePro?: boolean;
        isTrialActive?: boolean;
        trialExpiresAt?: string | null;
        proPlan?: string | null;
        proExpiresAt?: string | null;
        scans: Array<Record<string, unknown>>;
        reports: Array<Record<string, unknown>>;
        reportsUsedToday?: number;
      };

      const withinRecentUnlock =
        justUnlockedAtRef.current > 0 &&
        Date.now() - justUnlockedAtRef.current < 8000;
      const effectiveIsPro = Boolean(data.isPro) || withinRecentUnlock;
      const effectivePlan = data.proPlan ?? null;
      const effectiveLifetime =
        Boolean(data.isLifetimePro) ||
        (effectiveIsPro && effectivePlan === "pro_lifetime");
      const effectiveTrial = !effectiveIsPro && Boolean(data.isTrialActive);

      setUserId(data.user?.id ?? null);
      setUserEmail(data.user?.email ?? null);
      setUserName(data.user?.fullName ?? null);
      setUserAvatarUrl(data.user?.avatarUrl ?? null);
      setIsPro(effectiveIsPro);
      setIsLifetimePro(effectiveLifetime);
      setIsTrialActive(effectiveTrial);
      setTrialExpiresAt(effectiveIsPro ? null : (data.trialExpiresAt ?? null));
      if (data.proPlan !== undefined && (data.proPlan || !withinRecentUnlock)) {
        setProPlan(data.proPlan ?? null);
      }
      if (
        data.proExpiresAt !== undefined &&
        (data.proExpiresAt || !withinRecentUnlock)
      ) {
        setProExpiresAt(data.proExpiresAt ?? null);
      }
      setSavedScans(data.scans || []);
      setReports(data.reports || []);
      if (typeof data.reportsUsedToday === "number") {
        setReportsUsedToday(data.reportsUsedToday);
      }

      if (data.user?.id && typeof window !== "undefined") {
        const rawPending = window.localStorage.getItem(PENDING_GUEST_STORAGE_KEY);
        if (rawPending) {
          window.localStorage.removeItem(PENDING_GUEST_STORAGE_KEY);
          try {
            const parsed = JSON.parse(rawPending) as {
              scan?: PslScanResult;
              pendingAction?: "save" | "unlock" | null;
              savedAt?: number;
            };
            const isFresh =
              typeof parsed.savedAt === "number" &&
              Date.now() - parsed.savedAt < 30 * 60 * 1000;
            if (isFresh && parsed.scan && typeof parsed.scan.pslScore === "number") {
              setScanResult((prev) => prev || parsed.scan || null);
              const existingMatch = (data.scans || []).find(
                (row) =>
                  parsed.scan?.localId &&
                  row.guest_token === parsed.scan.localId
              );
              let resolvedPro = effectiveIsPro;
              if (existingMatch?.id) {
                setScanDbId(String(existingMatch.id));
                setSavedFlag(true);
              } else {
                await persistScanToAccount(parsed.scan);
                const refreshed = await fetch("/api/scans", {
                  cache: "no-store",
                }).catch(() => null);
                if (refreshed && refreshed.ok) {
                  const nextData = (await refreshed.json()) as {
                    scans?: Array<Record<string, unknown>>;
                    isPro?: boolean;
                    proPlan?: string | null;
                    proExpiresAt?: string | null;
                  };
                  setSavedScans(nextData.scans || []);
                  if (typeof nextData.isPro === "boolean") {
                    resolvedPro = nextData.isPro || withinRecentUnlock;
                    setIsPro(resolvedPro);
                  }
                  if (nextData.proPlan) setProPlan(nextData.proPlan);
                  if (nextData.proExpiresAt !== undefined) {
                    setProExpiresAt(nextData.proExpiresAt ?? null);
                  }
                }
              }
              if (parsed.pendingAction === "unlock") {
                if (!resolvedPro) {
                  setUpgradeModalOpen(true);
                } else {
                  setTimeout(() => {
                    (
                      document.getElementById("pro-plan-cards") ??
                      document.getElementById("coaching")
                    )?.scrollIntoView({ behavior: "smooth", block: "start" });
                  }, 250);
                }
              }
            }
          } catch {
            // Ignore corrupted storage entry
          }
        }
      }
      return { isPro: effectiveIsPro };
    } catch {
      return null;
    }
  }, [persistScanToAccount]);

  const syncLimitsFromServer = useCallback(async () => {
    try {
      const r = await fetch("/api/limits", { cache: "no-store" });
      if (!r.ok) return;
      const d = (await r.json()) as {
        date: string;
        scope?: string;
        isPro?: boolean;
        isLifetimePro?: boolean;
        isTrialActive?: boolean;
        trialExpiresAt?: string | null;
        scansUsed: number;
        sharesUsed: number;
        guidesUsed?: number;
      } | null;
      if (!d) return;
      const withinRecentUnlock =
        justUnlockedAtRef.current > 0 &&
        Date.now() - justUnlockedAtRef.current < 8000;
      const effectivePro = Boolean(d.isPro) || withinRecentUnlock;
      setIsPro(effectivePro);
      if (typeof d.isLifetimePro === "boolean" && !withinRecentUnlock) {
        setIsLifetimePro(d.isLifetimePro);
      }
      setIsTrialActive(!effectivePro && Boolean(d.isTrialActive));
      setTrialExpiresAt(effectivePro ? null : (d.trialExpiresAt ?? null));
      if (typeof d.guidesUsed === "number") {
        setGuidesUsed(d.guidesUsed);
      }
      const nextUsage: DailyUsageState = {
        date: d.date,
        scansUsed: d.scansUsed,
        sharesUsed: d.sharesUsed,
      };
      setUsage(nextUsage);
      saveLocalDailyUsage(nextUsage, d.scope || "guest");
    } catch {
      // Keep current client usage state on transient network error
    }
  }, []);

  // Exact per-user 24h trial countdown + automatic revert to Free on expiry
  useEffect(() => {
    if (isPro || !trialExpiresAt) {
      setIsTrialActive(false);
      setTrialTimeLeftText("");
      return;
    }
    const expiryMs = new Date(trialExpiresAt).getTime();
    if (!Number.isFinite(expiryMs)) {
      setIsTrialActive(false);
      setTrialTimeLeftText("");
      return;
    }

    const updateClock = () => {
      const diff = expiryMs - Date.now();
      if (diff <= 0) {
        setIsTrialActive(false);
        setTrialTimeLeftText("");
        syncLimitsFromServer();
        refreshAccountState();
        return false;
      }
      const totalSec = Math.floor(diff / 1000);
      const hours = Math.floor(totalSec / 3600);
      const mins = Math.floor((totalSec % 3600) / 60);
      const secs = totalSec % 60;
      setIsTrialActive(true);
      setTrialTimeLeftText(
        hours > 0
          ? `${hours}h ${String(mins).padStart(2, "0")}m`
          : `${mins}m ${String(secs).padStart(2, "0")}s`
      );
      return true;
    };

    if (!updateClock()) return;

    const diffNow = expiryMs - Date.now();
    const intervalMs = diffNow <= 120_000 ? 1000 : 15_000;
    const intervalId = window.setInterval(() => {
      if (!updateClock()) {
        window.clearInterval(intervalId);
      }
    }, intervalMs);

    const exactTimeoutId = window.setTimeout(() => {
      updateClock();
    }, Math.min(diffNow + 150, 2_147_000_000));

    return () => {
      window.clearInterval(intervalId);
      window.clearTimeout(exactTimeoutId);
    };
  }, [isPro, trialExpiresAt, syncLimitsFromServer, refreshAccountState]);

  // Sync quota from localStorage + server cookie/IP + account state on mount
  useEffect(() => {
    setUsage(readLocalDailyUsage("guest"));
    refreshAccountState();
    syncLimitsFromServer();
  }, [refreshAccountState, syncLimitsFromServer]);

  // Supabase Postgres Realtime subscription for live Pro unlock & scan history
  useEffect(() => {
    if (!userId) return;
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;

    const channel = supabase
      .channel(`psl-user-${userId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "profiles",
          filter: `id=eq.${userId}`,
        },
        (payload) => {
          const next = payload.new as
            | {
              is_pro?: boolean;
              pro_plan?: string | null;
              pro_expires_at?: string | null;
            }
            | undefined;
          if (typeof next?.is_pro === "boolean") {
            const nextActive = isProProfileActive(next);
            const withinRecentUnlock =
              justUnlockedAtRef.current > 0 &&
              Date.now() - justUnlockedAtRef.current < 8000;
            if (nextActive || !withinRecentUnlock) {
              setIsPro(nextActive);
            }
          }
          if (typeof next?.pro_plan !== "undefined") {
            setProPlan(next.pro_plan ?? null);
          }
          if (typeof next?.pro_expires_at !== "undefined") {
            setProExpiresAt(next.pro_expires_at ?? null);
          }
        }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "scans",
          filter: `user_id=eq.${userId}`,
        },
        () => {
          refreshAccountState();
        }
      )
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

  const stopCamera = useCallback(() => {
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    if (!cameraActive || !streamRef.current || !videoRef.current) return;
    const video = videoRef.current;
    if (video.srcObject !== streamRef.current) {
      video.srcObject = streamRef.current;
    }
    video.play().catch(() => { });
  }, [cameraActive]);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  const handleAuthComplete = useCallback(async () => {
    if (typeof window !== "undefined") {
      window.localStorage.removeItem(PENDING_GUEST_STORAGE_KEY);
    }
    if (scanResult && !savedFlag) {
      await persistScanToAccount(scanResult);
    }
    const fresh = await refreshAccountState();
    await syncLimitsFromServer();
    const resolvedIsPro = fresh?.isPro ?? isPro;
    if (pendingAction === "unlock") {
      if (!resolvedIsPro) {
        setUpgradeModalOpen(true);
      } else {
        (
          document.getElementById("pro-plan-cards") ??
          document.getElementById("coaching")
        )?.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    }
    setPendingAction(null);
  }, [refreshAccountState, syncLimitsFromServer, scanResult, savedFlag, persistScanToAccount, pendingAction, isPro]);

  const handleSignOut = async () => {
    const supabase = getSupabaseBrowserClient();
    if (supabase) {
      await supabase.auth.signOut();
    }
    if (typeof window !== "undefined") {
      window.localStorage.removeItem(PENDING_GUEST_STORAGE_KEY);
    }
    justUnlockedAtRef.current = 0;
    setUserId(null);
    setUserEmail(null);
    setUserName(null);
    setUserAvatarUrl(null);
    setIsPro(false);
    setIsLifetimePro(false);
    setIsTrialActive(false);
    setTrialExpiresAt(null);
    setTrialTimeLeftText("");
    setGuidesUsed(0);
    setRevealedGuideScanId(null);
    setProPlan(null);
    setProExpiresAt(null);
    setSavedScans([]);
    setReports([]);
    setReportsUsedToday(0);
    setSavedFlag(false);
    await syncLimitsFromServer();
  };

  const verifyFaceSource = async (
    imgSource: HTMLImageElement,
    srcWidth: number,
    srcHeight: number
  ) => {
    setScanError(null);
    setScanResult(null);
    setVerifiedFace(null);
    setSavedFlag(false);
    setScanDbId(null);
    setExpandedCategory(null);
    setScanning(true);

    try {
      const payload = await verifyAndCropFaceFromImage({
        imgSource,
        srcWidth,
        srcHeight,
        landmarkerRef,
        noFaceMessage: tScan("noFaceError"),
        onStage: (stage) => {
          setStatusMessage(
            stage === "loadingModel" ? tScan("modelLoading") : tScan("analyzing")
          );
        },
      });
      setVerifiedFace(payload);
    } catch (err) {
      setScanError(
        err instanceof Error ? err.message : tScan("noFaceError")
      );
    } finally {
      setScanning(false);
      setStatusMessage(null);
    }
  };

  const handleGetMyScore = async () => {
    if (!verifiedFace || scoring || scanning) return;
    setScanError(null);

    const activeScanLimit = isPro
      ? PRO_DAILY_SCAN_LIMIT
      : isTrialActive
        ? TRIAL_DAILY_SCAN_LIMIT
        : FREE_DAILY_SCAN_LIMIT;

    if (!TEMP_BYPASS_ALL_LIMITS && usage.scansUsed >= activeScanLimit) {
      if (!isPro && !isTrialActive && !userEmail) {
        setGuestTrialError(null);
        setGuestLimitModalOpen(true);
        return;
      }
      setScanError(
        isPro
          ? tScan("proLimitReached")
          : isTrialActive
            ? tScan("trialLimitReached")
            : tScan("limitReached")
      );
      return;
    }

    if (!isTrialActive && !canPerformFreeScan(usage, isPro)) {
      if (!isPro && !userEmail) {
        setGuestTrialError(null);
        setGuestLimitModalOpen(true);
        return;
      }
      setScanError(tScan("limitReached"));
      return;
    }

    setScoring(true);
    setStatusMessage(tScan("scoringAi"));
    setSavedFlag(false);
    setScanDbId(null);
    setExpandedCategory(null);

    try {
      let result = calibratePslScores(
        verifiedFace.metrics,
        scaleMode,
        locale,
        verifiedFace.cleanDataUrl
      );

      let quotaExceeded = false;
      let serverScansUsed: number | null = null;
      let serverSharesUsed: number | null = null;
      try {
        const apiRes = await fetch("/api/analyze-face", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            imageDataUrl: verifiedFace.apiDataUrl,
            metrics: verifiedFace.metrics,
            mode: scaleMode,
            locale,
          }),
        });
        if (apiRes.status === 429) {
          quotaExceeded = true;
          const errBody = (await apiRes.json().catch(() => null)) as {
            scansUsed?: number;
            sharesUsed?: number;
          } | null;
          if (typeof errBody?.scansUsed === "number") {
            const synced: DailyUsageState = {
              date: usage.date,
              scansUsed: errBody.scansUsed,
              sharesUsed:
                typeof errBody.sharesUsed === "number"
                  ? errBody.sharesUsed
                  : usage.sharesUsed,
            };
            setUsage(synced);
            saveLocalDailyUsage(synced, userId ? `user:${userId}` : "guest");
          }
        } else if (apiRes.ok) {
          const vision = (await apiRes.json()) as {
            pslScore?: number;
            tenScore?: number;
            tierKey?: PslScanResult["tierKey"];
            percentile?: number;
            categories?: PslScanResult["categories"];
            halos?: string[];
            failos?: string[];
            anatomicalSummary?: string;
            scansUsed?: number;
            sharesUsed?: number;
          };
          if (typeof vision.scansUsed === "number") {
            serverScansUsed = vision.scansUsed;
          }
          if (typeof vision.sharesUsed === "number") {
            serverSharesUsed = vision.sharesUsed;
          }
          if (
            typeof vision.pslScore === "number" &&
            vision.tierKey &&
            typeof vision.percentile === "number" &&
            vision.categories
          ) {
            result = {
              ...result,
              pslScore: vision.pslScore,
              tenScore:
                typeof vision.tenScore === "number"
                  ? vision.tenScore
                  : pslToTenScale(vision.pslScore),
              tierKey: vision.tierKey,
              percentile: vision.percentile,
              categories: vision.categories,
              halos: Array.isArray(vision.halos) ? vision.halos : undefined,
              failos: Array.isArray(vision.failos) ? vision.failos : undefined,
              anatomicalSummary:
                typeof vision.anatomicalSummary === "string"
                  ? vision.anatomicalSummary
                  : undefined,
            };
          }
        }
      } catch {
        // Offline fallback: record scan count via /api/limits if reachable
        if (isPro || !TEMP_BYPASS_FREE_SCAN_LIMIT) {
          fetch("/api/limits", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "scan" }),
          }).catch(() => { });
        }
      }

      if (quotaExceeded) {
        if (!isPro && !isTrialActive && !userEmail) {
          setGuestTrialError(null);
          setGuestLimitModalOpen(true);
          return;
        }
        throw new Error(
          isPro
            ? tScan("proLimitReached")
            : isTrialActive
              ? tScan("trialLimitReached")
              : tScan("limitReached")
        );
      }

      let resolvedScansUsed = usage.scansUsed;
      if (isPro || isTrialActive || !TEMP_BYPASS_FREE_SCAN_LIMIT) {
        resolvedScansUsed =
          serverScansUsed !== null ? serverScansUsed : usage.scansUsed + 1;
        const nextUsage: DailyUsageState = {
          date: usage.date,
          scansUsed: resolvedScansUsed,
          sharesUsed:
            serverSharesUsed !== null ? serverSharesUsed : usage.sharesUsed,
        };
        setUsage(nextUsage);
        saveLocalDailyUsage(nextUsage, userId ? `user:${userId}` : "guest");
      }

      setScanResult(result);
      window.requestAnimationFrame(() => {
        resultCardRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "start",
        });
      });

      // Proactively open the 24h Trial popup right after a guest finishes their 5th scan
      if (
        !TEMP_BYPASS_ALL_LIMITS &&
        !isPro &&
        !isTrialActive &&
        !userEmail &&
        resolvedScansUsed >= FREE_DAILY_SCAN_LIMIT
      ) {
        window.setTimeout(() => {
          setGuestTrialError(null);
          setGuestLimitModalOpen(true);
        }, 450);
      }
    } catch (err) {
      setScanError(
        err instanceof Error ? err.message : tScan("noFaceError")
      );
    } finally {
      setScoring(false);
      setStatusMessage(null);
    }
  };

  const processSelectedFile = (file: File) => {
    if (!file.type.startsWith("image/")) {
      setScanError(tScan("noFaceError"));
      return;
    }
    stopCamera();

    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      verifyFaceSource(img, img.naturalWidth, img.naturalHeight).finally(
        () => URL.revokeObjectURL(objectUrl)
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      setScanError(tScan("noFaceError"));
    };
    img.src = objectUrl;
  };

  const processFileRef = useRef(processSelectedFile);
  processFileRef.current = processSelectedFile;

  useEffect(() => {
    const handleWindowPaste = (event: ClipboardEvent) => {
      if (scanning || scoring || cameraActive || authOpen) return;

      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }

      const items = event.clipboardData?.items;
      let imageFile: File | null = null;
      if (items) {
        for (const item of Array.from(items)) {
          if (item.type.startsWith("image/")) {
            imageFile = item.getAsFile();
            if (imageFile) break;
          }
        }
      }
      if (!imageFile && event.clipboardData?.files?.length) {
        const candidate = event.clipboardData.files[0];
        if (candidate.type.startsWith("image/")) {
          imageFile = candidate;
        }
      }

      if (imageFile) {
        event.preventDefault();
        processFileRef.current(imageFile);
      }
    };

    window.addEventListener("paste", handleWindowPaste);
    return () => {
      window.removeEventListener("paste", handleWindowPaste);
    };
  }, [scanning, scoring, cameraActive, authOpen]);

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    processSelectedFile(file);
  };

  const handleDragOver = (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!scanning && !isDragging) {
      setIsDragging(true);
    }
  };

  const handleDragLeave = (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (scanning) return;

    const file = e.dataTransfer?.files?.[0];
    if (!file) return;
    processSelectedFile(file);
  };

  const handleStartCamera = async () => {
    setScanError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: "user",
          width: { ideal: 1280 },
          height: { ideal: 960 },
        },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
    } catch {
      setScanError("Camera permission denied or unavailable.");
    }
  };

  const handleCaptureCamera = async () => {
    const video = videoRef.current;
    if (!video || scanning) return;

    const waitForFrame = () =>
      new Promise<boolean>((resolve) => {
        if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
          resolve(true);
          return;
        }
        const startedAt = performance.now();
        const check = () => {
          if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
            resolve(true);
            return;
          }
          if (performance.now() - startedAt > 1500) {
            resolve(false);
            return;
          }
          requestAnimationFrame(check);
        };
        requestAnimationFrame(check);
      });

    const ready = await waitForFrame();
    if (!ready) {
      setScanError("Camera frame not ready yet. Please try capturing again.");
      return;
    }

    const vw = video.videoWidth;
    const vh = video.videoHeight;
    const captureCanvas = document.createElement("canvas");
    captureCanvas.width = vw;
    captureCanvas.height = vh;
    const ctx = captureCanvas.getContext("2d");
    if (!ctx) return;

    // Match the live mirrored front-camera view cleanly
    ctx.save();
    ctx.translate(vw, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, 0, 0, vw, vh);
    ctx.restore();

    const blob = await new Promise<Blob | null>((resolve) =>
      captureCanvas.toBlob(resolve, "image/jpeg", 0.92)
    );

    let captureFile: File | null = null;
    if (blob) {
      captureFile = new File([blob], "camera-capture.jpg", {
        type: "image/jpeg",
      });
    } else {
      const fallbackDataUrl = captureCanvas.toDataURL("image/jpeg", 0.92);
      const res = await fetch(fallbackDataUrl);
      const fallbackBlob = await res.blob();
      captureFile = new File([fallbackBlob], "camera-capture.jpg", {
        type: "image/jpeg",
      });
    }

    stopCamera();
    processSelectedFile(captureFile);
  };

  const handleShareRecorded = async (): Promise<boolean> => {
    if (TEMP_BYPASS_ALL_LIMITS) {
      await fetch("/api/limits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "share" }),
      }).catch(() => null);
      return true;
    }

    // Standard Mog Cards (Free/Guest) and Golden Pro Mog Cards (Paid Pro) are unlimited;
    // only active 24h Trial Golden Mog Cards are capped at TRIAL_DAILY_SHARE_LIMIT (3/day).
    if (!isPro && isTrialActive && usage.sharesUsed >= TRIAL_DAILY_SHARE_LIMIT) {
      return false;
    }

    const res = await fetch("/api/limits", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "share" }),
    }).catch(() => null);

    if (res && res.status === 429 && !isPro && isTrialActive) return false;

    const data =
      res && res.ok
        ? ((await res.json().catch(() => null)) as {
          scansUsed?: number;
          sharesUsed?: number;
        } | null)
        : null;

    const nextUsage: DailyUsageState = {
      date: usage.date,
      scansUsed:
        typeof data?.scansUsed === "number" ? data.scansUsed : usage.scansUsed,
      sharesUsed:
        typeof data?.sharesUsed === "number"
          ? data.sharesUsed
          : usage.sharesUsed + 1,
    };
    setUsage(nextUsage);
    saveLocalDailyUsage(nextUsage, userId ? `user:${userId}` : "guest");
    return true;
  };

  const handleSelectSavedScan = useCallback(
    (row: Record<string, unknown>) => {
      const rebuilt = rebuildScanFromDbRow(row, { isPro, locale });
      if (!rebuilt) return;

      setVerifiedFace(null);
      setScanResult(rebuilt);
      setScanDbId(String(row.id));
      setSavedFlag(true);
      setScanError(null);
      setStatusMessage(null);
      saveActiveGuideScanSession(rebuilt, String(row.id));
      document
        .getElementById("scanner")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    },
    [isPro, locale]
  );

  useEffect(() => {
    if (scanResult) {
      saveActiveGuideScanSession(scanResult, scanDbId);
    }
  }, [scanResult, scanDbId]);

  const handleClickUnlock = () => {
    if (!userEmail) {
      setPendingAction("unlock");
      persistPendingGuestToStorage(scanResult, "unlock");
      setAuthOpen(true);
      return;
    }
    if (!isLifetimePro) {
      setUpgradeModalOpen(true);
      return;
    }
    (
      document.getElementById("pro-plan-cards") ??
      document.getElementById("coaching")
    )?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const handleRevealTrialGuide = async () => {
    if (!scanResult || guideUnlocking) return;
    const scanKey =
      scanResult.localId || scanResult.id || `${scanResult.pslScore}:${scanResult.createdAt}`;
    if (revealedGuideScanId === scanKey) return;

    if (!TEMP_BYPASS_ALL_LIMITS && guidesUsed >= TRIAL_GUIDE_LIMIT) {
      setUpgradeModalOpen(true);
      return;
    }

    setGuideUnlocking(true);
    try {
      const res = await fetch("/api/limits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "guide" }),
      });
      const data = (await res.json().catch(() => null)) as {
        allowed?: boolean;
        guidesUsed?: number;
      } | null;
      if (typeof data?.guidesUsed === "number") {
        setGuidesUsed(data.guidesUsed);
      }
      if (!res.ok || data?.allowed === false) {
        setUpgradeModalOpen(true);
        return;
      }
      setRevealedGuideScanId(scanKey);
    } catch {
      setUpgradeModalOpen(true);
    } finally {
      setGuideUnlocking(false);
    }
  };

  const handleStartGuestTrial = async () => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setGuestLimitModalOpen(false);
      setAuthOpen(true);
      return;
    }
    setGuestTrialLoading(true);
    setGuestTrialError(null);
    persistPendingGuestToStorage(scanResult, null);
    const redirectTo = `${window.location.origin}/api/auth/callback?next=/${locale}`;
    const { error: oauthErr } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo },
    });
    if (oauthErr) {
      setGuestTrialError(oauthErr.message);
      setGuestTrialLoading(false);
    }
  };

  const handleShareChallengeBack = async () => {
    if (!scanResult || counterSharing) return;

    setCounterSharing(true);
    try {
      const displayName =
        userName?.trim() || (userEmail ? userEmail.split("@")[0] : "Challenger");
      const created = await createChallengeLink({
        scan: scanResult,
        challengerName: displayName,
        locale,
      });
      const meta = getChallengeShareMetadata(scanResult);
      const outcome = await shareOrCopyChallengeUrl({
        url: created.url,
        title: tShare("shareNativeTitle", {
          score: meta.scoreStr,
          tier: meta.tierLabel,
        }),
        text: tShare("shareNativeText", {
          score: meta.scoreStr,
          tier: meta.tierLabel,
        }),
      });
      if (outcome === "copied") {
        setCounterCopied(true);
        window.setTimeout(() => setCounterCopied(false), 2600);
      }
    } catch {
      document
        .getElementById("mog-card-section")
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
    } finally {
      setCounterSharing(false);
    }
  };

  const activeTierMeta = useMemo(
    () => (scanResult ? getTierMeta(scanResult.tierKey) : null),
    [scanResult]
  );

  const scansRemaining = Math.max(0, FREE_DAILY_SCAN_LIMIT - usage.scansUsed);
  const trialScansRemaining = Math.max(0, TRIAL_DAILY_SCAN_LIMIT - usage.scansUsed);
  const trialSharesRemaining = Math.max(0, TRIAL_DAILY_SHARE_LIMIT - usage.sharesUsed);
  const trialComparisonsRemaining = Math.max(
    0,
    TRIAL_COMPARISON_LIMIT - reportsUsedToday
  );
  const trialGuidesRemaining = Math.max(0, TRIAL_GUIDE_LIMIT - guidesUsed);
  const proScansRemaining = Math.max(0, PRO_DAILY_SCAN_LIMIT - usage.scansUsed);
  const proComparisonsRemaining = Math.max(
    0,
    PRO_DAILY_COMPARISON_LIMIT - reportsUsedToday
  );

  return (
    <div className="flex min-h-screen flex-col bg-[#f8fafc] text-zinc-950 transition-colors dark:bg-[#09090b] dark:text-zinc-50">
      <SiteHeader
        userEmail={userEmail}
        userName={userName}
        userAvatarUrl={userAvatarUrl}
        isPro={isPro}
        isLifetimePro={isLifetimePro}
        isTrialActive={isTrialActive}
        proPlan={proPlan}
        onOpenAuth={() => {
          setPendingAction(null);
          setAuthOpen(true);
        }}
        onSignOut={handleSignOut}
      />

      <main id="main-content" className="flex-1">
        {/* Hero + Scanner */}
        <section
          id="scanner"
          className="mesh-hero-glow scroll-mt-20 pb-16 pt-10 sm:pt-14"
        >
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            {activeChallenge ? (
              <div className="mb-6 flex items-center justify-center">
                <div className="inline-flex flex-wrap items-center justify-center gap-2 rounded-2xl border border-[#D4AF37]/55 bg-gradient-to-r from-[#D4AF37]/15 via-[#F6D365]/15 to-[#D4AF37]/15 px-5 py-2.5 text-center text-xs font-semibold text-[#8B670B] shadow-xs sm:rounded-full dark:text-[#F6D365]">
                  <Trophy aria-hidden="true" className="h-4 w-4 shrink-0" />
                  <span>
                    {tChallenge("incomingBanner", {
                      name: activeChallenge.challengerName,
                      score: activeChallenge.score10.toFixed(1),
                      tier: activeChallenge.tierLabel,
                    })}
                  </span>
                </div>
              </div>
            ) : challengeScore ? (
              <div className="mb-6 flex items-center justify-center">
                <div className="inline-flex items-center gap-2 rounded-full border border-[#D4AF37]/40 bg-[#D4AF37]/10 px-4 py-1.5 text-xs font-medium text-[#8B670B] dark:text-[#f5c451]">
                  <Sparkles aria-hidden="true" className="h-3.5 w-3.5" />
                  <span>{tHero("challengeBanner", { score: challengeScore })}</span>
                </div>
              </div>
            ) : null}

            <div className="mx-auto max-w-3xl text-center">
              <p
                translate="no"
                className="bg-gradient-to-r from-[#B88B22] via-[#D4AF37] to-[#8B670B] bg-clip-text font-mono text-sm font-bold tracking-[0.16em] text-transparent uppercase sm:text-base dark:from-[#F6D365] dark:via-[#D4AF37] dark:to-[#C59B27]"
              >
                Free PSL Ratings
              </p>
              <h1 className="mt-1.5 text-3xl font-semibold tracking-tight text-zinc-950 text-balance sm:text-5xl dark:text-zinc-50">
                {tHero("title")
                  .split(/(0–10)/g)
                  .map((part, idx) =>
                    part === "0–10" ? (
                      <span key={idx} className="whitespace-nowrap">
                        0–10
                      </span>
                    ) : (
                      part
                    )
                  )}
              </h1>
              <p className="mt-3.5 text-sm font-medium text-zinc-700 sm:text-base dark:text-zinc-300">
                {tHero("tagline")}
              </p>

              <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5 text-xs text-zinc-700 dark:text-zinc-300">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 bg-white px-3 py-1 shadow-2xs dark:border-zinc-800 dark:bg-[#111113] dark:shadow-none">
                  <Shield aria-hidden="true" className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  {tHero("tagZeroLogin")}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 bg-white px-3 py-1 shadow-2xs dark:border-zinc-800 dark:bg-[#111113] dark:shadow-none">
                  <Lock aria-hidden="true" className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                  {tHero("tagNoStorage")}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#D4AF37]/40 bg-[#D4AF37]/10 px-3 py-1 text-[#8B670B] dark:text-[#F6D365]">
                  <Sparkles aria-hidden="true" className="h-3.5 w-3.5" />
                  {tHero("tagHybridPsl")}
                </span>
              </div>
            </div>

            {/* Live Trial Countdown & Daily Limit Counter Pill directly above Scanner */}
            <div className="mt-7 flex flex-col items-center">
              {isTrialActive && !isPro && trialTimeLeftText ? (
                <div className="mb-2.5 inline-flex flex-wrap items-center justify-center gap-2 rounded-full border border-[#D4AF37]/50 bg-[#D4AF37]/12 px-3.5 py-1.5 text-xs font-medium text-[#8B670B] dark:border-[#D4AF37]/45 dark:bg-[#D4AF37]/10 dark:text-[#F6D365]">
                  <Clock aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                  <span className="font-mono tabular-nums">
                    {tHero("trialCountdownBanner", {
                      timeLeft: trialTimeLeftText,
                    })}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      (
                        document.getElementById("pro-plan-cards") ??
                        document.getElementById("pro-plans")
                      )?.scrollIntoView({ behavior: "smooth", block: "start" })
                    }
                    className="rounded-full bg-[#D4AF37] px-2.5 py-0.5 font-mono text-[11px] font-bold text-[#0A0B0E] transition-colors hover:bg-[#E5C158] focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none"
                  >
                    {tHero("trialUpgradeLink")}
                  </button>
                </div>
              ) : null}

              {isPro ? (
                <div className="inline-flex items-center justify-center gap-1.5 rounded-full border border-[#D4AF37]/40 bg-[#D4AF37]/10 px-4 py-1.5 font-mono text-[11px] whitespace-nowrap text-[#8B670B] tabular-nums sm:text-xs dark:text-[#F6D365]">
                  <Crown aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {tHero("liveLimitsPro", {
                      scansRemaining: proScansRemaining,
                      comparisonsRemaining: proComparisonsRemaining,
                    })}
                  </span>
                </div>
              ) : isTrialActive ? (
                <div className="inline-flex items-center justify-center gap-1.5 rounded-full border border-[#D4AF37]/40 bg-[#D4AF37]/10 px-4 py-1.5 font-mono text-[11px] whitespace-nowrap text-[#8B670B] tabular-nums sm:text-xs dark:text-[#F6D365]">
                  <Sparkles aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {tHero("liveLimitsTrial", {
                      scansRemaining: trialScansRemaining,
                      sharesRemaining: trialSharesRemaining,
                      comparisonsRemaining: trialComparisonsRemaining,
                    })}
                  </span>
                </div>
              ) : (
                <div className="inline-flex items-center justify-center rounded-full border border-zinc-200 bg-white px-4 py-1.5 font-mono text-[11px] whitespace-nowrap text-zinc-700 tabular-nums shadow-2xs sm:text-xs dark:border-white/10 dark:bg-[#111113] dark:text-zinc-300 dark:shadow-none">
                  <span>
                    {tHero("liveLimitsFree", {
                      scansRemaining,
                    })}
                  </span>
                </div>
              )}
              <p className="mt-1.5 text-center font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                {tHero("resetsUtc")}
              </p>
            </div>

            {/* Scanner Console Card */}
            <div className="mt-4 grid gap-6 lg:grid-cols-[1.05fr_1fr]">
              {/* Left: Upload / Camera / Wireframe Canvas */}
              <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs sm:p-6 dark:border-zinc-800 dark:bg-[#111113] dark:shadow-none">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="font-mono text-xs text-zinc-500 uppercase dark:text-zinc-400">
                    {tScan("modeLabel")}
                  </span>
                  <div
                    role="group"
                    aria-label={tScan("modeLabel")}
                    className="inline-flex rounded-lg border border-zinc-200 bg-zinc-100 p-1 dark:border-zinc-800 dark:bg-[#09090b]"
                  >
                    {(["masculine", "feminine"] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setScaleMode(mode)}
                        className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none ${scaleMode === mode
                          ? "bg-[#D4AF37] text-[#09090b]"
                          : "text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-100"
                          }`}
                      >
                        {tScan(mode)}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="mt-5">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleFileChange}
                    className="sr-only"
                    aria-label={tScan("choosePhoto")}
                  />

                  {cameraActive ? (
                    <div className="space-y-4">
                      <div className="relative flex h-[340px] w-full items-center justify-center overflow-hidden rounded-xl border border-zinc-200 bg-black sm:h-[380px] dark:border-zinc-800">
                        <video
                          ref={videoRef}
                          playsInline
                          autoPlay
                          muted
                          className="h-full w-full -scale-x-100 object-contain"
                        />
                      </div>
                      <div className="flex flex-wrap gap-3">
                        <button
                          type="button"
                          onClick={handleCaptureCamera}
                          className="inline-flex h-10 items-center gap-2 rounded-full bg-[#D4AF37] px-5 text-sm font-semibold text-[#09090b] transition-colors hover:bg-[#E5C158] focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none"
                        >
                          <Camera aria-hidden="true" className="h-4 w-4" />
                          <span>{tScan("capturePhoto")}</span>
                        </button>
                        <button
                          type="button"
                          onClick={stopCamera}
                          className="inline-flex h-10 items-center rounded-full border border-zinc-300 px-4 text-sm text-zinc-700 transition-colors hover:border-zinc-500 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none dark:border-zinc-700 dark:text-zinc-300"
                        >
                          {tScan("cancelCamera")}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <button
                        type="button"
                        disabled={scanning || scoring}
                        onClick={() => fileInputRef.current?.click()}
                        onDragEnter={handleDragOver}
                        onDragOver={handleDragOver}
                        onDragLeave={handleDragLeave}
                        onDrop={handleDrop}
                        aria-label={tScan("dropzoneTitle")}
                        className={`relative flex h-[340px] w-full cursor-pointer items-center justify-center overflow-hidden rounded-xl border border-dashed text-center transition-colors disabled:cursor-wait focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none sm:h-[380px] ${isDragging
                          ? "border-[#D4AF37] bg-[#D4AF37]/10 ring-2 ring-[#D4AF37]/40"
                          : "border-zinc-300 bg-zinc-50 hover:border-zinc-400 hover:bg-zinc-100/80 dark:border-zinc-700 dark:bg-[#09090b] dark:hover:border-zinc-500 dark:hover:bg-zinc-900/60"
                          } ${verifiedFace?.previewUrl || scanResult?.photoDataUrl ? "p-2" : "p-4"}`}
                      >
                        {verifiedFace?.previewUrl || scanResult?.photoDataUrl ? (
                          <img
                            src={verifiedFace?.previewUrl || scanResult?.photoDataUrl}
                            alt="Focused face scan preview with 478 landmarks"
                            className="pointer-events-none h-full w-full rounded-lg object-contain"
                          />
                        ) : null}

                        {!verifiedFace?.previewUrl && !scanResult?.photoDataUrl && !scanning && !scoring ? (
                          <div className="pointer-events-none max-w-xs space-y-3">
                            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-[#111113]">
                              <Upload
                                aria-hidden="true"
                                className="h-5 w-5 text-[#9E7812] dark:text-[#f5c451]"
                              />
                            </div>
                            <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                              {tScan("dropzoneTitle")}
                            </p>
                            <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
                              {tScan("dropzoneHint")}
                            </p>
                          </div>
                        ) : null}

                        {scanning || scoring ? (
                          <div
                            aria-live="polite"
                            className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3 bg-white/85 backdrop-blur-xs dark:bg-[#09090b]/85"
                          >
                            <Loader2
                              aria-hidden="true"
                              className="h-7 w-7 animate-spin text-[#9E7812] dark:text-[#f5c451]"
                            />
                            <p className="font-mono text-xs text-zinc-800 dark:text-zinc-200">
                              {statusMessage || tScan("analyzing")}
                            </p>
                          </div>
                        ) : null}
                      </button>

                      {verifiedFace && !scanResult ? (
                        <div
                          aria-live="polite"
                          className="flex items-center gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-800 dark:border-emerald-500/30 dark:text-emerald-300"
                        >
                          <Check
                            aria-hidden="true"
                            className="h-4 w-4 shrink-0"
                          />
                          <span>{tScan("faceVerified")}</span>
                        </div>
                      ) : null}

                      <div className="flex flex-wrap items-center gap-3">
                        <button
                          type="button"
                          disabled={!verifiedFace || scanning || scoring}
                          onClick={handleGetMyScore}
                          className="inline-flex h-11 items-center gap-2 rounded-full bg-[#D4AF37] px-6 text-sm font-semibold text-[#09090b] transition-colors hover:bg-[#E5C158] disabled:cursor-not-allowed disabled:opacity-40 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none"
                        >
                          {scoring ? (
                            <Loader2
                              aria-hidden="true"
                              className="h-4 w-4 animate-spin"
                            />
                          ) : (
                            <Sparkles aria-hidden="true" className="h-4 w-4" />
                          )}
                          <span>{tScan("getMyScore")}</span>
                        </button>

                        <button
                          type="button"
                          disabled={scanning || scoring}
                          onClick={() => fileInputRef.current?.click()}
                          className="inline-flex h-11 items-center gap-2 rounded-full bg-zinc-900 px-5 text-sm font-medium text-white transition-colors hover:bg-zinc-800 disabled:opacity-60 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none dark:bg-[#fafafa] dark:text-[#09090b] dark:hover:bg-zinc-200"
                        >
                          {verifiedFace || scanResult ? (
                            <RefreshCw aria-hidden="true" className="h-4 w-4" />
                          ) : (
                            <Upload aria-hidden="true" className="h-4 w-4" />
                          )}
                          <span>
                            {verifiedFace || scanResult
                              ? tScan("rescan")
                              : tScan("choosePhoto")}
                          </span>
                        </button>

                        <button
                          type="button"
                          disabled={scanning || scoring}
                          onClick={handleStartCamera}
                          className="inline-flex h-11 items-center gap-2 rounded-full border border-zinc-300 bg-zinc-100 px-5 text-sm font-medium text-zinc-900 transition-colors hover:border-zinc-400 hover:bg-zinc-200 disabled:opacity-60 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none dark:border-zinc-700 dark:bg-[#18181b] dark:text-zinc-100 dark:hover:border-zinc-500 dark:hover:bg-zinc-800"
                        >
                          <Camera aria-hidden="true" className="h-4 w-4" />
                          <span>{tScan("useCamera")}</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {scanError ? (
                    <div
                      role="alert"
                      aria-live="polite"
                      className="mt-4 flex items-start gap-2 rounded-xl border border-red-500/35 bg-red-500/10 p-3 text-xs text-red-700 dark:border-red-500/30 dark:text-red-300"
                    >
                      <AlertTriangle
                        aria-hidden="true"
                        className="mt-0.5 h-4 w-4 shrink-0"
                      />
                      <span>{scanError}</span>
                    </div>
                  ) : null}
                </div>
              </div>

              {/* Right: Calibrated PSL Readout & Telemetry */}
              <div
                ref={resultCardRef}
                className="scroll-mt-24 flex flex-col justify-between rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs sm:p-6 dark:border-zinc-800 dark:bg-[#111113] dark:shadow-none"
              >
                {!scanResult ? (
                  <div className="flex h-full flex-col justify-between space-y-6">
                    <div>
                      <p className="font-mono text-xs tracking-wider text-zinc-500 uppercase">
                        {tRes("telemetryEyebrow")}
                      </p>
                      <div className="mt-4 flex flex-wrap items-baseline gap-3">
                        <div className="flex items-baseline gap-1.5">
                          <span className="font-mono text-5xl font-bold tracking-tight text-zinc-300 tabular-nums dark:text-zinc-700">
                            —.—
                          </span>
                          <span className="font-mono text-lg text-zinc-400 dark:text-zinc-600">
                            {tRes("outOf")}
                          </span>
                        </div>
                        <span className="rounded-lg border border-zinc-200 bg-zinc-100 px-2.5 py-1 font-mono text-sm font-semibold text-zinc-400 tabular-nums dark:border-zinc-800/80 dark:bg-[#09090b] dark:text-zinc-600">
                          —%
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      {(
                        [
                          "harmony",
                          "dimorphism",
                          "angularity",
                          "miscellaneous",
                        ] as const
                      ).map((key) => (
                        <div
                          key={key}
                          className="rounded-xl border border-zinc-200 bg-zinc-50 p-3.5 dark:border-zinc-800/80 dark:bg-[#09090b]"
                        >
                          <p className="text-xs text-zinc-600 dark:text-zinc-400">
                            {tRes(`categories.${key}`)}
                          </p>
                          <p className="mt-1 font-mono text-lg font-semibold text-zinc-400 tabular-nums dark:text-zinc-600">
                            —.— / 10 · —%
                          </p>
                        </div>
                      ))}
                    </div>

                    {verifiedFace?.metrics.isAngledPose ? (
                      <div className="flex items-start gap-2 rounded-xl border border-sky-500/30 bg-sky-500/10 p-3 text-xs text-sky-900 dark:border-sky-500/25 dark:text-sky-200">
                        <Info
                          aria-hidden="true"
                          className="mt-0.5 h-4 w-4 shrink-0 text-sky-600 dark:text-sky-300"
                        />
                        <span>{tScan("angledPoseTip")}</span>
                      </div>
                    ) : null}

                    <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-4 text-xs text-zinc-600 dark:border-zinc-800/80 dark:bg-[#09090b] dark:text-zinc-400">
                      <p className="font-mono text-[11px] text-[#8B670B] uppercase dark:text-[#f5c451]">
                        {tRes("percentileTeaserTitle")}
                      </p>
                      <p className="mt-1">{tRes("percentileLocked")}</p>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-5">
                    <div>
                      <p className="font-mono text-xs tracking-wider text-zinc-500 uppercase dark:text-zinc-400">
                        {tRes("scoreLabel")}
                      </p>
                      <div className="mt-1 flex flex-wrap items-baseline gap-3">
                        <div className="flex items-baseline gap-1.5">
                          <span className="font-mono text-5xl font-bold tracking-tight text-zinc-950 tabular-nums dark:text-zinc-50">
                            {(
                              scanResult.tenScore ??
                              pslToTenScale(scanResult.pslScore)
                            ).toFixed(1)}
                          </span>
                          <span className="font-mono text-lg text-zinc-500">
                            {tRes("outOf")}
                          </span>
                        </div>
                        <span className="rounded-lg border border-[#D4AF37]/40 bg-[#D4AF37]/15 px-2.5 py-1 font-mono text-base font-bold text-[#8B670B] tabular-nums dark:border-[#f5c451]/40 dark:bg-[#f5c451]/10 dark:text-[#f5c451]">
                          {tenScaleToPercentIndex(
                            scanResult.tenScore ??
                            pslToTenScale(scanResult.pslScore)
                          )}
                          %
                        </span>
                      </div>

                      {/* 1. PSL Equivalent */}
                      <div className="mt-2.5 flex flex-wrap items-center gap-2">
                        <span className="rounded-md border border-zinc-200 bg-zinc-100 px-2.5 py-1 font-mono text-[11px] text-zinc-600 tabular-nums dark:border-zinc-800 dark:bg-[#09090b] dark:text-zinc-400">
                          {tRes("pslEquivalentShort")}:{" "}
                          <strong className="text-zinc-900 dark:text-zinc-200">
                            {getTierLabel(
                              scanResult.tierKey,
                              scanResult.scaleMode
                            )}
                          </strong>{" "}
                          ({scanResult.pslScore.toFixed(2)} / 8)
                        </span>
                      </div>

                      {/* 2. Tier Badge Pill directly below PSL Equivalent */}
                      {activeTierMeta ? (
                        <div className="mt-2.5 flex flex-wrap items-center gap-2">
                          <span
                            className="inline-flex items-center gap-1.5 rounded-full border border-[#D4AF37]/50 bg-[#D4AF37]/15 px-3 py-1 font-mono text-xs font-semibold text-[#8B670B] uppercase dark:text-[#f5c451]"
                          >
                            <span
                              className="h-2 w-2 rounded-full"
                              style={{ backgroundColor: activeTierMeta.accentHex }}
                            />
                            {getTierLabel(
                              scanResult.tierKey,
                              scanResult.scaleMode
                            )}
                          </span>
                          {scanResult.metrics.isAngledPose ? (
                            <span className="font-mono text-[11px] text-sky-700 dark:text-sky-300">
                              {tRes("poseAdjustedBadge")}
                            </span>
                          ) : null}
                        </div>
                      ) : null}

                      {/* 3. Get ur Mogg Card button & daily limit caption */}
                      <div className="mt-3 space-y-1">
                        <button
                          type="button"
                          onClick={() =>
                            document
                              .getElementById("mog-card-section")
                              ?.scrollIntoView({
                                behavior: "smooth",
                                block: "center",
                              })
                          }
                          className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[#D4AF37]/50 bg-[#D4AF37]/12 px-3.5 text-xs font-semibold text-[#8B670B] transition-colors hover:bg-[#D4AF37]/20 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none dark:border-[#D4AF37]/45 dark:bg-[#D4AF37]/15 dark:text-[#F6D365] dark:hover:bg-[#D4AF37]/25"
                        >
                          <Sparkles aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                          <span>{tRes("getMogCardCta")}</span>
                        </button>
                        <p className="text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                          {isPro
                            ? tRes("mogCardQuotaPro")
                            : isTrialActive
                              ? tRes("mogCardQuotaTrial", {
                                  remaining: trialSharesRemaining,
                                  limit: TRIAL_DAILY_SHARE_LIMIT,
                                })
                              : tRes("mogCardQuotaFree")}
                        </p>
                      </div>
                    </div>

                    {/* Head-to-Head Challenge Result */}
                    {activeChallenge
                      ? (() => {
                        const yourScore = Number(
                          (
                            scanResult.tenScore ??
                            pslToTenScale(scanResult.pslScore)
                          ).toFixed(1)
                        );
                        const challengerScore = Number(
                          activeChallenge.score10.toFixed(1)
                        );
                        const isWin = yourScore > challengerScore;
                        const isTie = yourScore === challengerScore;

                        return (
                          <div
                            className={`rounded-xl border p-4 ${isWin
                              ? "border-emerald-500/45 bg-emerald-500/[0.08]"
                              : isTie
                                ? "border-[#D4AF37]/50 bg-[#D4AF37]/10"
                                : "border-amber-500/40 bg-amber-500/[0.08] dark:bg-[#17120c]"
                              }`}
                          >
                            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                              <div className="space-y-1">
                                <div className="flex items-center gap-2 font-mono text-[11px] font-semibold tracking-wider uppercase">
                                  <Trophy
                                    aria-hidden="true"
                                    className={`h-3.5 w-3.5 ${isWin
                                      ? "text-emerald-600 dark:text-emerald-400"
                                      : "text-[#9E7812] dark:text-[#F6D365]"
                                      }`}
                                  />
                                  <span
                                    className={
                                      isWin
                                        ? "text-emerald-700 dark:text-emerald-300"
                                        : isTie
                                          ? "text-[#8B670B] dark:text-[#F6D365]"
                                          : "text-amber-800 dark:text-amber-300"
                                    }
                                  >
                                    {tChallenge("headToHeadEyebrow")}
                                  </span>
                                </div>
                                <p className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                                  {isWin
                                    ? tChallenge("resultWin", {
                                      name: activeChallenge.challengerName,
                                    })
                                    : isTie
                                      ? tChallenge("resultTie", {
                                        name: activeChallenge.challengerName,
                                        score: yourScore.toFixed(1),
                                      })
                                      : tChallenge("resultLoss", {
                                        name: activeChallenge.challengerName,
                                        challengerScore:
                                          challengerScore.toFixed(1),
                                        yourScore: yourScore.toFixed(1),
                                      })}
                                </p>
                                <p className="font-mono text-xs text-zinc-700 tabular-nums dark:text-zinc-300">
                                  {tChallenge("scoreComparison", {
                                    yourScore: yourScore.toFixed(1),
                                    challengerScore:
                                      challengerScore.toFixed(1),
                                  })}
                                </p>
                              </div>

                              {isWin ? (
                                <button
                                  type="button"
                                  disabled={counterSharing}
                                  onClick={handleShareChallengeBack}
                                  className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-full bg-emerald-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-emerald-500 disabled:opacity-60 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none"
                                >
                                  {counterSharing ? (
                                    <Loader2
                                      aria-hidden="true"
                                      className="h-3.5 w-3.5 animate-spin"
                                    />
                                  ) : counterCopied ? (
                                    <Check
                                      aria-hidden="true"
                                      className="h-3.5 w-3.5"
                                    />
                                  ) : (
                                    <Share2
                                      aria-hidden="true"
                                      className="h-3.5 w-3.5"
                                    />
                                  )}
                                  <span>
                                    {counterCopied
                                      ? tShare("copied")
                                      : tChallenge("shareBackCta")}
                                  </span>
                                </button>
                              ) : null}
                            </div>
                          </div>
                        );
                      })()
                      : null}

                    {scanResult.metrics.isAngledPose ? (
                      <div className="flex items-start gap-2 rounded-xl border border-sky-500/30 bg-sky-500/10 p-3 text-xs text-sky-900 dark:border-sky-500/25 dark:text-sky-200">
                        <Info
                          aria-hidden="true"
                          className="mt-0.5 h-4 w-4 shrink-0 text-sky-600 dark:text-sky-300"
                        />
                        <span>{tScan("angledPoseTip")}</span>
                      </div>
                    ) : null}

                    {/* 4 Expandable Horizontal Attribute Rows (0–10 + 0–100% Index) */}
                    <div className="flex flex-col gap-2.5">
                      {(
                        [
                          "harmony",
                          "dimorphism",
                          "angularity",
                          "miscellaneous",
                        ] as const
                      ).map((catKey) => {
                        const tenVal = scanResult.categories[catKey];
                        const pctVal = tenScaleToPercentIndex(tenVal);
                        const barWidth = Math.min(100, Math.max(4, pctVal));
                        const [gradStart, gradEnd] = getScoreBarGradient(tenVal);
                        const isExpanded = expandedCategory === catKey;
                        const displayKey =
                          catKey === "dimorphism"
                            ? scanResult.scaleMode === "feminine"
                              ? "femininity"
                              : "masculinity"
                            : catKey;

                        return (
                          <div
                            key={catKey}
                            className="overflow-hidden rounded-xl border border-zinc-200 bg-zinc-50 transition-colors hover:border-zinc-300 dark:border-zinc-800 dark:bg-[#09090b] dark:hover:border-zinc-700"
                          >
                            <button
                              type="button"
                              aria-expanded={isExpanded}
                              onClick={() =>
                                setExpandedCategory(isExpanded ? null : catKey)
                              }
                              className="w-full p-3.5 text-start focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none"
                            >
                              <div className="flex items-center justify-between gap-3">
                                <span className="text-sm font-medium text-zinc-900 dark:text-zinc-200">
                                  {tRes(`categories.${displayKey}`)}
                                </span>
                                <div className="flex items-center gap-2.5">
                                  <span className="font-mono text-xs font-semibold text-[#8B670B] tabular-nums dark:text-[#f5c451]">
                                    {tenVal.toFixed(1)} / 10 · {pctVal}%
                                  </span>
                                  <ChevronDown
                                    aria-hidden="true"
                                    className={`h-4 w-4 shrink-0 text-zinc-500 transition-transform duration-200 dark:text-zinc-400 ${isExpanded ? "rotate-180 text-[#9E7812] dark:text-[#f5c451]" : ""
                                      }`}
                                  />
                                </div>
                              </div>
                              <div
                                dir="ltr"
                                className="mt-2.5 h-3 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-white/10"
                              >
                                <div
                                  className="h-full rounded-full transition-all duration-700 ease-out"
                                  style={{
                                    width: `${barWidth}%`,
                                    backgroundImage: `linear-gradient(90deg, ${gradStart}, ${gradEnd})`,
                                  }}
                                />
                              </div>
                            </button>

                            {isExpanded ? (
                              <div className="border-t border-zinc-200 bg-white px-3.5 py-3 text-xs leading-relaxed text-zinc-700 dark:border-zinc-800/80 dark:bg-[#111113]/60 dark:text-zinc-300">
                                {tRes(`categoryDescriptions.${displayKey}`)}
                              </div>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>

                    {/* Percentile Teaser (Locked when Free, Unlocked when Pro or active 24h Trial) */}
                    <div className="flex items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-zinc-50 p-3.5 dark:border-zinc-800 dark:bg-[#09090b]">
                      <div>
                        <p className="font-mono text-[11px] text-[#8B670B] uppercase dark:text-[#f5c451]">
                          {tRes("percentileTeaserTitle")}
                        </p>
                        <p className="mt-0.5 text-sm font-medium text-zinc-900 tabular-nums dark:text-zinc-100">
                          {isPro || isTrialActive
                            ? tRes("percentileUnlocked", {
                                percentile: scanResult.percentile.toFixed(1),
                              })
                            : tRes("percentileLocked")}
                        </p>
                      </div>
                      {isPro || isTrialActive ? (
                        <Crown
                          aria-hidden="true"
                          className="h-5 w-5 shrink-0 text-[#9E7812] dark:text-[#f5c451]"
                        />
                      ) : (
                        <Lock
                          aria-hidden="true"
                          className="h-5 w-5 shrink-0 text-zinc-400 dark:text-zinc-500"
                        />
                      )}
                    </div>

                    {/* Primary CTA: Compare Past vs. Present (Pro/Trial) or Unlock to be Guided */}
                    {(() => {
                      const activeScanKey =
                        scanResult.localId ||
                        scanResult.id ||
                        `${scanResult.pslScore}:${scanResult.createdAt}`;
                      const isTrialGuideRevealed =
                        isTrialActive &&
                        !isPro &&
                        revealedGuideScanId === activeScanKey;

                      return (
                        <div className="space-y-3 pt-1">
                          <div className="flex flex-wrap items-center gap-3">
                            {isPro ? (
                              <Link
                                href="/guide"
                                className="inline-flex h-11 items-center gap-2 rounded-full bg-[#D4AF37] px-6 text-sm font-semibold text-[#09090b] transition-colors hover:bg-[#E5C158] focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none"
                              >
                                <Sparkles aria-hidden="true" className="h-4 w-4" />
                                <span>{tRes("proUnlockedAction")}</span>
                              </Link>
                            ) : isTrialActive ? (
                              <>
                                {!isTrialGuideRevealed ? (
                                  <button
                                    type="button"
                                    disabled={guideUnlocking}
                                    onClick={handleRevealTrialGuide}
                                    className="inline-flex h-11 items-center gap-2 rounded-full bg-[#D4AF37] px-6 text-sm font-semibold text-[#09090b] transition-colors hover:bg-[#E5C158] disabled:opacity-60 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none"
                                  >
                                    {guideUnlocking ? (
                                      <Loader2
                                        aria-hidden="true"
                                        className="h-4 w-4 animate-spin"
                                      />
                                    ) : (
                                      <Sparkles aria-hidden="true" className="h-4 w-4" />
                                    )}
                                    <span>{tRes("unlockGuided")}</span>
                                  </button>
                                ) : null}

                                <Link
                                  href="/guide"
                                  className="inline-flex h-11 items-center gap-2 rounded-full border border-[#D4AF37]/50 bg-[#D4AF37]/10 px-5 text-sm font-semibold text-[#8B670B] transition-colors hover:bg-[#D4AF37]/20 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none dark:text-[#F6D365]"
                                >
                                  <span>
                                    {tRes("compareTrialAction", {
                                      remaining: trialComparisonsRemaining,
                                      total: TRIAL_COMPARISON_LIMIT,
                                    })}
                                  </span>
                                </Link>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={handleClickUnlock}
                                className="inline-flex h-11 items-center gap-2 rounded-full bg-[#D4AF37] px-6 text-sm font-semibold text-[#09090b] transition-colors hover:bg-[#E5C158] focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none"
                              >
                                <Sparkles aria-hidden="true" className="h-4 w-4" />
                                <span>{tRes("unlockGuided")}</span>
                              </button>
                            )}
                          </div>

                          {isTrialActive && !isPro && !isTrialGuideRevealed ? (
                            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                              {trialGuidesRemaining > 0
                                ? tRes("trialGuideQuotaRemaining", {
                                    remaining: trialGuidesRemaining,
                                    limit: TRIAL_GUIDE_LIMIT,
                                  })
                                : tRes("trialGuideExhausted")}
                            </p>
                          ) : null}

                          {isTrialGuideRevealed ? (
                            <div className="space-y-3 rounded-xl border border-[#D4AF37]/40 bg-[#D4AF37]/[0.06] p-4 dark:bg-[#D4AF37]/[0.05]">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-bold tracking-wider text-[#8B670B] uppercase dark:text-[#F6D365]">
                                  <Crown aria-hidden="true" className="h-3.5 w-3.5" />
                                  {tRes("trialGuideTitle")}
                                </span>
                                <span className="font-mono text-[10px] text-zinc-500 dark:text-zinc-400">
                                  {tRes("trialGuideUsedLabel")}
                                </span>
                              </div>

                              {scanResult.anatomicalSummary ? (
                                <p className="text-xs leading-relaxed text-zinc-800 dark:text-zinc-200">
                                  {scanResult.anatomicalSummary}
                                </p>
                              ) : null}

                              <div className="grid gap-3 sm:grid-cols-2">
                                {scanResult.halos && scanResult.halos.length > 0 ? (
                                  <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/[0.06] p-3">
                                    <p className="font-mono text-[10px] font-semibold text-emerald-700 uppercase dark:text-emerald-300">
                                      {tRes("trialGuideStrengths")}
                                    </p>
                                    <ul className="mt-1.5 space-y-1 text-xs text-zinc-700 dark:text-zinc-300">
                                      {scanResult.halos.map((h, idx) => (
                                        <li key={idx}>• {h}</li>
                                      ))}
                                    </ul>
                                  </div>
                                ) : null}

                                {scanResult.failos && scanResult.failos.length > 0 ? (
                                  <div className="rounded-lg border border-amber-500/25 bg-amber-500/[0.06] p-3">
                                    <p className="font-mono text-[10px] font-semibold text-amber-700 uppercase dark:text-amber-300">
                                      {tRes("trialGuideImprovements")}
                                    </p>
                                    <ul className="mt-1.5 space-y-1 text-xs text-zinc-700 dark:text-zinc-300">
                                      {scanResult.failos.map((f, idx) => (
                                        <li key={idx}>• {f}</li>
                                      ))}
                                    </ul>
                                  </div>
                                ) : null}
                              </div>
                            </div>
                          ) : null}
                        </div>
                      );
                    })()}
                  </div>
                )}
              </div>
            </div>

            {/* Viral Mog Me Share Card directly below result */}
            {scanResult ? (
              <MogShareCard
                scan={scanResult}
                isPro={isPro}
                isLifetimePro={isLifetimePro}
                isTrialActive={isTrialActive}
                sharesUsed={usage.sharesUsed}
                userEmail={userEmail}
                userName={userName}
                userAvatarUrl={userAvatarUrl}
                onShareRecorded={handleShareRecorded}
                onNeedUpgrade={handleClickUnlock}
              />
            ) : null}

            {/* Respectful Aesthetic Disclaimer (below Mog Card section) */}
            <div className="mt-5 flex items-start gap-2.5 rounded-xl border border-zinc-200 bg-white/80 px-4 py-3 text-xs leading-relaxed text-zinc-600 dark:border-white/10 dark:bg-[#0A0B0E]/80 dark:text-zinc-400">
              <Info
                aria-hidden="true"
                className="mt-0.5 h-4 w-4 shrink-0 text-[#9E7812] dark:text-[#D4AF37]"
              />
              <p>{tScan("disclaimer")}</p>
            </div>
          </div>
        </section>

        {/* Visual PSL Tier List */}
        <TierListSection activeTierKey={scanResult?.tierKey} />

        {/* Personalized Guide & Saved History */}
        <CoachingPanel
          currentScan={scanResult}
          currentScanDbId={scanDbId}
          userEmail={userEmail}
          isPro={isPro}
          isLifetimePro={isLifetimePro}
          isTrialActive={isTrialActive}
          trialExpiresAt={trialExpiresAt}
          proPlan={proPlan}
          proExpiresAt={proExpiresAt}
          serverCurrency={serverCurrency}
          savedScans={savedScans}
          reports={reports}
          reportsUsedToday={reportsUsedToday}
          upgradeModalOpen={upgradeModalOpen}
          onCloseUpgradeModal={() => setUpgradeModalOpen(false)}
          onRequireAuthForUnlock={() => {
            setPendingAction("unlock");
            persistPendingGuestToStorage(scanResult, "unlock");
            setAuthOpen(true);
          }}
          onPaymentVerified={(info?: {
            planId?: ProPlanId;
            proExpiresAt?: string | null;
          }) => {
            justUnlockedAtRef.current = Date.now();
            setIsPro(true);
            setIsLifetimePro(info?.planId === "pro_lifetime");
            setIsTrialActive(false);
            setTrialExpiresAt(null);
            if (info?.planId) setProPlan(info.planId);
            if (typeof info?.proExpiresAt !== "undefined") {
              setProExpiresAt(info.proExpiresAt ?? null);
            }
            setUpgradeModalOpen(false);
            refreshAccountState();
            syncLimitsFromServer();
            setTimeout(() => {
              (
                document.getElementById("pro-plan-cards") ??
                document.getElementById("coaching")
              )?.scrollIntoView({ behavior: "smooth", block: "start" });
            }, 150);
          }}
          onSelectSavedScan={handleSelectSavedScan}
        />

        {/* On-Page SEO Guide & FAQ Accordion */}
        {seoAndFaqSlot}
      </main>

      <SiteFooter />

      {/* Guest 5/5 Limit-Reached Trial Popup */}
      {guestLimitModalOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="guest-limit-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setGuestLimitModalOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm overscroll-contain"
        >
          <div className="relative w-full max-w-md rounded-2xl border border-[#D4AF37]/35 bg-white p-6 shadow-2xl dark:border-zinc-800 dark:bg-[#111113]">
            <button
              type="button"
              onClick={() => setGuestLimitModalOpen(false)}
              aria-label={tTrialModal("close")}
              className="absolute top-4 right-4 rounded-md p-1.5 text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
            >
              <X aria-hidden="true" className="h-4 w-4" />
            </button>

            <div className="mb-4 inline-flex items-center gap-1.5 rounded-full border border-[#D4AF37]/40 bg-[#D4AF37]/10 px-3 py-1 font-mono text-[11px] font-bold text-[#8B670B] uppercase dark:text-[#F6D365]">
              <Crown aria-hidden="true" className="h-3.5 w-3.5" />
              <span>24H FPR+ TRIAL</span>
            </div>

            <h2
              id="guest-limit-modal-title"
              className="text-xl font-semibold tracking-tight text-zinc-950 text-balance dark:text-zinc-50"
            >
              {tTrialModal("headline")}
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
              {tTrialModal("subtext")}
            </p>

            <div className="mt-6 space-y-3">
              <button
                type="button"
                disabled={guestTrialLoading}
                onClick={handleStartGuestTrial}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#F6D365] via-[#D4AF37] to-[#B88B22] px-5 text-sm font-semibold text-[#0A0B0E] shadow-xs transition-opacity hover:opacity-95 disabled:opacity-60 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none"
              >
                {guestTrialLoading ? (
                  <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles aria-hidden="true" className="h-4 w-4" />
                )}
                <span>{tTrialModal("cta")}</span>
              </button>

              <button
                type="button"
                onClick={() => setGuestLimitModalOpen(false)}
                className="flex h-10 w-full items-center justify-center rounded-full border border-zinc-200 bg-zinc-50 px-5 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 hover:text-zinc-950 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none dark:border-white/10 dark:bg-white/[0.03] dark:text-zinc-300 dark:hover:bg-white/[0.08] dark:hover:text-white"
              >
                {tTrialModal("dismiss")}
              </button>

              {guestTrialError ? (
                <p className="text-xs text-red-500 dark:text-red-400" aria-live="polite">
                  {guestTrialError}
                </p>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      <AuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        onAuthenticated={handleAuthComplete}
        onBeforeOAuthRedirect={() =>
          persistPendingGuestToStorage(scanResult, pendingAction)
        }
      />
    </div>
  );
}
