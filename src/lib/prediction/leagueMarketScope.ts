// Lightweight, browser-safe helper for disclosing league market data coverage
// without bundling calibratedParams.json into client components.

export const EXTRA_GOALS_ONLY_MARKET_LABEL = 'Goals & result markets only';

export const EXTRA_GOALS_ONLY_MARKET_DESCRIPTION =
  'Limited match history for this league (no half-time, corners, cards, or referee stats).';

// Canonical keys + aliases for UK_WITH_REF and EURO_NO_REF leagues (from calibratedParams.json)
const FULL_DATA_LEAGUE_CODES = new Set<string>([
  // UK_WITH_REF
  'E0', 'E1', 'E2', 'E3', 'EC', 'SC0', 'SC1', 'SC2', 'SC3',
  // EURO_NO_REF
  'B1', 'D1', 'D2', 'F1', 'F2', 'G1', 'I1', 'I2', 'N1', 'P1', 'SP1', 'SP2', 'T1',
  // Known provider aliases for full-data leagues
  'BL1', 'DED', 'ELC', 'FL1', 'PD', 'PL', 'PPL', 'SA', 'SP', 'TSL',
]);

// Known canonical keys for EXTRA_GOALS_ONLY leagues
export const EXTRA_GOALS_ONLY_LEAGUE_CODES = new Set<string>([
  'ARG', 'AUT', 'BSA', 'CHN', 'DNK', 'FIN', 'IRL', 'JPN',
  'MEX', 'NOR', 'POL', 'ROU', 'RUS', 'SWE', 'SWZ', 'USA',
]);

/**
 * Returns true if the football competition code belongs to EXTRA_GOALS_ONLY
 * (only full-time goals/result/double_chance/handicap/draw/multi_goals markets supported).
 */
export function isExtraGoalsOnlyLeagueCode(compCode?: string | null): boolean {
  if (!compCode) return false;
  let upper = compCode.trim().toUpperCase();
  if (upper.startsWith('COMP_')) upper = upper.slice(5);
  if (!upper) return false;
  if (FULL_DATA_LEAGUE_CODES.has(upper)) return false;
  return true;
}
