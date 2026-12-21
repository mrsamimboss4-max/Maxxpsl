import {
  getScoreBarGradient,
  getTierLabel,
  getTierMeta,
  pslToTenScale,
  tenScaleToPercentIndex,
} from "@/lib/psl-engine";
import type { PslScanResult } from "@/types/psl";

export interface ScorecardAccount {
  displayName: string;
  avatarUrl?: string | null;
}

export interface ScorecardLabels {
  brandTitle: string;
  verifiedSeal: string;
  verifiedProSeal: string;
  scoreSubtitle: string;
  indexLabel: string;
  pslEquivalentPrefix: string;
  topPercentPrefix: string;
  harmony: string;
  dimorphism: string;
  angularity: string;
  miscellaneous: string;
  challengePrompt: string;
  photoHidden: string;
  watermark: string;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawMiniCrown(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string
) {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x, y + h);
  ctx.lineTo(x + w, y + h);
  ctx.lineTo(x + w, y + h * 0.28);
  ctx.lineTo(x + w * 0.72, y + h * 0.56);
  ctx.lineTo(x + w * 0.5, y);
  ctx.lineTo(x + w * 0.28, y + h * 0.56);
  ctx.lineTo(x, y + h * 0.28);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

function loadLocalOrDataImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (!src.startsWith("data:") && !src.startsWith("/")) {
      img.crossOrigin = "anonymous";
    }
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

async function loadCorsSafeAvatar(
  url: string
): Promise<{ img: HTMLImageElement; cleanup?: () => void } | null> {
  if (!url) return null;

  if (!url.startsWith("data:")) {
    try {
      const res = await fetch(url, { mode: "cors", credentials: "omit" });
      if (res.ok) {
        const blob = await res.blob();
        const objectUrl = URL.createObjectURL(blob);
        try {
          const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const el = new Image();
            el.onload = () => resolve(el);
            el.onerror = reject;
            el.src = objectUrl;
          });
          return { img, cleanup: () => URL.revokeObjectURL(objectUrl) };
        } catch {
          URL.revokeObjectURL(objectUrl);
        }
      }
    } catch {
      // Fallback below
    }
  }

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      if (!url.startsWith("data:") && !url.startsWith("/")) {
        el.crossOrigin = "anonymous";
      }
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = url;
    });
    return { img };
  } catch {
    return null;
  }
}

function truncateTextWithEllipsis(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let truncated = text;
  while (truncated.length > 1 && ctx.measureText(`${truncated}…`).width > maxWidth) {
    truncated = truncated.slice(0, -1);
  }
  return `${truncated}…`;
}

function drawSparkleAccent(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  color: string,
  alpha: number
) {
  const innerR = outerR * 0.24;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const angle = (i * Math.PI) / 4;
    const r = i % 2 === 0 ? outerR : innerR;
    const px = cx + Math.cos(angle) * r;
    const py = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export async function renderScorecardPng({
  scan,
  showPhoto,
  isPro,
  account,
  labels,
}: {
  scan: PslScanResult;
  showPhoto: boolean;
  isPro: boolean;
  account?: ScorecardAccount;
  labels: ScorecardLabels;
}): Promise<string> {
  const width = 1080;
  const height = 1350;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas context unavailable");

  const tenScore = scan.tenScore ?? pslToTenScale(scan.pslScore);
  const stdTier: "low" | "mid" | "high" =
    tenScore < 5.0 ? "low" : tenScore < 7.0 ? "mid" : "high";
  const isStdLow = !isPro && stdTier === "low";
  const isStdMid = !isPro && stdTier === "mid";
  const isStdHigh = !isPro && stdTier === "high";

  // 1. Deep obsidian ambient background (scales smoothly by prestige tier)
  ctx.fillStyle = "#060709";
  ctx.fillRect(0, 0, width, height);

  if (!isStdLow) {
    const outerGlow = ctx.createRadialGradient(540, 180, 30, 540, 260, 780);
    if (isPro) {
      outerGlow.addColorStop(0, "rgba(246, 211, 101, 0.24)");
      outerGlow.addColorStop(0.45, "rgba(212, 175, 55, 0.08)");
      outerGlow.addColorStop(1, "rgba(6, 7, 9, 0)");
    } else if (isStdHigh) {
      outerGlow.addColorStop(0, "rgba(186, 230, 253, 0.18)");
      outerGlow.addColorStop(0.45, "rgba(148, 163, 184, 0.07)");
      outerGlow.addColorStop(1, "rgba(6, 7, 9, 0)");
    } else {
      outerGlow.addColorStop(0, "rgba(52, 211, 153, 0.11)");
      outerGlow.addColorStop(0.55, "rgba(255, 255, 255, 0.02)");
      outerGlow.addColorStop(1, "rgba(6, 7, 9, 0)");
    }
    ctx.fillStyle = outerGlow;
    ctx.fillRect(0, 0, width, height);
  }

  // 2. Collector Card Base (#0B0C10) + Tier-Scaled Sheen & Spotlight
  const cardX = 42;
  const cardY = 42;
  const cardW = width - 84;
  const cardH = height - 84;

  if (isPro || isStdHigh) {
    ctx.save();
    ctx.shadowColor = isPro
      ? "rgba(212, 175, 55, 0.34)"
      : "rgba(148, 163, 184, 0.24)";
    ctx.shadowBlur = isPro ? 32 : 24;
    drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 32);
    ctx.fillStyle = "#0B0C10";
    ctx.fill();
    ctx.restore();
  } else {
    drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 32);
    ctx.fillStyle = isStdLow ? "#090A0D" : "#0B0C10";
    ctx.fill();
  }

  ctx.save();
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 32);
  ctx.clip();

  if (!isStdLow) {
    // Diagonal/top metallic card sheen
    const sheen = ctx.createLinearGradient(cardX, cardY, cardX + cardW, cardY + cardH);
    if (isPro) {
      sheen.addColorStop(0, "rgba(246, 211, 101, 0.10)");
      sheen.addColorStop(0.24, "rgba(212, 175, 55, 0.07)");
      sheen.addColorStop(0.5, "rgba(255, 255, 255, 0.03)");
      sheen.addColorStop(0.76, "rgba(246, 211, 101, 0.07)");
      sheen.addColorStop(1, "rgba(170, 124, 17, 0.05)");
    } else if (isStdHigh) {
      sheen.addColorStop(0, "rgba(248, 250, 252, 0.09)");
      sheen.addColorStop(0.28, "rgba(186, 230, 253, 0.06)");
      sheen.addColorStop(0.52, "rgba(255, 255, 255, 0.02)");
      sheen.addColorStop(0.78, "rgba(226, 232, 240, 0.06)");
      sheen.addColorStop(1, "rgba(100, 116, 139, 0.04)");
    } else {
      sheen.addColorStop(0, "rgba(52, 211, 153, 0.05)");
      sheen.addColorStop(0.35, "rgba(255, 255, 255, 0.02)");
      sheen.addColorStop(1, "rgba(11, 12, 16, 0)");
    }
    ctx.fillStyle = sheen;
    ctx.fillRect(cardX, cardY, cardW, cardH);

    // Subtle diagonal metallic gloss/shine streaks (Pro & High 7.0+ only)
    const drawGlossBand = (
      offsetX: number,
      bandW: number,
      accentRgb: string,
      alphaAccent: number,
      alphaWhite: number
    ) => {
      const bandGrad = ctx.createLinearGradient(offsetX, cardY, offsetX + bandW, cardY + 280);
      bandGrad.addColorStop(0, "rgba(255,255,255,0)");
      bandGrad.addColorStop(0.45, `rgba(${accentRgb}, ${alphaAccent})`);
      bandGrad.addColorStop(0.55, `rgba(255, 255, 255, ${alphaWhite})`);
      bandGrad.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = bandGrad;
      ctx.beginPath();
      ctx.moveTo(cardX + offsetX, cardY);
      ctx.lineTo(cardX + offsetX + bandW, cardY);
      ctx.lineTo(cardX + offsetX + bandW - 420, cardY + cardH);
      ctx.lineTo(cardX + offsetX - 420, cardY + cardH);
      ctx.closePath();
      ctx.fill();
    };

    if (isPro) {
      drawGlossBand(240, 210, "246, 211, 101", 0.055, 0.045);
      drawGlossBand(660, 140, "246, 211, 101", 0.045, 0.035);
    } else if (isStdHigh) {
      drawGlossBand(250, 200, "186, 230, 253", 0.045, 0.04);
      drawGlossBand(670, 130, "226, 232, 240", 0.035, 0.03);
    }

    // Radial spotlight behind the hero score
    const scoreSpot = ctx.createRadialGradient(
      730,
      320,
      20,
      730,
      320,
      isPro ? 390 : isStdHigh ? 360 : 300
    );
    if (isPro) {
      scoreSpot.addColorStop(0, "rgba(246, 211, 101, 0.34)");
      scoreSpot.addColorStop(0.42, "rgba(212, 175, 55, 0.14)");
      scoreSpot.addColorStop(1, "rgba(11, 12, 16, 0)");
    } else if (isStdHigh) {
      scoreSpot.addColorStop(0, "rgba(226, 232, 240, 0.24)");
      scoreSpot.addColorStop(0.42, "rgba(56, 189, 248, 0.10)");
      scoreSpot.addColorStop(1, "rgba(11, 12, 16, 0)");
    } else {
      scoreSpot.addColorStop(0, "rgba(52, 211, 153, 0.14)");
      scoreSpot.addColorStop(0.5, "rgba(52, 211, 153, 0.03)");
      scoreSpot.addColorStop(1, "rgba(11, 12, 16, 0)");
    }
    ctx.fillStyle = scoreSpot;
    ctx.fillRect(420, 100, 620, 500);
  }

  // Subtle corner light streaks & sparkle accents for High (7.0+) & Golden Pro
  if (isPro || isStdHigh) {
    const streakColor = isPro ? "#F6D365" : "#E2E8F0";
    const cornerGlow = ctx.createRadialGradient(
      cardX + cardW - 40,
      cardY + 40,
      4,
      cardX + cardW - 40,
      cardY + 40,
      190
    );
    cornerGlow.addColorStop(
      0,
      isPro ? "rgba(246, 211, 101, 0.22)" : "rgba(226, 232, 240, 0.18)"
    );
    cornerGlow.addColorStop(1, "rgba(11, 12, 16, 0)");
    ctx.fillStyle = cornerGlow;
    ctx.fillRect(cardX + cardW - 230, cardY, 230, 230);

    drawSparkleAccent(ctx, cardX + cardW - 64, cardY + 58, 13, streakColor, 0.72);
    drawSparkleAccent(ctx, cardX + cardW - 92, cardY + 42, 7, "#ffffff", 0.55);
    drawSparkleAccent(ctx, cardX + 64, cardY + cardH - 58, 11, streakColor, 0.55);
  }

  ctx.restore();

  // Outer Card Border (matte dark -> soft emerald/silver mid -> platinum sheen high -> 24k gold Pro)
  const outerBorder = ctx.createLinearGradient(
    cardX,
    cardY,
    cardX + cardW,
    cardY + cardH
  );
  if (isPro) {
    outerBorder.addColorStop(0, "#F6D365");
    outerBorder.addColorStop(0.35, "#D4AF37");
    outerBorder.addColorStop(0.65, "#F6D365");
    outerBorder.addColorStop(1, "#AA7C11");
  } else if (isStdHigh) {
    outerBorder.addColorStop(0, "#F8FAFC");
    outerBorder.addColorStop(0.35, "#BAE6FD");
    outerBorder.addColorStop(0.7, "#E2E8F0");
    outerBorder.addColorStop(1, "#64748B");
  } else if (isStdMid) {
    outerBorder.addColorStop(0, "rgba(110, 231, 183, 0.5)");
    outerBorder.addColorStop(0.5, "rgba(161, 161, 170, 0.28)");
    outerBorder.addColorStop(1, "rgba(52, 211, 153, 0.35)");
  } else {
    outerBorder.addColorStop(0, "rgba(255, 255, 255, 0.14)");
    outerBorder.addColorStop(1, "rgba(255, 255, 255, 0.08)");
  }
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 32);
  ctx.lineWidth = isPro ? 3.5 : isStdHigh ? 2.5 : isStdMid ? 1.8 : 1.25;
  ctx.strokeStyle = outerBorder;
  ctx.stroke();

  if (!isStdLow) {
    drawRoundedRect(ctx, cardX + 12, cardY + 12, cardW - 24, cardH - 24, 24);
    ctx.lineWidth = 1;
    ctx.strokeStyle = isPro
      ? "rgba(246, 211, 101, 0.24)"
      : isStdHigh
        ? "rgba(226, 232, 240, 0.20)"
        : "rgba(110, 231, 183, 0.14)";
    ctx.stroke();
  }

  // Load official FPR logo once for header + hidden-photo medallion
  let logoImg: HTMLImageElement | null = null;
  try {
    logoImg = await loadLocalOrDataImage("/logo.png");
  } catch {
    logoImg = null;
  }

  // 3. Top Header: Official FPR emblem + Brand Name + (FPR+ Crown Badge if Pro) + Seal + Tier Pill
  const emblemX = 88;
  const emblemY = 82;
  const emblemSize = 56;
  drawRoundedRect(ctx, emblemX, emblemY, emblemSize, emblemSize, 14);
  ctx.fillStyle = "#050608";
  ctx.fill();
  ctx.lineWidth = isPro ? 2 : 1.5;
  ctx.strokeStyle = isPro ? "#D4AF37" : "rgba(255, 255, 255, 0.22)";
  ctx.stroke();

  if (logoImg) {
    ctx.save();
    drawRoundedRect(ctx, emblemX + 3, emblemY + 3, emblemSize - 6, emblemSize - 6, 11);
    ctx.clip();
    ctx.drawImage(
      logoImg,
      emblemX + 3,
      emblemY + 3,
      emblemSize - 6,
      emblemSize - 6
    );
    ctx.restore();
  } else {
    ctx.fillStyle = "#fafafa";
    ctx.font = "700 20px ui-monospace, SFMono-Regular, monospace";
    ctx.fillText("FPR", emblemX + 10, emblemY + 36);
  }

  const brandX = emblemX + emblemSize + 16;
  ctx.fillStyle = "#fafafa";
  ctx.font = "600 27px system-ui, -apple-system, sans-serif";
  ctx.fillText(labels.brandTitle, brandX, 119);
  const brandTextW = ctx.measureText(labels.brandTitle).width;

  if (isPro) {
    const badgeX = brandX + brandTextW + 12;
    const badgeY = 93;
    const badgeW = 92;
    const badgeH = 34;

    const foilGrad = ctx.createLinearGradient(badgeX, badgeY, badgeX + badgeW, badgeY + badgeH);
    foilGrad.addColorStop(0, "#F6D365");
    foilGrad.addColorStop(0.55, "#D4AF37");
    foilGrad.addColorStop(1, "#AA7C11");

    ctx.save();
    ctx.shadowColor = "rgba(246, 211, 101, 0.45)";
    ctx.shadowBlur = 14;
    drawRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, 17);
    ctx.fillStyle = foilGrad;
    ctx.fill();
    ctx.restore();

    drawMiniCrown(ctx, badgeX + 12, badgeY + 10, 15, 13, "#0A0B0E");
    ctx.fillStyle = "#0A0B0E";
    ctx.font = "800 16px ui-monospace, SFMono-Regular, monospace";
    ctx.fillText("FPR+", badgeX + 32, badgeY + 23);
  }

  const tierMeta = getTierMeta(scan.tierKey);
  const tierLabel = getTierLabel(scan.tierKey, scan.scaleMode);
  const rightEdge = width - 88;

  ctx.font = "700 20px ui-monospace, SFMono-Regular, monospace";
  const tierText = tierLabel.toUpperCase();
  const tierPillW = ctx.measureText(tierText).width + 36;
  const tierPillX = rightEdge - tierPillW;

  drawRoundedRect(ctx, tierPillX, 88, tierPillW, 44, 22);
  ctx.fillStyle = isPro
    ? "rgba(246, 211, 101, 0.16)"
    : isStdHigh
      ? "rgba(226, 232, 240, 0.14)"
      : isStdMid
        ? "rgba(52, 211, 153, 0.12)"
        : "rgba(255, 255, 255, 0.05)";
  ctx.fill();
  ctx.strokeStyle = isPro
    ? "#F6D365"
    : isStdHigh
      ? "#E2E8F0"
      : isStdMid
        ? tierMeta.accentHex
        : "rgba(255, 255, 255, 0.24)";
  ctx.lineWidth = isStdLow ? 1.2 : 1.5;
  ctx.stroke();
  ctx.fillStyle = isPro
    ? "#F6D365"
    : isStdHigh
      ? "#F8FAFC"
      : isStdMid
        ? tierMeta.accentHex
        : "#d4d4d8";
  ctx.fillText(tierText, tierPillX + 18, 117);

  // Top-right Seal Pill: Gold foil "VERIFIED · FPR+ PRO" when Pro, score-scaled standard seal otherwise
  ctx.font = "700 16px ui-monospace, SFMono-Regular, monospace";
  const verifiedText = (isPro ? labels.verifiedProSeal : labels.verifiedSeal).toUpperCase();
  const verifiedTextW = ctx.measureText(verifiedText).width;
  const verifiedPillW = verifiedTextW + 50;
  const verifiedPillX = tierPillX - verifiedPillW - 12;

  if (isPro) {
    const proSealGrad = ctx.createLinearGradient(
      verifiedPillX,
      88,
      verifiedPillX + verifiedPillW,
      132
    );
    proSealGrad.addColorStop(0, "#F6D365");
    proSealGrad.addColorStop(0.5, "#D4AF37");
    proSealGrad.addColorStop(1, "#AA7C11");

    ctx.save();
    ctx.shadowColor = "rgba(246, 211, 101, 0.45)";
    ctx.shadowBlur = 18;
    drawRoundedRect(ctx, verifiedPillX, 88, verifiedPillW, 44, 22);
    ctx.fillStyle = proSealGrad;
    ctx.fill();
    ctx.restore();

    const sealCx = verifiedPillX + 20;
    const sealCy = 110;
    ctx.beginPath();
    ctx.arc(sealCx, sealCy, 9, 0, Math.PI * 2);
    ctx.fillStyle = "#0A0B0E";
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(sealCx - 4.2, sealCy + 0.3);
    ctx.lineTo(sealCx - 1.2, sealCy + 3.4);
    ctx.lineTo(sealCx + 4.5, sealCy - 3.0);
    ctx.strokeStyle = "#F6D365";
    ctx.lineWidth = 2.2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.stroke();

    ctx.fillStyle = "#0A0B0E";
    ctx.fillText(verifiedText, verifiedPillX + 35, 116);
  } else {
    if (isStdHigh) {
      ctx.save();
      ctx.shadowColor = "rgba(186, 230, 253, 0.38)";
      ctx.shadowBlur = 16;
      drawRoundedRect(ctx, verifiedPillX, 88, verifiedPillW, 44, 22);
      ctx.fillStyle = "rgba(226, 232, 240, 0.14)";
      ctx.fill();
      ctx.restore();
    } else {
      drawRoundedRect(ctx, verifiedPillX, 88, verifiedPillW, 44, 22);
      ctx.fillStyle = isStdMid
        ? "rgba(16, 185, 129, 0.12)"
        : "rgba(255, 255, 255, 0.04)";
      ctx.fill();
    }

    drawRoundedRect(ctx, verifiedPillX, 88, verifiedPillW, 44, 22);
    ctx.strokeStyle = isStdHigh
      ? "rgba(226, 232, 240, 0.58)"
      : isStdMid
        ? "rgba(52, 211, 153, 0.50)"
        : "rgba(255, 255, 255, 0.18)";
    ctx.lineWidth = isStdLow ? 1.2 : 1.5;
    ctx.stroke();

    const sealCx = verifiedPillX + 20;
    const sealCy = 110;
    ctx.beginPath();
    ctx.arc(sealCx, sealCy, 9, 0, Math.PI * 2);
    ctx.fillStyle = isStdHigh ? "#e2e8f0" : isStdMid ? "#10b981" : "#71717a";
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(sealCx - 4.2, sealCy + 0.3);
    ctx.lineTo(sealCx - 1.2, sealCy + 3.4);
    ctx.lineTo(sealCx + 4.5, sealCy - 3.0);
    ctx.strokeStyle = "#060709";
    ctx.lineWidth = 2.2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.stroke();

    ctx.fillStyle = isStdHigh ? "#f8fafc" : isStdMid ? "#d1fae5" : "#d4d4d8";
    ctx.fillText(verifiedText, verifiedPillX + 35, 116);
  }

  // 4. Left Photo Frame OR Sleek FPR Verified Emblem Placeholder when Hidden
  const photoBoxX = 88;
  const photoBoxY = 178;
  const photoBoxW = 380;
  const photoBoxH = 446;
  drawRoundedRect(ctx, photoBoxX, photoBoxY, photoBoxW, photoBoxH, 22);
  ctx.save();
  ctx.clip();
  ctx.fillStyle = "#07080B";
  ctx.fillRect(photoBoxX, photoBoxY, photoBoxW, photoBoxH);

  let drewUserPhoto = false;
  if (showPhoto && scan.photoDataUrl) {
    try {
      const img = await loadLocalOrDataImage(scan.photoDataUrl);
      const scale = Math.max(photoBoxW / img.width, photoBoxH / img.height);
      const drawW = img.width * scale;
      const drawH = img.height * scale;
      const dx = photoBoxX + (photoBoxW - drawW) / 2;
      const dy = photoBoxY + (photoBoxH - drawH) / 2;
      ctx.drawImage(img, dx, dy, drawW, drawH);
      drewUserPhoto = true;
    } catch {
      drewUserPhoto = false;
    }
  }

  if (!drewUserPhoto) {
    const centerX = photoBoxX + photoBoxW / 2;
    const centerY = photoBoxY + photoBoxH / 2 - 22;

    const spot = ctx.createRadialGradient(centerX, centerY, 16, centerX, centerY, 180);
    spot.addColorStop(0, isPro ? "rgba(246, 211, 101, 0.24)" : "rgba(212, 175, 55, 0.16)");
    spot.addColorStop(0.65, "rgba(212, 175, 55, 0.04)");
    spot.addColorStop(1, "rgba(7, 8, 11, 0)");
    ctx.fillStyle = spot;
    ctx.fillRect(photoBoxX, photoBoxY, photoBoxW, photoBoxH);

    ctx.strokeStyle = isPro ? "rgba(246, 211, 101, 0.28)" : "rgba(212, 175, 55, 0.18)";
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.arc(centerX, centerY, 120, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
    ctx.beginPath();
    ctx.arc(centerX, centerY, 94, 0, Math.PI * 2);
    ctx.stroke();

    const medSize = 132;
    drawRoundedRect(
      ctx,
      centerX - medSize / 2,
      centerY - medSize / 2,
      medSize,
      medSize,
      26
    );
    ctx.fillStyle = "#050608";
    ctx.fill();
    ctx.lineWidth = isPro ? 2.2 : 1.75;
    ctx.strokeStyle = isPro ? "#F6D365" : "rgba(212, 175, 55, 0.48)";
    ctx.stroke();

    if (logoImg) {
      ctx.save();
      drawRoundedRect(
        ctx,
        centerX - medSize / 2 + 8,
        centerY - medSize / 2 + 8,
        medSize - 16,
        medSize - 16,
        20
      );
      ctx.clip();
      ctx.drawImage(
        logoImg,
        centerX - medSize / 2 + 8,
        centerY - medSize / 2 + 8,
        medSize - 16,
        medSize - 16
      );
      ctx.restore();
    } else {
      ctx.fillStyle = "#fafafa";
      ctx.font = "700 40px ui-monospace, SFMono-Regular, monospace";
      ctx.textAlign = "center";
      ctx.fillText("FPR", centerX, centerY + 14);
      ctx.textAlign = "left";
    }

    ctx.fillStyle = "#F6D365";
    ctx.font = "700 17px ui-monospace, SFMono-Regular, monospace";
    ctx.textAlign = "center";
    ctx.fillText(isPro ? "FPR+ PRO VERIFIED" : "FPR VERIFIED", centerX, centerY + 114);

    ctx.fillStyle = "#a1a1aa";
    ctx.font = "500 19px system-ui, -apple-system, sans-serif";
    ctx.fillText(labels.photoHidden, centerX, centerY + 148);
    ctx.textAlign = "left";
  }
  ctx.restore();

  drawRoundedRect(ctx, photoBoxX, photoBoxY, photoBoxW, photoBoxH, 22);
  ctx.strokeStyle = isPro
    ? "rgba(246, 211, 101, 0.5)"
    : isStdHigh
      ? "rgba(226, 232, 240, 0.45)"
      : isStdMid
        ? "rgba(52, 211, 153, 0.32)"
        : "rgba(255, 255, 255, 0.14)";
  ctx.lineWidth = isStdLow ? 1.25 : 2;
  ctx.stroke();

  // 5. Right Hero Telemetry: 0–10 Score, % Index, Pro "Top X%" badge, Single PSL Equivalent pill
  const pctIndex = tenScaleToPercentIndex(tenScore);
  const topPercent = Math.max(0.1, 100 - scan.percentile).toFixed(1);

  const rightX = 516;
  ctx.fillStyle = isPro ? "#D4AF37" : isStdHigh ? "#cbd5e1" : "#a1a1aa";
  ctx.font = "600 20px ui-monospace, SFMono-Regular, monospace";
  ctx.fillText(labels.scoreSubtitle.toUpperCase(), rightX, 222);

  const scoreTextGrad = ctx.createLinearGradient(rightX, 240, rightX, 360);
  if (isPro) {
    scoreTextGrad.addColorStop(0, "#FFF9E6");
    scoreTextGrad.addColorStop(0.55, "#F6D365");
    scoreTextGrad.addColorStop(1, "#D4AF37");
  } else if (isStdHigh) {
    scoreTextGrad.addColorStop(0, "#ffffff");
    scoreTextGrad.addColorStop(0.6, "#e2e8f0");
    scoreTextGrad.addColorStop(1, "#bae6fd");
  } else if (isStdMid) {
    scoreTextGrad.addColorStop(0, "#ffffff");
    scoreTextGrad.addColorStop(1, "#d4d4d8");
  } else {
    scoreTextGrad.addColorStop(0, "#e4e4e7");
    scoreTextGrad.addColorStop(1, "#a1a1aa");
  }
  ctx.fillStyle = scoreTextGrad;
  ctx.font = "700 128px system-ui, -apple-system, sans-serif";
  const heroScoreText = tenScore.toFixed(1);
  ctx.fillText(heroScoreText, rightX, 354);

  const heroScoreWidth = ctx.measureText(heroScoreText).width;
  ctx.fillStyle = isPro ? "#b89635" : isStdHigh ? "#94a3b8" : "#71717a";
  ctx.font = "500 38px system-ui, -apple-system, sans-serif";
  ctx.fillText("/ 10", rightX + heroScoreWidth + 14, 354);

  const indexText = `${pctIndex}% ${labels.indexLabel}`;
  ctx.font = "700 21px ui-monospace, SFMono-Regular, monospace";
  const indexPillW = ctx.measureText(indexText).width + 32;

  drawRoundedRect(ctx, rightX, 378, indexPillW, 44, 11);
  ctx.fillStyle = isPro
    ? "rgba(246, 211, 101, 0.20)"
    : isStdHigh
      ? "rgba(226, 232, 240, 0.14)"
      : isStdMid
        ? "rgba(52, 211, 153, 0.14)"
        : "rgba(255, 255, 255, 0.06)";
  ctx.fill();
  ctx.strokeStyle = isPro
    ? "#F6D365"
    : isStdHigh
      ? "rgba(226, 232, 240, 0.55)"
      : isStdMid
        ? "rgba(52, 211, 153, 0.45)"
        : "rgba(255, 255, 255, 0.18)";
  ctx.lineWidth = isStdLow ? 1.2 : 1.5;
  ctx.stroke();
  ctx.fillStyle = isPro
    ? "#F6D365"
    : isStdHigh
      ? "#f8fafc"
      : isStdMid
        ? "#6ee7b7"
        : "#e4e4e7";
  ctx.fillText(indexText, rightX + 16, 407);

  if (isPro) {
    const topText = `${labels.topPercentPrefix} ${topPercent}%`.toUpperCase();
    const topW = ctx.measureText(topText).width + 32;
    const topX = rightX + indexPillW + 12;

    const topFoil = ctx.createLinearGradient(topX, 378, topX + topW, 422);
    topFoil.addColorStop(0, "#F6D365");
    topFoil.addColorStop(0.55, "#D4AF37");
    topFoil.addColorStop(1, "#AA7C11");

    ctx.save();
    ctx.shadowColor = "rgba(246, 211, 101, 0.5)";
    ctx.shadowBlur = 18;
    drawRoundedRect(ctx, topX, 378, topW, 44, 11);
    ctx.fillStyle = topFoil;
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = "#060709";
    ctx.fillText(topText, topX + 16, 407);
  }

  ctx.font = "500 19px ui-monospace, SFMono-Regular, monospace";
  const equivText = `${labels.pslEquivalentPrefix}: ${tierLabel} (${scan.pslScore.toFixed(2)} / 8)`;
  const equivW = Math.min(width - 88 - rightX, ctx.measureText(equivText).width + 28);
  drawRoundedRect(ctx, rightX, 444, equivW, 40, 10);
  ctx.fillStyle = isPro ? "rgba(246, 211, 101, 0.08)" : "rgba(255, 255, 255, 0.04)";
  ctx.fill();
  ctx.strokeStyle = isPro ? "rgba(246, 211, 101, 0.3)" : "rgba(255, 255, 255, 0.12)";
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.fillStyle = isPro ? "#F6D365" : "#d4d4d8";
  ctx.fillText(equivText, rightX + 14, 470);

  const dividerGrad = ctx.createLinearGradient(88, 0, width - 88, 0);
  dividerGrad.addColorStop(0, "rgba(255, 255, 255, 0)");
  const divAccent = isPro
    ? "rgba(246, 211, 101, 0.6)"
    : isStdHigh
      ? "rgba(226, 232, 240, 0.45)"
      : isStdMid
        ? "rgba(52, 211, 153, 0.35)"
        : "rgba(255, 255, 255, 0.14)";
  dividerGrad.addColorStop(0.2, divAccent);
  dividerGrad.addColorStop(0.8, divAccent);
  dividerGrad.addColorStop(1, "rgba(255, 255, 255, 0)");
  ctx.strokeStyle = dividerGrad;
  ctx.lineWidth = isPro || isStdHigh ? 2 : 1.25;
  ctx.beginPath();
  ctx.moveTo(88, 654);
  ctx.lineTo(width - 88, 654);
  ctx.stroke();

  // 6. Crisp 4-Pillar Gradient Progress Bars
  const cats = [
    { label: labels.harmony, value: scan.categories.harmony },
    { label: labels.dimorphism, value: scan.categories.dimorphism },
    { label: labels.angularity, value: scan.categories.angularity },
    { label: labels.miscellaneous, value: scan.categories.miscellaneous },
  ];

  let barY = 706;
  for (const cat of cats) {
    const catTen = cat.value;
    const catPct = tenScaleToPercentIndex(catTen);

    ctx.fillStyle = "#f4f4f5";
    ctx.font = "500 26px system-ui, -apple-system, sans-serif";
    ctx.fillText(cat.label, 88, barY);

    ctx.fillStyle = isPro
      ? "#F6D365"
      : isStdHigh
        ? "#e2e8f0"
        : isStdMid
          ? "#a7f3d0"
          : "#d4d4d8";
    ctx.font = "600 25px ui-monospace, SFMono-Regular, monospace";
    const valStr = `${catTen.toFixed(1)} / 10 (${catPct}%)`;
    const valW = ctx.measureText(valStr).width;
    ctx.fillText(valStr, width - 88 - valW, barY);

    drawRoundedRect(ctx, 88, barY + 18, width - 176, 22, 11);
    ctx.fillStyle = "rgba(255, 255, 255, 0.09)";
    ctx.fill();

    const fillW = Math.max(22, (catTen / 10) * (width - 176));
    const [gradStart, gradEnd] = getScoreBarGradient(catTen);
    drawRoundedRect(ctx, 88, barY + 18, fillW, 22, 11);
    const barGrad = ctx.createLinearGradient(88, 0, 88 + fillW, 0);
    barGrad.addColorStop(0, gradStart);
    barGrad.addColorStop(1, gradEnd);
    ctx.fillStyle = barGrad;
    ctx.fill();

    barY += 106;
  }

  // 7. Luxury Footer Watermark Stamp (+ subtle signed-in Account Stamp)
  const footerX = 88;
  const footerY = 1142;
  const footerW = width - 176;
  const footerH = 116;

  drawRoundedRect(ctx, footerX, footerY, footerW, footerH, 22);
  ctx.fillStyle = isPro
    ? "rgba(246, 211, 101, 0.05)"
    : isStdHigh
      ? "rgba(226, 232, 240, 0.045)"
      : "rgba(255, 255, 255, 0.025)";
  ctx.fill();
  ctx.strokeStyle = isPro
    ? "rgba(246, 211, 101, 0.55)"
    : isStdHigh
      ? "rgba(226, 232, 240, 0.42)"
      : isStdMid
        ? "rgba(52, 211, 153, 0.28)"
        : "rgba(255, 255, 255, 0.14)";
  ctx.lineWidth = isStdLow ? 1.2 : 1.5;
  ctx.stroke();

  const maxLeftWidth = account?.displayName ? footerW - 310 : footerW - 72;

  ctx.fillStyle = isPro
    ? "#F6D365"
    : isStdHigh
      ? "#f8fafc"
      : isStdMid
        ? "#d1fae5"
        : "#e4e4e7";
  ctx.font = "700 26px system-ui, -apple-system, sans-serif";
  const footerHeadline = truncateTextWithEllipsis(
    ctx,
    `${labels.challengePrompt} · ${labels.watermark}`,
    maxLeftWidth
  );
  ctx.fillText(footerHeadline, footerX + 34, 1192);

  ctx.fillStyle = "#a1a1aa";
  ctx.font = "500 20px ui-monospace, SFMono-Regular, monospace";
  ctx.fillText(`https://freepslrating.com?mog=${tenScore.toFixed(1)}`, footerX + 34, 1229);

  if (account?.displayName) {
    const cleanName = account.displayName.trim();
    ctx.font = "600 20px system-ui, -apple-system, sans-serif";
    const clippedName = truncateTextWithEllipsis(ctx, cleanName, 170);
    const nameW = ctx.measureText(clippedName).width;

    const avatarRadius = 21;
    const pillPadX = 16;
    const pillW = pillPadX * 2 + avatarRadius * 2 + 12 + nameW;
    const pillH = 58;
    const pillX = footerX + footerW - pillW - 24;
    const pillY = footerY + (footerH - pillH) / 2;

    drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 29);
    ctx.fillStyle = isPro ? "rgba(246, 211, 101, 0.09)" : "rgba(255, 255, 255, 0.045)";
    ctx.fill();
    ctx.strokeStyle = isPro ? "rgba(246, 211, 101, 0.55)" : "rgba(212, 175, 55, 0.35)";
    ctx.lineWidth = 1.2;
    ctx.stroke();

    const cx = pillX + pillPadX + avatarRadius;
    const cy = pillY + pillH / 2;

    const loadedAvatar = account.avatarUrl
      ? await loadCorsSafeAvatar(account.avatarUrl)
      : null;

    if (loadedAvatar) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, avatarRadius, 0, Math.PI * 2);
      ctx.closePath();
      ctx.clip();
      ctx.drawImage(
        loadedAvatar.img,
        cx - avatarRadius,
        cy - avatarRadius,
        avatarRadius * 2,
        avatarRadius * 2
      );
      ctx.restore();
      loadedAvatar.cleanup?.();

      ctx.beginPath();
      ctx.arc(cx, cy, avatarRadius, 0, Math.PI * 2);
      ctx.strokeStyle = isPro ? "#F6D365" : "rgba(212, 175, 55, 0.65)";
      ctx.lineWidth = 1.5;
      ctx.stroke();
    } else {
      const initial = (cleanName.charAt(0) || "U").toUpperCase();
      ctx.beginPath();
      ctx.arc(cx, cy, avatarRadius, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(212, 175, 55, 0.16)";
      ctx.fill();
      ctx.strokeStyle = isPro ? "#F6D365" : "rgba(212, 175, 55, 0.65)";
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = "#F6D365";
      ctx.font = "700 20px ui-monospace, SFMono-Regular, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(initial, cx, cy + 1);
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";
    }

    ctx.fillStyle = isPro ? "#FFF6D6" : "#e4e4e7";
    ctx.font = "600 20px system-ui, -apple-system, sans-serif";
    ctx.fillText(clippedName, cx + avatarRadius + 12, cy + 7);
  }

  return canvas.toDataURL("image/png");
}
