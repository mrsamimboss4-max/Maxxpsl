import type {
  FacialMetrics,
  PslCategoryScores,
  PslScanResult,
  PslTierKey,
  PslTierMeta,
  ScaleMode,
} from "@/types/psl";

export const FREE_DAILY_SCAN_LIMIT = 10;
export const FREE_DAILY_SHARE_LIMIT = 2;

export const PSL_TIERS: PslTierMeta[] = [
  {
    key: "true_adam_eve",
    minScore: 7.44,
    maxScore: 8.0,
    tenRangeLabel: "9.3–10.0",
    percentRangeLabel: "93%–100%",
    pslRangeLabel: "7.44–8.00",
    masculineLabel: "True Adam",
    feminineLabel: "True Eve",
    accentHex: "#f5c451",
    rarityLabel: "Theoretical Ceiling",
  },
  {
    key: "chad_stacy",
    minScore: 6.5,
    maxScore: 7.43,
    tenRangeLabel: "8.1–9.29",
    percentRangeLabel: "81%–93%",
    pslRangeLabel: "6.50–7.43",
    masculineLabel: "Chad",
    feminineLabel: "Stacy",
    accentHex: "#e5b842",
    rarityLabel: "Top 0.7%",
  },
  {
    key: "chadlite_stacylite",
    minScore: 5.5,
    maxScore: 6.49,
    tenRangeLabel: "6.9–8.0",
    percentRangeLabel: "69%–80%",
    pslRangeLabel: "5.50–6.49",
    masculineLabel: "Chadlite",
    feminineLabel: "Stacylite",
    accentHex: "#c9a23f",
    rarityLabel: "Top 6–7%",
  },
  {
    key: "htn",
    minScore: 4.5,
    maxScore: 5.49,
    tenRangeLabel: "5.6–6.8",
    percentRangeLabel: "56%–68%",
    pslRangeLabel: "4.50–5.49",
    masculineLabel: "HTN",
    feminineLabel: "HTN (High Tier)",
    accentHex: "#a1a1aa",
    rarityLabel: "Top 30%",
  },
  {
    key: "mtn",
    minScore: 3.5,
    maxScore: 4.49,
    tenRangeLabel: "4.4–5.5",
    percentRangeLabel: "44%–55%",
    pslRangeLabel: "3.50–4.49",
    masculineLabel: "MTN",
    feminineLabel: "MTN (Mid Tier)",
    accentHex: "#71717a",
    rarityLabel: "Middle Avg",
  },
  {
    key: "ltn",
    minScore: 2.5,
    maxScore: 3.49,
    tenRangeLabel: "3.1–4.3",
    percentRangeLabel: "31%–43%",
    pslRangeLabel: "2.50–3.49",
    masculineLabel: "LTN",
    feminineLabel: "LTN (Low Tier)",
    accentHex: "#52525b",
    rarityLabel: "Below Avg",
  },
  {
    key: "very_low",
    minScore: 0.0,
    maxScore: 2.49,
    tenRangeLabel: "< 3.1",
    percentRangeLabel: "< 31%",
    pslRangeLabel: "< 2.50",
    masculineLabel: "Very Low Range",
    feminineLabel: "Very Low Range",
    accentHex: "#52525b",
    rarityLabel: "Bottom ~7%",
  },
];

export interface Landmark3D {
  x: number;
  y: number;
  z: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Converts internal calibrated 0–8 PSL score to primary 0–10 display score
 * rounded to 1 decimal place: (psl / 8) * 10.
 */
export function pslToTenScale(psl: number): number {
  return round1(clamp((psl / 8) * 10, 0.0, 10.0));
}

/**
 * Converts internal calibrated 1–8 PSL score to 0–100% index: (psl / 8) * 100.
 */
export function pslToPercentIndex(psl: number): number {
  return Math.round(clamp((psl / 8) * 100, 0, 100));
}

function gaussianScore(value: number, ideal: number, tolerance: number): number {
  const z = (value - ideal) / tolerance;
  return Math.exp(-0.5 * z * z);
}

function dist2D(a: Landmark3D, b: Landmark3D, w: number, h: number): number {
  const dx = (a.x - b.x) * w;
  const dy = (a.y - b.y) * h;
  return Math.hypot(dx, dy);
}

function angleBetweenDeg(a: Landmark3D, b: Landmark3D, c: Landmark3D, w: number, h: number): number {
  const v1x = (a.x - b.x) * w;
  const v1y = (a.y - b.y) * h;
  const v2x = (c.x - b.x) * w;
  const v2y = (c.y - b.y) * h;
  const dot = v1x * v2x + v1y * v2y;
  const mag = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y);
  if (mag === 0) return 120;
  const cos = clamp(dot / mag, -1, 1);
  return (Math.acos(cos) * 180) / Math.PI;
}

// Standard normal CDF approximation for realistic bell-curve percentile
function normalCdf(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989423 * Math.exp((-z * z) / 2);
  const prob =
    d *
    t *
    (0.3193815 +
      t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z > 0 ? 1 - prob : prob;
}

export function classifyTier(score: number): PslTierKey {
  if (score >= 7.44) return "true_adam_eve";
  if (score >= 6.5) return "chad_stacy";
  if (score >= 5.5) return "chadlite_stacylite";
  if (score >= 4.5) return "htn";
  if (score >= 3.5) return "mtn";
  if (score >= 2.5) return "ltn";
  return "very_low";
}

export function getTierMeta(tierKey: PslTierKey): PslTierMeta {
  return PSL_TIERS.find((t) => t.key === tierKey) ?? PSL_TIERS[PSL_TIERS.length - 1];
}

export function getTierLabel(tierKey: PslTierKey, mode: ScaleMode): string {
  const meta = getTierMeta(tierKey);
  return mode === "feminine" ? meta.feminineLabel : meta.masculineLabel;
}

function samplePatchStats(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  width: number,
  height: number
): { meanLum: number; stdDev: number } {
  const x0 = clamp(Math.round(cx - radius), 0, width - 1);
  const y0 = clamp(Math.round(cy - radius), 0, height - 1);
  const x1 = clamp(Math.round(cx + radius), 1, width);
  const y1 = clamp(Math.round(cy + radius), 1, height);
  const rw = Math.max(1, x1 - x0);
  const rh = Math.max(1, y1 - y0);

  const data = ctx.getImageData(x0, y0, rw, rh).data;
  const lums: number[] = [];
  for (let i = 0; i < data.length; i += 4) {
    const lum = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
    lums.push(lum);
  }
  if (lums.length === 0) return { meanLum: 128, stdDev: 18 };
  const mean = lums.reduce((s, v) => s + v, 0) / lums.length;
  const variance =
    lums.reduce((s, v) => s + (v - mean) * (v - mean), 0) / lums.length;
  return { meanLum: mean, stdDev: Math.sqrt(variance) };
}

function sampleEdgeStrength(
  ctx: CanvasRenderingContext2D,
  points: { x: number; y: number }[],
  width: number,
  height: number,
  stepPx: number
): number {
  let totalGrad = 0;
  let count = 0;

  const getLumAt = (px: number, py: number) => {
    const x = clamp(Math.round(px), 0, width - 1);
    const y = clamp(Math.round(py), 0, height - 1);
    const d = ctx.getImageData(x, y, 1, 1).data;
    return 0.2126 * d[0] + 0.7152 * d[1] + 0.0722 * d[2];
  };

  for (const pt of points) {
    const above = getLumAt(pt.x, pt.y - stepPx);
    const below = getLumAt(pt.x, pt.y + stepPx);
    totalGrad += Math.abs(above - below);
    count += 1;
  }

  return count > 0 ? totalGrad / count : 12;
}

export function computeFacialMetrics(
  landmarks: Landmark3D[],
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number
): FacialMetrics {
  const pt = (idx: number) => landmarks[idx] ?? { x: 0.5, y: 0.5, z: 0 };

  // Roll from eye outer corners
  const leftOuter = pt(33);
  const rightOuter = pt(263);
  const leftInner = pt(133);
  const rightInner = pt(362);

  const rollRad = Math.atan2(
    (rightOuter.y - leftOuter.y) * height,
    (rightOuter.x - leftOuter.x) * width
  );
  const rollDeg = (rollRad * 180) / Math.PI;

  // Yaw approximation via nose-to-cheek lateral ratio
  const noseTip = pt(1);
  const leftCheekEdge = pt(234);
  const rightCheekEdge = pt(454);
  const distLeftCheek = dist2D(noseTip, leftCheekEdge, width, height);
  const distRightCheek = dist2D(noseTip, rightCheekEdge, width, height);
  const yawRatio =
    (distRightCheek - distLeftCheek) /
    Math.max(1, distRightCheek + distLeftCheek);
  const yawDeg = yawRatio * 48;

  // Pitch approximation via nose tip relative to eye-mouth vertical midpoint
  const eyeMidY = ((leftOuter.y + rightOuter.y) / 2) * height;
  const mouthMidY = ((pt(61).y + pt(291).y) / 2) * height;
  const noseY = noseTip.y * height;
  const expectedNoseY = eyeMidY + (mouthMidY - eyeMidY) * 0.56;
  const pitchDeg =
    ((noseY - expectedNoseY) / Math.max(1, mouthMidY - eyeMidY)) * 35;

  const isAngledPose =
    Math.abs(yawDeg) > 12 || Math.abs(pitchDeg) > 12 || Math.abs(rollDeg) > 9;
  const poseWarning = isAngledPose;

  // Canthal tilt (corrected for camera roll)
  const leftTiltDeg =
    (Math.atan2(
      (leftInner.y - leftOuter.y) * height,
      (leftInner.x - leftOuter.x) * width
    ) *
      180) /
    Math.PI;
  const rightTiltDeg =
    (Math.atan2(
      (rightInner.y - rightOuter.y) * height,
      (rightOuter.x - rightInner.x) * width
    ) *
      180) /
    Math.PI;
  const canthalTiltDeg = round2((leftTiltDeg + rightTiltDeg) / 2);

  // Bizygomatic width & facial height
  const bizyWidth = dist2D(leftCheekEdge, rightCheekEdge, width, height);
  const browBridge = pt(9);
  const upperLipTop = pt(0);
  const chinBottom = pt(152);
  const foreheadTop = pt(10);
  const subnasale = pt(2);

  const upperFaceHeight = dist2D(browBridge, upperLipTop, width, height);
  const facialWidthToHeightRatio = round2(
    bizyWidth / Math.max(1, upperFaceHeight)
  );

  // Interpupillary distance & midface ratio
  const leftPupil = landmarks[468] ?? {
    x: (leftOuter.x + leftInner.x) / 2,
    y: (leftOuter.y + leftInner.y) / 2,
    z: 0,
  };
  const rightPupil = landmarks[473] ?? {
    x: (rightOuter.x + rightInner.x) / 2,
    y: (rightOuter.y + rightInner.y) / 2,
    z: 0,
  };
  const ipd = dist2D(leftPupil, rightPupil, width, height);
  const pupilMid = {
    x: (leftPupil.x + rightPupil.x) / 2,
    y: (leftPupil.y + rightPupil.y) / 2,
    z: 0,
  };
  const midfaceHeight = dist2D(pupilMid, upperLipTop, width, height);
  const midfaceRatio = round2(ipd / Math.max(1, midfaceHeight));

  // Bigonial width & jaw-to-cheekbone ratio
  const leftGonion = pt(172);
  const rightGonion = pt(397);
  const bigonialWidth = dist2D(leftGonion, rightGonion, width, height);
  const jawToCheekboneRatio = round2(bigonialWidth / Math.max(1, bizyWidth));

  // Frontal gonial/jaw taper angle proxy
  const leftAngle = angleBetweenDeg(pt(127), leftGonion, chinBottom, width, height);
  const rightAngle = angleBetweenDeg(pt(356), rightGonion, chinBottom, width, height);
  const gonialAngleDeg = round2((leftAngle + rightAngle) / 2);

  // Chin to philtrum ratio
  const philtrumLen = dist2D(subnasale, upperLipTop, width, height);
  const lowerLipBottom = pt(17);
  const chinLen = dist2D(lowerLipBottom, chinBottom, width, height);
  const chinToPhiltrumRatio = round2(chinLen / Math.max(1, philtrumLen));

  // Bilateral facial symmetry index (0 - 100)
  const midlineX = ((browBridge.x + noseTip.x + chinBottom.x) / 3) * width;
  const pairs: [number, number][] = [
    [33, 263],
    [133, 362],
    [234, 454],
    [172, 397],
    [61, 291],
    [50, 280],
  ];
  let symPenalty = 0;
  for (const [lIdx, rIdx] of pairs) {
    const l = pt(lIdx);
    const r = pt(rIdx);
    const lDist = Math.abs(l.x * width - midlineX);
    const rDist = Math.abs(r.x * width - midlineX);
    const xDiff = Math.abs(lDist - rDist) / Math.max(1, bizyWidth);
    const yDiff = Math.abs(l.y - r.y) * (height / Math.max(1, bizyWidth));
    symPenalty += xDiff + yDiff;
  }
  const symmetryIndex = round2(clamp(100 - (symPenalty / pairs.length) * 420, 42, 99));

  // Facial thirds balance (forehead-proxy -> brow -> subnasale -> chin)
  const upperThird = dist2D(foreheadTop, browBridge, width, height) * 1.15; // trichion slightly higher than landmark 10
  const middleThird = dist2D(browBridge, subnasale, width, height);
  const lowerThird = dist2D(subnasale, chinBottom, width, height);
  const avgThird = (upperThird + middleThird + lowerThird) / 3;
  const thirdDev =
    (Math.abs(upperThird - avgThird) +
      Math.abs(middleThird - avgThird) +
      Math.abs(lowerThird - avgThird)) /
    Math.max(1, avgThird * 3);
  const thirdsBalance = round2(clamp(100 - thirdDev * 260, 45, 98));

  // Canvas pixel checks: skin evenness, under-eye contrast, jawline shadow definition
  const patchRadius = clamp(bizyWidth * 0.045, 4, 18);
  const leftCheekStats = samplePatchStats(
    ctx,
    pt(50).x * width,
    pt(50).y * height,
    patchRadius,
    width,
    height
  );
  const rightCheekStats = samplePatchStats(
    ctx,
    pt(280).x * width,
    pt(280).y * height,
    patchRadius,
    width,
    height
  );
  const foreheadStats = samplePatchStats(
    ctx,
    pt(151).x * width,
    pt(151).y * height,
    patchRadius,
    width,
    height
  );

  const avgStdDev =
    (leftCheekStats.stdDev + rightCheekStats.stdDev + foreheadStats.stdDev) / 3;
  // Lower local texture variance -> cleaner, more even skin tone
  const skinEvenness = round2(clamp(100 - (avgStdDev - 4.5) * 3.1, 35, 97));

  const leftUnderEye = samplePatchStats(
    ctx,
    pt(118).x * width,
    pt(118).y * height,
    patchRadius * 0.7,
    width,
    height
  );
  const rightUnderEye = samplePatchStats(
    ctx,
    pt(347).x * width,
    pt(347).y * height,
    patchRadius * 0.7,
    width,
    height
  );
  const cheekBaseLum = (leftCheekStats.meanLum + rightCheekStats.meanLum) / 2;
  const underEyeLum = (leftUnderEye.meanLum + rightUnderEye.meanLum) / 2;
  const darkCircleDrop = Math.max(0, cheekBaseLum - underEyeLum);
  const underEyeContrast = round2(clamp(96 - darkCircleDrop * 1.8, 35, 97));

  const jawContourIndices = [172, 136, 150, 149, 176, 152, 377, 400, 378, 365, 397];
  const jawContourPts = jawContourIndices.map((idx) => ({
    x: pt(idx).x * width,
    y: pt(idx).y * height,
  }));
  const jawGrad = sampleEdgeStrength(
    ctx,
    jawContourPts,
    width,
    height,
    clamp(bizyWidth * 0.025, 2, 8)
  );
  const jawlineShadowDef = round2(clamp(32 + jawGrad * 1.9, 32, 97));

  return {
    facialWidthToHeightRatio,
    canthalTiltDeg,
    midfaceRatio,
    jawToCheekboneRatio,
    gonialAngleDeg,
    chinToPhiltrumRatio,
    symmetryIndex,
    thirdsBalance,
    skinEvenness,
    underEyeContrast,
    jawlineShadowDef,
    yawDeg: round2(yawDeg),
    pitchDeg: round2(pitchDeg),
    rollDeg: round2(rollDeg),
    poseWarning,
    isAngledPose,
  };
}

export function calibratePslScores(
  metrics: FacialMetrics,
  scaleMode: ScaleMode,
  locale: string,
  photoDataUrl?: string
): PslScanResult {
  // Calibrated targets per scale mode (honest bell-curve centered around ~4.45 MTN)
  const idealFwhr = scaleMode === "masculine" ? 1.92 : 1.78;
  const idealJawCheek = scaleMode === "masculine" ? 0.84 : 0.75;
  const idealCanthal = scaleMode === "masculine" ? 4.5 : 6.0;
  const idealChinPhiltrum = scaleMode === "masculine" ? 2.15 : 1.9;
  const idealGonial = scaleMode === "masculine" ? 124 : 128;

  // Pose-aware gating: when head is tilted or 3/4 angled, do not let 2D perspective
  // symmetry or foreshortened fWHR/jaw drops artificially penalize the fallback score.
  const angled = metrics.isAngledPose || metrics.poseWarning;

  const rawSymNorm = clamp((metrics.symmetryIndex - 56) / 42, 0, 1);
  const symNorm = angled ? Math.max(rawSymNorm, 0.58) : rawSymNorm;
  const thirdsNorm = clamp((metrics.thirdsBalance - 54) / 43, 0, 1);
  const midfaceNorm = gaussianScore(metrics.midfaceRatio, 1.0, angled ? 0.16 : 0.11);
  const harmonyRaw = 0.42 * symNorm + 0.30 * thirdsNorm + 0.28 * midfaceNorm;

  const fwhrNorm = gaussianScore(
    metrics.facialWidthToHeightRatio,
    idealFwhr,
    angled ? 0.34 : 0.18
  );
  const canthalNorm = gaussianScore(metrics.canthalTiltDeg, idealCanthal, 3.6);
  const chinPhiltrumNorm = gaussianScore(metrics.chinToPhiltrumRatio, idealChinPhiltrum, 0.38);
  const dimorphismRaw = 0.36 * fwhrNorm + 0.38 * canthalNorm + 0.26 * chinPhiltrumNorm;

  const jawCheekNorm = gaussianScore(
    metrics.jawToCheekboneRatio,
    idealJawCheek,
    angled ? 0.18 : 0.09
  );
  const gonialNorm = gaussianScore(metrics.gonialAngleDeg, idealGonial, angled ? 14 : 9);
  const jawDefNorm = clamp((metrics.jawlineShadowDef - 42) / 54, 0, 1);
  const angularityRaw = 0.36 * jawCheekNorm + 0.28 * gonialNorm + 0.36 * jawDefNorm;

  const skinNorm = clamp((metrics.skinEvenness - 42) / 54, 0, 1);
  const underEyeNorm = clamp((metrics.underEyeContrast - 42) / 54, 0, 1);
  const miscRaw = 0.56 * skinNorm + 0.44 * underEyeNorm;

  // Map [0..1] to honest bell-curve 1.00 - 8.00 PSL (no pose penalty)
  const toPsl = (norm: number): number => {
    const curved = Math.pow(clamp(norm, 0, 1), 1.32);
    return round2(clamp(1.0 + curved * 5.6, 1.0, 8.0));
  };

  const categories: PslCategoryScores = {
    harmony: toPsl(harmonyRaw),
    dimorphism: toPsl(dimorphismRaw),
    angularity: toPsl(angularityRaw),
    miscellaneous: toPsl(miscRaw),
  };

  const weightedNorm =
    0.34 * harmonyRaw +
    0.26 * dimorphismRaw +
    0.24 * angularityRaw +
    0.16 * miscRaw;

  const pslScore = round2(
    clamp(1.0 + Math.pow(weightedNorm, 1.45) * 5.6, 1.0, 8.0)
  );

  const tierKey = classifyTier(pslScore);
  // Bell-curve percentile centered at MTN midpoint 4.00 PSL, SD 1.00
  const percentile = round2(
    clamp(normalCdf((pslScore - 4.0) / 1.0) * 100, 1.0, 99.9)
  );

  return {
    id: crypto.randomUUID(),
    localId: crypto.randomUUID(),
    scaleMode,
    pslScore,
    tierKey,
    percentile,
    categories,
    metrics,
    isUnlocked: false,
    createdAt: new Date().toISOString(),
    locale,
    photoDataUrl,
  };
}
