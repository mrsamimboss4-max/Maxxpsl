"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Check, Copy, Download, Eye, EyeOff, Sparkles } from "lucide-react";
import { renderScorecardPng } from "@/lib/scorecard-canvas";
import { FREE_DAILY_SHARE_LIMIT, pslToTenScale } from "@/lib/psl-engine";
import type { PslScanResult } from "@/types/psl";

interface MogShareCardProps {
  scan: PslScanResult;
  isPro: boolean;
  sharesUsed: number;
  onShareRecorded: () => Promise<boolean>;
  onNeedUpgrade: () => void;
}

export function MogShareCard({
  scan,
  isPro,
  sharesUsed,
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

  useEffect(() => {
    let active = true;
    setRendering(true);

    renderScorecardPng({
      scan,
      showPhoto,
      isPro,
      labels: {
        brandTitle: "Free PSL Ratings",
        scoreSubtitle: tResults("scoreLabel"),
        indexLabel: tResults("indexLabel"),
        pslEquivalentPrefix: tResults("pslEquivalentShort"),
        harmony: tResults("categories.harmony"),
        dimorphism: tResults("categories.dimorphism"),
        angularity: tResults("categories.angularity"),
        miscellaneous: tResults("categories.miscellaneous"),
        challengePrompt: t("challengePrompt"),
        photoHidden: t("photoHiddenLabel"),
        watermark: t("watermarkText"),
      },
    })
      .then((url) => {
        if (active) setPreviewUrl(url);
      })
      .finally(() => {
        if (active) setRendering(false);
      });

    return () => {
      active = false;
    };
  }, [scan, showPhoto, isPro, t, tResults]);

  const handleDownload = async () => {
    setLimitError(false);
    if (!isPro && sharesUsed >= FREE_DAILY_SHARE_LIMIT) {
      setLimitError(true);
      onNeedUpgrade();
      return;
    }

    const ok = await onShareRecorded();
    if (!ok && !isPro) {
      setLimitError(true);
      return;
    }

    const url =
      previewUrl ||
      (await renderScorecardPng({
        scan,
        showPhoto,
        isPro,
        labels: {
          brandTitle: "Free PSL Ratings",
          scoreSubtitle: tResults("scoreLabel"),
          indexLabel: tResults("indexLabel"),
          pslEquivalentPrefix: tResults("pslEquivalentShort"),
          harmony: tResults("categories.harmony"),
          dimorphism: tResults("categories.dimorphism"),
          angularity: tResults("categories.angularity"),
          miscellaneous: tResults("categories.miscellaneous"),
          challengePrompt: t("challengePrompt"),
          photoHidden: t("photoHiddenLabel"),
          watermark: t("watermarkText"),
        },
      }));

    const tenScore = pslToTenScale(scan.pslScore);
    const a = document.createElement("a");
    a.href = url;
    a.download = `face-scorecard-${tenScore.toFixed(1)}-10.png`;
    a.click();
  };

  const handleCopyChallenge = async () => {
    setLimitError(false);
    if (!isPro && sharesUsed >= FREE_DAILY_SHARE_LIMIT) {
      setLimitError(true);
      return;
    }
    const ok = await onShareRecorded();
    if (!ok && !isPro) {
      setLimitError(true);
      return;
    }

    const origin =
      typeof window !== "undefined"
        ? window.location.origin
        : "https://freepslrating.com";
    const tenScore = pslToTenScale(scan.pslScore);
    const challengeUrl = `${origin}/${locale}?mog=${tenScore.toFixed(1)}`;
    await navigator.clipboard.writeText(challengeUrl);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2400);
  };

  return (
    <div className="mt-6 rounded-2xl border border-zinc-800 bg-[#111113] p-5 sm:p-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2 font-mono text-xs text-[#f5c451]">
            <Sparkles aria-hidden="true" className="h-3.5 w-3.5" />
            <span>MOG ME SCORECARD</span>
          </div>
          <h3 className="mt-1 text-lg font-semibold text-zinc-50">
            {t("title")}
          </h3>
          <p className="text-sm text-zinc-400">{t("subtitle")}</p>
        </div>

        <button
          type="button"
          onClick={() => setShowPhoto((prev) => !prev)}
          className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg border border-zinc-700 bg-[#18181b] px-4 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-500 hover:text-white focus-visible:ring-2 focus-visible:ring-[#f5c451] focus-visible:outline-none"
        >
          {showPhoto ? (
            <>
              <EyeOff aria-hidden="true" className="h-4 w-4 text-[#f5c451]" />
              <span>{t("hidePhoto")}</span>
            </>
          ) : (
            <>
              <Eye aria-hidden="true" className="h-4 w-4 text-[#f5c451]" />
              <span>{t("showPhoto")}</span>
            </>
          )}
        </button>
      </div>

      <div className="mt-5 grid items-center gap-6 lg:grid-cols-[260px_1fr]">
        <div className="mx-auto w-full max-w-[260px] overflow-hidden rounded-xl border border-zinc-800 bg-[#09090b]">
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
        </div>

        <div className="space-y-4">
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-[#f5c451] px-5 text-sm font-semibold text-[#09090b] transition-colors hover:bg-[#e5b842] focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
            >
              <Download aria-hidden="true" className="h-4 w-4" />
              <span>{t("downloadPng")}</span>
            </button>

            <button
              type="button"
              onClick={handleCopyChallenge}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-full border border-zinc-700 bg-[#18181b] px-5 text-sm font-medium text-zinc-100 transition-colors hover:border-zinc-500 hover:bg-zinc-800 focus-visible:ring-2 focus-visible:ring-[#f5c451] focus-visible:outline-none"
            >
              {copied ? (
                <>
                  <Check aria-hidden="true" className="h-4 w-4 text-emerald-400" />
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
            <p className="text-xs text-amber-400" aria-live="polite">
              {t("shareLimitReached")}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
