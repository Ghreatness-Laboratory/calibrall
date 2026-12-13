import { cleanDisplayText } from '@/lib/utils/formatText';
import type { SlipRiskLevel } from '@/lib/tiers';
import type { SlipCandidateLeg } from './types';

export interface BuilderComparisonContext {
  bandId?: '1.50_to_1.55' | '1.55_to_1.60' | null;
  riskLevel?: SlipRiskLevel;
  targetOdds?: number;
  legsCount?: number;
  mutationAction?: 'make_safer' | 'push_odds_up' | null;
}

export function legDiffersFromFixtures(leg: SlipCandidateLeg): boolean {
  const ref = leg.fixturesPickRef;
  if (!ref || !ref.marketCode) return false;
  if (leg.marketCode !== ref.marketCode) return true;
  if (
    typeof leg.line === 'number' &&
    typeof ref.line === 'number' &&
    Math.abs(leg.line - ref.line) >= 0.01
  ) {
    return true;
  }
  return false;
}

export function resolveSwapSelectionReason(
  leg: SlipCandidateLeg,
  ctx?: BuilderComparisonContext
): string {
  const ref = leg.fixturesPickRef;
  const probDelta = ref
    ? leg.calibratedProbability - ref.calibratedProbability
    : 0;

  if (ctx?.mutationAction === 'make_safer') {
    return 'Safer for this target';
  }
  if (ctx?.bandId === '1.50_to_1.55') {
    return probDelta > 0.01 && (ctx.legsCount ?? 1) >= 2
      ? 'Higher chance for this slip'
      : 'Chosen to reach the 1.50 band';
  }
  if (ctx?.bandId === '1.55_to_1.60') {
    return probDelta > 0.01 && (ctx.legsCount ?? 1) >= 2
      ? 'Higher chance for this slip'
      : 'Chosen to reach the 1.55 band';
  }
  if (probDelta > 0.005) {
    if (ctx?.riskLevel === 'safe') {
      return 'Safer for this target';
    }
    return 'Higher chance for this slip';
  }
  if (ctx?.targetOdds && ctx.targetOdds <= 1.56) {
    return 'Chosen to reach the 1.50 band';
  }
  if (ctx?.targetOdds && ctx.targetOdds <= 1.62) {
    return 'Chosen to reach the 1.55 band';
  }
  return 'Chosen for this target';
}

export function formatBuilderComparisonLine(
  leg: SlipCandidateLeg,
  ctx?: BuilderComparisonContext
): string | null {
  if (!legDiffersFromFixtures(leg)) return null;
  const ref = leg.fixturesPickRef;
  if (!ref || !ref.selection) return null;

  const fxSel = cleanDisplayText(ref.selection);
  const fxPct = Math.round(ref.calibratedProbability * 100);
  const reason = resolveSwapSelectionReason(leg, ctx);
  return `Fixtures pick: ${fxSel}, ${fxPct}%. ${reason}.`;
}

