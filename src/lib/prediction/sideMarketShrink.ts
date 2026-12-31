// CALIBRALL: Modest correction for markets that audits showed were over-confident.
//
// Audit of settled picks, 3 to 30 December 2026 (owner's export):
//   Asian handicap picks:       said 75.1%, won 65.3% (67 picks)
//   "Team X most corners" picks: said 77.3%, won 60.0% (15 picks)
// Both are side-versus-side markets. Samples are small, so the correction is a
// partial one (about 40 to 50 percent of the observed gap), pulling the probability
// toward 50 percent. The 70 percent gate itself is not changed: weaker picks simply
// fall below it. Review again once there are 100+ settled picks per market.

export const SIDE_MARKET_SHRINK_AH = 0.85;
export const SIDE_MARKET_SHRINK_CORNERS_1X2 = 0.8;

export function sideMarketShrinkFactor(marketCode: string): number {
  const code = String(marketCode || '').toUpperCase();
  if (code.startsWith('AH_')) return SIDE_MARKET_SHRINK_AH;
  if (code === 'CORNERS_1X2_HOME' || code === 'CORNERS_1X2_AWAY') return SIDE_MARKET_SHRINK_CORNERS_1X2;
  return 1;
}

export function applySideMarketShrink(marketCode: string, probability: number): number {
  const k = sideMarketShrinkFactor(marketCode);
  if (k === 1 || !Number.isFinite(probability)) return probability;
  return 0.5 + (probability - 0.5) * k;
}
