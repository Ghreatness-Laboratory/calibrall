import { cleanDisplayText } from '@/lib/utils/formatText';
import type { SlipCandidateLeg } from './types';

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

export function formatBuilderComparisonLine(leg: SlipCandidateLeg): string | null {
  if (!legDiffersFromFixtures(leg)) return null;
  const ref = leg.fixturesPickRef;
  if (!ref || !ref.selection) return null;

  const fxSel = cleanDisplayText(ref.selection);
  const fxPct = Math.round(ref.calibratedProbability * 100);
  const bSel = cleanDisplayText(leg.selection);
  const bPct = Math.round(leg.calibratedProbability * 100);
  return `Fixtures: ${fxSel}, ${fxPct}% -> Builder: ${bSel}, ${bPct}%`;
}
