import { cleanDisplayText } from '@/lib/utils/formatText';
import type { Stage2AnalysisResult, Stage2LegAnalysis } from './scannerTypes';

export const SHARE_IMAGE_WIDTH = 1080;
export const SHARE_IMAGE_HEIGHT = 1350;
export const SHARE_MAX_LEGS = 7;

export type ShareLegVerdict = 'KEEP' | 'RISKY' | 'REMOVE' | 'NOT_ANALYSED';

export interface ShareLegRow {
  matchLabel: string;
  pickLabel: string;
  oddsText: string;
  verdict: ShareLegVerdict;
  verdictText: 'Keep' | 'Risky' | 'Remove' | 'Not analysed';
}

export interface ShareResultCardData {
  verdictSummary: string;
  counts: {
    keep: number;
    risky: number;
    remove: number;
    notAnalysed: number;
    total: number;
  };
  combinedOddsText: string;
  modelHitText: string;
  breakEvenText: string;
  legs: ShareLegRow[];
  extraLegsCount: number;
  footerSite: string;
  footerDisclaimer: string;
}

function mapLegToShareVerdict(leg: Stage2LegAnalysis): {
  verdict: ShareLegVerdict;
  verdictText: 'Keep' | 'Risky' | 'Remove' | 'Not analysed';
} {
  if (leg.verdict === 'CANT_ANALYSE' || leg.calibratedProbability === null) {
    return { verdict: 'NOT_ANALYSED', verdictText: 'Not analysed' };
  }
  if (leg.verdict === 'KEEP') {
    return { verdict: 'KEEP', verdictText: 'Keep' };
  }
  if (leg.verdict === 'CHANGE') {
    return { verdict: 'RISKY', verdictText: 'Risky' };
  }
  return { verdict: 'REMOVE', verdictText: 'Remove' };
}

/**
 * Builds a strictly privacy-safe payload for the 1080x1350 Share Result image.
 * Never includes user IDs, emails, bookmaker names, booking codes, stakes, or winnings.
 * Returns null if zero legs were analysed.
 */
export function buildShareResultPayload(
  analysis: Stage2AnalysisResult
): ShareResultCardData | null {
  if (!analysis || analysis.counts.analysed <= 0) {
    return null;
  }

  const parts: string[] = [
    `${analysis.counts.keep} keep`,
    `${analysis.counts.change} risky`,
    `${analysis.counts.remove} remove`,
  ];
  if (analysis.counts.cantAnalyse > 0) {
    parts.push(`${analysis.counts.cantAnalyse} not analysed`);
  }

  const combinedOdds = analysis.currentSlip.combinedOdds;
  const combinedOddsText =
    typeof combinedOdds === 'number' && Number.isFinite(combinedOdds) && combinedOdds > 1
      ? combinedOdds.toFixed(2)
      : 'N/A';

  const modelHitPct = analysis.currentSlip.estimatedHitChancePct;
  const modelHitText =
    typeof modelHitPct === 'number' && Number.isFinite(modelHitPct)
      ? `${modelHitPct.toFixed(1)}%`
      : 'N/A';

  const breakEvenText =
    typeof combinedOdds === 'number' && Number.isFinite(combinedOdds) && combinedOdds > 1
      ? `${((1 / combinedOdds) * 100).toFixed(1)}%`
      : 'N/A';

  const legs: ShareLegRow[] = analysis.legs.slice(0, SHARE_MAX_LEGS).map((leg) => {
    const { verdict, verdictText } = mapLegToShareVerdict(leg);
    return {
      matchLabel: cleanDisplayText(`${leg.homeTeam} vs ${leg.awayTeam}`),
      pickLabel: cleanDisplayText(leg.selection),
      oddsText:
        typeof leg.slipOdds === 'number' && Number.isFinite(leg.slipOdds) && leg.slipOdds > 1
          ? leg.slipOdds.toFixed(2)
          : 'Odds N/A',
      verdict,
      verdictText,
    };
  });

  return {
    verdictSummary: parts.join(', '),
    counts: {
      keep: analysis.counts.keep,
      risky: analysis.counts.change,
      remove: analysis.counts.remove,
      notAnalysed: analysis.counts.cantAnalyse,
      total: analysis.legs.length,
    },
    combinedOddsText,
    modelHitText,
    breakEvenText,
    legs,
    extraLegsCount: Math.max(0, analysis.legs.length - SHARE_MAX_LEGS),
    footerSite: 'calibrall.vercel.app',
    footerDisclaimer: 'Model estimate, not a guarantee. 18+.',
  };
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function truncateTextToWidth(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let clipped = text;
  while (clipped.length > 1 && ctx.measureText(`${clipped}...`).width > maxWidth) {
    clipped = clipped.slice(0, -1);
  }
  return `${clipped.trimEnd()}...`;
}

function getVerdictStyle(verdict: ShareLegVerdict) {
  if (verdict === 'KEEP') {
    return {
      bg: 'rgba(166, 224, 74, 0.14)',
      border: 'rgba(166, 224, 74, 0.45)',
      text: '#A6E04A',
      dot: '#A6E04A',
    };
  }
  if (verdict === 'RISKY') {
    return {
      bg: 'rgba(232, 182, 91, 0.16)',
      border: 'rgba(232, 182, 91, 0.45)',
      text: '#E8B65B',
      dot: '#E8B65B',
    };
  }
  if (verdict === 'REMOVE') {
    return {
      bg: 'rgba(229, 104, 79, 0.16)',
      border: 'rgba(229, 104, 79, 0.45)',
      text: '#E5684F',
      dot: '#E5684F',
    };
  }
  return {
    bg: 'rgba(126, 138, 148, 0.16)',
    border: 'rgba(126, 138, 148, 0.4)',
    text: '#B5C0BA',
    dot: '#7E8A94',
  };
}

function drawCalibrallMark(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  drawRoundedRect(ctx, x, y, size, size, 15);
  ctx.fillStyle = '#EEF2F0';
  ctx.fill();

  const cx = x + size / 2;
  const cy = y + size / 2;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.28, 0.45, Math.PI * 2 - 0.45);
  ctx.strokeStyle = '#101614';
  ctx.lineWidth = 5.5;
  ctx.lineCap = 'round';
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx + size * 0.19, cy - size * 0.04, 4.8, 0, Math.PI * 2);
  ctx.fillStyle = '#84CC16';
  ctx.fill();
}

export function renderShareResultOnCanvas(
  ctx: CanvasRenderingContext2D,
  data: ShareResultCardData
): void {
  const W = SHARE_IMAGE_WIDTH;
  const H = SHARE_IMAGE_HEIGHT;

  // 1. Canvas backdrop + subtle glow
  ctx.fillStyle = '#0A0E0D';
  ctx.fillRect(0, 0, W, H);

  const glow = ctx.createRadialGradient(180, 120, 20, 180, 120, 620);
  glow.addColorStop(0, 'rgba(166, 224, 74, 0.12)');
  glow.addColorStop(1, 'rgba(10, 14, 13, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // 2. Main editorial card
  const cardX = 44;
  const cardY = 44;
  const cardW = W - 88;
  const cardH = H - 88;
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 32);
  ctx.fillStyle = '#101614';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
  ctx.lineWidth = 2;
  ctx.stroke();

  const innerX = cardX + 44;
  const innerW = cardW - 88;

  // 3. Brand Header
  drawCalibrallMark(ctx, innerX, 86, 58);

  ctx.fillStyle = '#EEF2F0';
  ctx.font = '700 34px "DM Sans", Inter, system-ui, sans-serif';
  ctx.textBaseline = 'top';
  ctx.fillText('Calibrall', innerX + 76, 86);

  ctx.fillStyle = '#9AA7A1';
  ctx.font = '500 20px Inter, system-ui, sans-serif';
  ctx.fillText('Every call, on record.', innerX + 76, 125);

  // Top-right tag
  const badgeText = 'Slip review';
  ctx.font = '700 18px Inter, system-ui, sans-serif';
  const badgeW = ctx.measureText(badgeText).width + 32;
  drawRoundedRect(ctx, innerX + innerW - badgeW, 96, badgeW, 40, 20);
  ctx.fillStyle = 'rgba(166, 224, 74, 0.14)';
  ctx.fill();
  ctx.fillStyle = '#A6E04A';
  ctx.textBaseline = 'middle';
  ctx.fillText(badgeText, innerX + innerW - badgeW + 16, 116);

  // 4. Verdict Summary & Legend Chips
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#EEF2F0';
  ctx.font = '700 32px "DM Sans", Inter, system-ui, sans-serif';
  const summaryLine = truncateTextToWidth(ctx, data.verdictSummary, innerW);
  ctx.fillText(summaryLine, innerX, 184);

  const chipItems: Array<{ text: string; verdict: ShareLegVerdict }> = [
    { text: `Keep ${data.counts.keep}`, verdict: 'KEEP' },
    { text: `Risky ${data.counts.risky}`, verdict: 'RISKY' },
    { text: `Remove ${data.counts.remove}`, verdict: 'REMOVE' },
  ];
  if (data.counts.notAnalysed > 0) {
    chipItems.push({
      text: `Not analysed ${data.counts.notAnalysed}`,
      verdict: 'NOT_ANALYSED',
    });
  }

  let chipX = innerX;
  const chipY = 236;
  ctx.font = '700 18px Inter, system-ui, sans-serif';
  for (const item of chipItems) {
    const style = getVerdictStyle(item.verdict);
    const tw = ctx.measureText(item.text).width;
    const cw = tw + 46;
    drawRoundedRect(ctx, chipX, chipY, cw, 38, 12);
    ctx.fillStyle = style.bg;
    ctx.fill();
    ctx.strokeStyle = style.border;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(chipX + 18, chipY + 19, 5, 0, Math.PI * 2);
    ctx.fillStyle = style.dot;
    ctx.fill();

    ctx.fillStyle = style.text;
    ctx.textBaseline = 'middle';
    ctx.fillText(item.text, chipX + 32, chipY + 19);
    chipX += cw + 12;
  }

  // 5. Metrics Strip (Combined odds | Model hit | Break even)
  const metricY = 300;
  const metricGap = 16;
  const metricW = (innerW - metricGap * 2) / 3;
  const metricH = 114;

  const metrics = [
    { label: 'Combined odds', value: data.combinedOddsText, color: '#EEF2F0' },
    { label: 'Model hit', value: data.modelHitText, color: '#A6E04A' },
    { label: 'Break even', value: data.breakEvenText, color: '#EEF2F0' },
  ];

  metrics.forEach((m, i) => {
    const mx = innerX + i * (metricW + metricGap);
    drawRoundedRect(ctx, mx, metricY, metricW, metricH, 18);
    ctx.fillStyle = '#151C19';
    ctx.fill();

    ctx.textBaseline = 'top';
    ctx.fillStyle = '#9AA7A1';
    ctx.font = '500 19px Inter, system-ui, sans-serif';
    ctx.fillText(m.label, mx + 22, metricY + 20);

    ctx.fillStyle = m.color;
    ctx.font = '700 38px "DM Sans", Inter, system-ui, sans-serif';
    ctx.fillText(m.value, mx + 22, metricY + 54);
  });

  // 6. Legs Header
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#6B7873';
  ctx.font = '700 17px Inter, system-ui, sans-serif';
  ctx.fillText('SLIP LEGS', innerX, 444);

  const countLabel = `${data.counts.total} ${data.counts.total === 1 ? 'leg' : 'legs'}`;
  ctx.textAlign = 'right';
  ctx.fillText(countLabel, innerX + innerW, 444);
  ctx.textAlign = 'left';

  // 7. Up to 7 Legs Rows
  const listStartY = 478;
  const rowH = 88;
  const rowGap = 10;

  data.legs.forEach((leg, idx) => {
    const ry = listStartY + idx * (rowH + rowGap);
    drawRoundedRect(ctx, innerX, ry, innerW, rowH, 16);
    ctx.fillStyle = '#151C19';
    ctx.fill();

    const style = getVerdictStyle(leg.verdict);
    ctx.font = '700 18px Inter, system-ui, sans-serif';
    const tagTw = ctx.measureText(leg.verdictText).width;
    const tagW = tagTw + 44;
    const tagX = innerX + innerW - 20 - tagW;
    const tagY = ry + (rowH - 38) / 2;

    // Odds next to verdict pill
    ctx.font = '700 22px Inter, system-ui, sans-serif';
    const oddsW = ctx.measureText(leg.oddsText).width;
    const oddsRightX = tagX - 18;
    const textMaxW = Math.max(240, oddsRightX - oddsW - (innerX + 24) - 18);

    // Match title
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#9AA7A1';
    ctx.font = '500 18px Inter, system-ui, sans-serif';
    ctx.fillText(truncateTextToWidth(ctx, leg.matchLabel, textMaxW), innerX + 22, ry + 15);

    // Pick name in plain words
    ctx.fillStyle = '#EEF2F0';
    ctx.font = '600 22px Inter, system-ui, sans-serif';
    ctx.fillText(truncateTextToWidth(ctx, leg.pickLabel, textMaxW), innerX + 22, ry + 45);

    // Odds right-aligned
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#EEF2F0';
    ctx.font = '700 22px Inter, system-ui, sans-serif';
    ctx.fillText(leg.oddsText, oddsRightX, ry + rowH / 2);
    ctx.textAlign = 'left';

    // Verdict pill (colour + text)
    drawRoundedRect(ctx, tagX, tagY, tagW, 38, 12);
    ctx.fillStyle = style.bg;
    ctx.fill();
    ctx.strokeStyle = style.border;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(tagX + 17, tagY + 19, 5, 0, Math.PI * 2);
    ctx.fillStyle = style.dot;
    ctx.fill();

    ctx.fillStyle = style.text;
    ctx.font = '700 18px Inter, system-ui, sans-serif';
    ctx.fillText(leg.verdictText, tagX + 30, tagY + 19);
  });

  if (data.extraLegsCount > 0) {
    const extraY = listStartY + data.legs.length * (rowH + rowGap) + 4;
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#9AA7A1';
    ctx.font = '500 18px Inter, system-ui, sans-serif';
    ctx.fillText(
      `+${data.extraLegsCount} more ${data.extraLegsCount === 1 ? 'leg' : 'legs'} in full slip`,
      innerX + 8,
      extraY
    );
  }

  // 8. Footer
  const footerLineY = 1206;
  ctx.beginPath();
  ctx.moveTo(innerX, footerLineY);
  ctx.lineTo(innerX + innerW, footerLineY);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#A6E04A';
  ctx.font = '700 21px "DM Sans", Inter, system-ui, sans-serif';
  ctx.fillText(data.footerSite, innerX, 1244);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#9AA7A1';
  ctx.font = '500 19px Inter, system-ui, sans-serif';
  ctx.fillText(data.footerDisclaimer, innerX + innerW, 1244);
  ctx.textAlign = 'left';
}

export interface GeneratedShareResultImage {
  blob: Blob;
  dataUrl: string;
  fileName: string;
  width: number;
  height: number;
  data: ShareResultCardData;
}

export async function generateShareResultPng(
  analysis: Stage2AnalysisResult
): Promise<GeneratedShareResultImage | null> {
  const data = buildShareResultPayload(analysis);
  if (!data) return null;

  if (typeof document === 'undefined') {
    throw new Error('Canvas image export requires a browser context.');
  }

  if (document.fonts && typeof document.fonts.ready?.then === 'function') {
    try {
      await Promise.race([
        document.fonts.ready,
        new Promise((resolve) => setTimeout(resolve, 400)),
      ]);
    } catch {
      // ignore font loading timeout
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = SHARE_IMAGE_WIDTH;
  canvas.height = SHARE_IMAGE_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Unable to acquire 2D canvas context.');
  }

  renderShareResultOnCanvas(ctx, data);

  const dataUrl = canvas.toDataURL('image/png');
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (b) resolve(b);
        else reject(new Error('Failed to encode PNG blob.'));
      },
      'image/png',
      1
    );
  });

  return {
    blob,
    dataUrl,
    fileName: 'calibrall-slip-verdict.png',
    width: SHARE_IMAGE_WIDTH,
    height: SHARE_IMAGE_HEIGHT,
    data,
  };
}
