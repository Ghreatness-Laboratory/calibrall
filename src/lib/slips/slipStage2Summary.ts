export const HONEST_SLIP_NOTICE =
  'Probabilities are mathematical estimates, not guarantees. Bookmaker margins reduce expected returns over time.';
export const RESPONSIBLE_GAMBLING_LINE = '18+ · Gamble responsibly';

export function computeBreakEvenPct(odds: number | null | undefined): number {
  const n = Number(odds);
  if (!Number.isFinite(n) || n <= 1) return 0;
  return Number(((100 / n)).toFixed(1));
}

export function getModelHitTone(hitPct: number | null | undefined): 'good' | 'warn' | 'bad' {
  const n = Number(hitPct) || 0;
  if (n >= 45) return 'good';
  if (n >= 22) return 'warn';
  return 'bad';
}

export function getSafeBuilderTargetOdds(odds: number | null | undefined): number {
  const n = Number(odds);
  if (!Number.isFinite(n)) return 3;
  return Math.max(1.5, Math.min(500, Number(n.toFixed(2))));
}

export function marketsContradictOnSameMatch(a: string, b: string): boolean {
  const left = String(a || '').toUpperCase();
  const right = String(b || '').toUpperCase();
  if (!left || !right) return false;
  if (left === 'BTTS_YES' && right === 'BTTS_NO') return true;
  if (left === 'BTTS_NO' && right === 'BTTS_YES') return true;
  if (left.includes('_OVER') && right.includes('_UNDER')) {
    return left.replace('_OVER', '') === right.replace('_UNDER', '');
  }
  if (left.includes('_UNDER') && right.includes('_OVER')) {
    return left.replace('_UNDER', '') === right.replace('_OVER', '');
  }
  return false;
}

export function buildDefaultToggles(legs: any[]): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  (legs || []).forEach((l, idx) => {
    out[String(l?.id || l?.legId || idx)] = true;
  });
  return out;
}

export function computeEffectiveLegStates(legs: any[], toggles: Record<string, boolean>) {
  return (legs || []).map((leg, idx) => {
    const key = String(leg?.id || leg?.legId || idx);
    return {
      key,
      leg,
      included: toggles[key] !== false,
    };
  });
}

export function buildConfirmedLegsFromToggles(legs: any[], toggles: Record<string, boolean>) {
  return computeEffectiveLegStates(legs, toggles)
    .filter((item) => item.included)
    .map((item) => item.leg);
}

export function recomputeSlipSummaryFromToggles(legs: any[], toggles: Record<string, boolean>) {
  const active = buildConfirmedLegsFromToggles(legs, toggles);
  const combinedOdds = active.reduce((acc, l) => acc * Math.max(1.01, Number(l?.decimalOdds || l?.odds) || 1), 1);
  const prob = active.reduce(
    (acc, l) => acc * Math.min(0.99, Math.max(0.01, Number(l?.calibratedProbability ?? l?.modelProbability ?? l?.probability) || 0.5)),
    1
  );
  return {
    activeCount: active.length,
    combinedOdds: active.length ? Number(combinedOdds.toFixed(2)) : 1,
    hitChancePct: active.length ? Number((prob * 100).toFixed(1)) : 0,
    breakEvenPct: active.length ? computeBreakEvenPct(combinedOdds) : 0,
  };
}

export function differsFromCurrentSlip(current: any[], next: any[]): boolean {
  if ((current?.length || 0) !== (next?.length || 0)) return true;
  const setA = new Set((current || []).map((l) => `${l?.matchId}:${l?.marketCode}:${l?.selection}`));
  return (next || []).some((l) => !setA.has(`${l?.matchId}:${l?.marketCode}:${l?.selection}`));
}

export function buildImprovedSlipDiffLines(current: any[], next: any[]): string[] {
  const nextKeys = new Set((next || []).map((l) => `${l?.matchId}:${l?.marketCode}:${l?.selection}`));
  const lines: string[] = [];
  for (const leg of current || []) {
    const key = `${leg?.matchId}:${leg?.marketCode}:${leg?.selection}`;
    if (!nextKeys.has(key)) {
      lines.push(`Removed: ${leg?.matchLabel || ''} - ${leg?.selection || ''}`.trim());
    }
  }
  return lines;
}

export function formatImprovedSlipAsText(slip: any): string {
  const legs = Array.isArray(slip?.legs) ? slip.legs : [];
  const header = `Calibrall Slip (${legs.length} legs · ${Number(slip?.combinedOdds || 1).toFixed(2)}x)`;
  const body = legs.map((l: any, i: number) => `${i + 1}. ${l?.matchLabel || ''} | ${l?.selection || ''}`);
  return [header, ...body, HONEST_SLIP_NOTICE, RESPONSIBLE_GAMBLING_LINE].join('\n');
}
