export type ScaleMode = "masculine" | "feminine";

export type PslTierKey =
  | "true_adam"
  | "chad"
  | "chadlite"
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
  label: string;
  accentHex: string;
  rarityLabel: string;
}

export interface PslCategoryScores {
  harmony: number; // 0.0 - 10.0
  dimorphism: number; // 0.0 - 10.0
  angularity: number; // 0.0 - 10.0
  miscellaneous: number; // 0.0 - 10.0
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
  pslScore: number; // 0.00 - 8.00 internal PSL equivalent: (tenScore / 10) * 8
  tenScore?: number; // 0.0 - 10.0 weighted hero score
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
}

export interface DietQuizAnswers {
  gutAndDiet?: string;
  sleepBreathingStress?: string;
  hydrationAndSubstances?: string;
  dailyRoutineAndTraining?: string;
  selfDescription: string;
  // Legacy optional fields retained for compatibility with older saved rows
  groomingRoutine?: string;
  gutAndBloating?: string;
  sleepAndHydration?: string;
  bodyCompositionAndTraining?: string;
  skinAndInflammation?: string;
  bodyCompositionAndJaw?: string;
  dietAndRestrictions?: string;
  sleepHours?: string;
  waterIntake?: string;
  sodiumLevel?: string;
  debloatPriority?: string;
  bodyFatEstimate?: string;
  primaryGoal?: string;
  skinType?: string;
}

export interface ZoneVisualFeedback {
  halos: string[];
  fixes: string[];
}

export interface HabitVsFaceAuditItem {
  habitTrigger: string;
  facialImpact: string;
  fixAction: string;
}

export interface ReportDoubtItem {
  id: string;
  question: string;
  answer: string;
  modelUsed?: string;
  createdAt: string;
}

export interface ReportTableData {
  whatsGreat: string[];
  whatsGood: string[];
  whatToAvoid: string[];
}

export interface CoachingReport {
  id?: string;
  scanId?: string;
  summary: string;
  reportTable?: ReportTableData;
  whatWasHoldingYouBack?: HabitVsFaceAuditItem[];
  zones?: {
    eyesAndBrows: ZoneVisualFeedback;
    jawAndNeck: ZoneVisualFeedback;
    skinAndUnderEyes: ZoneVisualFeedback;
    hairAndGrooming: ZoneVisualFeedback;
  };
  routine?: {
    morning: string[];
    night: string[];
  };
  facialStructureAndHarmony?: string[];
  haircutAndGrooming?: string[];
  skincareProtocol?: string[];
  dietAndDebloating: {
    eat: string[];
    avoid: string[];
    dailyHabits: string[];
  };
  thirtyDayChecklist?: string[];
  doubts?: ReportDoubtItem[];
  modelUsed: string;
  createdAt: string;
}

export interface DailyUsageState {
  date: string;
  scansUsed: number;
  sharesUsed: number;
}

export interface MogChallengeData {
  id: string;
  challengerName: string;
  scaleMode: ScaleMode;
  score10: number;
  pslScore: number;
  tierKey: PslTierKey;
  tierLabel: string;
  percentile: number;
  categories: PslCategoryScores;
  isPro: boolean;
  createdAt?: string;
}
