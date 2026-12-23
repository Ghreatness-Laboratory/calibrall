import { cleanDisplayText } from '@/lib/utils/formatText';
import {
  computeBreakEvenPct,
  computeEffectiveLegStates,
  getModelHitTone,
  recomputeSlipSummaryFromToggles,
} from './slipStage2Summary';
import type {
  ModelHitTone,
  SlipLegVerdict,
  Stage2AnalysisResult,
  Stage2SlipSummaryMetrics,
  Stage2SuggestionToggleMap,
  Stage2SwapSelectionMap,
} from './scannerTypes';

export const SHARE_IMAGE_WIDTH = 1080;
export const SHARE_MIN_HEIGHT = 1080;
export const SHARE_MAX_HEIGHT = 1350;
export const SHARE_MAX_LEGS = 7;

export type ShareLegVerdict = 'KEEP' | 'RISKY' | 'REMOVE' | 'NOT_ANALYSED';

export interface ShareLegRow {
  matchLabel: string;
  pickLabel: string;
  reasonText: string;
  oddsText: string;
  verdict: ShareLegVerdict;
  verdictText: 'Keep' | 'Risky' | 'Remove' | 'Not analysed';
  slipStateNote: 'Removed from slip' | 'Swapped' | null;
}

export interface ShareResultCardData {
  verdictSummary: string;
  counts: {
    keep: number;
    risky: number;
    remove: number;
    notAnalysed: number;
    total: number;
    active: number;
  };
  combinedOddsLabel: string;
  combinedOddsText: string;
  modelHitText: string;
  modelHitTone: ModelHitTone;
  modelHitColor: string;
  plainProductText: string | null;
  adjustmentNote: string | null;
  breakEvenText: string;
  legs: ShareLegRow[];
  extraLegsCount: number;
  footerSite: string;
  footerDisclaimer: string;
}

export interface BuildShareResultOptions {
  summary?: Stage2SlipSummaryMetrics;
  toggles?: Stage2SuggestionToggleMap;
  swapsByLegId?: Stage2SwapSelectionMap;
  explicitSwapsOnly?: boolean;
}

export function getShareModelHitColor(tone: ModelHitTone): string {
  if (tone === 'green') return '#A6E04A';
  if (tone === 'amber') return '#E8B65B';
  if (tone === 'red') return '#E5684F';
  return '#EEF2F0';
}

function mapLegVerdictToShare(
  verdict: SlipLegVerdict,
  calibratedProbability: number | null
): {
  verdict: ShareLegVerdict;
  verdictText: 'Keep' | 'Risky' | 'Remove' | 'Not analysed';
} {
  if (verdict === 'CANT_ANALYSE' || calibratedProbability === null) {
    return { verdict: 'NOT_ANALYSED', verdictText: 'Not analysed' };
  }
  if (verdict === 'KEEP') {
    return { verdict: 'KEEP', verdictText: 'Keep' };
  }
  if (verdict === 'CHANGE') {
    return { verdict: 'RISKY', verdictText: 'Risky' };
  }
  return { verdict: 'REMOVE', verdictText: 'Remove' };
}

/**
 * Builds a strictly privacy-safe payload for the Share Result image (1080x1080 to 1080x1350).
 * Never includes user IDs, emails, bookmaker names, booking codes, stakes, or winnings.
 * Returns null if zero legs were analysed or active legs are empty.
 */
export function buildShareResultPayload(
  analysis: Stage2AnalysisResult,
  options?: BuildShareResultOptions
): ShareResultCardData | null {
  if (!analysis || analysis.counts.analysed <= 0) {
    return null;
  }

  const toggles = options?.toggles || {};
  const swapsByLegId = options?.swapsByLegId;
  const explicitSwapsOnly = Boolean(options?.explicitSwapsOnly);
  const summary =
    options?.summary ??
    (options?.toggles || swapsByLegId
      ? recomputeSlipSummaryFromToggles({
          variant: 'custom',
          title: 'Slip summary',
          subtitle: 'Live odds and hit chance',
          legs: analysis.legs,
          toggles,
          swapsByLegId,
          explicitSwapsOnly,
          calibrationRows: analysis.calibrationTableRows,
          baselineHitChancePct: analysis.currentSlip.estimatedHitChancePct,
        })
      : analysis.currentSlip);

  if (summary.legsCount <= 0) {
    return null;
  }

  const effective = computeEffectiveLegStates({
    legs: analysis.legs,
    toggles,
    swapsByLegId,
    explicitSwapsOnly,
  });

  const parts: string[] = [
    `${effective.counts.keep} keep`,
    `${effective.counts.change} risky`,
    `${effective.counts.remove} remove`,
  ];
  if (effective.counts.cantAnalyse > 0) {
    parts.push(`${effective.counts.cantAnalyse} not analysed`);
  }

  const combinedOdds = summary.combinedOdds;
  const combinedOddsLabel = summary.combinedOddsIsEstimate ? 'Odds (est.)' : 'Combined odds';
  const combinedOddsText =
    typeof combinedOdds === 'number' && Number.isFinite(combinedOdds) && combinedOdds > 1
      ? combinedOdds.toFixed(2)
      : 'N/A';

  const modelHitPct = summary.estimatedHitChancePct;
  const marketHitPct =
    typeof summary.marketJointHitChancePct === 'number' && Number.isFinite(summary.marketJointHitChancePct)
      ? summary.marketJointHitChancePct
      : null;
  const hasMarketHit = marketHitPct !== null;
  const modelHitText = hasMarketHit
    ? `${marketHitPct!.toFixed(1)}%`
    : typeof modelHitPct === 'number' && Number.isFinite(modelHitPct)
    ? `${modelHitPct.toFixed(1)}%`
    : 'N/A';

  const breakEvenPct = summary.breakEvenPct ?? computeBreakEvenPct(combinedOdds);
  const breakEvenText =
    typeof breakEvenPct === 'number' && Number.isFinite(breakEvenPct)
      ? `${breakEvenPct.toFixed(1)}%`
      : 'N/A';

  const modelHitTone =
    summary.modelHitTone ?? getModelHitTone(marketHitPct ?? modelHitPct, breakEvenPct);
  const modelHitColor = getShareModelHitColor(modelHitTone);

  const rawJointPct =
    typeof summary.rawJointPct === 'number' && Number.isFinite(summary.rawJointPct)
      ? summary.rawJointPct
      : typeof summary.rawJointProbability === 'number' && Number.isFinite(summary.rawJointProbability)
      ? Math.round(summary.rawJointProbability * 1000) / 10
      : null;

  const differsFromPlain =
    rawJointPct !== null &&
    typeof modelHitPct === 'number' &&
    Number.isFinite(modelHitPct) &&
    Math.abs(rawJointPct - modelHitPct) >= 0.1;

  const plainProductText =
    hasMarketHit && typeof modelHitPct === 'number' && Number.isFinite(modelHitPct)
      ? `Model ${modelHitPct.toFixed(1)}%`
      : differsFromPlain
      ? `Plain ${rawJointPct!.toFixed(1)}%`
      : null;
  const adjustmentNote = differsFromPlain
    ? cleanDisplayText(summary.adjustmentNote || 'Adjusted for correlation and uncertainty')
    : null;

  const legs: ShareLegRow[] = effective.items.slice(0, SHARE_MAX_LEGS).map((item) => {
    const { verdict, verdictText } = mapLegVerdictToShare(
      item.verdict,
      item.calibratedProbability
    );

    const oddsText =
      typeof item.odds === 'number' && Number.isFinite(item.odds) && item.odds > 1
        ? item.odds.toFixed(2)
        : item.isSwapped && !item.hasRealPrice
        ? 'No price'
        : 'Odds N/A';

    return {
      matchLabel: cleanDisplayText(item.matchLabel),
      pickLabel: cleanDisplayText(item.selection),
      reasonText: cleanDisplayText(item.reason),
      oddsText,
      verdict,
      verdictText,
      slipStateNote: item.isSwapped ? 'Swapped' : item.isRemoved ? 'Removed from slip' : null,
    };
  });

  return {
    verdictSummary: parts.join(', '),
    counts: {
      keep: effective.counts.keep,
      risky: effective.counts.change,
      remove: effective.counts.remove,
      notAnalysed: effective.counts.cantAnalyse,
      total: analysis.legs.length,
      active: summary.legsCount,
    },
    combinedOddsLabel,
    combinedOddsText,
    modelHitText,
    modelHitTone,
    modelHitColor,
    plainProductText,
    adjustmentNote,
    breakEvenText,
    legs,
    extraLegsCount: Math.max(0, analysis.legs.length - SHARE_MAX_LEGS),
    footerSite: 'calibrall.vercel.app',
    footerDisclaimer: 'Model estimate, not a guarantee. 18+.',
  };
}

export interface ShareLayoutMetrics {
  width: number;
  height: number;
  cardX: number;
  cardY: number;
  cardW: number;
  cardH: number;
  innerX: number;
  innerW: number;
  metricY: number;
  metricH: number;
  adjustmentY: number | null;
  legsHeaderY: number;
  listStartY: number;
  rowH: number;
  rowGap: number;
  footerLineY: number;
  footerTextY: number;
}

export function getShareLayoutMetrics(data: ShareResultCardData): ShareLayoutMetrics {
  const W = SHARE_IMAGE_WIDTH;
  const cardX = 44;
  const cardY = 44;
  const cardW = W - 88;
  const innerX = cardX + 44;
  const innerW = cardW - 88;

  const metricY = 284;
  const metricH = data.plainProductText ? 124 : 112;
  const adjustmentY = data.adjustmentNote ? metricY + metricH + 14 : null;
  const legsHeaderY = adjustmentY !== null ? adjustmentY + 34 : metricY + metricH + 22;
  const listStartY = legsHeaderY + 32;

  const n = data.legs.length;
  let rowH = 122;
  let rowGap = 12;
  if (n === 5) {
    rowH = 114;
    rowGap = 10;
  } else if (n === 6) {
    rowH = 102;
    rowGap = 9;
  } else if (n >= 7) {
    rowH = 90;
    rowGap = 8;
  }

  const extraHeight = data.extraLegsCount > 0 ? 30 : 0;
  const listEndY =
    listStartY + n * rowH + Math.max(0, n - 1) * rowGap + extraHeight;
  const footerBlockHeight = 152; // 24px gap above divider + 128px bottom band
  const rawNeededHeight = listEndY + footerBlockHeight;
  const H = Math.max(SHARE_MIN_HEIGHT, Math.min(SHARE_MAX_HEIGHT, Math.ceil(rawNeededHeight)));

  const footerLineY = H - 128;
  const footerTextY = H - 90;

  return {
    width: W,
    height: H,
    cardX,
    cardY,
    cardW,
    cardH: H - 88,
    innerX,
    innerW,
    metricY,
    metricH,
    adjustmentY,
    legsHeaderY,
    listStartY,
    rowH,
    rowGap,
    footerLineY,
    footerTextY,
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

function wrapTextToLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = '';

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
      continue;
    }
    if (lines.length + 1 >= maxLines) {
      const remaining = [current, ...words.slice(i)].filter(Boolean).join(' ');
      lines.push(truncateTextToWidth(ctx, remaining, maxWidth));
      return lines;
    }
    if (current) {
      lines.push(current);
      current = word;
    } else {
      lines.push(truncateTextToWidth(ctx, word, maxWidth));
      current = '';
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, maxLines);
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
): ShareLayoutMetrics {
  const layout = getShareLayoutMetrics(data);
  const {
    width: W,
    height: H,
    cardX,
    cardY,
    cardW,
    cardH,
    innerX,
    innerW,
    metricY,
    metricH,
    adjustmentY,
    legsHeaderY,
    listStartY,
    rowH,
    rowGap,
    footerLineY,
    footerTextY,
  } = layout;

  // 1. Canvas backdrop + subtle glow
  ctx.fillStyle = '#0A0E0D';
  ctx.fillRect(0, 0, W, H);

  const glow = ctx.createRadialGradient(180, 120, 20, 180, 120, 620);
  glow.addColorStop(0, 'rgba(166, 224, 74, 0.12)');
  glow.addColorStop(1, 'rgba(10, 14, 13, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // 2. Main editorial card
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 32);
  ctx.fillStyle = '#101614';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // 3. Brand Header
  drawCalibrallMark(ctx, innerX, 82, 56);

  ctx.fillStyle = '#EEF2F0';
  ctx.font = '700 34px "Space Grotesk", system-ui, sans-serif';
  ctx.textBaseline = 'top';
  ctx.fillText('Calibrall', innerX + 74, 82);

  ctx.fillStyle = '#9AA7A1';
  ctx.font = '500 20px "Space Grotesk", system-ui, sans-serif';
  ctx.fillText('Every call, on record.', innerX + 74, 120);

  const badgeText = 'Slip review';
  ctx.font = '700 18px "Space Grotesk", system-ui, sans-serif';
  const badgeW = ctx.measureText(badgeText).width + 32;
  drawRoundedRect(ctx, innerX + innerW - badgeW, 90, badgeW, 38, 19);
  ctx.fillStyle = 'rgba(166, 224, 74, 0.14)';
  ctx.fill();
  ctx.fillStyle = '#A6E04A';
  ctx.textBaseline = 'middle';
  ctx.fillText(badgeText, innerX + innerW - badgeW + 16, 109);

  // 4. Verdict Summary & Legend Chips
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#EEF2F0';
  ctx.font = '700 30px "Space Grotesk", system-ui, sans-serif';
  const summaryLine = truncateTextToWidth(ctx, data.verdictSummary, innerW);
  ctx.fillText(summaryLine, innerX, 172);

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
  const chipY = 220;
  ctx.font = '700 18px "Space Grotesk", system-ui, sans-serif';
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
  const metricGap = 16;
  const metricW = (innerW - metricGap * 2) / 3;

  const metrics: Array<{
    label: string;
    value: string;
    color: string;
    subtext?: string | null;
  }> = [
    { label: data.combinedOddsLabel, value: data.combinedOddsText, color: '#EEF2F0' },
    {
      label: data.plainProductText?.startsWith('Model ') ? 'Market hit' : 'Model estimate',
      value: data.modelHitText,
      color: data.modelHitColor,
      subtext: data.plainProductText ? data.plainProductText : null,
    },
    { label: 'Break even', value: data.breakEvenText, color: '#EEF2F0' },
  ];

  metrics.forEach((m, i) => {
    const mx = innerX + i * (metricW + metricGap);
    drawRoundedRect(ctx, mx, metricY, metricW, metricH, 18);
    ctx.fillStyle = '#151C19';
    ctx.fill();

    ctx.textBaseline = 'top';
    ctx.fillStyle = '#9AA7A1';
    ctx.font = '500 18px "Space Grotesk", system-ui, sans-serif';
    ctx.fillText(m.label, mx + 22, metricY + 18);

    ctx.fillStyle = m.color;
    ctx.font = '700 38px "Space Grotesk", system-ui, sans-serif';
    ctx.fillText(m.value, mx + 22, metricY + 46);

    if (m.subtext) {
      ctx.fillStyle = '#9AA7A1';
      ctx.font = '600 16px "Space Grotesk", system-ui, sans-serif';
      ctx.fillText(truncateTextToWidth(ctx, m.subtext, metricW - 44), mx + 22, metricY + 92);
    }
  });

  if (adjustmentY !== null && data.adjustmentNote) {
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#9AA7A1';
    ctx.font = '500 17px "Space Grotesk", system-ui, sans-serif';
    ctx.fillText(truncateTextToWidth(ctx, data.adjustmentNote, innerW), innerX + 2, adjustmentY);
  }

  // 6. Legs Header
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#6B7873';
  ctx.font = '700 17px "Space Grotesk", system-ui, sans-serif';
  ctx.fillText('SLIP LEGS', innerX, legsHeaderY);

  const countLabel =
    data.counts.active !== data.counts.total
      ? `${data.counts.active} of ${data.counts.total} active`
      : `${data.counts.total} ${data.counts.total === 1 ? 'leg' : 'legs'}`;
  ctx.textAlign = 'right';
  ctx.fillText(countLabel, innerX + innerW, legsHeaderY);
  ctx.textAlign = 'left';

  // 7. Up to 7 Legs Rows (each with match, pick, odds/verdict, and one-line reason underneath)
  const allowTwoReasonLines = rowH >= 114;

  data.legs.forEach((leg, idx) => {
    const ry = listStartY + idx * (rowH + rowGap);
    drawRoundedRect(ctx, innerX, ry, innerW, rowH, 16);
    ctx.fillStyle = leg.slipStateNote === 'Removed from slip' ? '#121815' : '#151C19';
    ctx.fill();

    const style = getVerdictStyle(leg.verdict);
    ctx.font = '700 17px "Space Grotesk", system-ui, sans-serif';
    const tagTw = ctx.measureText(leg.verdictText).width;
    const tagW = tagTw + 42;
    const tagX = innerX + innerW - 18 - tagW;
    const tagY = ry + 14;

    ctx.font = '700 20px "Space Grotesk", system-ui, sans-serif';
    const oddsW = ctx.measureText(leg.oddsText).width;
    const oddsRightX = tagX - 16;
    const headerTextMaxW = Math.max(240, oddsRightX - oddsW - (innerX + 22) - 18);

    // Match title (+ optional slip state label)
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#9AA7A1';
    ctx.font = '500 17px "Space Grotesk", system-ui, sans-serif';
    const matchHeading =
      leg.slipStateNote !== null ? `${leg.matchLabel} · ${leg.slipStateNote}` : leg.matchLabel;
    ctx.fillText(truncateTextToWidth(ctx, matchHeading, headerTextMaxW), innerX + 20, ry + 14);

    // Pick name in plain words
    ctx.fillStyle = leg.slipStateNote === 'Removed from slip' ? '#B5C0BA' : '#EEF2F0';
    ctx.font = '600 21px "Space Grotesk", system-ui, sans-serif';
    ctx.fillText(truncateTextToWidth(ctx, leg.pickLabel, headerTextMaxW), innerX + 20, ry + 39);

    // Odds right-aligned next to verdict badge
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'right';
    ctx.fillStyle = leg.slipStateNote === 'Removed from slip' ? '#9AA7A1' : '#EEF2F0';
    ctx.font = '700 20px "Space Grotesk", system-ui, sans-serif';
    ctx.fillText(leg.oddsText, oddsRightX, tagY + 17);
    ctx.textAlign = 'left';

    // Verdict pill
    drawRoundedRect(ctx, tagX, tagY, tagW, 34, 11);
    ctx.fillStyle = style.bg;
    ctx.fill();
    ctx.strokeStyle = style.border;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(tagX + 16, tagY + 17, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = style.dot;
    ctx.fill();

    ctx.fillStyle = style.text;
    ctx.font = '700 17px "Space Grotesk", system-ui, sans-serif';
    ctx.fillText(leg.verdictText, tagX + 28, tagY + 17);

    // One-line reason beneath the leg pick
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#9AA7A1';
    ctx.font = '500 16px "Space Grotesk", system-ui, sans-serif';
    const reasonMaxW = innerW - 40;
    const reasonLines = wrapTextToLines(
      ctx,
      leg.reasonText,
      reasonMaxW,
      allowTwoReasonLines ? 2 : 1
    );
    const reasonStartY = ry + 68;
    reasonLines.forEach((line, lIdx) => {
      ctx.fillText(line, innerX + 20, reasonStartY + lIdx * 20);
    });
  });

  if (data.extraLegsCount > 0) {
    const extraY = listStartY + data.legs.length * (rowH + rowGap) + 4;
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#9AA7A1';
    ctx.font = '500 17px "Space Grotesk", system-ui, sans-serif';
    ctx.fillText(
      `+${data.extraLegsCount} more ${data.extraLegsCount === 1 ? 'leg' : 'legs'} in full slip`,
      innerX + 8,
      extraY
    );
  }

  // 8. Footer
  ctx.beginPath();
  ctx.moveTo(innerX, footerLineY);
  ctx.lineTo(innerX + innerW, footerLineY);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#A6E04A';
  ctx.font = '700 21px "Space Grotesk", system-ui, sans-serif';
  ctx.fillText(data.footerSite, innerX, footerTextY);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#9AA7A1';
  ctx.font = '500 19px "Space Grotesk", system-ui, sans-serif';
  ctx.fillText(data.footerDisclaimer, innerX + innerW, footerTextY);
  ctx.textAlign = 'left';

  return layout;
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
  analysis: Stage2AnalysisResult,
  options?: BuildShareResultOptions
): Promise<GeneratedShareResultImage | null> {
  const data = buildShareResultPayload(analysis, options);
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

  const layout = getShareLayoutMetrics(data);
  const canvas = document.createElement('canvas');
  canvas.width = layout.width;
  canvas.height = layout.height;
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
    width: layout.width,
    height: layout.height,
    data,
  };
}
