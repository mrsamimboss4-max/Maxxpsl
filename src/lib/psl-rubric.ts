import type { FacialMetrics, ScaleMode } from "@/types/psl";

/**
 * Formats optional MediaPipe 478-landmark geometry safely for Vision AI context.
 * When `isAngledPose` is true, omits 2D perspective-distorted symmetry/fWHR values.
 */
export function formatPslMetricsContext(
  metrics: FacialMetrics | undefined,
  mode: ScaleMode,
  subjectLabel?: string
): string {
  const prefix = subjectLabel ? `${subjectLabel}\n` : "";
  if (!metrics) {
    return `${prefix}Calibration mode: ${mode}\nNo geometric telemetry attached; judge purely from visual human aesthetics.`;
  }

  const angled = metrics.isAngledPose || metrics.poseWarning;
  if (angled) {
    return [
      `${prefix}Calibration mode: ${mode}`,
      `Pose estimate: yaw ${metrics.yawDeg}°, pitch ${metrics.pitchDeg}°, roll ${metrics.rollDeg}°`,
      "POSE NOTE: Head is tilted or 3/4 angled. Judge purely from visual 3D human aesthetics—disregard 2D symmetry/fWHR projection drops and do NOT penalize cool poses, tilts, slight haze, film grain, or artistic filters.",
    ].join("\n");
  }

  return [
    `${prefix}Calibration mode: ${mode}`,
    "Optional geometric context (straight-on pose; use only as light reference—never blend raw sensor scores into your visual human rating):",
    `fWHR: ${metrics.facialWidthToHeightRatio}`,
    `Canthal tilt: ${metrics.canthalTiltDeg}°`,
    `Midface ratio: ${metrics.midfaceRatio}`,
    `Jaw-to-cheekbone ratio: ${metrics.jawToCheekboneRatio}`,
    `Jaw taper/gonial proxy angle: ${metrics.gonialAngleDeg}°`,
    `Chin-to-philtrum ratio: ${metrics.chinToPhiltrumRatio}`,
    `Bilateral symmetry index: ${metrics.symmetryIndex}/100`,
    `Facial thirds balance: ${metrics.thirdsBalance}/100`,
  ].join("\n");
}

/**
 * Exact shared PSL calibration rubric, Failo/Prettyboy gates, 4-pillar checklist,
 * and unified 0.0–10.0 tier boundaries shared identically between `/api/analyze-face`
 * (Basic Scan) and `/api/coaching` (Compare Your Past).
 */
export function buildSharedPslRubricPrompt(mode: ScaleMode): string {
  const dimorphismDirective =
    mode === "masculine"
      ? "Evaluate TRUE masculine craniofacial dimorphism rigorously: bigonial jaw width relative to cheekbones, vertical ramus length, square/broad chin projection (NOT narrow, tapered, or V-shaped), heavy/low-set supraorbital brow ridge, and deep-set orbital support. Distinguish Prettyboy / Youthful Appeal from true masculine bone mass: elite eyes, coloring, or symmetry with a narrow/tapered jaw, softer chin width, or light brow ridge should be graded proportionally lower in Dimorphism (typically 6.2–7.6 / 10) so the weighted total naturally sits in Chadlite (6.9–8.4 / 10) rather than Chad."
      : "Feminine neoteny, soft-bone harmony, graceful orbital framing, zygomatic balance, and refined lower-third proportions.";

  const prettyboyGateRule =
    mode === "masculine"
      ? "\n- PROPORTIONAL PRETTYBOY CALIBRATION: High-appeal prettyboy faces (elite eyes, coloring, and harmony, but narrow/tapered/V-shaped jaw, softer chin width, short ramus, or light brow ridge) naturally belong in Chadlite (6.9–8.4 / 10) due to lower masculine bone-mass Dimorphism—reserve Chad (8.5–9.5 / 10) strictly for men combining elite harmony/eye area WITH unmistakable high-masculinity bone mass (wide square jaw, strong ramus, prominent low-set brow ridge)."
      : "";

  return `SCORING RULES (Smart Human Eye & Core Attractiveness):
- Output each of the 4 category scores ("harmony", "dimorphism", "angularity", and "miscellaneous") DIRECTLY on the 0.0–10.0 scale (1 decimal place, e.g., 5.2, 6.4, 7.8). Do NOT score out of 8.
- The server computes the overall hero 0–10 score directly via: 0.35*harmony + 0.25*dimorphism + 0.25*angularity + 0.15*miscellaneous. Grade each pillar independently on its anatomical merit so this weighted average matches your exact PSL tier assessment.
- Evaluate the actual portrait directly. Do NOT penalize cool poses, 3/4 angles, head tilts, slight haze, film grain, or artistic filters.
- 90–95% of the score MUST reflect pure facial beauty, handsomeness, natural appeal/neoteny where genuinely attractive, and skeletal/feature aesthetics—never drag down a genuinely handsome/majestic face for a plain background or casual lighting.
- Side factors (lighting, camera sharpness, grooming/hair styling) may adjust only ±0.1–0.3 points.
- ZERO INFLATION / ZERO POSITIVITY BIAS: Keep true average everyday faces strictly centered in MTN (~4.4–5.5 / 10, 5.0 = 50th percentile) and genuinely below-average faces honestly in LTN (3.1–4.3 / 10) or Very Low (<3.1 / 10). Never round a below-average face up out of politeness.

4-PILLAR ANATOMICAL CHECKLIST (0.0–10.0 native scale for ${mode} calibration):
- Harmony (35% weight — "harmony"): Equal facial thirds, compact-to-balanced midface ratio, ES ratio, horizontal fifths, left/right cohesion.
- ${mode === "masculine" ? "Masculinity / Dimorphism" : "Femininity / Dimorphism"} (25% weight — "dimorphism"): ${dimorphismDirective}
- Angularity (25% weight — "angularity"): True skeletal sharpness—hollow cheeks, defined gonial angle, strong ramus, clean mandibular border (NEVER fooled by harsh shadows on soft/bloated cheeks).
- Miscellaneous / Individual Features (15% weight — "miscellaneous"): Eye area (canthal tilt, hooding/upper eyelid support, zero scleral show), eyebrow thickness & low-set position, nasolabial folds, coloring & facial contrast, nose bridge/tip shape, philtrum-to-lip ratio, skin clarity, and hair framing.

SMOOTH PROPORTIONAL DEDUCTIONS & BELL-CURVE ANCHORS (NO CLIFF-EDGE JUMPS):
- Deduct proportionally inside the specific affected pillar(s) based on true anatomical severity rather than applying sudden binary score cliffs:
  - Minor/borderline flaw (e.g., slight facial asymmetry, mild buccal softness, slight upper-eyelid show): ~0.2–0.4 deduction inside the affected pillar (~0.05–0.15 overall effect).
  - Moderate flaw (e.g., noticeable thirds imbalance, soft undefined jawline, mild chin recession, neutral-negative tilt): ~0.5–0.9 deduction inside the affected pillar.
  - Severe structural flaw (e.g., marked retrognathia/recessed mandible, heavy facial bloat obscuring bone, severe scleral show, pronounced disharmony): ~1.0–1.8 deduction inside the affected pillar.
- Multiple flaws accumulate smoothly through their individual pillar deductions—NEVER trigger an abrupt 1.0-point step-drop from crossing an arbitrary flaw count threshold.${prettyboyGateRule}
- < 3.1 / 10 (< 31%) — Very Low Range: Major structural recession, severe asymmetry, or extreme facial bloat across pillars.
- 3.1 – 4.3 / 10 (31%–43%) — LTN (Low Tier Normie): Below-average bone structure, soft jaw, or compounding structural flaws (a true ~4.0 normie lands honestly in 3.8–4.3 / 10 LTN, never inflated to MTN).
- 4.4 – 5.5 / 10 (44%–55%) — MTN (Mid Tier Normie): Everyday average baseline (5.0 / 10 = 50th percentile).
- 5.6 – 6.8 / 10 (56%–68%) — HTN (High Tier Normie): Clearly above average handsomeness, bone structure, and eye area.
- 6.9 – 8.4 / 10 (69%–84%) — Chadlite: Standout top ~6–7%; strong Halos and crisp skeletal projection, including high-appeal prettyboy faces and standout faces with a minor lower-third, brow-ridge, or harmony limitation.
- 8.5 – 9.5 / 10 (85%–95%) — Chad: Rare elite (~Top 0.5%); reserved strictly for near-flawless skeletal projection across EVERY pillar—unmistakable wide square jaw, strong vertical ramus, prominent low-set brow ridge, elite eye area, and virtually no structural flaws.
- 9.6 – 10.0 / 10 (96%–100%) — True Adam (Theoretical Ceiling): Ultra-dense theoretical ceiling, essentially non-existent in everyday uploads and reserved strictly for prime-era supermodel/archetype perfection (zero significant flaws, stacked Halos).`;
}
