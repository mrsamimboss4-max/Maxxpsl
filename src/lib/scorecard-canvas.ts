import {
  getScoreBarGradient,
  getTierLabel,
  getTierMeta,
  pslToTenScale,
  tenScaleToPercentIndex,
} from "@/lib/psl-engine";
import type { PslScanResult } from "@/types/psl";

interface ScorecardLabels {
  brandTitle: string;
  verifiedSeal: string;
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

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

export async function renderScorecardPng({
  scan,
  showPhoto,
  isPro,
  labels,
}: {
  scan: PslScanResult;
  showPhoto: boolean;
  isPro: boolean;
  labels: ScorecardLabels;
}): Promise<string> {
  const width = 1080;
  const height = 1350;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas context unavailable");

  // 1. Deep obsidian ambient background
  ctx.fillStyle = "#060709";
  ctx.fillRect(0, 0, width, height);

  const outerGlow = ctx.createRadialGradient(540, 180, 30, 540, 260, 740);
  outerGlow.addColorStop(0, "rgba(212, 175, 55, 0.14)");
  outerGlow.addColorStop(0.55, "rgba(255, 255, 255, 0.03)");
  outerGlow.addColorStop(1, "rgba(6, 7, 9, 0)");
  ctx.fillStyle = outerGlow;
  ctx.fillRect(0, 0, width, height);

  // 2. Collector Card Base (#0B0C10) + Diagonal Metallic Sheen + Spotlight
  const cardX = 42;
  const cardY = 42;
  const cardW = width - 84;
  const cardH = height - 84;

  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 32);
  ctx.fillStyle = "#0B0C10";
  ctx.fill();

  ctx.save();
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 32);
  ctx.clip();

  // Subtle diagonal metallic collector sheen
  const sheen = ctx.createLinearGradient(cardX, cardY, cardX + cardW, cardY + cardH);
  sheen.addColorStop(0, "rgba(255, 255, 255, 0.04)");
  sheen.addColorStop(0.28, "rgba(212, 175, 55, 0.05)");
  sheen.addColorStop(0.52, "rgba(255, 255, 255, 0.015)");
  sheen.addColorStop(0.75, "rgba(212, 175, 55, 0.04)");
  sheen.addColorStop(1, "rgba(255, 255, 255, 0.02)");
  ctx.fillStyle = sheen;
  ctx.fillRect(cardX, cardY, cardW, cardH);

  // Specular metallic diagonal sweep highlight
  ctx.fillStyle = "rgba(255, 255, 255, 0.024)";
  ctx.beginPath();
  ctx.moveTo(cardX + 340, cardY);
  ctx.lineTo(cardX + 560, cardY);
  ctx.lineTo(cardX + 180, cardY + cardH);
  ctx.lineTo(cardX - 40, cardY + cardH);
  ctx.closePath();
  ctx.fill();

  // Soft radial spotlight directly behind the hero score
  const scoreSpot = ctx.createRadialGradient(730, 320, 20, 730, 320, 340);
  scoreSpot.addColorStop(0, "rgba(212, 175, 55, 0.20)");
  scoreSpot.addColorStop(0.45, "rgba(212, 175, 55, 0.06)");
  scoreSpot.addColorStop(1, "rgba(11, 12, 16, 0)");
  ctx.fillStyle = scoreSpot;
  ctx.fillRect(420, 100, 620, 480);

  ctx.restore();

  // Gold-tinted metallic outer hairline border + subtle inner bevel
  const goldBorder = ctx.createLinearGradient(
    cardX,
    cardY,
    cardX + cardW,
    cardY + cardH
  );
  goldBorder.addColorStop(0, "rgba(245, 211, 114, 0.75)");
  goldBorder.addColorStop(0.35, "rgba(212, 175, 55, 0.25)");
  goldBorder.addColorStop(0.7, "rgba(245, 211, 114, 0.55)");
  goldBorder.addColorStop(1, "rgba(154, 116, 32, 0.35)");
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 32);
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = goldBorder;
  ctx.stroke();

  drawRoundedRect(ctx, cardX + 12, cardY + 12, cardW - 24, cardH - 24, 24);
  ctx.lineWidth = 1;
  ctx.strokeStyle = "rgba(255, 255, 255, 0.07)";
  ctx.stroke();

  // 3. Top Header: Official FPR emblem + Brand Name + Glowing VERIFIED seal + Tier Pill
  const emblemX = 88;
  const emblemY = 82;
  const emblemSize = 56;
  drawRoundedRect(ctx, emblemX, emblemY, emblemSize, emblemSize, 14);
  ctx.fillStyle = "#050608";
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "rgba(255, 255, 255, 0.22)";
  ctx.stroke();

  try {
    const logoImg = await loadImage("/logo.png");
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
  } catch {
    ctx.fillStyle = "#fafafa";
    ctx.font = "700 20px ui-monospace, SFMono-Regular, monospace";
    ctx.fillText("FPR", emblemX + 10, emblemY + 36);
  }

  ctx.fillStyle = "#fafafa";
  ctx.font = "600 28px system-ui, -apple-system, sans-serif";
  ctx.fillText(labels.brandTitle, emblemX + emblemSize + 16, 120);

  const tierMeta = getTierMeta(scan.tierKey);
  const tierLabel = getTierLabel(scan.tierKey, scan.scaleMode);
  const rightEdge = width - 88;

  ctx.font = "700 20px ui-monospace, SFMono-Regular, monospace";
  const tierText = tierLabel.toUpperCase();
  const tierPillW = ctx.measureText(tierText).width + 36;
  const tierPillX = rightEdge - tierPillW;

  drawRoundedRect(ctx, tierPillX, 88, tierPillW, 44, 22);
  ctx.fillStyle = "rgba(212, 175, 55, 0.14)";
  ctx.fill();
  ctx.strokeStyle = tierMeta.accentHex;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = tierMeta.accentHex;
  ctx.fillText(tierText, tierPillX + 18, 117);

  // Glowing VERIFIED · FPR ENGINE seal badge beside the Tier pill
  ctx.font = "700 17px ui-monospace, SFMono-Regular, monospace";
  const verifiedText = labels.verifiedSeal.toUpperCase();
  const verifiedTextW = ctx.measureText(verifiedText).width;
  const verifiedPillW = verifiedTextW + 52;
  const verifiedPillX = tierPillX - verifiedPillW - 12;

  ctx.save();
  ctx.shadowColor = "rgba(16, 185, 129, 0.45)";
  ctx.shadowBlur = 16;
  drawRoundedRect(ctx, verifiedPillX, 88, verifiedPillW, 44, 22);
  ctx.fillStyle = "rgba(16, 185, 129, 0.12)";
  ctx.fill();
  ctx.restore();

  drawRoundedRect(ctx, verifiedPillX, 88, verifiedPillW, 44, 22);
  ctx.strokeStyle = "rgba(52, 211, 153, 0.55)";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Crisp vector check seal inside pill
  const sealCx = verifiedPillX + 20;
  const sealCy = 110;
  ctx.beginPath();
  ctx.arc(sealCx, sealCy, 9, 0, Math.PI * 2);
  ctx.fillStyle = "#10b981";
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

  ctx.fillStyle = "#d1fae5";
  ctx.fillText(verifiedText, verifiedPillX + 36, 116);

  // 4. Left Photo Frame (respecting Show / Hide Photo)
  const photoBoxX = 88;
  const photoBoxY = 178;
  const photoBoxW = 380;
  const photoBoxH = 446;
  drawRoundedRect(ctx, photoBoxX, photoBoxY, photoBoxW, photoBoxH, 22);
  ctx.save();
  ctx.clip();
  ctx.fillStyle = "#07080B";
  ctx.fillRect(photoBoxX, photoBoxY, photoBoxW, photoBoxH);

  if (showPhoto && scan.photoDataUrl) {
    try {
      const img = await loadImage(scan.photoDataUrl);
      const scale = Math.max(photoBoxW / img.width, photoBoxH / img.height);
      const drawW = img.width * scale;
      const drawH = img.height * scale;
      const dx = photoBoxX + (photoBoxW - drawW) / 2;
      const dy = photoBoxY + (photoBoxH - drawH) / 2;
      ctx.drawImage(img, dx, dy, drawW, drawH);
    } catch {
      ctx.fillStyle = "#18181b";
      ctx.fillRect(photoBoxX, photoBoxY, photoBoxW, photoBoxH);
    }
  } else {
    ctx.strokeStyle = "#3f3f46";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(photoBoxX + photoBoxW / 2, photoBoxY + 170, 62, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(photoBoxX + photoBoxW / 2, photoBoxY + 340, 108, Math.PI, 0);
    ctx.stroke();

    ctx.fillStyle = "#a1a1aa";
    ctx.font = "500 22px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(labels.photoHidden, photoBoxX + photoBoxW / 2, photoBoxY + 398);
    ctx.textAlign = "left";
  }
  ctx.restore();

  drawRoundedRect(ctx, photoBoxX, photoBoxY, photoBoxW, photoBoxH, 22);
  ctx.strokeStyle = "rgba(212, 175, 55, 0.28)";
  ctx.lineWidth = 2;
  ctx.stroke();

  // 5. Right Hero Telemetry: 0–10 Score, % Index, Pro "Top X%" badge, Single PSL Equivalent pill
  const tenScore = scan.tenScore ?? pslToTenScale(scan.pslScore);
  const pctIndex = tenScaleToPercentIndex(tenScore);
  const topPercent = Math.max(0.1, 100 - scan.percentile).toFixed(1);

  const rightX = 516;
  ctx.fillStyle = "#a1a1aa";
  ctx.font = "600 20px ui-monospace, SFMono-Regular, monospace";
  ctx.fillText(labels.scoreSubtitle.toUpperCase(), rightX, 222);

  const scoreTextGrad = ctx.createLinearGradient(rightX, 240, rightX, 360);
  scoreTextGrad.addColorStop(0, "#ffffff");
  scoreTextGrad.addColorStop(1, "#d4d4d8");
  ctx.fillStyle = scoreTextGrad;
  ctx.font = "700 128px system-ui, -apple-system, sans-serif";
  const heroScoreText = tenScore.toFixed(1);
  ctx.fillText(heroScoreText, rightX, 354);

  const heroScoreWidth = ctx.measureText(heroScoreText).width;
  ctx.fillStyle = "#71717a";
  ctx.font = "500 38px system-ui, -apple-system, sans-serif";
  ctx.fillText("/ 10", rightX + heroScoreWidth + 14, 354);

  // % Index Pill
  const indexText = `${pctIndex}% ${labels.indexLabel}`;
  ctx.font = "700 21px ui-monospace, SFMono-Regular, monospace";
  const indexPillW = ctx.measureText(indexText).width + 32;

  drawRoundedRect(ctx, rightX, 378, indexPillW, 44, 11);
  ctx.fillStyle = "rgba(212, 175, 55, 0.16)";
  ctx.fill();
  ctx.strokeStyle = "rgba(212, 175, 55, 0.52)";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = "#f5d372";
  ctx.fillText(indexText, rightX + 16, 407);

  // For Pro users: Exact "Top X%" Percentile Stamp badge
  if (isPro) {
    const topText = `${labels.topPercentPrefix} ${topPercent}%`.toUpperCase();
    const topW = ctx.measureText(topText).width + 32;
    const topX = rightX + indexPillW + 12;

    ctx.save();
    ctx.shadowColor = "rgba(212, 175, 55, 0.38)";
    ctx.shadowBlur = 14;
    drawRoundedRect(ctx, topX, 378, topW, 44, 11);
    ctx.fillStyle = "#D4AF37";
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = "#060709";
    ctx.fillText(topText, topX + 16, 407);
  }

  // Single PSL Equivalent pill (no Stacy/Stacylite)
  ctx.font = "500 19px ui-monospace, SFMono-Regular, monospace";
  const equivText = `${labels.pslEquivalentPrefix}: ${tierLabel} (${scan.pslScore.toFixed(2)} / 8)`;
  const equivW = Math.min(width - 88 - rightX, ctx.measureText(equivText).width + 28);
  drawRoundedRect(ctx, rightX, 444, equivW, 40, 10);
  ctx.fillStyle = "rgba(255, 255, 255, 0.04)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.12)";
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.fillStyle = "#d4d4d8";
  ctx.fillText(equivText, rightX + 14, 470);

  // Subtle metallic divider separating hero block from 4-pillar bars
  const dividerGrad = ctx.createLinearGradient(88, 0, width - 88, 0);
  dividerGrad.addColorStop(0, "rgba(212, 175, 55, 0)");
  dividerGrad.addColorStop(0.2, "rgba(212, 175, 55, 0.35)");
  dividerGrad.addColorStop(0.8, "rgba(212, 175, 55, 0.35)");
  dividerGrad.addColorStop(1, "rgba(212, 175, 55, 0)");
  ctx.strokeStyle = dividerGrad;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(88, 654);
  ctx.lineTo(width - 88, 654);
  ctx.stroke();

  // 6. Crisp 4-Pillar Gradient Progress Bars (0–10 + % Index)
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

    ctx.fillStyle = "#f5d372";
    ctx.font = "600 25px ui-monospace, SFMono-Regular, monospace";
    const valStr = `${catTen.toFixed(1)} / 10 (${catPct}%)`;
    const valW = ctx.measureText(valStr).width;
    ctx.fillText(valStr, width - 88 - valW, barY);

    // Track
    drawRoundedRect(ctx, 88, barY + 18, width - 176, 22, 11);
    ctx.fillStyle = "rgba(255, 255, 255, 0.09)";
    ctx.fill();

    // Score-tiered gradient fill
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

  // 7. Luxury Footer Watermark Stamp (ALWAYS visible on all Free & Pro cards)
  drawRoundedRect(ctx, 88, 1142, width - 176, 116, 22);
  ctx.fillStyle = "rgba(255, 255, 255, 0.03)";
  ctx.fill();
  ctx.strokeStyle = "rgba(212, 175, 55, 0.35)";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = "#f5d372";
  ctx.font = "700 28px system-ui, -apple-system, sans-serif";
  ctx.fillText(`${labels.challengePrompt} · ${labels.watermark}`, 124, 1192);

  ctx.fillStyle = "#a1a1aa";
  ctx.font = "500 21px ui-monospace, SFMono-Regular, monospace";
  ctx.fillText(`https://freepslrating.com?mog=${tenScore.toFixed(1)}`, 124, 1230);

  return canvas.toDataURL("image/png");
}
