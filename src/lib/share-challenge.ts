import { getTierLabel, pslToTenScale } from "@/lib/psl-engine";
import type { PslScanResult } from "@/types/psl";

export async function createChallengeLink(params: {
  scan: PslScanResult;
  challengerName?: string | null;
  locale: string;
}): Promise<{ id: string; url: string }> {
  const tenScore = params.scan.tenScore ?? pslToTenScale(params.scan.pslScore);

  const res = await fetch("/api/challenges", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      challengerName: params.challengerName || "Challenger",
      scaleMode: params.scan.scaleMode,
      score10: tenScore,
      pslScore: params.scan.pslScore,
      percentile: params.scan.percentile,
      categories: params.scan.categories,
      locale: params.locale,
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    id?: string;
    url?: string;
    error?: string;
  };

  if (!res.ok || !data.url || !data.id) {
    throw new Error(data.error || "Unable to create challenge link.");
  }

  return { id: data.id, url: data.url };
}

export async function shareOrCopyChallengeUrl(params: {
  url: string;
  title: string;
  text: string;
  files?: File[];
}): Promise<"shared" | "copied" | "cancelled"> {
  if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
    // 1. Prefer full PNG Mog Card + challenge link when Web Share Level 2 supports files
    if (
      params.files &&
      params.files.length > 0 &&
      typeof navigator.canShare === "function" &&
      navigator.canShare({ files: params.files })
    ) {
      try {
        await navigator.share({
          files: params.files,
          title: params.title,
          text: params.text,
          url: params.url,
        });
        return "shared";
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") {
          return "cancelled";
        }
        // Fall through to URL-only share or clipboard copy
      }
    }

    // 2. Fallback to standard Web Share URL sheet
    try {
      await navigator.share({
        title: params.title,
        text: params.text,
        url: params.url,
      });
      return "shared";
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        return "cancelled";
      }
      // Fall through to clipboard fallback on unsupported contexts
    }
  }

  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(params.url);
    return "copied";
  }

  return "copied";
}

export function getChallengeShareMetadata(
  scan: PslScanResult
): { scoreStr: string; tierLabel: string } {
  const tenScore = scan.tenScore ?? pslToTenScale(scan.pslScore);
  return {
    scoreStr: tenScore.toFixed(1),
    tierLabel: getTierLabel(scan.tierKey, scan.scaleMode),
  };
}
