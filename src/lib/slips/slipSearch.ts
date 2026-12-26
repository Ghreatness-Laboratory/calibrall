import type { BuiltSlip, SlipBuildDiagnostics, SlipCandidateLeg } from './types';

export function searchSlips(
  candidates: SlipCandidateLeg[],
  options?: { targetOdds?: number; maxLegs?: number; exactLegs?: number; style?: string; maxSlips?: number }
): BuiltSlip[] {
  const maxLegs = Math.max(1, Math.min(20, options?.exactLegs ?? options?.maxLegs ?? 5));
  const targetOdds = Math.max(1.2, Number(options?.targetOdds) || 3);
  const pool = [...(candidates || [])]
    .filter((c) => Number(c.decimalOdds || c.odds) >= 1.05)
    .sort((a, b) => Number(b.calibratedProbability ?? b.modelProbability ?? 0) - Number(a.calibratedProbability ?? a.modelProbability ?? 0));

  const seenMatches = new Set<string>();
  const picked: SlipCandidateLeg[] = [];
  let prod = 1;
  for (const leg of pool) {
    if (seenMatches.has(leg.matchId)) continue;
    picked.push(leg);
    seenMatches.add(leg.matchId);
    prod *= Number(leg.decimalOdds || leg.odds) || 1;
    if (picked.length >= maxLegs) break;
    if (!options?.exactLegs && prod >= targetOdds) break;
  }

  if (picked.length === 0) return [];
  const combinedOdds = picked.reduce((acc, l) => acc * (Number(l.decimalOdds || l.odds) || 1), 1);
  const combinedProb = picked.reduce(
    (acc, l) => acc * Math.min(0.99, Math.max(0.01, Number(l.calibratedProbability ?? l.modelProbability) || 0.5)),
    1
  );

  return [
    {
      slipId: `slip_${Date.now()}`,
      variant: options?.style || 'balanced',
      style: options?.style || 'balanced',
      legs: picked,
      combinedOdds: Number(combinedOdds.toFixed(2)),
      estimatedHitChancePct: Number((combinedProb * 100).toFixed(1)),
      honestNotice: 'Probabilities are model estimates based on available data.',
      createdAt: new Date().toISOString(),
    },
  ];
}

export function searchSlipsWithStats(
  candidates: SlipCandidateLeg[],
  options?: any
): { slips: BuiltSlip[]; diagnostics: SlipBuildDiagnostics } {
  const slips = searchSlips(candidates, options);
  const matchCount = new Set((candidates || []).map((c) => c.matchId)).size;
  const maxReachableOdds = (candidates || []).slice(0, 10).reduce((acc, c) => acc * (Number(c.decimalOdds || c.odds) || 1), 1);
  return {
    slips,
    diagnostics: {
      candidateCount: candidates?.length ?? 0,
      matchCount,
      maxReachableOdds: matchCount > 0 ? Number(maxReachableOdds.toFixed(2)) : null,
      minReachableOdds: candidates?.length ? Math.min(...candidates.map((c) => Number(c.decimalOdds || c.odds) || 1)) : null,
      filteredOutReasons: {},
      message: slips.length === 0 ? 'No eligible selections matched your current filters.' : null,
    },
  };
}
