import {
  PRO_DAILY_SCAN_LIMIT,
  PRO_DAILY_SHARE_LIMIT,
  TEMP_BYPASS_ALL_LIMITS,
} from "@/lib/plans";
import {
  FREE_DAILY_SCAN_LIMIT,
  FREE_DAILY_SHARE_LIMIT,
} from "@/lib/psl-engine";
import type { DailyUsageState } from "@/types/psl";

const STORAGE_KEY = "freepsl_daily_usage_v1";

/**
 * Single testing bypass flag exported from `@/lib/plans` (`TEMP_BYPASS_ALL_LIMITS`).
 * Flip `TEMP_BYPASS_ALL_LIMITS` to `false` in `src/lib/plans.ts` to re-enforce
 * Free (`5` scans / `2` cards) and Pro (`100` scans / `10` cards / `5` comparisons).
 * Daily counter key resets at 00:00 UTC (5:30 AM IST).
 */
export const TEMP_BYPASS_FREE_SCAN_LIMIT = TEMP_BYPASS_ALL_LIMITS;

export function getUtcTodayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function getStorageKey(scope = "guest"): string {
  return scope && scope !== "guest" ? `${STORAGE_KEY}:${scope}` : STORAGE_KEY;
}

export function readLocalDailyUsage(scope = "guest"): DailyUsageState {
  const today = getUtcTodayKey();
  if (typeof window === "undefined") {
    return { date: today, scansUsed: 0, sharesUsed: 0 };
  }

  const key = getStorageKey(scope);
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return { date: today, scansUsed: 0, sharesUsed: 0 };
    const parsed = JSON.parse(raw) as Partial<DailyUsageState>;
    if (parsed.date !== today) {
      const reset = { date: today, scansUsed: 0, sharesUsed: 0 };
      window.localStorage.setItem(key, JSON.stringify(reset));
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

export function saveLocalDailyUsage(
  state: DailyUsageState,
  scope = "guest"
): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(getStorageKey(scope), JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

export function canPerformFreeScan(usage: DailyUsageState, isPro: boolean): boolean {
  if (TEMP_BYPASS_ALL_LIMITS) return true;
  const limit = isPro ? PRO_DAILY_SCAN_LIMIT : FREE_DAILY_SCAN_LIMIT;
  return usage.scansUsed < limit;
}

export function canPerformFreeShare(usage: DailyUsageState, isPro: boolean): boolean {
  if (TEMP_BYPASS_ALL_LIMITS) return true;
  const limit = isPro ? PRO_DAILY_SHARE_LIMIT : FREE_DAILY_SHARE_LIMIT;
  return usage.sharesUsed < limit;
}
