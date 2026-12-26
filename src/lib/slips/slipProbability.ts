import type { BuiltSlip, SlipCandidateLeg } from './types';

export function formatOddsNumber(odds: number | null | undefined, dp = 2): string {
  const n = Number(odds);
  if (!Number.isFinite(n) || n <= 0) return '1.00';
  return n.toFixed(dp);
}

function recalcSlip(slip: BuiltSlip, legs: SlipCandidateLeg[]): BuiltSlip {
  const combinedOdds = legs.reduce((acc, l) => acc * Math.max(1.01, Number(l.decimalOdds || l.odds) || 1), 1);
  const prob = legs.reduce((acc, l) => acc * Math.min(0.99, Math.max(0.01, Number(l.calibratedProbability ?? l.modelProbability) || 0.5)), 1);
  return {
    ...slip,
    legs,
    combinedOdds: Number(combinedOdds.toFixed(2)),
    estimatedHitChancePct: Number((prob * 100).toFixed(1)),
  };
}

export function pickBestBoldLegToAdd(
  slip: BuiltSlip,
  candidates: SlipCandidateLeg[]
): SlipCandidateLeg | null {
  const existing = new Set((slip.legs || []).map((l) => l.matchId));
  const pool = (candidates || [])
    .filter((c) => !existing.has(c.matchId) && Number(c.decimalOdds || c.odds) >= 1.35)
    .sort((a, b) => Number(b.calibratedProbability ?? b.modelProbability ?? 0) - Number(a.calibratedProbability ?? a.modelProbability ?? 0));
  return pool[0] ?? null;
}

export function addBoldLegToSlip(slip: BuiltSlip, leg: SlipCandidateLeg): BuiltSlip {
  return recalcSlip(slip, [...(slip.legs || []), { ...leg, isBoldLeg: true }]);
}

export function removeBoldLegsFromSlip(slip: BuiltSlip): BuiltSlip {
  const kept = (slip.legs || []).filter((l) => !l.isBoldLeg);
  return recalcSlip(slip, kept.length > 0 ? kept : slip.legs || []);
}

export function makeSlipSafer(slip: BuiltSlip, _candidates?: SlipCandidateLeg[]): BuiltSlip {
  const legs = [...(slip.legs || [])];
  if (legs.length <= 2) return slip;
  legs.sort((a, b) => Number(a.calibratedProbability ?? a.modelProbability ?? 0) - Number(b.calibratedProbability ?? b.modelProbability ?? 0));
  return recalcSlip(slip, legs.slice(1));
}

export function pushSlipOddsUp(slip: BuiltSlip, candidates?: SlipCandidateLeg[]): BuiltSlip {
  const best = pickBestBoldLegToAdd(slip, candidates || []);
  return best ? addBoldLegToSlip(slip, best) : slip;
}
