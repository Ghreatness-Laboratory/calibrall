// CALIBRALL: Pure data for the downloadable slip image (no canvas, so it can be tested).
// Wording follows the site rules: fair odds are labelled "Fair odds (no live price)" and
// nothing here claims a result is certain.

import type { BuiltSlip } from './types';

export interface SlipImageLegModel {
  match: string;
  selection: string;
  market: string;
  odds: string;
  probability: string;
  priceLabel: string;
  isFairOdds: boolean;
}

export interface SlipImageModel {
  title: string;
  riskLabel: string;
  legsLabel: string;
  totalOdds: string;
  hitChance: string;
  hitRange: string | null;
  legs: SlipImageLegModel[];
  locksAt: string | null;
  footnote: string;
}

const clean = (v: unknown): string =>
  String(v ?? '')
    .replace(/\[object Object\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

export function slipRiskLabel(slip: { riskLevel?: string; style?: string }): string {
  if (slip.riskLevel === 'bold' || slip.style === 'bold') return 'Risky';
  if (slip.riskLevel === 'balanced' || slip.style === 'balanced') return 'Balanced';
  return 'Lower risk';
}

export function buildSlipImageModel(slip: BuiltSlip): SlipImageModel {
  const legs: SlipImageLegModel[] = (slip.legs || []).map((leg: any) => {
    const fair = leg.oddsSourceType !== 'real_bookmaker';
    const prob = Number(leg.calibratedProbability ?? leg.modelProbability ?? 0);
    const odds = Number(leg.decimalOdds ?? leg.odds ?? 0);
    return {
      match: clean(leg.matchLabel) || 'Match',
      selection: clean(leg.selection),
      market: clean(leg.marketScope || leg.marketName),
      odds: odds > 0 ? odds.toFixed(2) : '-',
      probability: `${(prob * 100).toFixed(1)}%`,
      priceLabel: fair
        ? 'Fair odds (no live price)'
        : [clean(leg.bookmakerName), clean(leg.priceAgeLabel)].filter(Boolean).join(' · '),
      isFairOdds: fair,
    };
  });
  const range =
    Array.isArray(slip.hitChanceRangePct) && slip.hitChanceRangePct.length === 2
      ? `${Number(slip.hitChanceRangePct[0]).toFixed(1)}% to ${Number(slip.hitChanceRangePct[1]).toFixed(1)}%`
      : null;
  const count = legs.length;
  return {
    title: clean(slip.variantLabel) || `Slip ${slip.rank ?? 1}`,
    riskLabel: slipRiskLabel(slip),
    legsLabel: `${count} ${count === 1 ? 'leg' : 'legs'}`,
    totalOdds: Number(slip.combinedOdds).toFixed(2),
    hitChance: `${Number(slip.estimatedHitChancePct).toFixed(1)}%`,
    hitRange: range,
    legs,
    locksAt: slip.locksAtText ? clean(slip.locksAtText) : null,
    footnote: 'Model estimates from past data, not certainties. Please play responsibly.',
  };
}

/** Greedy word wrap using any width measurer, so it can be tested without a canvas. */
export function wrapText(text: string, maxWidth: number, measure: (s: string) => number): string[] {
  const words = clean(text).split(' ').filter(Boolean);
  if (words.length === 0) return [''];
  const lines: string[] = [];
  let line = words[0];
  for (let i = 1; i < words.length; i++) {
    const next = `${line} ${words[i]}`;
    if (measure(next) <= maxWidth) line = next;
    else {
      lines.push(line);
      line = words[i];
    }
  }
  lines.push(line);
  return lines;
}

export function slipImageFileName(model: Pick<SlipImageModel, 'totalOdds'>, now: Date = new Date()): string {
  const d = now.toISOString().slice(0, 10);
  return `calibrall-slip-${model.totalOdds.replace('.', '_')}-odds-${d}.png`;
}
