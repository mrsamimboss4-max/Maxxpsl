import {
  classifyTier,
  pslToTenScale,
} from "@/lib/psl-engine";
import type {
  FacialMetrics,
  PslScanResult,
  PslTierKey,
} from "@/types/psl";

const ACTIVE_GUIDE_SCAN_KEY = "freepsl_active_guide_scan_v1";

export interface StoredGuideScanSession {
  scan: PslScanResult;
  scanDbId: string | null;
  savedAt: number;
}

export function saveActiveGuideScanSession(
  scan: PslScanResult | null,
  scanDbId: string | null
) {
  if (typeof window === "undefined" || !scan) return;
  const payload: StoredGuideScanSession = {
    scan,
    scanDbId,
    savedAt: Date.now(),
  };
  try {
    window.sessionStorage.setItem(ACTIVE_GUIDE_SCAN_KEY, JSON.stringify(payload));
  } catch {
    try {
      window.sessionStorage.setItem(
        ACTIVE_GUIDE_SCAN_KEY,
        JSON.stringify({
          ...payload,
          scan: { ...scan, photoDataUrl: undefined },
        })
      );
    } catch {
      // Ignore storage quota issues
    }
  }
}

export function readActiveGuideScanSession(): StoredGuideScanSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(ACTIVE_GUIDE_SCAN_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredGuideScanSession>;
    if (
      !parsed?.scan ||
      typeof parsed.scan.pslScore !== "number" ||
      typeof parsed.savedAt !== "number" ||
      Date.now() - parsed.savedAt > 6 * 60 * 60 * 1000
    ) {
      return null;
    }
    return {
      scan: parsed.scan,
      scanDbId: typeof parsed.scanDbId === "string" ? parsed.scanDbId : null,
      savedAt: parsed.savedAt,
    };
  } catch {
    return null;
  }
}

export function rebuildScanFromDbRow(
  row: Record<string, unknown>,
  options: { isPro: boolean; locale: string }
): PslScanResult | null {
  const pslScore = Number(row.psl_score);
  if (!Number.isFinite(pslScore)) return null;

  const harmonyPsl = Number(row.harmony_score) || pslScore;
  const dimorphismPsl = Number(row.dimorphism_score) || pslScore;
  const angularityPsl = Number(row.angularity_score) || pslScore;
  const miscellaneousPsl = Number(row.misc_score) || pslScore;

  const metricsRaw =
    row.metrics_json && typeof row.metrics_json === "object"
      ? (row.metrics_json as FacialMetrics & {
          halos?: string[];
          failos?: string[];
          anatomicalSummary?: string;
        })
      : null;

  return {
    id: String(row.id),
    localId: String(row.guest_token || row.id),
    createdAt: String(row.created_at || new Date().toISOString()),
    scaleMode: row.scale_mode === "feminine" ? "feminine" : "masculine",
    pslScore: Number(pslScore.toFixed(2)),
    tenScore: pslToTenScale(pslScore),
    percentile: Number(row.percentile) || 50,
    tierKey: String(row.tier_key || classifyTier(pslScore)) as PslTierKey,
    categories: {
      harmony: pslToTenScale(harmonyPsl),
      dimorphism: pslToTenScale(dimorphismPsl),
      angularity: pslToTenScale(angularityPsl),
      miscellaneous: pslToTenScale(miscellaneousPsl),
    },
    metrics: metricsRaw ?? {
      facialWidthToHeightRatio: 1.85,
      canthalTiltDeg: 3.5,
      midfaceRatio: 1.0,
      jawToCheekboneRatio: 0.78,
      gonialAngleDeg: 122,
      chinToPhiltrumRatio: 2.0,
      symmetryIndex: 75,
      thirdsBalance: 75,
      skinEvenness: 74,
      underEyeContrast: 72,
      jawlineShadowDef: 70,
      yawDeg: 0,
      pitchDeg: 0,
      rollDeg: 0,
      poseWarning: false,
      isAngledPose: false,
    },
    isUnlocked: options.isPro,
    locale: options.locale,
    halos: Array.isArray(metricsRaw?.halos) ? metricsRaw.halos : undefined,
    failos: Array.isArray(metricsRaw?.failos) ? metricsRaw.failos : undefined,
    anatomicalSummary:
      typeof metricsRaw?.anatomicalSummary === "string"
        ? metricsRaw.anatomicalSummary
        : undefined,
  };
}
