import { MarketCategory, SupportedOptionType } from '@/types';
import { isDisabledForMarketFinder } from '@/lib/markets';
import { isOptionTypeEnabled } from '@/lib/prediction/marketCatalog';
import { cleanDisplayText } from '@/lib/utils/formatText';
import {
  SHOTS_PLAIN_ENGLISH,
  SOT_PLAIN_ENGLISH,
  TEAM_SOT_LINES,
  TOTAL_SHOTS_LINES,
  TOTAL_SOT_LINES,
} from '@/lib/prediction/shotsModel';

export interface MarketFinderVariant {
  marketCode: string;
  label: string;
  shortLabel: string;
  familyId: string;
  optionType: SupportedOptionType;
  marketCategory: MarketCategory;
  line?: number;
  period: string;
  multiGoalsScope?: 'full_match' | 'home' | 'away' | 'first_half';
  isExperimental?: boolean;
  isValidated?: boolean;
  validationLabel?: string;
  validationBss?: number;
}

export interface MarketFinderFamily {
  id: string;
  label: string;
  description: string;
  defaultMarketCode: string;
  isExperimental?: boolean;
  isValidated?: boolean;
  validationLabel?: string;
  validationBss?: number;
  variants: MarketFinderVariant[];
}

export interface MarketFinderSuggestedMarket {
  familyId: string;
  marketCode: string;
  label: string;
  shortLabel: string;
  qualifyingCount: number;
  bss: number;
}

export interface MarketEvidenceSummary {
  badge: string;
  detail: string;
  hasMarketPriceBenchmark: boolean;
  isSpeculativeOnly: boolean;
  isExperimental: boolean;
}

const HIDDEN_MARKET_PATTERNS = [
  /1H_CORNER/i,
  /FIRST_HALF_CORNER/i,
  /OFFSIDE/i,
  /TACKLE/i,
  /CORNER_HANDICAP/i,
  /BOOKING_POINTS/i,
  /GOAL_BOUNDS/i,
  /TEAM_GOAL_BOUNDS/i,
  /WIN_DRAW_COMBO/i,
];

export function isHiddenOrUnsupportedMarketCode(marketCode: string): boolean {
  const code = String(marketCode || '').trim().toUpperCase();
  if (!code) return true;
  if (isDisabledForMarketFinder({ marketCode: code })) return true;
  if (HIDDEN_MARKET_PATTERNS.some((re) => re.test(code))) return true;
  return false;
}

function makeAhVariants(): MarketFinderVariant[] {
  const lines = [-1.5, -1.25, -1.0, -0.75, -0.5, -0.25, 0.0, 0.25, 0.5, 0.75, 1.0, 1.25, 1.5];
  const out: MarketFinderVariant[] = [];
  for (const side of ['HOME', 'AWAY'] as const) {
    const sideWord = side === 'HOME' ? 'Home' : 'Away';
    for (const line of lines) {
      const codePrefix = line >= 0 ? `P${line}` : `M${Math.abs(line)}`;
      const marketCode = `AH_${side}_${codePrefix}`.replace('.', '_');
      const lineText =
        line === 0
          ? '0.0 (level)'
          : line > 0
          ? `+${line}`
          : `minus ${Math.abs(line)}`;
      out.push({
        marketCode,
        label: cleanDisplayText(`${sideWord} ${lineText}`),
        shortLabel: cleanDisplayText(`${sideWord} ${lineText}`),
        familyId: 'handicaps',
        optionType: 'asian_handicap',
        marketCategory: 'handicap',
        line,
        period: 'Regular time',
      });
    }
  }
  return out;
}

const RAW_MARKET_FINDER_FAMILIES: MarketFinderFamily[] = [
  {
    id: 'goals',
    label: 'Goals totals',
    description: 'Combined regular time goals over or under half goal lines.',
    defaultMarketCode: 'TOTAL_GOALS_O15',
    variants: [
      {
        marketCode: 'TOTAL_GOALS_O15',
        label: 'Over 1.5 goals',
        shortLabel: 'Over 1.5',
        familyId: 'goals',
        optionType: 'over_under_goals',
        marketCategory: 'total_goals',
        line: 1.5,
        period: 'Regular time',
      },
      {
        marketCode: 'TOTAL_GOALS_O25',
        label: 'Over 2.5 goals',
        shortLabel: 'Over 2.5',
        familyId: 'goals',
        optionType: 'over_under_goals',
        marketCategory: 'total_goals',
        line: 2.5,
        period: 'Regular time',
      },
      {
        marketCode: 'TOTAL_GOALS_O05',
        label: 'Over 0.5 goals',
        shortLabel: 'Over 0.5',
        familyId: 'goals',
        optionType: 'over_under_goals',
        marketCategory: 'total_goals',
        line: 0.5,
        period: 'Regular time',
      },
      {
        marketCode: 'TOTAL_GOALS_O35',
        label: 'Over 3.5 goals',
        shortLabel: 'Over 3.5',
        familyId: 'goals',
        optionType: 'over_under_goals',
        marketCategory: 'total_goals',
        line: 3.5,
        period: 'Regular time',
      },
      {
        marketCode: 'TOTAL_GOALS_O45',
        label: 'Over 4.5 goals',
        shortLabel: 'Over 4.5',
        familyId: 'goals',
        optionType: 'over_under_goals',
        marketCategory: 'total_goals',
        line: 4.5,
        period: 'Regular time',
      },
      {
        marketCode: 'TOTAL_GOALS_U15',
        label: 'Under 1.5 goals',
        shortLabel: 'Under 1.5',
        familyId: 'goals',
        optionType: 'over_under_goals',
        marketCategory: 'total_goals',
        line: 1.5,
        period: 'Regular time',
      },
      {
        marketCode: 'TOTAL_GOALS_U25',
        label: 'Under 2.5 goals',
        shortLabel: 'Under 2.5',
        familyId: 'goals',
        optionType: 'over_under_goals',
        marketCategory: 'total_goals',
        line: 2.5,
        period: 'Regular time',
      },
      {
        marketCode: 'TOTAL_GOALS_U35',
        label: 'Under 3.5 goals',
        shortLabel: 'Under 3.5',
        familyId: 'goals',
        optionType: 'over_under_goals',
        marketCategory: 'total_goals',
        line: 3.5,
        period: 'Regular time',
      },
      {
        marketCode: 'TOTAL_GOALS_U45',
        label: 'Under 4.5 goals',
        shortLabel: 'Under 4.5',
        familyId: 'goals',
        optionType: 'over_under_goals',
        marketCategory: 'total_goals',
        line: 4.5,
        period: 'Regular time',
      },
    ],
  },
  {
    id: 'goal_in_both_halves',
    label: 'Goal in both halves',
    description: 'At least one goal in each half or at least one goalless half.',
    defaultMarketCode: 'GIBH_YES',
    variants: [
      {
        marketCode: 'GIBH_YES',
        label: 'Goal in both halves: Yes',
        shortLabel: 'Yes',
        familyId: 'goal_in_both_halves',
        optionType: 'first_half_goals',
        marketCategory: 'half_time',
        period: 'Full time',
      },
      {
        marketCode: 'GIBH_NO',
        label: 'Goal in both halves: No',
        shortLabel: 'No',
        familyId: 'goal_in_both_halves',
        optionType: 'first_half_goals',
        marketCategory: 'half_time',
        period: 'Full time',
      },
    ],
  },
  {
    id: 'double_chance',
    label: 'Double chance',
    description: 'Two of the three regular time outcomes covered on one line.',
    defaultMarketCode: 'DC_1X',
    variants: [
      {
        marketCode: 'DC_1X',
        label: '1X (Home win or draw)',
        shortLabel: '1X',
        familyId: 'double_chance',
        optionType: 'double_chance',
        marketCategory: 'double_chance',
        period: 'Regular time',
      },
      {
        marketCode: 'DC_X2',
        label: 'X2 (Away win or draw)',
        shortLabel: 'X2',
        familyId: 'double_chance',
        optionType: 'double_chance',
        marketCategory: 'double_chance',
        period: 'Regular time',
      },
      {
        marketCode: 'DC_12',
        label: '12 (Home or away win)',
        shortLabel: '12',
        familyId: 'double_chance',
        optionType: 'double_chance',
        marketCategory: 'double_chance',
        period: 'Regular time',
      },
    ],
  },
  {
    id: 'draw',
    label: 'Draw',
    description: 'Full time, 2nd half, corners, and combo draw options. Markets only.',
    defaultMarketCode: '1X2_DRAW',
    variants: [
      {
        marketCode: '1X2_DRAW',
        label: 'Draw (X)',
        shortLabel: 'Draw (X)',
        familyId: 'draw',
        optionType: 'draw',
        marketCategory: 'match_result',
        period: 'Regular time',
      },
      {
        marketCode: '2H_RESULT_DRAW',
        label: '2nd half result: Draw',
        shortLabel: '2H Draw',
        familyId: 'draw',
        optionType: 'second_half_result',
        marketCategory: 'half_time',
        period: '2nd half',
      },
      {
        marketCode: 'CORNERS_1X2_DRAW',
        label: 'Corners 1X2: Equal corners',
        shortLabel: 'Equal corners',
        familyId: 'draw',
        optionType: 'corners',
        marketCategory: 'total_corners',
        period: 'Regular time',
      },
      {
        marketCode: 'COMBO_DRAW_OR_O25',
        label: 'Draw or Over 2.5 goals',
        shortLabel: 'Draw or O2.5',
        familyId: 'draw',
        optionType: 'double_chance',
        marketCategory: 'combos',
        line: 2.5,
        period: 'Regular time',
      },
    ],
  },
  {
    id: 'draw_no_bet',
    label: 'Draw no bet (DNB)',
    description: 'Stake refunded on a regular time draw. Substitute only market in Markets.',
    defaultMarketCode: 'DNB_HOME',
    variants: [
      {
        marketCode: 'DNB_HOME',
        label: 'Home draw no bet (DNB)',
        shortLabel: 'Home DNB',
        familyId: 'draw_no_bet',
        optionType: 'draw_no_bet',
        marketCategory: 'draw_no_bet',
        period: 'Regular time',
      },
      {
        marketCode: 'DNB_AWAY',
        label: 'Away draw no bet (DNB)',
        shortLabel: 'Away DNB',
        familyId: 'draw_no_bet',
        optionType: 'draw_no_bet',
        marketCategory: 'draw_no_bet',
        period: 'Regular time',
      },
    ],
  },
  {
    id: 'btts',
    label: 'BTTS and goal combos',
    description: 'Both teams to score and combined over or under 2.5 options.',
    defaultMarketCode: 'BTTS_YES',
    variants: [
      {
        marketCode: 'BTTS_YES',
        label: 'BTTS: Yes',
        shortLabel: 'BTTS Yes',
        familyId: 'btts',
        optionType: 'both_teams_to_score',
        marketCategory: 'btts',
        period: 'Regular time',
      },
      {
        marketCode: 'BTTS_NO',
        label: 'BTTS: No',
        shortLabel: 'BTTS No',
        familyId: 'btts',
        optionType: 'both_teams_to_score',
        marketCategory: 'btts',
        period: 'Regular time',
      },
      {
        marketCode: 'COMBO_BTTS_YES_O25',
        label: 'Over 2.5 goals and BTTS Yes',
        shortLabel: 'O2.5 & BTTS Yes',
        familyId: 'btts',
        optionType: 'both_teams_to_score',
        marketCategory: 'combos',
        line: 2.5,
        period: 'Regular time',
      },
      {
        marketCode: 'COMBO_BTTS_NO_U25',
        label: 'Under 2.5 goals and BTTS No',
        shortLabel: 'U2.5 & BTTS No',
        familyId: 'btts',
        optionType: 'both_teams_to_score',
        marketCategory: 'combos',
        line: 2.5,
        period: 'Regular time',
      },
      {
        marketCode: 'COMBO_DRAW_OR_O25',
        label: 'Draw or Over 2.5 goals',
        shortLabel: 'Draw or O2.5',
        familyId: 'btts',
        optionType: 'double_chance',
        marketCategory: 'combos',
        line: 2.5,
        period: 'Regular time',
      },
    ],
  },
  {
    id: 'results',
    label: 'Match result (1X2)',
    description: 'Regular time full match winner or draw.',
    defaultMarketCode: '1X2_HOME',
    variants: [
      {
        marketCode: '1X2_HOME',
        label: 'Home win (1)',
        shortLabel: 'Home (1)',
        familyId: 'results',
        optionType: 'win',
        marketCategory: 'match_result',
        period: 'Regular time',
      },
      {
        marketCode: '1X2_DRAW',
        label: 'Draw (X)',
        shortLabel: 'Draw (X)',
        familyId: 'results',
        optionType: 'draw',
        marketCategory: 'match_result',
        period: 'Regular time',
      },
      {
        marketCode: '1X2_AWAY',
        label: 'Away win (2)',
        shortLabel: 'Away (2)',
        familyId: 'results',
        optionType: 'win',
        marketCategory: 'match_result',
        period: 'Regular time',
      },
    ],
  },
  {
    id: 'handicaps',
    label: 'Asian handicap',
    description: 'Goal spread handicaps from minus 1.5 to +1.5 on either side.',
    defaultMarketCode: 'AH_HOME_M0_5',
    variants: makeAhVariants(),
  },
  {
    id: 'team_goals',
    label: 'Team goals',
    description: 'Home or away regular time team goal lines.',
    defaultMarketCode: 'TEAM_GOALS_HOME_O15',
    variants: [
      { marketCode: 'TEAM_GOALS_HOME_O05', label: 'Home team Over 0.5 goals', shortLabel: 'Home O0.5', familyId: 'team_goals', optionType: 'over_under_goals', marketCategory: 'team_goals', line: 0.5, period: 'Regular time' },
      { marketCode: 'TEAM_GOALS_HOME_O15', label: 'Home team Over 1.5 goals', shortLabel: 'Home O1.5', familyId: 'team_goals', optionType: 'over_under_goals', marketCategory: 'team_goals', line: 1.5, period: 'Regular time' },
      { marketCode: 'TEAM_GOALS_HOME_O25', label: 'Home team Over 2.5 goals', shortLabel: 'Home O2.5', familyId: 'team_goals', optionType: 'over_under_goals', marketCategory: 'team_goals', line: 2.5, period: 'Regular time' },
      { marketCode: 'TEAM_GOALS_HOME_U05', label: 'Home team Under 0.5 goals', shortLabel: 'Home U0.5', familyId: 'team_goals', optionType: 'over_under_goals', marketCategory: 'team_goals', line: 0.5, period: 'Regular time' },
      { marketCode: 'TEAM_GOALS_HOME_U15', label: 'Home team Under 1.5 goals', shortLabel: 'Home U1.5', familyId: 'team_goals', optionType: 'over_under_goals', marketCategory: 'team_goals', line: 1.5, period: 'Regular time' },
      { marketCode: 'TEAM_GOALS_HOME_U25', label: 'Home team Under 2.5 goals', shortLabel: 'Home U2.5', familyId: 'team_goals', optionType: 'over_under_goals', marketCategory: 'team_goals', line: 2.5, period: 'Regular time' },
      { marketCode: 'TEAM_GOALS_AWAY_O05', label: 'Away team Over 0.5 goals', shortLabel: 'Away O0.5', familyId: 'team_goals', optionType: 'over_under_goals', marketCategory: 'team_goals', line: 0.5, period: 'Regular time' },
      { marketCode: 'TEAM_GOALS_AWAY_O15', label: 'Away team Over 1.5 goals', shortLabel: 'Away O1.5', familyId: 'team_goals', optionType: 'over_under_goals', marketCategory: 'team_goals', line: 1.5, period: 'Regular time' },
      { marketCode: 'TEAM_GOALS_AWAY_O25', label: 'Away team Over 2.5 goals', shortLabel: 'Away O2.5', familyId: 'team_goals', optionType: 'over_under_goals', marketCategory: 'team_goals', line: 2.5, period: 'Regular time' },
      { marketCode: 'TEAM_GOALS_AWAY_U05', label: 'Away team Under 0.5 goals', shortLabel: 'Away U0.5', familyId: 'team_goals', optionType: 'over_under_goals', marketCategory: 'team_goals', line: 0.5, period: 'Regular time' },
      { marketCode: 'TEAM_GOALS_AWAY_U15', label: 'Away team Under 1.5 goals', shortLabel: 'Away U1.5', familyId: 'team_goals', optionType: 'over_under_goals', marketCategory: 'team_goals', line: 1.5, period: 'Regular time' },
      { marketCode: 'TEAM_GOALS_AWAY_U25', label: 'Away team Under 2.5 goals', shortLabel: 'Away U2.5', familyId: 'team_goals', optionType: 'over_under_goals', marketCategory: 'team_goals', line: 2.5, period: 'Regular time' },
    ],
  },
  {
    id: 'any_team_goals',
    label: 'Any team 2+ or 3+ goals',
    description: 'Whether either side reaches at least 2 or 3 goals in 90 minutes.',
    defaultMarketCode: 'ANY_TEAM_2PLUS_YES',
    variants: [
      { marketCode: 'ANY_TEAM_2PLUS_YES', label: 'Any team 2+ goals: Yes', shortLabel: '2+ goals Yes', familyId: 'any_team_goals', optionType: 'over_under_goals', marketCategory: 'total_goals', line: 2, period: 'Regular time' },
      { marketCode: 'ANY_TEAM_2PLUS_NO', label: 'Any team 2+ goals: No', shortLabel: '2+ goals No', familyId: 'any_team_goals', optionType: 'over_under_goals', marketCategory: 'total_goals', line: 2, period: 'Regular time' },
      { marketCode: 'ANY_TEAM_3PLUS_YES', label: 'Any team 3+ goals: Yes', shortLabel: '3+ goals Yes', familyId: 'any_team_goals', optionType: 'over_under_goals', marketCategory: 'total_goals', line: 3, period: 'Regular time' },
      { marketCode: 'ANY_TEAM_3PLUS_NO', label: 'Any team 3+ goals: No', shortLabel: '3+ goals No', familyId: 'any_team_goals', optionType: 'over_under_goals', marketCategory: 'total_goals', line: 3, period: 'Regular time' },
    ],
  },
  {
    id: 'multi_goals',
    label: 'Multi goals ranges',
    description: 'Exact regular time and 1st half goal bands.',
    defaultMarketCode: 'MULTI_GOALS_1_3',
    variants: [
      { marketCode: 'MULTI_GOALS_1_2', label: 'Match multi goals 1 to 2', shortLabel: '1 to 2', familyId: 'multi_goals', optionType: 'multi_goals', marketCategory: 'multi_goals', period: 'Regular time', multiGoalsScope: 'full_match' },
      { marketCode: 'MULTI_GOALS_1_3', label: 'Match multi goals 1 to 3', shortLabel: '1 to 3', familyId: 'multi_goals', optionType: 'multi_goals', marketCategory: 'multi_goals', period: 'Regular time', multiGoalsScope: 'full_match' },
      { marketCode: 'MULTI_GOALS_1_4', label: 'Match multi goals 1 to 4', shortLabel: '1 to 4', familyId: 'multi_goals', optionType: 'multi_goals', marketCategory: 'multi_goals', period: 'Regular time', multiGoalsScope: 'full_match' },
      { marketCode: 'MULTI_GOALS_1_5', label: 'Match multi goals 1 to 5', shortLabel: '1 to 5', familyId: 'multi_goals', optionType: 'multi_goals', marketCategory: 'multi_goals', period: 'Regular time', multiGoalsScope: 'full_match' },
      { marketCode: 'MULTI_GOALS_2_3', label: 'Match multi goals 2 to 3', shortLabel: '2 to 3', familyId: 'multi_goals', optionType: 'multi_goals', marketCategory: 'multi_goals', period: 'Regular time', multiGoalsScope: 'full_match' },
      { marketCode: 'MULTI_GOALS_2_4', label: 'Match multi goals 2 to 4', shortLabel: '2 to 4', familyId: 'multi_goals', optionType: 'multi_goals', marketCategory: 'multi_goals', period: 'Regular time', multiGoalsScope: 'full_match' },
      { marketCode: 'MULTI_GOALS_2_5', label: 'Match multi goals 2 to 5', shortLabel: '2 to 5', familyId: 'multi_goals', optionType: 'multi_goals', marketCategory: 'multi_goals', period: 'Regular time', multiGoalsScope: 'full_match' },
      { marketCode: 'MULTI_GOALS_2_6', label: 'Match multi goals 2 to 6', shortLabel: '2 to 6', familyId: 'multi_goals', optionType: 'multi_goals', marketCategory: 'multi_goals', period: 'Regular time', multiGoalsScope: 'full_match' },
      { marketCode: 'MULTI_GOALS_3_4', label: 'Match multi goals 3 to 4', shortLabel: '3 to 4', familyId: 'multi_goals', optionType: 'multi_goals', marketCategory: 'multi_goals', period: 'Regular time', multiGoalsScope: 'full_match' },
      { marketCode: 'MULTI_GOALS_3_5', label: 'Match multi goals 3 to 5', shortLabel: '3 to 5', familyId: 'multi_goals', optionType: 'multi_goals', marketCategory: 'multi_goals', period: 'Regular time', multiGoalsScope: 'full_match' },
      { marketCode: 'MULTI_GOALS_3_6', label: 'Match multi goals 3 to 6', shortLabel: '3 to 6', familyId: 'multi_goals', optionType: 'multi_goals', marketCategory: 'multi_goals', period: 'Regular time', multiGoalsScope: 'full_match' },
      { marketCode: 'MULTI_GOALS_4_6', label: 'Match multi goals 4 to 6', shortLabel: '4 to 6', familyId: 'multi_goals', optionType: 'multi_goals', marketCategory: 'multi_goals', period: 'Regular time', multiGoalsScope: 'full_match' },
      { marketCode: 'TEAM_MULTI_GOALS_HOME_0_1', label: 'Home multi goals 0 to 1', shortLabel: 'Home 0 to 1', familyId: 'multi_goals', optionType: 'team_multi_goals', marketCategory: 'multi_goals', period: 'Regular time', multiGoalsScope: 'home' },
      { marketCode: 'TEAM_MULTI_GOALS_HOME_1_2', label: 'Home multi goals 1 to 2', shortLabel: 'Home 1 to 2', familyId: 'multi_goals', optionType: 'team_multi_goals', marketCategory: 'multi_goals', period: 'Regular time', multiGoalsScope: 'home' },
      { marketCode: 'TEAM_MULTI_GOALS_HOME_1_3', label: 'Home multi goals 1 to 3', shortLabel: 'Home 1 to 3', familyId: 'multi_goals', optionType: 'team_multi_goals', marketCategory: 'multi_goals', period: 'Regular time', multiGoalsScope: 'home' },
      { marketCode: 'TEAM_MULTI_GOALS_HOME_2_3', label: 'Home multi goals 2 to 3', shortLabel: 'Home 2 to 3', familyId: 'multi_goals', optionType: 'team_multi_goals', marketCategory: 'multi_goals', period: 'Regular time', multiGoalsScope: 'home' },
      { marketCode: 'TEAM_MULTI_GOALS_AWAY_0_1', label: 'Away multi goals 0 to 1', shortLabel: 'Away 0 to 1', familyId: 'multi_goals', optionType: 'team_multi_goals', marketCategory: 'multi_goals', period: 'Regular time', multiGoalsScope: 'away' },
      { marketCode: 'TEAM_MULTI_GOALS_AWAY_1_2', label: 'Away multi goals 1 to 2', shortLabel: 'Away 1 to 2', familyId: 'multi_goals', optionType: 'team_multi_goals', marketCategory: 'multi_goals', period: 'Regular time', multiGoalsScope: 'away' },
      { marketCode: 'TEAM_MULTI_GOALS_AWAY_1_3', label: 'Away multi goals 1 to 3', shortLabel: 'Away 1 to 3', familyId: 'multi_goals', optionType: 'team_multi_goals', marketCategory: 'multi_goals', period: 'Regular time', multiGoalsScope: 'away' },
      { marketCode: 'TEAM_MULTI_GOALS_AWAY_2_3', label: 'Away multi goals 2 to 3', shortLabel: 'Away 2 to 3', familyId: 'multi_goals', optionType: 'team_multi_goals', marketCategory: 'multi_goals', period: 'Regular time', multiGoalsScope: 'away' },
      { marketCode: 'FH_MULTI_GOALS_0_1', label: '1st half multi goals 0 to 1', shortLabel: '1H 0 to 1', familyId: 'multi_goals', optionType: 'first_half_multi_goals', marketCategory: 'multi_goals', period: '1st half', multiGoalsScope: 'first_half' },
      { marketCode: 'FH_MULTI_GOALS_1_2', label: '1st half multi goals 1 to 2', shortLabel: '1H 1 to 2', familyId: 'multi_goals', optionType: 'first_half_multi_goals', marketCategory: 'multi_goals', period: '1st half', multiGoalsScope: 'first_half' },
    ],
  },
  {
    id: 'halves',
    label: 'Half markets',
    description: '1st half totals, highest scoring half, and 2nd half winners.',
    defaultMarketCode: 'FH_GOALS_O05',
    variants: [
      { marketCode: 'FH_GOALS_O05', label: '1st half Over 0.5 goals', shortLabel: '1H Over 0.5', familyId: 'halves', optionType: 'first_half_goals', marketCategory: 'half_time', line: 0.5, period: '1st half' },
      { marketCode: 'FH_GOALS_U05', label: '1st half Under 0.5 goals', shortLabel: '1H Under 0.5', familyId: 'halves', optionType: 'first_half_goals', marketCategory: 'half_time', line: 0.5, period: '1st half' },
      { marketCode: 'FH_GOALS_O15', label: '1st half Over 1.5 goals', shortLabel: '1H Over 1.5', familyId: 'halves', optionType: 'first_half_goals', marketCategory: 'half_time', line: 1.5, period: '1st half' },
      { marketCode: 'FH_GOALS_U15', label: '1st half Under 1.5 goals', shortLabel: '1H Under 1.5', familyId: 'halves', optionType: 'first_half_goals', marketCategory: 'half_time', line: 1.5, period: '1st half' },
      { marketCode: 'HSH_2ND', label: 'Highest scoring half: 2nd half', shortLabel: '2nd half highest', familyId: 'halves', optionType: 'highest_scoring_half', marketCategory: 'half_time', period: 'Full time' },
      { marketCode: 'HSH_1ST', label: 'Highest scoring half: 1st half', shortLabel: '1st half highest', familyId: 'halves', optionType: 'highest_scoring_half', marketCategory: 'half_time', period: 'Full time' },
      { marketCode: 'HSH_EQUAL', label: 'Highest scoring half: Equal', shortLabel: 'Equal halves', familyId: 'halves', optionType: 'highest_scoring_half', marketCategory: 'half_time', period: 'Full time' },
      { marketCode: '2H_RESULT_HOME', label: '2nd half result: Home win', shortLabel: '2H Home win', familyId: 'halves', optionType: 'second_half_result', marketCategory: 'half_time', period: '2nd half' },
      { marketCode: '2H_RESULT_DRAW', label: '2nd half result: Draw', shortLabel: '2H Draw', familyId: 'halves', optionType: 'second_half_result', marketCategory: 'half_time', period: '2nd half' },
      { marketCode: '2H_RESULT_AWAY', label: '2nd half result: Away win', shortLabel: '2H Away win', familyId: 'halves', optionType: 'second_half_result', marketCategory: 'half_time', period: '2nd half' },
      { marketCode: '2H_DC_1X', label: '2nd half double chance: Home or draw', shortLabel: '2H 1X', familyId: 'halves', optionType: 'second_half_result', marketCategory: 'half_time', period: '2nd half' },
      { marketCode: '2H_DC_X2', label: '2nd half double chance: Away or draw', shortLabel: '2H X2', familyId: 'halves', optionType: 'second_half_result', marketCategory: 'half_time', period: '2nd half' },
      { marketCode: '2H_DC_12', label: '2nd half double chance: Home or away', shortLabel: '2H 12', familyId: 'halves', optionType: 'second_half_result', marketCategory: 'half_time', period: '2nd half' },
    ],
  },
  {
    id: 'corners',
    label: 'Corners totals',
    description: 'Full match total corners over or under on leagues with verified corner data.',
    defaultMarketCode: 'CORNERS_O95',
    variants: [
      { marketCode: 'CORNERS_O95', label: 'Corners Over 9.5', shortLabel: 'Over 9.5', familyId: 'corners', optionType: 'corners', marketCategory: 'total_corners', line: 9.5, period: 'Regular time' },
      { marketCode: 'CORNERS_O75', label: 'Corners Over 7.5', shortLabel: 'Over 7.5', familyId: 'corners', optionType: 'corners', marketCategory: 'total_corners', line: 7.5, period: 'Regular time' },
      { marketCode: 'CORNERS_O85', label: 'Corners Over 8.5', shortLabel: 'Over 8.5', familyId: 'corners', optionType: 'corners', marketCategory: 'total_corners', line: 8.5, period: 'Regular time' },
      { marketCode: 'CORNERS_O105', label: 'Corners Over 10.5', shortLabel: 'Over 10.5', familyId: 'corners', optionType: 'corners', marketCategory: 'total_corners', line: 10.5, period: 'Regular time' },
      { marketCode: 'CORNERS_O115', label: 'Corners Over 11.5', shortLabel: 'Over 11.5', familyId: 'corners', optionType: 'corners', marketCategory: 'total_corners', line: 11.5, period: 'Regular time' },
      { marketCode: 'CORNERS_U75', label: 'Corners Under 7.5', shortLabel: 'Under 7.5', familyId: 'corners', optionType: 'corners', marketCategory: 'total_corners', line: 7.5, period: 'Regular time' },
      { marketCode: 'CORNERS_U85', label: 'Corners Under 8.5', shortLabel: 'Under 8.5', familyId: 'corners', optionType: 'corners', marketCategory: 'total_corners', line: 8.5, period: 'Regular time' },
      { marketCode: 'CORNERS_U95', label: 'Corners Under 9.5', shortLabel: 'Under 9.5', familyId: 'corners', optionType: 'corners', marketCategory: 'total_corners', line: 9.5, period: 'Regular time' },
      { marketCode: 'CORNERS_U105', label: 'Corners Under 10.5', shortLabel: 'Under 10.5', familyId: 'corners', optionType: 'corners', marketCategory: 'total_corners', line: 10.5, period: 'Regular time' },
      { marketCode: 'CORNERS_U115', label: 'Corners Under 11.5', shortLabel: 'Under 11.5', familyId: 'corners', optionType: 'corners', marketCategory: 'total_corners', line: 11.5, period: 'Regular time' },
    ],
  },
  {
    id: 'corners_1x2',
    label: 'Corners 1X2',
    description: 'Which team finishes regular time with the most corners.',
    defaultMarketCode: 'CORNERS_1X2_HOME',
    variants: [
      { marketCode: 'CORNERS_1X2_HOME', label: 'Corners 1X2: Home most corners', shortLabel: 'Home most', familyId: 'corners_1x2', optionType: 'corners', marketCategory: 'total_corners', period: 'Regular time' },
      { marketCode: 'CORNERS_1X2_DRAW', label: 'Corners 1X2: Equal corners', shortLabel: 'Equal', familyId: 'corners_1x2', optionType: 'corners', marketCategory: 'total_corners', period: 'Regular time' },
      { marketCode: 'CORNERS_1X2_AWAY', label: 'Corners 1X2: Away most corners', shortLabel: 'Away most', familyId: 'corners_1x2', optionType: 'corners', marketCategory: 'total_corners', period: 'Regular time' },
    ],
  },
  {
    id: 'bookings',
    label: 'Bookings overs',
    description: 'Match and team disciplinary card overs only. Card unders are disabled.',
    defaultMarketCode: 'CARDS_O35',
    variants: [
      { marketCode: 'CARDS_O25', label: 'Total cards Over 2.5', shortLabel: 'Over 2.5', familyId: 'bookings', optionType: 'bookings', marketCategory: 'bookings', line: 2.5, period: 'Regular time' },
      { marketCode: 'CARDS_O35', label: 'Total cards Over 3.5', shortLabel: 'Over 3.5', familyId: 'bookings', optionType: 'bookings', marketCategory: 'bookings', line: 3.5, period: 'Regular time' },
      { marketCode: 'CARDS_O45', label: 'Total cards Over 4.5', shortLabel: 'Over 4.5', familyId: 'bookings', optionType: 'bookings', marketCategory: 'bookings', line: 4.5, period: 'Regular time' },
      { marketCode: 'CARDS_O55', label: 'Total cards Over 5.5', shortLabel: 'Over 5.5', familyId: 'bookings', optionType: 'bookings', marketCategory: 'bookings', line: 5.5, period: 'Regular time' },
      { marketCode: 'CARDS_O65', label: 'Total cards Over 6.5', shortLabel: 'Over 6.5', familyId: 'bookings', optionType: 'bookings', marketCategory: 'bookings', line: 6.5, period: 'Regular time' },
      { marketCode: 'TEAM_CARDS_HOME_O15', label: 'Home team Over 1.5 cards', shortLabel: 'Home O1.5', familyId: 'bookings', optionType: 'team_bookings', marketCategory: 'bookings', line: 1.5, period: 'Regular time' },
      { marketCode: 'TEAM_CARDS_HOME_O25', label: 'Home team Over 2.5 cards', shortLabel: 'Home O2.5', familyId: 'bookings', optionType: 'team_bookings', marketCategory: 'bookings', line: 2.5, period: 'Regular time' },
      { marketCode: 'TEAM_CARDS_AWAY_O15', label: 'Away team Over 1.5 cards', shortLabel: 'Away O1.5', familyId: 'bookings', optionType: 'team_bookings', marketCategory: 'bookings', line: 1.5, period: 'Regular time' },
      { marketCode: 'TEAM_CARDS_AWAY_O25', label: 'Away team Over 2.5 cards', shortLabel: 'Away O2.5', familyId: 'bookings', optionType: 'team_bookings', marketCategory: 'bookings', line: 2.5, period: 'Regular time' },
    ],
  },
  {
    id: 'goal_runs',
    label: 'Goal runs (Experimental)',
    description: 'Any team scores 2 or 3 consecutive unanswered goals.',
    defaultMarketCode: 'GOAL_RUN_2_YES',
    isExperimental: true,
    variants: [
      { marketCode: 'GOAL_RUN_2_YES', label: '2 goals in a row: Yes', shortLabel: '2 in a row Yes', familyId: 'goal_runs', optionType: 'goal_runs', marketCategory: 'goal_runs', period: 'Regular time', isExperimental: true },
      { marketCode: 'GOAL_RUN_2_NO', label: '2 goals in a row: No', shortLabel: '2 in a row No', familyId: 'goal_runs', optionType: 'goal_runs', marketCategory: 'goal_runs', period: 'Regular time', isExperimental: true },
      { marketCode: 'GOAL_RUN_3_YES', label: '3 goals in a row: Yes', shortLabel: '3 in a row Yes', familyId: 'goal_runs', optionType: 'goal_runs', marketCategory: 'goal_runs', period: 'Regular time', isExperimental: true },
      { marketCode: 'GOAL_RUN_3_NO', label: '3 goals in a row: No', shortLabel: '3 in a row No', familyId: 'goal_runs', optionType: 'goal_runs', marketCategory: 'goal_runs', period: 'Regular time', isExperimental: true },
    ],
  },
  {
    id: 'total_shots',
    label: 'Total shots (Experimental)',
    description: `Over only full match total shots. ${SHOTS_PLAIN_ENGLISH}. Shown in Market finder only until 40 settled shadow picks clear the 95% interval check.`,
    defaultMarketCode: 'SHOTS_O235',
    isExperimental: true,
    variants: TOTAL_SHOTS_LINES.map((line) => {
      const codeSuf = String(line).replace('.', '');
      return {
        marketCode: `SHOTS_O${codeSuf}`,
        label: `Total shots Over ${line}`,
        shortLabel: `Over ${line}`,
        familyId: 'total_shots',
        optionType: 'shots' as SupportedOptionType,
        marketCategory: 'total_shots' as MarketCategory,
        line,
        period: 'Regular time',
        isExperimental: true,
      };
    }),
  },
  {
    id: 'total_sot',
    label: 'Total shots on target (Experimental)',
    description: `Over only full match shots on target (${SOT_PLAIN_ENGLISH}). Shown in Market finder only until 40 settled shadow picks clear the 95% interval check.`,
    defaultMarketCode: 'SOT_O85',
    isExperimental: true,
    variants: TOTAL_SOT_LINES.map((line) => {
      const codeSuf = String(line).replace('.', '');
      return {
        marketCode: `SOT_O${codeSuf}`,
        label: `Total shots on target Over ${line}`,
        shortLabel: `Over ${line}`,
        familyId: 'total_sot',
        optionType: 'shots_on_target' as SupportedOptionType,
        marketCategory: 'total_sot' as MarketCategory,
        line,
        period: 'Regular time',
        isExperimental: true,
      };
    }),
  },
  {
    id: 'team_sot',
    label: 'Team shots on target (Experimental)',
    description: `Over only home and away shots on target (${SOT_PLAIN_ENGLISH}). Shown in Market finder only until 40 settled shadow picks clear the 95% interval check.`,
    defaultMarketCode: 'TEAM_SOT_HOME_O45',
    isExperimental: true,
    variants: (['HOME', 'AWAY'] as const).flatMap((side) => {
      const sideLabel = side === 'HOME' ? 'Home' : 'Away';
      return TEAM_SOT_LINES.map((line) => {
        const codeSuf = String(line).replace('.', '');
        return {
          marketCode: `TEAM_SOT_${side}_O${codeSuf}`,
          label: `${sideLabel} team shots on target Over ${line}`,
          shortLabel: `${sideLabel} O${line}`,
          familyId: 'team_sot',
          optionType: 'team_shots_on_target' as SupportedOptionType,
          marketCategory: 'team_sot' as MarketCategory,
          line,
          period: 'Regular time',
          isExperimental: true,
        };
      });
    }),
  },
];

/**
 * Lightweight browser-safe fallback mirroring calibratedParams.json walk-forward status.
 * Server responses in marketFinderService.ts always recompute this dynamically via checkMarketGating.
 */
function getFallbackVariantValidation(v: MarketFinderVariant): {
  isValidated: boolean;
  validationLabel?: string;
  validationBss: number;
} {
  const code = v.marketCode.toUpperCase();
  // Unvalidated in all 3 league groups (walk-forward CI crosses 0 or n < 30)
  if (
    v.optionType === 'both_teams_to_score' ||
    code.startsWith('BTTS_') ||
    code.startsWith('COMBO_BTTS_') ||
    v.optionType === 'highest_scoring_half' ||
    code.startsWith('HSH_') ||
    v.optionType === 'goal_runs' ||
    code.startsWith('GOAL_RUN_') ||
    v.optionType === 'shots' ||
    v.optionType === 'team_shots' ||
    v.optionType === 'shots_on_target' ||
    v.optionType === 'team_shots_on_target' ||
    code.startsWith('SHOTS_') ||
    code.startsWith('SOT_') ||
    code.startsWith('TEAM_SOT_')
  ) {
    const bss =
      v.optionType === 'both_teams_to_score'
        ? 0.0046
        : v.optionType === 'highest_scoring_half'
        ? -0.001
        : 0;
    return {
      isValidated: false,
      validationLabel: 'Not validated yet',
      validationBss: bss,
    };
  }

  // Approximate max BSS across validated league groups for stable fallback ordering
  const bss =
    v.optionType === 'asian_handicap'
      ? 0.1013
      : v.optionType === 'win' || v.optionType === 'draw_no_bet'
      ? 0.096
      : v.optionType === 'double_chance'
      ? 0.0709
      : v.optionType === 'over_under_goals'
      ? 0.0372
      : v.optionType === 'second_half_result'
      ? 0.0187
      : v.optionType === 'bookings' || v.optionType === 'team_bookings'
      ? 0.0156
      : v.optionType === 'multi_goals' ||
        v.optionType === 'team_multi_goals' ||
        v.optionType === 'first_half_multi_goals'
      ? 0.0127
      : v.optionType === 'draw'
      ? 0.0101
      : v.optionType === 'corners'
      ? 0.0082
      : v.optionType === 'first_half_goals'
      ? 0.0056
      : 0;

  return { isValidated: true, validationBss: bss };
}

export function getMarketFinderCatalog(): MarketFinderFamily[] {
  const result: MarketFinderFamily[] = [];
  for (const fam of RAW_MARKET_FINDER_FAMILIES) {
    const filteredVariants = fam.variants.filter(
      (v) =>
        // Highest scoring half is catalogued as disabled for recommendations, but it is shown
        // in Market Finder as an Experimental market (never as a pick or in slips).
        (isOptionTypeEnabled(v.optionType) || v.optionType === 'highest_scoring_half') &&
        !isHiddenOrUnsupportedMarketCode(v.marketCode) &&
        !isDisabledForMarketFinder({
          marketCode: v.marketCode,
          optionType: v.optionType,
          marketCategory: v.marketCategory,
          selection: v.label,
        })
    );
    if (filteredVariants.length === 0) continue;

    const annotatedVariants = filteredVariants.map((v) => {
      const val = getFallbackVariantValidation(v);
      return {
        ...v,
        label: cleanDisplayText(v.label),
        shortLabel: cleanDisplayText(v.shortLabel),
        period: cleanDisplayText(v.period),
        isValidated: val.isValidated,
        validationLabel: val.validationLabel,
        validationBss: val.validationBss,
      };
    });

    // Stable sort: validated variants first, non-validated last
    const sortedVariants = [
      ...annotatedVariants.filter((v) => v.isValidated !== false),
      ...annotatedVariants.filter((v) => v.isValidated === false),
    ];

    const defaultVariant =
      sortedVariants.find((v) => v.marketCode === fam.defaultMarketCode) ||
      sortedVariants[0];

    const familyValidated = defaultVariant.isValidated !== false;

    result.push({
      ...fam,
      label: cleanDisplayText(fam.label),
      description: cleanDisplayText(fam.description),
      defaultMarketCode: defaultVariant.marketCode,
      isValidated: familyValidated,
      validationLabel: familyValidated ? undefined : 'Not validated yet',
      validationBss: defaultVariant.validationBss ?? 0,
      variants: sortedVariants,
    });
  }

  // Stable sort: validated families first, non-validated families last
  return [
    ...result.filter((f) => f.isValidated !== false),
    ...result.filter((f) => f.isValidated === false),
  ];
}

export function findMarketFinderVariant(
  marketCode?: string | null,
  familyId?: string | null
): { family: MarketFinderFamily; variant: MarketFinderVariant } {
  const catalog = getMarketFinderCatalog();
  const normCode = String(marketCode || '').trim().toUpperCase();
  const normFam = String(familyId || '').trim().toLowerCase();
  if (normFam) {
    const matchedFam = catalog.find((f) => f.id === normFam);
    if (matchedFam) {
      if (normCode) {
        const hitInFam = matchedFam.variants.find((v) => v.marketCode.toUpperCase() === normCode);
        if (hitInFam) {
          return { family: matchedFam, variant: hitInFam };
        }
      }
      const defVar =
        matchedFam.variants.find((v) => v.marketCode === matchedFam.defaultMarketCode) ||
        matchedFam.variants[0];
      if (!normCode) {
        return { family: matchedFam, variant: defVar };
      }
    }
  }
  if (normCode) {
    for (const fam of catalog) {
      const hit = fam.variants.find((v) => v.marketCode.toUpperCase() === normCode);
      if (hit) {
        return { family: fam, variant: hit };
      }
    }
  }
  if (normFam) {
    const matchedFam = catalog.find((f) => f.id === normFam);
    if (matchedFam) {
      const defVar =
        matchedFam.variants.find((v) => v.marketCode === matchedFam.defaultMarketCode) ||
        matchedFam.variants[0];
      return { family: matchedFam, variant: defVar };
    }
  }
  const fallbackFam = catalog[0];
  const fallbackVar =
    fallbackFam.variants.find((v) => v.marketCode === fallbackFam.defaultMarketCode) ||
    fallbackFam.variants[0];
  return { family: fallbackFam, variant: fallbackVar };
}

export function getMarketEvidenceSummary(marketCode: string): MarketEvidenceSummary {
  const c = String(marketCode || '').trim().toUpperCase();

  if (c.startsWith('GOAL_RUN_')) {
    return {
      badge: 'Evidence: experimental, Speculative only',
      detail: 'No pre match odds benchmark yet and awaiting 100 settled goal order picks.',
      hasMarketPriceBenchmark: false,
      isSpeculativeOnly: true,
      isExperimental: true,
    };
  }

  if (c.startsWith('SHOTS_') || c.startsWith('SOT_') || c.startsWith('TEAM_SOT_')) {
    return {
      badge: 'Evidence: experimental, Speculative only',
      detail: 'Over only shadow mode: shown in Market finder only until 40 settled shadow picks clear the 95% interval check.',
      hasMarketPriceBenchmark: false,
      isSpeculativeOnly: true,
      isExperimental: true,
    };
  }

  // Markets priced & evaluated against pre-match/closing odds in walk-forward audit
  const isPricedLineBenchmark =
    c === 'TOTAL_GOALS_O25' ||
    c === 'TOTAL_GOALS_U25' ||
    c.startsWith('1X2_') ||
    c.startsWith('AH_') ||
    c === 'CORNERS_O95' ||
    c === 'CORNERS_U95' ||
    c === 'CARDS_O45';

  if (c.startsWith('DNB_')) {
    return {
      badge: 'Evidence: substitute only, Markets only',
      detail: 'Draw no bet refunds stakes on a draw. Not promoted as a primary board pick; shown here with an honest empty state when none qualify.',
      hasMarketPriceBenchmark: false,
      isSpeculativeOnly: true,
      isExperimental: false,
    };
  }

  if (c === '1X2_DRAW') {
    return {
      badge: 'Evidence: EU gate enabled, UK gate disabled',
      detail: 'Draw requires >= 30% model probability. Disabled on UK leagues (BSS 0.0018, 95% CI [-0.001, 0.0048]); enabled on EU leagues (BSS 0.0101).',
      hasMarketPriceBenchmark: true,
      isSpeculativeOnly: false,
      isExperimental: false,
    };
  }

  if (isPricedLineBenchmark) {
    if (c === 'TOTAL_GOALS_O25' || c === 'TOTAL_GOALS_U25' || c.startsWith('1X2_') || c.startsWith('AH_')) {
      return {
        badge: 'Evidence: backtested vs base rate, misses market closing benchmark',
        detail: 'Walk forward calibrated vs league base rates; does not clear pre match bookmaker closing odds alone.',
        hasMarketPriceBenchmark: true,
        isSpeculativeOnly: false,
        isExperimental: false,
      };
    }
    return {
      badge: 'Evidence: backtested and priced where stored odds exist',
      detail: 'Walk forward calibrated with stored bookmaker comparison where fresh prices exist.',
      hasMarketPriceBenchmark: true,
      isSpeculativeOnly: false,
      isExperimental: false,
    };
  }

  // Derivable / non-benchmarked lines (Over 1.5, GIBH, Double chance, Team goals, Corners lines, Bookings overs, Multi goals, Halves)
  return {
    badge: 'Evidence: backtested, Speculative only',
    detail: 'Backtested against league goal or stat frequencies with no historical market price benchmark.',
    hasMarketPriceBenchmark: false,
    isSpeculativeOnly: true,
    isExperimental: false,
  };
}
