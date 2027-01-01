// CALIBRALL: Experimental options shown next to (never instead of) the headline pick.
// Goal runs and shots are not allowed to be the headline pick yet (see marketGating.ts).
// This lists the ones that still clear the SAME probability gates the engine already uses,
// so nothing is lowered: goal runs need 60% calibrated, shots need 70% plus a positive
// walk-forward result and a real edge over the league base rate.

import type { MarketPrediction } from '@/types';

export const EXPERIMENTAL_GOAL_RUNS_MIN_PROB = 0.6;
export const EXPERIMENTAL_SHOTS_MIN_PROB = 0.7;
export const EXPERIMENTAL_MAX_OPTIONS = 3;

const SHOTS_CATEGORIES = new Set(['total_shots', 'team_shots', 'total_sot', 'team_sot']);

type Candidate = Pick<
  MarketPrediction,
  | 'id'
  | 'marketCode'
  | 'marketCategory'
  | 'optionType'
  | 'calibratedProbability'
  | 'modelProbability'
  | 'sanityTripwire'
  | 'isGenericPick'
  | 'edgeOverBaseline'
  | 'evidence'
  | 'isTopPick'
>;

function prob(p: Candidate): number {
  return Number(p.calibratedProbability ?? p.modelProbability ?? 0);
}

function kindOf(p: Candidate): 'goal_runs' | 'shots' | null {
  const cat = String(p.marketCategory || '');
  const code = String(p.marketCode || '').toUpperCase();
  if (cat === 'goal_runs' || p.optionType === 'goal_runs' || code.startsWith('GOAL_RUN_')) return 'goal_runs';
  if (SHOTS_CATEGORIES.has(cat)) return 'shots';
  return null;
}

/** Group key so we show the best option per question (for example "3 goals in a row"), not every line. */
function groupKey(p: Candidate, kind: 'goal_runs' | 'shots'): string {
  const code = String(p.marketCode || '').toUpperCase();
  if (kind === 'goal_runs') return code.replace(/_(YES|NO)$/, '');
  return String(p.marketCategory || code);
}

export function selectExperimentalOptions<T extends Candidate>(
  predictions: T[] | undefined | null,
  topPick?: { id?: string; marketCode?: string } | null
): T[] {
  if (!Array.isArray(predictions)) return [];
  const best = new Map<string, T>();
  for (const p of predictions) {
    const kind = kindOf(p);
    if (!kind) continue;
    if (topPick && (p.id === topPick.id || p.marketCode === topPick.marketCode)) continue;
    if (p.sanityTripwire) continue;
    const pr = prob(p);
    if (kind === 'goal_runs') {
      if (pr < EXPERIMENTAL_GOAL_RUNS_MIN_PROB) continue;
    } else {
      if (pr < EXPERIMENTAL_SHOTS_MIN_PROB) continue;
      if (p.isGenericPick) continue;
      if ((p.edgeOverBaseline ?? 0) <= 0.01) continue;
      if (!p.evidence?.walkForwardValidation?.allowed) continue;
    }
    const key = `${kind}:${groupKey(p, kind)}`;
    const cur = best.get(key);
    if (!cur || pr > prob(cur)) best.set(key, p);
  }
  return Array.from(best.values())
    .sort((a, b) => prob(b) - prob(a))
    .slice(0, EXPERIMENTAL_MAX_OPTIONS);
}
