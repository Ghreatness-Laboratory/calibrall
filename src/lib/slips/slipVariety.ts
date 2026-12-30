// Varies which slip a user sees among options that are almost equally strong.
//
// Rules:
//  - A slip is eligible only if its estimated hit chance is within `tolerancePct` points of the best one.
//    Nobody is given a clearly weaker slip for the sake of variety. Evidence gates are untouched
//    because this only reorders slips that the search has already accepted.
//  - The choice depends on a seed (user + day) and a rotation number (how many builds that user has
//    already made today), so different users get different slips and a rebuild gives a fresh one.
//  - It is not personal advice. It spreads people across equally strong options.

import type { BuiltSlip } from './types';

export const SLIP_VARIETY_TOLERANCE_PCT = 2;

function fnv1a(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function diversifySlips<T extends Pick<BuiltSlip, 'estimatedHitChancePct'>>(
  slips: T[],
  opts: { seed: string; rotation?: number; tolerancePct?: number }
): T[] {
  if (!Array.isArray(slips) || slips.length < 2) return slips;
  const tolerance = opts.tolerancePct ?? SLIP_VARIETY_TOLERANCE_PCT;
  const best = Math.max(...slips.map((s) => Number(s.estimatedHitChancePct) || 0));
  const eligibleIdx: number[] = [];
  slips.forEach((s, i) => {
    if ((Number(s.estimatedHitChancePct) || 0) >= best - tolerance) eligibleIdx.push(i);
  });
  if (eligibleIdx.length < 2) return slips;

  const rotation = Math.max(0, Math.floor(opts.rotation ?? 0));
  const pick = eligibleIdx[(fnv1a(opts.seed) + rotation) % eligibleIdx.length];
  if (pick === 0) return slips;
  return [slips[pick], ...slips.filter((_, i) => i !== pick)];
}
