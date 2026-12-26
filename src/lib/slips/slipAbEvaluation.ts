import type { BuiltSlip, SlipAbComparisonSummary, SlipCandidateLeg } from './types';

export interface SlipAbStoredPairRow {
  id: string;
  oddsBand: string;
  targetOdds: number;
  modelSlip: BuiltSlip;
  controlSlip: BuiltSlip;
  modelResult?: string;
  controlResult?: string;
  createdAt: string;
  [key: string]: any;
}

export function classifySlipOddsBand(odds: number): string {
  const n = Number(odds) || 1;
  if (n < 2) return '1.0-2.0';
  if (n < 3.5) return '2.0-3.5';
  if (n < 6) return '3.5-6.0';
  if (n < 12) return '6.0-12.0';
  return '12.0+';
}

export function buildSlipAbRecordId(prefix = 'ab'): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function getGateStatusForTargetOdds(_targetOdds: number): string {
  return 'shadow';
}

export function buildControlSlipForCandidatePool(
  candidates: SlipCandidateLeg[],
  targetOdds = 3
): BuiltSlip | null {
  if (!Array.isArray(candidates) || candidates.length === 0) return null;
  const chosen: SlipCandidateLeg[] = [];
  const seen = new Set<string>();
  let prod = 1;
  for (const leg of candidates) {
    if (seen.has(leg.matchId)) continue;
    chosen.push(leg);
    seen.add(leg.matchId);
    prod *= Number(leg.decimalOdds || leg.odds) || 1;
    if (prod >= targetOdds || chosen.length >= 6) break;
  }
  if (!chosen.length) return null;
  return {
    slipId: buildSlipAbRecordId('ctrl'),
    style: 'control',
    legs: chosen,
    combinedOdds: Number(prod.toFixed(2)),
    estimatedHitChancePct: Number(((1 / Math.max(1.01, prod)) * 100).toFixed(1)),
    honestNotice: 'Control baseline slip.',
  };
}

export function evaluateSlipAbComparison(rows: SlipAbStoredPairRow[]): SlipAbComparisonSummary {
  const totalPairs = Array.isArray(rows) ? rows.length : 0;
  const settled = (rows || []).filter((r) => r.modelResult && r.controlResult);
  const modelWins = settled.filter((r) => r.modelResult === 'WON').length;
  const controlWins = settled.filter((r) => r.controlResult === 'WON').length;
  return {
    totalPairs,
    settledPairs: settled.length,
    modelWins,
    controlWins,
    hitRateModel: settled.length ? modelWins / settled.length : null,
    hitRateControl: settled.length ? controlWins / settled.length : null,
    brierModel: null,
    brierControl: null,
    gateStatus: 'shadow',
  };
}
