export type ScaleMode = "masculine" | "feminine";

export type PslTierKey =
  | "true_adam_eve"
  | "chad_stacy"
  | "chadlite_stacylite"
  | "htn"
  | "mtn"
  | "ltn"
  | "very_low";

export interface PslTierMeta {
  key: PslTierKey;
  minScore: number;
  maxScore: number;
  tenRangeLabel: string;
  percentRangeLabel: string;
  pslRangeLabel: string;
  masculineLabel: string;
  feminineLabel: string;
  accentHex: string;
  rarityLabel: string;
}

export interface PslCategoryScores {
  harmony: number; // 1.0 - 8.0
  dimorphism: number; // 1.0 - 8.0
  angularity: number; // 1.0 - 8.0
  miscellaneous: number; // 1.0 - 8.0
}

export interface PslCategoryDescriptions {
  harmony: string;
  dimorphism: string;
  angularity: string;
  miscellaneous: string;
}

export interface FacialMetrics {
  facialWidthToHeightRatio: number;
  canthalTiltDeg: number;
  midfaceRatio: number;
  jawToCheekboneRatio: number;
  gonialAngleDeg: number;
  chinToPhiltrumRatio: number;
  symmetryIndex: number; // 0 - 100
  thirdsBalance: number; // 0 - 100
  skinEvenness: number; // 0 - 100
  underEyeContrast: number; // 0 - 100 (higher = fresher / less dark circles)
  jawlineShadowDef: number; // 0 - 100
  yawDeg: number;
  pitchDeg: number;
  rollDeg: number;
  poseWarning: boolean;
  isAngledPose: boolean;
}

export interface PslScanResult {
  id: string;
  localId?: string;
  scaleMode: ScaleMode;
  pslScore: number; // 1.00 - 8.00
  tierKey: PslTierKey;
  percentile: number; // e.g., 78.4
  categories: PslCategoryScores;
  metrics: FacialMetrics;
  isUnlocked: boolean;
  createdAt: string;
  locale: string;
  photoDataUrl?: string; // Client-only in-memory preview for scorecard & optional AI #2 submission
  halos?: string[];
  failos?: string[];
  anatomicalSummary?: string;
  categoryDescriptions?: PslCategoryDescriptions;
}

export interface DietQuizAnswers {
  sleepHours: string;
  waterIntake: string;
  sodiumLevel: string;
  bodyFatEstimate: string;
  primaryGoal: string;
  skinType: string;
}

export interface CoachingReport {
  id?: string;
  scanId?: string;
  summary: string;
  facialStructureAndHarmony: string[];
  haircutAndGrooming: string[];
  skincareProtocol: string[];
  dietAndDebloating: {
    eat: string[];
    avoid: string[];
    dailyHabits: string[];
  };
  thirtyDayChecklist: string[];
  modelUsed: string;
  createdAt: string;
}

export interface DailyUsageState {
  date: string;
  scansUsed: number;
  sharesUsed: number;
}
