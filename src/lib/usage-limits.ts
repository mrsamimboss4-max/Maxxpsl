import {
  PRO_DAILY_SCAN_LIMIT,
  PRO_DAILY_SHARE_LIMIT,
} from "@/lib/plans";
import {
  FREE_DAILY_SCAN_LIMIT,
  FREE_DAILY_SHARE_LIMIT,
} from "@/lib/psl-engine";
import type { DailyUsageState } from "@/types/psl";

const STORAGE_KEY = "freepsl_daily_usage_v1";

/**
 * Production daily limit enforcement (no bypass).
 * Free accounts & guests: 5 scans/day, 5 Mog card shares/day.
 * Paid (FPR+ PRO) accounts: 100 scans/day, 100 Mog card shares/day.
 * Daily counter key resets at 00:00 UTC (5:30 AM IST).
 */
export const TEMP_BYPASS_FREE_SCAN_LIMIT = false;

export function getUtcTodayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

export function readLocalDailyUsage(): DailyUsageState {
  const today = getUtcTodayKey();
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
  if (TEMP_BYPASS_FREE_SCAN_LIMIT) return true;
  const limit = isPro ? PRO_DAILY_SCAN_LIMIT : FREE_DAILY_SCAN_LIMIT;
  return usage.scansUsed < limit;
}

export function canPerformFreeShare(usage: DailyUsageState, isPro: boolean): boolean {
  const limit = isPro ? PRO_DAILY_SHARE_LIMIT : FREE_DAILY_SHARE_LIMIT;
  return usage.sharesUsed < limit;
}
