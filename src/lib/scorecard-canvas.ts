import { getTierLabel, getTierMeta } from "@/lib/psl-engine";
import type { PslScanResult } from "@/types/psl";

interface ScorecardLabels {
  brandTitle: string;
  scoreSubtitle: string;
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

  // Dark obsidian background + subtle top mesh glow
  ctx.fillStyle = "#09090b";
  ctx.fillRect(0, 0, width, height);

  const glow = ctx.createRadialGradient(540, 140, 40, 540, 220, 620);
  glow.addColorStop(0, "rgba(245, 196, 81, 0.16)");
  glow.addColorStop(0.55, "rgba(121, 40, 202, 0.08)");
  glow.addColorStop(1, "rgba(9, 9, 11, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  // Outer card frame (hairline border)
  drawRoundedRect(ctx, 48, 48, width - 96, height - 96, 28);
  ctx.fillStyle = "#111113";
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = "#27272a";
  ctx.stroke();

  // Header brand + badge
  ctx.fillStyle = "#fafafa";
  ctx.font = "600 30px system-ui, -apple-system, sans-serif";
  ctx.fillText(labels.brandTitle, 96, 126);

  const tierMeta = getTierMeta(scan.tierKey);
  const tierLabel = getTierLabel(scan.tierKey, scan.scaleMode);

  // Tier pill
  ctx.font = "600 24px ui-monospace, SFMono-Regular, monospace";
  const pillText = tierLabel.toUpperCase();
  const pillW = ctx.measureText(pillText).width + 44;
  drawRoundedRect(ctx, width - 96 - pillW, 92, pillW, 48, 24);
  ctx.fillStyle = "rgba(245, 196, 81, 0.14)";
  ctx.fill();
  ctx.strokeStyle = tierMeta.accentHex;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = tierMeta.accentHex;
  ctx.fillText(pillText, width - 96 - pillW + 22, 124);

  // Photo or Privacy Shield Box
  const photoBoxX = 96;
  const photoBoxY = 180;
  const photoBoxW = 380;
  const photoBoxH = 440;
  drawRoundedRect(ctx, photoBoxX, photoBoxY, photoBoxW, photoBoxH, 20);
  ctx.save();
  ctx.clip();
  ctx.fillStyle = "#18181b";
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
      ctx.fillStyle = "#27272a";
      ctx.fillRect(photoBoxX, photoBoxY, photoBoxW, photoBoxH);
    }
  } else {
    // Minimal geometric privacy silhouette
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
    ctx.fillText(labels.photoHidden, photoBoxX + photoBoxW / 2, photoBoxY + 395);
    ctx.textAlign = "left";
  }
  ctx.restore();

  drawRoundedRect(ctx, photoBoxX, photoBoxY, photoBoxW, photoBoxH, 20);
  ctx.strokeStyle = "#27272a";
  ctx.lineWidth = 2;
  ctx.stroke();

  // Right side: Big Calibrated PSL Score
  const rightX = 524;
  ctx.fillStyle = "#a1a1aa";
  ctx.font = "500 22px ui-monospace, SFMono-Regular, monospace";
  ctx.fillText(labels.scoreSubtitle.toUpperCase(), rightX, 236);

  ctx.fillStyle = "#fafafa";
  ctx.font = "700 132px system-ui, -apple-system, sans-serif";
  ctx.fillText(scan.pslScore.toFixed(2), rightX, 376);

  ctx.fillStyle = "#71717a";
  ctx.font = "500 36px system-ui, -apple-system, sans-serif";
  ctx.fillText("/ 8.00 PSL", rightX + 275, 376);

  // Key biometric quick pills
  const quickStats = [
    `Canthal Tilt: ${scan.metrics.canthalTiltDeg > 0 ? "+" : ""}${scan.metrics.canthalTiltDeg.toFixed(1)}°`,
    `fWHR: ${scan.metrics.facialWidthToHeightRatio.toFixed(2)}`,
    `Symmetry: ${Math.round(scan.metrics.symmetryIndex)}%`,
  ];
  let statY = 448;
  for (const stat of quickStats) {
    drawRoundedRect(ctx, rightX, statY, 460, 48, 12);
    ctx.fillStyle = "#18181b";
    ctx.fill();
    ctx.strokeStyle = "#27272a";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = "#e4e4e7";
    ctx.font = "500 22px ui-monospace, SFMono-Regular, monospace";
    ctx.fillText(stat, rightX + 20, statY + 32);
    statY += 62;
  }

  // 4 Category Breakdown Bars
  const cats = [
    { label: labels.harmony, value: scan.categories.harmony },
    { label: labels.dimorphism, value: scan.categories.dimorphism },
    { label: labels.angularity, value: scan.categories.angularity },
    { label: labels.miscellaneous, value: scan.categories.miscellaneous },
  ];

  let barY = 700;
  for (const cat of cats) {
    ctx.fillStyle = "#e4e4e7";
    ctx.font = "500 26px system-ui, -apple-system, sans-serif";
    ctx.fillText(cat.label, 96, barY);

    ctx.fillStyle = tierMeta.accentHex;
    ctx.font = "600 26px ui-monospace, SFMono-Regular, monospace";
    const valStr = `${cat.value.toFixed(2)} / 8.0`;
    const valW = ctx.measureText(valStr).width;
    ctx.fillText(valStr, width - 96 - valW, barY);

    // Track
    drawRoundedRect(ctx, 96, barY + 18, width - 192, 18, 9);
    ctx.fillStyle = "#27272a";
    ctx.fill();

    // Fill
    const fillW = Math.max(24, ((cat.value - 1) / 7) * (width - 192));
    drawRoundedRect(ctx, 96, barY + 18, fillW, 18, 9);
    const barGrad = ctx.createLinearGradient(96, 0, width - 96, 0);
    barGrad.addColorStop(0, "#c9a23f");
    barGrad.addColorStop(1, "#f5c451");
    ctx.fillStyle = barGrad;
    ctx.fill();

    barY += 108;
  }

  // Footer Challenge CTA Banner
  drawRoundedRect(ctx, 96, 1138, width - 192, 114, 20);
  ctx.fillStyle = "#18181b";
  ctx.fill();
  ctx.strokeStyle = "#3f3f46";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = "#f5c451";
  ctx.font = "600 28px system-ui, -apple-system, sans-serif";
  ctx.fillText(labels.challengePrompt, 128, 1188);

  ctx.fillStyle = "#a1a1aa";
  ctx.font = "500 22px ui-monospace, SFMono-Regular, monospace";
  ctx.fillText(`https://freepslrating.com?mog=${scan.pslScore.toFixed(2)}`, 128, 1226);

  if (!isPro) {
    ctx.fillStyle = "#71717a";
    ctx.font = "500 20px ui-monospace, SFMono-Regular, monospace";
    const wmW = ctx.measureText(labels.watermark).width;
    ctx.fillText(labels.watermark, width - 96 - wmW, 1288);
  }

  return canvas.toDataURL("image/png");
}
