"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  Check,
  Download,
  Eye,
  EyeOff,
  Loader2,
  Share2,
  Sparkles,
} from "lucide-react";
import {
  renderScorecardPng,
  type ScorecardAccount,
} from "@/lib/scorecard-canvas";
import {
  createChallengeLink,
  getChallengeShareMetadata,
  shareOrCopyChallengeUrl,
} from "@/lib/share-challenge";
import {
  PRO_DAILY_SHARE_LIMIT,
  TEMP_BYPASS_ALL_LIMITS,
  TRIAL_DAILY_SHARE_LIMIT,
} from "@/lib/plans";
import { FREE_DAILY_SHARE_LIMIT, pslToTenScale } from "@/lib/psl-engine";
import type { PslScanResult } from "@/types/psl";

interface MogShareCardProps {
  scan: PslScanResult;
  isPro: boolean;
  isLifetimePro?: boolean;
  isTrialActive?: boolean;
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
  isLifetimePro = false,
  isTrialActive = false,
  sharesUsed,
  userEmail,
  userName,
  userAvatarUrl,
  onShareRecorded,
  onNeedUpgrade,
}: MogShareCardProps) {
  const t = useTranslations("shareCard");
  const tResults = useTranslations("results");
  const tNav = useTranslations("nav");
  const locale = useLocale();

  const [showPhoto, setShowPhoto] = useState(true);
  const [cardGenerated, setCardGenerated] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [limitError, setLimitError] = useState(false);
  const [rendering, setRendering] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [sharingChallenge, setSharingChallenge] = useState(false);
  const [shareError, setShareError] = useState<string | null>(null);
  const cachedChallengeRef = useRef<{ scanKey: string; url: string } | null>(null);
  const renderSeqRef = useRef(0);
  const scanIdentity = scan.localId || scan.id || `${scan.pslScore}:${scan.createdAt}`;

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

  // Reset generated card when a new scan completes (strictly on-demand, zero auto-render)
  useEffect(() => {
    renderSeqRef.current += 1;
    setCardGenerated(false);
    setPreviewUrl(null);
    setLimitError(false);
    setShareError(null);
    setCopied(false);
  }, [scanIdentity]);

  const hasGoldenCard = isPro || isTrialActive;

  // Re-render live preview only after user explicitly generated the card
  useEffect(() => {
    if (!cardGenerated) return;
    const seq = ++renderSeqRef.current;
    setRendering(true);

    renderScorecardPng({
      scan,
      showPhoto,
      isPro: hasGoldenCard,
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
  }, [cardGenerated, scan, scan.photoDataUrl, showPhoto, hasGoldenCard, account, scorecardLabels]);

  const activeShareLimit = isPro
    ? PRO_DAILY_SHARE_LIMIT
    : isTrialActive
      ? TRIAL_DAILY_SHARE_LIMIT
      : FREE_DAILY_SHARE_LIMIT;
  const sharesRemaining = Math.max(0, activeShareLimit - sharesUsed);

  const handleGenerateCard = async () => {
    setLimitError(false);
    setShareError(null);
    if (!TEMP_BYPASS_ALL_LIMITS && sharesUsed >= activeShareLimit) {
      setLimitError(true);
      if (!isPro) onNeedUpgrade();
      return;
    }

    setRendering(true);
    try {
      const ok = await onShareRecorded();
      if (!ok) {
        setLimitError(true);
        if (!isPro) onNeedUpgrade();
        return;
      }

      const seq = ++renderSeqRef.current;
      const url = await renderScorecardPng({
        scan,
        showPhoto,
        isPro: hasGoldenCard,
        account,
        labels: scorecardLabels,
      });

      if (renderSeqRef.current === seq) {
        setPreviewUrl(url);
        setCardGenerated(true);
      }
    } catch {
      setShareError(t("shareCreateError"));
    } finally {
      setRendering(false);
    }
  };

  const handleDownload = async () => {
    if (!cardGenerated) return;
    setDownloading(true);
    try {
      // Always generate fresh PNG reflecting the exact current showPhoto & account state
      const url = await renderScorecardPng({
        scan,
        showPhoto,
        isPro: hasGoldenCard,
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

  const handleShareChallenge = async () => {
    if (!cardGenerated) return;
    setShareError(null);
    setSharingChallenge(true);
    try {

      const scanKey = `${scan.localId || scan.id}:${scan.pslScore}:${isPro ? 1 : 0}:${account?.displayName || ""}`;
      const cachedChallenge = cachedChallengeRef.current;

      const [createdOrCached, cardDataUrl] = await Promise.all([
        (async () => {
          if (cachedChallenge && cachedChallenge.scanKey === scanKey) {
            return cachedChallenge.url;
          }
          const created = await createChallengeLink({
            scan,
            challengerName: account?.displayName || "Challenger",
            locale,
          });
          cachedChallengeRef.current = { scanKey, url: created.url };
          return created.url;
        })(),
        renderScorecardPng({
          scan,
          showPhoto,
          isPro: hasGoldenCard,
          account,
          labels: scorecardLabels,
        }),
      ]);

      let cardFile: File | undefined;
      try {
        const blob = await fetch(cardDataUrl).then((r) => r.blob());
        cardFile = new File([blob], "fpr-mog-card.png", { type: "image/png" });
      } catch {
        cardFile = undefined;
      }

      const meta = getChallengeShareMetadata(scan);
      const outcome = await shareOrCopyChallengeUrl({
        url: createdOrCached,
        title: t("shareNativeTitle", {
          score: meta.scoreStr,
          tier: meta.tierLabel,
        }),
        text: t("shareNativeText", {
          score: meta.scoreStr,
          tier: meta.tierLabel,
        }),
        files: cardFile ? [cardFile] : undefined,
      });

      if (outcome === "copied") {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2600);
      }
    } catch (err) {
      setShareError(
        err instanceof Error ? err.message : t("shareCreateError")
      );
    } finally {
      setSharingChallenge(false);
    }
  };

  return (
    <div
      id="mog-card-section"
      className="scroll-mt-24 mt-6 rounded-2xl border border-zinc-200 bg-white p-5 sm:p-6 dark:border-zinc-800 dark:bg-[#111113]"
    >
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2 font-mono text-xs text-[#9E7812] dark:text-[#f5c451]">
            <Sparkles aria-hidden="true" className="h-3.5 w-3.5" />
            <span>
              MOG ME SCORECARD ·{" "}
              {hasGoldenCard ? t("verifiedProSeal") : t("verifiedBadgeUi")}
            </span>
          </div>
          <h3 className="mt-1 text-lg font-semibold text-zinc-950 dark:text-zinc-50">
            {t("title")}
          </h3>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">{t("subtitle")}</p>
        </div>

        {cardGenerated ? (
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
        ) : (
          <span className="inline-flex shrink-0 items-center rounded-full border border-[#D4AF37]/40 bg-[#D4AF37]/10 px-3 py-1 font-mono text-xs font-medium text-[#8B670B] tabular-nums dark:text-[#F6D365]">
            {t("cardsRemaining", {
              remaining: sharesRemaining,
              total: activeShareLimit,
            })}
          </span>
        )}
      </div>

      {!cardGenerated ? (
        <div className="mt-5 flex flex-col items-start justify-between gap-4 rounded-xl border border-dashed border-zinc-300 bg-zinc-50/70 p-4 sm:flex-row sm:items-center sm:p-5 dark:border-white/15 dark:bg-[#09090b]">
          <p className="text-xs leading-relaxed text-zinc-600 sm:text-sm dark:text-zinc-400">
            {t("onDemandHint")}
          </p>

          <button
            type="button"
            disabled={rendering}
            onClick={handleGenerateCard}
            className="inline-flex h-11 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full bg-[#D4AF37] px-6 text-sm font-semibold text-[#09090b] transition-colors hover:bg-[#E5C158] disabled:opacity-60 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none"
          >
            {rendering ? (
              <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
            ) : (
              <Sparkles aria-hidden="true" className="h-4 w-4" />
            )}
            <span>{t("generateMogCard")}</span>
          </button>
        </div>
      ) : (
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
            <div className="flex flex-wrap items-center gap-3">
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
                disabled={sharingChallenge}
                onClick={handleShareChallenge}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-full border border-[#D4AF37]/50 bg-[#D4AF37]/10 px-5 text-sm font-semibold text-[#8B670B] transition-colors hover:bg-[#D4AF37]/20 disabled:opacity-60 focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none dark:border-[#D4AF37]/45 dark:text-[#F6D365] dark:hover:bg-[#D4AF37]/20"
              >
                {sharingChallenge ? (
                  <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
                ) : copied ? (
                  <Check
                    aria-hidden="true"
                    className="h-4 w-4 text-emerald-500 dark:text-emerald-400"
                  />
                ) : (
                  <Share2 aria-hidden="true" className="h-4 w-4" />
                )}
                <span>
                  {copied ? t("copied") : t("shareChallengeBtn")}
                </span>
              </button>
            </div>

            <div className="space-y-1.5">
              <p className="font-mono text-xs text-zinc-500 tabular-nums dark:text-zinc-400">
                {t("cardsRemaining", {
                  remaining: sharesRemaining,
                  total: activeShareLimit,
                })}
              </p>

              {!isLifetimePro ? (
                <button
                  type="button"
                  onClick={() => {
                    const el =
                      document.getElementById("pro-plan-cards") ??
                      document.getElementById("pro-plans");
                    if (el) {
                      el.scrollIntoView({ behavior: "smooth", block: "start" });
                    } else {
                      onNeedUpgrade();
                    }
                  }}
                  className="inline-flex items-center gap-1 text-start text-xs font-medium text-[#9E7812] underline decoration-[#D4AF37]/45 underline-offset-4 transition-colors hover:text-[#B88B22] hover:decoration-[#D4AF37] focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:outline-none dark:text-[#F6D365] dark:hover:text-[#FDE68A]"
                >
                  <span>
                    {isPro || isTrialActive
                      ? tNav("upgrade")
                      : t("goProCardUpsell")}
                  </span>
                </button>
              ) : null}
            </div>
          </div>
        </div>
      )}

      {limitError ? (
        <p className="mt-3 text-xs text-amber-600 dark:text-amber-400" aria-live="polite">
          {isPro
            ? t("proShareLimitReached")
            : isTrialActive
              ? t("trialShareLimitReached")
              : t("shareLimitReached")}
        </p>
      ) : shareError ? (
        <p className="mt-3 text-xs text-red-600 dark:text-red-400" aria-live="polite">
          {shareError}
        </p>
      ) : null}
    </div>
  );
}
