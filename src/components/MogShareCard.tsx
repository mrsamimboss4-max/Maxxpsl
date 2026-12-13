"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  Loader2,
  Sparkles,
} from "lucide-react";
import {
  renderScorecardPng,
  type ScorecardAccount,
} from "@/lib/scorecard-canvas";
import { PRO_DAILY_SHARE_LIMIT } from "@/lib/plans";
import { FREE_DAILY_SHARE_LIMIT, pslToTenScale } from "@/lib/psl-engine";
import type { PslScanResult } from "@/types/psl";

interface MogShareCardProps {
  scan: PslScanResult;
  isPro: boolean;
  sharesUsed: number;
  userEmail?: string | null;
  userName?: string | null;
  userAvatarUrl?: string | null;
  onShareRecorded: () => Promise<boolean>;
  onNeedUpgrade: () => void;
}

export function MogShareCard({
  scan,
  isPro,
  sharesUsed,
  userEmail,
  userName,
  userAvatarUrl,
  onShareRecorded,
  onNeedUpgrade,
}: MogShareCardProps) {
  const t = useTranslations("shareCard");
  const tResults = useTranslations("results");
  const locale = useLocale();

  const [showPhoto, setShowPhoto] = useState(true);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [limitError, setLimitError] = useState(false);
  const [rendering, setRendering] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const renderSeqRef = useRef(0);

  const account: ScorecardAccount | undefined = useMemo(() => {
    const display =
      userName?.trim() || (userEmail ? userEmail.split("@")[0] : null);
    if (!display) return undefined;
    return {
      displayName: display,
      avatarUrl: userAvatarUrl ?? null,
    };
  }, [userEmail, userName, userAvatarUrl]);

  const scorecardLabels = useMemo(
    () => ({
      brandTitle: "Free PSL Ratings",
      verifiedSeal: t("verifiedSeal"),
      verifiedProSeal: t("verifiedProSeal"),
      scoreSubtitle: tResults("scoreLabel"),
      indexLabel: tResults("indexLabel"),
      pslEquivalentPrefix: tResults("pslEquivalentShort"),
      topPercentPrefix: t("topPercentPrefix"),
      harmony: tResults("categories.harmony"),
      dimorphism: tResults(
        scan.scaleMode === "feminine"
          ? "categories.femininity"
          : "categories.masculinity"
      ),
      angularity: tResults("categories.angularity"),
      miscellaneous: tResults("categories.miscellaneous"),
      challengePrompt: t("challengePrompt"),
      photoHidden: t("photoHiddenLabel"),
      watermark: t("watermarkText"),
    }),
    [scan.scaleMode, t, tResults]
  );

  useEffect(() => {
    const seq = ++renderSeqRef.current;
    setRendering(true);

    renderScorecardPng({
      scan,
      showPhoto,
      isPro,
      account,
      labels: scorecardLabels,
    })
      .then((url) => {
        if (renderSeqRef.current === seq) {
          setPreviewUrl(url);
        }
      })
      .finally(() => {
        if (renderSeqRef.current === seq) {
          setRendering(false);
        }
      });
  }, [scan, scan.photoDataUrl, showPhoto, isPro, account, scorecardLabels]);

  const activeShareLimit = isPro ? PRO_DAILY_SHARE_LIMIT : FREE_DAILY_SHARE_LIMIT;

  const handleDownload = async () => {
    setLimitError(false);
    if (sharesUsed >= activeShareLimit) {
      setLimitError(true);
      if (!isPro) onNeedUpgrade();
      return;
    }

    setDownloading(true);
    try {
      const ok = await onShareRecorded();
      if (!ok) {
        setLimitError(true);
        if (!isPro) onNeedUpgrade();
        return;
      }

      // Always generate fresh PNG reflecting the exact current showPhoto & account state
      const url = await renderScorecardPng({
        scan,
        showPhoto,
        isPro,
        account,
        labels: scorecardLabels,
      });

      const tenScore = scan.tenScore ?? pslToTenScale(scan.pslScore);
      const a = document.createElement("a");
      a.href = url;
      a.download = `face-scorecard-${tenScore.toFixed(1)}-10.png`;
      a.click();
    } finally {
      setDownloading(false);
    }
  };

  const handleCopyChallenge = async () => {
    setLimitError(false);
    if (sharesUsed >= activeShareLimit) {
      setLimitError(true);
      if (!isPro) onNeedUpgrade();
      return;
    }
    const ok = await onShareRecorded();
    if (!ok) {
      setLimitError(true);
      if (!isPro) onNeedUpgrade();
      return;
    }

    const origin =
      typeof window !== "undefined"
        ? window.location.origin
        : "https://freepslrating.com";
    const tenScore = scan.tenScore ?? pslToTenScale(scan.pslScore);
    const challengeUrl = `${origin}/${locale}?mog=${tenScore.toFixed(1)}`;
    await navigator.clipboard.writeText(challengeUrl);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2400);
  };

  return (
    <div className="mt-6 rounded-2xl border border-zinc-200 bg-white p-5 sm:p-6 dark:border-zinc-800 dark:bg-[#111113]">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2 font-mono text-xs text-[#9E7812] dark:text-[#f5c451]">
            <Sparkles aria-hidden="true" className="h-3.5 w-3.5" />
            <span>
              MOG ME SCORECARD ·{" "}
              {isPro ? t("verifiedProSeal") : t("verifiedBadgeUi")}
            </span>
          </div>
          <h3 className="mt-1 text-lg font-semibold text-zinc-950 dark:text-zinc-50">
            {t("title")}
          </h3>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">{t("subtitle")}</p>
        </div>

        <button
          type="button"
          onClick={() => setShowPhoto((prev) => !prev)}
          aria-pressed={!showPhoto}
          className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg border border-zinc-300 bg-zinc-100 px-4 text-xs font-medium text-zinc-800 transition-colors hover:border-zinc-400 hover:bg-zinc-200 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none dark:border-zinc-700 dark:bg-[#18181b] dark:text-zinc-200 dark:hover:border-zinc-500 dark:hover:text-white"
        >
          {showPhoto ? (
            <>
              <EyeOff aria-hidden="true" className="h-4 w-4 text-[#9E7812] dark:text-[#f5c451]" />
              <span>{t("hidePhoto")}</span>
            </>
          ) : (
            <>
              <Eye aria-hidden="true" className="h-4 w-4 text-[#9E7812] dark:text-[#f5c451]" />
              <span>{t("showPhoto")}</span>
            </>
          )}
        </button>
      </div>

      <div className="mt-5 grid items-center gap-6 lg:grid-cols-[260px_1fr]">
        <div className="relative mx-auto w-full max-w-[260px] overflow-hidden rounded-xl border border-zinc-200 bg-[#09090b] dark:border-zinc-800">
          {previewUrl ? (
            <img
              src={previewUrl}
              alt="Downloadable PSL Scorecard Preview"
              width={260}
              height={325}
              className="h-auto w-full object-cover"
            />
          ) : (
            <div className="flex aspect-[4/5] items-center justify-center text-xs text-zinc-500">
              {rendering ? "Rendering…" : "Preview"}
            </div>
          )}
          {rendering && previewUrl ? (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/35">
              <Loader2 aria-hidden="true" className="h-5 w-5 animate-spin text-[#D4AF37]" />
            </div>
          ) : null}
        </div>

        <div className="space-y-4">
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              disabled={downloading}
              onClick={handleDownload}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-[#D4AF37] px-5 text-sm font-semibold text-[#09090b] transition-colors hover:bg-[#E5C158] disabled:opacity-60 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none"
            >
              {downloading ? (
                <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
              ) : (
                <Download aria-hidden="true" className="h-4 w-4" />
              )}
              <span>{t("downloadPng")}</span>
            </button>

            <button
              type="button"
              onClick={handleCopyChallenge}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-full border border-zinc-300 bg-zinc-100 px-5 text-sm font-medium text-zinc-900 transition-colors hover:border-zinc-400 hover:bg-zinc-200 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none dark:border-zinc-700 dark:bg-[#18181b] dark:text-zinc-100 dark:hover:border-zinc-500 dark:hover:bg-zinc-800"
            >
              {copied ? (
                <>
                  <Check aria-hidden="true" className="h-4 w-4 text-emerald-500 dark:text-emerald-400" />
                  <span>{t("copied")}</span>
                </>
              ) : (
                <>
                  <Copy aria-hidden="true" className="h-4 w-4" />
                  <span>{t("copyChallenge")}</span>
                </>
              )}
            </button>
          </div>

          {limitError ? (
            <p className="text-xs text-amber-600 dark:text-amber-400" aria-live="polite">
              {isPro ? t("proShareLimitReached") : t("shareLimitReached")}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
