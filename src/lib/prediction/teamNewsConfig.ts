import { MarketCategory } from '@/types';

export type TeamNewsSignalKey =
  | 'key_attacker_out'
  | 'multiple_starters_out'
  | 'new_coach'
  | 'goalkeeper_out'
  | 'key_defender_out'
  | 'key_scorer_out'
  | 'wing_player_out'
  | 'set_piece_taker_out';

export interface MarketTeamNewsConfig {
  category: MarketCategory;
  primary: TeamNewsSignalKey[];
  secondary: TeamNewsSignalKey[];
  uncertaintyMultiplierOnPrimary: number;
  uncertaintyMultiplierOnSecondary: number;
  description: string;
}

export const TEAM_NEWS_SIGNAL_LABELS: Record<TeamNewsSignalKey, string> = {
  key_attacker_out: 'Key attacker out',
  multiple_starters_out: 'Multiple starters out',
  new_coach: 'New coach in charge',
  goalkeeper_out: 'First choice goalkeeper out',
  key_defender_out: 'Key defender out',
  key_scorer_out: 'Top scorer out',
  wing_player_out: 'Wide attacking starter out',
  set_piece_taker_out: 'Primary set piece taker out',
};

const SHOTS_FAMILY_TEAM_NEWS_CONFIG = (
  category: 'total_shots' | 'team_shots' | 'total_sot' | 'team_sot',
  description: string
): MarketTeamNewsConfig => ({
  category,
  primary: ['key_attacker_out', 'multiple_starters_out'],
  secondary: ['new_coach', 'goalkeeper_out', 'key_defender_out'],
  uncertaintyMultiplierOnPrimary: 1.18,
  uncertaintyMultiplierOnSecondary: 1.08,
  description,
});

export const MARKET_TEAM_NEWS_CONFIG: Partial<Record<MarketCategory, MarketTeamNewsConfig>> = {
  match_result: {
    category: 'match_result',
    primary: ['key_attacker_out', 'multiple_starters_out', 'goalkeeper_out'],
    secondary: ['key_defender_out', 'new_coach'],
    uncertaintyMultiplierOnPrimary: 1.16,
    uncertaintyMultiplierOnSecondary: 1.08,
    description: 'Match result responds most to absent primary attackers, first choice goalkeepers, or wide squad rotation.',
  },
  total_goals: {
    category: 'total_goals',
    primary: ['key_attacker_out', 'goalkeeper_out', 'key_defender_out'],
    secondary: ['multiple_starters_out', 'new_coach'],
    uncertaintyMultiplierOnPrimary: 1.15,
    uncertaintyMultiplierOnSecondary: 1.07,
    description: 'Total goals reacts strongly to primary attackers, defensive anchors, and starting goalkeeper changes.',
  },
  team_goals: {
    category: 'team_goals',
    primary: ['key_attacker_out', 'multiple_starters_out'],
    secondary: ['key_defender_out', 'goalkeeper_out', 'new_coach'],
    uncertaintyMultiplierOnPrimary: 1.18,
    uncertaintyMultiplierOnSecondary: 1.08,
    description: 'Team goal totals depend directly on primary forwards and attacking lineup continuity.',
  },
  btts: {
    category: 'btts',
    primary: ['key_attacker_out', 'goalkeeper_out'],
    secondary: ['key_defender_out', 'multiple_starters_out', 'new_coach'],
    uncertaintyMultiplierOnPrimary: 1.15,
    uncertaintyMultiplierOnSecondary: 1.07,
    description: 'Both teams to score shifts when either side loses a primary finisher or starting goalkeeper.',
  },
  total_corners: {
    category: 'total_corners',
    primary: ['wing_player_out', 'set_piece_taker_out', 'multiple_starters_out'],
    secondary: ['key_attacker_out', 'new_coach'],
    uncertaintyMultiplierOnPrimary: 1.14,
    uncertaintyMultiplierOnSecondary: 1.06,
    description: 'Corner volume depends on wide creators, set piece delivery, and attacking territory.',
  },
  team_corners: {
    category: 'team_corners',
    primary: ['wing_player_out', 'set_piece_taker_out', 'multiple_starters_out'],
    secondary: ['key_attacker_out', 'new_coach'],
    uncertaintyMultiplierOnPrimary: 1.15,
    uncertaintyMultiplierOnSecondary: 1.06,
    description: 'Team corners track wide attackers and tactical pressing continuity.',
  },
  bookings: {
    category: 'bookings',
    primary: ['key_defender_out', 'multiple_starters_out'],
    secondary: ['new_coach'],
    uncertaintyMultiplierOnPrimary: 1.12,
    uncertaintyMultiplierOnSecondary: 1.05,
    description: 'Disciplinary volume can shift when unfamiliar defensive pairings or tactical press setups enter.',
  },
  total_shots: SHOTS_FAMILY_TEAM_NEWS_CONFIG(
    'total_shots',
    'Match shot volume tracks primary attackers and lineup continuity, with secondary sensitivity to coaching shifts, goalkeepers, and key defenders.'
  ),
  team_shots: SHOTS_FAMILY_TEAM_NEWS_CONFIG(
    'team_shots',
    'Team shot volume depends directly on primary attackers and starter continuity, with secondary sensitivity to coaching, goalkeeper, and defensive changes.'
  ),
  total_sot: SHOTS_FAMILY_TEAM_NEWS_CONFIG(
    'total_sot',
    'Match shots on target depend on primary finishers and squad continuity, with secondary sensitivity to coaching changes, goalkeepers, and key defenders.'
  ),
  team_sot: SHOTS_FAMILY_TEAM_NEWS_CONFIG(
    'team_sot',
    'Team shots on target respond primarily to key attacker absences and multi starter rotation, with secondary sensitivity to coach, keeper, and defence news.'
  ),
};

const DEFAULT_TEAM_NEWS_CONFIG: MarketTeamNewsConfig = {
  category: 'match_result',
  primary: ['key_attacker_out', 'multiple_starters_out'],
  secondary: ['new_coach', 'goalkeeper_out', 'key_defender_out'],
  uncertaintyMultiplierOnPrimary: 1.14,
  uncertaintyMultiplierOnSecondary: 1.06,
  description: 'Default team news sensitivity profile.',
};

export function getMarketTeamNewsConfig(category?: MarketCategory | string | null): MarketTeamNewsConfig {
  if (!category) return DEFAULT_TEAM_NEWS_CONFIG;
  return MARKET_TEAM_NEWS_CONFIG[category as MarketCategory] || DEFAULT_TEAM_NEWS_CONFIG;
}

export interface EvaluatedTeamNewsSignalInput {
  keyAttackerOut?: boolean;
  multipleStartersOut?: boolean;
  newCoach?: boolean;
  goalkeeperOut?: boolean;
  keyDefenderOut?: boolean;
}

export interface EvaluatedMarketTeamNews {
  category: MarketCategory | string;
  primarySignals: TeamNewsSignalKey[];
  secondarySignals: TeamNewsSignalKey[];
  primaryLabels: string[];
  secondaryLabels: string[];
  uncertaintyMultiplier: number;
  hasRelevantNews: boolean;
  summaryText: string;
}

export function evaluateMarketTeamNewsImpact(
  category: MarketCategory | string,
  signals: EvaluatedTeamNewsSignalInput
): EvaluatedMarketTeamNews {
  const cfg = getMarketTeamNewsConfig(category);
  const activeSet = new Set<TeamNewsSignalKey>();
  if (signals.keyAttackerOut) activeSet.add('key_attacker_out');
  if (signals.multipleStartersOut) activeSet.add('multiple_starters_out');
  if (signals.newCoach) activeSet.add('new_coach');
  if (signals.goalkeeperOut) activeSet.add('goalkeeper_out');
  if (signals.keyDefenderOut) activeSet.add('key_defender_out');

  const primarySignals = cfg.primary.filter((s) => activeSet.has(s));
  const secondarySignals = cfg.secondary.filter((s) => activeSet.has(s));
  const primaryLabels = primarySignals.map((s) => TEAM_NEWS_SIGNAL_LABELS[s]);
  const secondaryLabels = secondarySignals.map((s) => TEAM_NEWS_SIGNAL_LABELS[s]);

  let mult = 1.0;
  if (primarySignals.length > 0) {
    mult *= Math.pow(cfg.uncertaintyMultiplierOnPrimary, Math.min(2, primarySignals.length));
  }
  if (secondarySignals.length > 0) {
    mult *= Math.pow(cfg.uncertaintyMultiplierOnSecondary, Math.min(2, secondarySignals.length));
  }

  const parts: string[] = [];
  if (primaryLabels.length > 0) parts.push(`Primary team news: ${primaryLabels.join(', ')}`);
  if (secondaryLabels.length > 0) parts.push(`Secondary team news: ${secondaryLabels.join(', ')}`);

  return {
    category,
    primarySignals,
    secondarySignals,
    primaryLabels,
    secondaryLabels,
    uncertaintyMultiplier: Number(Math.min(1.45, mult).toFixed(3)),
    hasRelevantNews: primarySignals.length > 0 || secondarySignals.length > 0,
    summaryText: parts.join('. '),
  };
}
