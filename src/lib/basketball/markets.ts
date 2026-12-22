// CALIBRALL: Basketball Scope, Seasons & Authorized Markets (Strictly No Quarter Markets)

export type BasketballLeague = 'NBA' | 'NCAAB' | 'EUROLEAGUE';

export type BasketballMarketCategory =
  | 'moneyline'
  | 'spread'
  | 'game_total'
  | 'home_total'
  | 'away_total'
  | 'h1_moneyline'
  | 'h1_spread'
  | 'h1_game_total'
  | 'h1_team_total';

export type BasketballMarketFilterGroup =
  | 'ALL'
  | 'moneyline'
  | 'spread'
  | 'game_total'
  | 'team_total'
  | 'h1_total';

export type BasketballMarketCode =
  | 'ML_HOME'
  | 'ML_AWAY'
  | 'SPREAD_HOME'
  | 'SPREAD_AWAY'
  | 'GAME_TOTAL_OVER'
  | 'GAME_TOTAL_UNDER'
  | 'HOME_TOTAL_OVER'
  | 'HOME_TOTAL_UNDER'
  | 'AWAY_TOTAL_OVER'
  | 'AWAY_TOTAL_UNDER'
  | 'H1_ML_HOME'
  | 'H1_ML_AWAY'
  | 'H1_SPREAD_HOME'
  | 'H1_SPREAD_AWAY'
  | 'H1_TOTAL_OVER'
  | 'H1_TOTAL_UNDER'
  | 'H1_HOME_TOTAL_OVER'
  | 'H1_HOME_TOTAL_UNDER'
  | 'H1_AWAY_TOTAL_OVER'
  | 'H1_AWAY_TOTAL_UNDER';

export interface BasketballMarketSpec {
  code: BasketballMarketCode;
  category: BasketballMarketCategory;
  label: string;
  requiresHalfScores: boolean;
}

export const BASKETBALL_ALL_CATEGORIES: BasketballMarketCategory[] = [
  'moneyline',
  'spread',
  'game_total',
  'home_total',
  'away_total',
  'h1_moneyline',
  'h1_spread',
  'h1_game_total',
  'h1_team_total',
];

export const BASKETBALL_CATEGORY_LABELS: Record<BasketballMarketCategory, string> = {
  moneyline: 'Moneyline',
  spread: 'Spread',
  game_total: 'Game total',
  home_total: 'Home team total',
  away_total: 'Away team total',
  h1_moneyline: '1st half moneyline',
  h1_spread: '1st half spread',
  h1_game_total: '1st half game total',
  h1_team_total: '1st half team total',
};

export const BASKETBALL_AUTHORIZED_MARKETS: BasketballMarketSpec[] = [
  { code: 'ML_HOME', category: 'moneyline', label: 'Moneyline home win', requiresHalfScores: false },
  { code: 'ML_AWAY', category: 'moneyline', label: 'Moneyline away win', requiresHalfScores: false },
  { code: 'SPREAD_HOME', category: 'spread', label: 'Spread home handicap', requiresHalfScores: false },
  { code: 'SPREAD_AWAY', category: 'spread', label: 'Spread away handicap', requiresHalfScores: false },
  { code: 'GAME_TOTAL_OVER', category: 'game_total', label: 'Game total over', requiresHalfScores: false },
  { code: 'GAME_TOTAL_UNDER', category: 'game_total', label: 'Game total under', requiresHalfScores: false },
  { code: 'HOME_TOTAL_OVER', category: 'home_total', label: 'Home team total over', requiresHalfScores: false },
  { code: 'HOME_TOTAL_UNDER', category: 'home_total', label: 'Home team total under', requiresHalfScores: false },
  { code: 'AWAY_TOTAL_OVER', category: 'away_total', label: 'Away team total over', requiresHalfScores: false },
  { code: 'AWAY_TOTAL_UNDER', category: 'away_total', label: 'Away team total under', requiresHalfScores: false },
  { code: 'H1_ML_HOME', category: 'h1_moneyline', label: '1st half moneyline home', requiresHalfScores: true },
  { code: 'H1_ML_AWAY', category: 'h1_moneyline', label: '1st half moneyline away', requiresHalfScores: true },
  { code: 'H1_SPREAD_HOME', category: 'h1_spread', label: '1st half spread home', requiresHalfScores: true },
  { code: 'H1_SPREAD_AWAY', category: 'h1_spread', label: '1st half spread away', requiresHalfScores: true },
  { code: 'H1_TOTAL_OVER', category: 'h1_game_total', label: '1st half game total over', requiresHalfScores: true },
  { code: 'H1_TOTAL_UNDER', category: 'h1_game_total', label: '1st half game total under', requiresHalfScores: true },
  { code: 'H1_HOME_TOTAL_OVER', category: 'h1_team_total', label: '1st half home team total over', requiresHalfScores: true },
  { code: 'H1_HOME_TOTAL_UNDER', category: 'h1_team_total', label: '1st half home team total under', requiresHalfScores: true },
  { code: 'H1_AWAY_TOTAL_OVER', category: 'h1_team_total', label: '1st half away team total over', requiresHalfScores: true },
  { code: 'H1_AWAY_TOTAL_UNDER', category: 'h1_team_total', label: '1st half away team total under', requiresHalfScores: true },
];

export function isHalfScoreBasketballCategory(cat: BasketballMarketCategory | string): boolean {
  return (
    cat === 'h1_moneyline' ||
    cat === 'h1_spread' ||
    cat === 'h1_game_total' ||
    cat === 'h1_team_total'
  );
}

export function basketballCategoryMatchesFilter(
  cat: BasketballMarketCategory,
  filter: BasketballMarketFilterGroup
): boolean {
  if (filter === 'ALL') return true;
  if (filter === 'moneyline') return cat === 'moneyline';
  if (filter === 'spread') return cat === 'spread';
  if (filter === 'game_total') return cat === 'game_total';
  if (filter === 'team_total') return cat === 'home_total' || cat === 'away_total';
  if (filter === 'h1_total') return isHalfScoreBasketballCategory(cat);
  return true;
}

export const CURRENT_BASKETBALL_SEASON = '2026-27';

export const BASKETBALL_LEAGUE_SEASONS: Record<BasketballLeague, string[]> = {
  NBA: [
    '2018-19',
    '2019-20',
    '2020-21',
    '2021-22',
    '2022-23',
    '2023-24',
    '2024-25',
    '2025-26',
    '2026-27',
  ],
  NCAAB: [
    '2022-23',
    '2023-24',
    '2024-25',
    '2025-26',
    '2026-27',
  ],
  EUROLEAGUE: [
    '2018-19',
    '2019-20',
    '2020-21',
    '2021-22',
    '2022-23',
    '2023-24',
    '2024-25',
    '2025-26',
    '2026-27',
  ],
};

export interface BasketballBackfillItem {
  sport: 'basketball';
  league: BasketballLeague;
  season: string;
  source: 'hoopr' | 'espn' | 'euroleague';
  description: string;
}

export function generateBasketballBackfillCallList(): BasketballBackfillItem[] {
  const items: BasketballBackfillItem[] = [];

  for (const season of BASKETBALL_LEAGUE_SEASONS.NBA) {
    items.push({
      sport: 'basketball',
      league: 'NBA',
      season,
      source: 'hoopr',
      description: `NBA ${season} schedule & quarter scores (hoopR-nba-data)`,
    });
  }
  items.push({
    sport: 'basketball',
    league: 'NBA',
    season: CURRENT_BASKETBALL_SEASON,
    source: 'espn',
    description: `NBA ${CURRENT_BASKETBALL_SEASON} current-season scoreboard gap-fill (ESPN)`,
  });

  for (const season of BASKETBALL_LEAGUE_SEASONS.NCAAB) {
    items.push({
      sport: 'basketball',
      league: 'NCAAB',
      season,
      source: 'hoopr',
      description: `NCAAB D1-vs-D1 ${season} schedule & half scores (hoopR-mbb-data)`,
    });
  }
  items.push({
    sport: 'basketball',
    league: 'NCAAB',
    season: CURRENT_BASKETBALL_SEASON,
    source: 'espn',
    description: `NCAAB D1-vs-D1 ${CURRENT_BASKETBALL_SEASON} current-season scoreboard gap-fill (ESPN)`,
  });

  for (const season of BASKETBALL_LEAGUE_SEASONS.EUROLEAGUE) {
    items.push({
      sport: 'basketball',
      league: 'EUROLEAGUE',
      season,
      source: 'euroleague',
      description: `EuroLeague ${season} regular season & playoffs (Official API v2)`,
    });
  }

  return items;
}

export function seasonLabelToHoopRYear(season: string): number | null {
  const m = season.match(/^(\d{4})-(\d{2})$/);
  if (!m) return null;
  const startYear = parseInt(m[1], 10);
  return startYear + 1;
}

export function seasonLabelToEuroLeagueCode(season: string): string | null {
  const m = season.match(/^(\d{4})-(\d{2})$/);
  if (!m) return null;
  return `E${m[1]}`;
}
