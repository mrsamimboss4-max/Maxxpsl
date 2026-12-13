import {
  FREE_DAILY_SCAN_LIMIT,
  FREE_DAILY_SHARE_LIMIT,
} from "@/lib/psl-engine";
import type { DailyUsageState } from "@/types/psl";

const STORAGE_KEY = "freepsl_daily_usage_v1";

/**
 * Temporary testing toggle: set to `false` to restore the exact 10/day free scan limit.
 * Note: Paid Pro accounts are always capped at 100 scans/day server-side in `/api/analyze-face`.
 */
export const TEMP_BYPASS_FREE_SCAN_LIMIT = true;

function getTodayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

export function readLocalDailyUsage(): DailyUsageState {
  const today = getTodayKey();
  if (typeof window === "undefined") {
    return { date: today, scansUsed: 0, sharesUsed: 0 };
  }

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { date: today, scansUsed: 0, sharesUsed: 0 };
    const parsed = JSON.parse(raw) as Partial<DailyUsageState>;
    if (parsed.date !== today) {
      const reset = { date: today, scansUsed: 0, sharesUsed: 0 };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(reset));
      return reset;
    }
    return {
      date: today,
      scansUsed: Number(parsed.scansUsed) || 0,
      sharesUsed: Number(parsed.sharesUsed) || 0,
    };
  } catch {
    return { date: today, scansUsed: 0, sharesUsed: 0 };
  }
}

export function saveLocalDailyUsage(state: DailyUsageState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

export function canPerformFreeScan(usage: DailyUsageState, isPro: boolean): boolean {
  if (TEMP_BYPASS_FREE_SCAN_LIMIT || isPro) return true;
  return usage.scansUsed < FREE_DAILY_SCAN_LIMIT;
}

export function canPerformFreeShare(usage: DailyUsageState, isPro: boolean): boolean {
  if (isPro) return true;
  return usage.sharesUsed < FREE_DAILY_SHARE_LIMIT;
}
