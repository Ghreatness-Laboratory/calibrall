export type Sport = 'football' | 'basketball';
export type SportFilter = 'all' | 'football' | 'basketball';

export type MatchStatus =
  | 'SCHEDULED'
  | 'TIMED'
  | 'IN_PLAY'
  | 'PAUSED'
  | 'LIVE'
  | 'FINISHED'
  | 'POSTPONED'
  | 'CANCELED'
  | 'CANCELLED'
  | 'SUSPENDED';

export type ConfidenceTier = 'HIGH' | 'MEDIUM' | 'LOW';
export type RiskTier = 'SAFE' | 'LOW' | 'MEDIUM' | 'HIGH' | 'BALANCED' | 'SPECULATIVE' | string;
export type QualificationStatus = 'QUALIFIED' | 'QUALIFIED_SECONDARY' | 'BORDERLINE' | 'REJECTED' | 'ABSTAIN' | string;
export type SettlementStatus = 'PENDING' | 'WON' | 'HALF_WON' | 'LOST' | 'HALF_LOST' | 'PUSH' | 'VOID' | string;
export type MarketPeriod = 'FULL_TIME' | 'FIRST_HALF' | 'SECOND_HALF' | 'FULL_GAME' | '1H' | 'FT' | string;
export type MarketCategory =
  | 'goals'
  | 'multi_goals'
  | 'goal_runs'
  | 'corners'
  | 'cards'
  | 'results'
  | 'btts'
  | 'double_chance'
  | 'handicap'
  | 'halves'
  | 'goal_bounds'
  | 'shots'
  | 'game_total'
  | 'home_total'
  | 'away_total'
  | 'h1_game_total'
  | 'h1_team_total'
  | string;

export type FactorCode = string;
export type StateTag = any;
export type LiveStateStatus = any;
export type MissingFactorFlag = any;
export type SupportedOptionType = string;

export interface UserPreferences {
  timezone: string;
  preferredCompetitions: string[];
  favoriteTeams: string[];
  preferredMarkets: string[];
  preferredOptionTypes: SupportedOptionType[];
  minProbabilityThreshold: number;
  minEdgeThreshold: number;
  emailNotificationsEnabled: boolean;
  monochromeMode?: boolean;
  defaultSport?: SportFilter;
  oddsFormat?: 'decimal' | 'fractional' | 'american';
  favoriteCompetitions?: string[];
  compactCards?: boolean;
  showDecimalOdds?: boolean;
  [key: string]: any;
}

export interface Competition {
  id: string;
  code: string;
  name: string;
  country?: string;
  tier?: number;
  logo?: string | null;
  sport?: Sport;
  [key: string]: any;
}

export interface Team {
  id: string;
  name: string;
  shortName?: string;
  tla?: string | null;
  crest?: string | null;
  logoUrl?: string | null;
  country?: string;
  attackRating?: number;
  defenseRating?: number;
  [key: string]: any;
}

export interface VerifiedMatchOdds {
  marketCode?: string;
  selection?: string;
  bookmaker?: string;
  decimalOdds?: number;
  impliedProbability?: number;
  capturedAt?: string;
  source?: string;
  [key: string]: any;
}

export interface NBATeamStats {
  teamId?: string;
  teamName?: string;
  offRating?: number;
  defRating?: number;
  netRating?: number;
  pace?: number;
  ppg?: number;
  oppg?: number;
  [key: string]: any;
}

export interface LineupPlayer {
  id?: string | number;
  playerId?: string | number;
  name?: string;
  playerName?: string;
  position?: string;
  number?: number | null;
  isStarter?: boolean;
  rating?: number | null;
  status?: string;
  [key: string]: any;
}

export interface TeamLineup {
  teamId?: string;
  teamName?: string;
  formation?: string | null;
  starters?: LineupPlayer[];
  bench?: LineupPlayer[];
  missingPlayers?: LineupPlayer[];
  confirmed?: boolean;
  fetchedAt?: string | null;
  [key: string]: any;
}

export interface LineupComparison {
  home?: TeamLineup | any;
  away?: TeamLineup | any;
  impactSummary?: string[] | any;
  homeDelta?: number;
  awayDelta?: number;
  [key: string]: any;
}

export interface FixtureLineupState {
  status: 'confirmed' | 'predicted' | 'missing' | 'unavailable' | string;
  label?: string;
  home?: {
    expected?: TeamLineup | any;
    confirmed?: TeamLineup | any;
    comparison?: LineupComparison | any;
    [key: string]: any;
  } | any;
  away?: {
    expected?: TeamLineup | any;
    confirmed?: TeamLineup | any;
    comparison?: LineupComparison | any;
    [key: string]: any;
  } | any;
  updatedAt?: string | null;
  [key: string]: any;
}

export interface PickRevisionRecord {
  id?: string;
  timestamp?: string;
  previousPick?: string | null;
  newPick?: string | null;
  reason?: string;
  [key: string]: any;
}

export type ModelConfidence = string | {
  score: number;
  tier: ConfidenceTier;
  reason?: string;
  dataCoverage?: number;
  [key: string]: any;
};

export interface PickEvidence {
  cardsEvidence?: any;
  derby?: any;
  deviggedMarketProb?: number | null;
  expectedValue?: number | null;
  fittedStrengths?: any;
  h2h?: any;
  referee?: any;
  sampleSizes?: any;
  walkForwardValidation?: any;
  whyLineChosen?: string;
  [key: string]: any;
}

export interface FactorContribution {
  code?: FactorCode;
  factorName?: string;
  label?: string;
  value?: number;
  impact?: number;
  direction?: 'home' | 'away' | 'over' | 'under' | 'neutral' | string;
  detail?: string;
  [key: string]: any;
}

export interface ContextFactorMeasurement {
  code?: FactorCode;
  label?: string;
  rawValue?: number | string | null;
  normalizedValue?: number | null;
  sampleSize?: number | null;
  confidence?: number | null;
  impact?: number | null;
  missing?: boolean;
  detail?: string;
  schedule_fatigue?: any;
  [key: string]: any;
}

export interface FixtureStateTagInfo {
  tag: StateTag;
  label: string;
  description?: string;
  severity?: 'info' | 'warning' | 'danger' | 'positive' | string;
  [key: string]: any;
}

export interface SubstituteOption {
  marketCode: string;
  selection: string;
  probability?: number;
  reason?: string;
  [key: string]: any;
}

export interface ExplanationDriverTile {
  label: string;
  value: string;
  sublabel?: string;
  tone?: 'accent' | 'neutral' | 'warn' | 'danger' | string;
  [key: string]: any;
}

export interface MarketBoardEntry {
  marketCode: string;
  marketName?: string;
  selection?: string;
  probability?: number | null;
  status?: string;
  reason?: MarketBoardReason | string;
  [key: string]: any;
}

export type MarketBoardReason = string;

export interface WrittenMatchAlternate {
  marketCode: string;
  marketName?: string;
  selection: string;
  probability: number;
  tier?: string;
  note?: string;
  [key: string]: any;
}

export interface WrittenMatchExplanation {
  oneLineSummary: string;
  fullSummary?: string;
  driverTiles?: ExplanationDriverTile[];
  headlineSelectionReason?: string;
  activePickMarketCode?: string | null;
  activePickMarketScope?: string | null;
  activePickSelection?: string | null;
  activePickProbability?: number | null;
  activePickTier?: ConfidenceTier | null;
  reasoning?: Record<string, any>;
  alternates?: WrittenMatchAlternate[];
  marketBoard?: MarketBoardEntry[];
  generatedAt?: string;
  confidenceTier?: ConfidenceTier;
  confidenceReason?: string;
  rawProbability?: number;
  calibratedProbability?: number;
  validationPassed?: boolean;
  validationIssues?: string[];
  fallbackApplied?: boolean;
  tierLocked?: boolean;
  dailySummaryLimitReached?: boolean;
  [key: string]: any;
}

export interface PredictionExplanation {
  headline?: string;
  summary?: string;
  supportingReasons?: any[];
  keySupportingFactors?: any[];
  counterarguments?: any[];
  dataLimitations?: any[];
  alternativeComparisons?: any[];
  sampleSize?: any;
  generatedAt?: string;
  bullets?: string[];
  factors?: FactorContribution[];
  [key: string]: any;
}

export type GoalMarginDistribution = any;

export interface MultiGoalsMeta {
  rangeMin?: number;
  rangeMax?: number;
  label?: string;
  probabilities?: Record<string, number>;
  [key: string]: any;
}

export interface GoalRunsMeta {
  calibratedProb?: number;
  homeFirstGoalProb?: number;
  awayFirstGoalProb?: number;
  noGoalProb?: number;
  homeXg?: number;
  awayXg?: number;
  totalXg?: number;
  outcome?: string;
  streakLength?: number;
  streakProb?: number;
  [key: string]: any;
}

export interface H2HPanelData {
  matchesCount?: number;
  homeWins?: number;
  draws?: number;
  awayWins?: number;
  avgGoals?: number;
  recentMatches?: any[];
  [key: string]: any;
}

export interface LeagueColumnCapabilities {
  hasXG?: boolean;
  hasShots?: boolean;
  hasCorners?: boolean;
  hasCards?: boolean;
  hasHalfTime?: boolean;
  hasOdds?: boolean;
  [key: string]: any;
}

export interface AttackingDefendingMatchup {
  homeAttackVsAwayDefense?: number;
  awayAttackVsHomeDefense?: number;
  summary?: string;
  [key: string]: any;
}

export interface PlayerContribution {
  name?: string;
  playerName?: string;
  playerId?: string | number;
  team?: string;
  impact?: number;
  role?: string;
  [key: string]: any;
}

export interface SimilarFixturesComparison {
  sampleSize?: number;
  avgGoals?: number;
  bttsRate?: number;
  over25Rate?: number;
  summary?: string;
  [key: string]: any;
}

export interface SituationalPatternInsight {
  code?: string;
  title?: string;
  description?: string;
  impact?: string;
  [key: string]: any;
}

export interface CalibrationBucket {
  binRange: string;
  binCenter: number;
  predictedProbMean: number;
  observedFrequency: number;
  sampleCount: number;
  range?: string;
  count?: number;
  predictedAvg?: number;
  actualRate?: number;
  [key: string]: any;
}

export interface MarketDefinition {
  code: string;
  name: string;
  shortName?: string;
  category: MarketCategory;
  period?: MarketPeriod;
  description?: string;
  [key: string]: any;
}

export interface MarketPrediction {
  id?: string;
  fixtureId?: string;
  marketCode: string;
  marketName?: string;
  marketCategory?: MarketCategory;
  marketScope?: string;
  optionType?: SupportedOptionType;
  category?: MarketCategory;
  period?: MarketPeriod;
  selection: string;
  probability?: number;
  modelProbability?: number;
  rawModelProbability?: number;
  rawProbability?: number;
  calibratedProbability?: number;
  marketProbability?: number | null;
  marketOdds?: number | null;
  fairOdds?: number | null;
  decimalOdds?: number | null;
  bookmakerName?: string | null;
  impliedProbability?: number | null;
  edge?: number | null;
  expectedValue?: number | null;
  confidenceTier?: ConfidenceTier;
  riskTier?: RiskTier;
  qualificationStatus?: QualificationStatus;
  explanation?: PredictionExplanation | any;
  plainEnglishReason?: string;
  headlineSelectionReason?: string;
  experimentalLabel?: string | null;
  isSpeculative?: boolean;
  priceSource?: string | null;
  uncertaintySpread?: number | null;
  evidence?: PickEvidence | any;
  settlementStatus?: SettlementStatus;
  actualStatValue?: number | string | null;
  lineComparisonText?: string | null;
  isTopPick?: boolean;
  isRecommended?: boolean;
  multiGoalsMeta?: MultiGoalsMeta | any;
  line?: number | null;
  handicapLine?: number | null;
  [key: string]: any;
}

export type FixtureProfile =
  | string
  | {
      archetype?: string;
      tempo?: string;
      expectedGoals?: number;
      volatility?: string;
      tags?: string[];
      [key: string]: any;
    };

export interface FixtureServerStats {
  homeScore?: number | null;
  awayScore?: number | null;
  homeXG?: number;
  awayXG?: number;
  expectedTotalGoals?: number;
  expectedTotalCorners?: number;
  expectedTotalCards?: number;
  dataCoverage?: number;
  noRecommendationReason?: string | null;
  [key: string]: any;
}

export interface FixtureContext {
  fixture?: Fixture;
  stats?: FixtureServerStats;
  homeTeam?: Team;
  awayTeam?: Team;
  competition?: Competition;
  odds?: VerifiedMatchOdds[];
  factors?: any;
  [key: string]: any;
}

export interface Fixture {
  id: string;
  providerId?: string;
  sport?: Sport;
  competitionId?: string;
  competition: Competition;
  homeTeam: Team;
  awayTeam: Team;
  kickoffTime: string;
  status: MatchStatus;
  homeScore?: number | null;
  awayScore?: number | null;
  homeHalfTimeScore?: number | null;
  awayHalfTimeScore?: number | null;
  homeCorners?: number | null;
  awayCorners?: number | null;
  homeYellowCards?: number | null;
  awayYellowCards?: number | null;
  homeRedCards?: number | null;
  awayRedCards?: number | null;
  venue?: string | null;
  referee?: string | null;
  round?: string | null;
  matchday?: number | null;
  season?: string | null;
  odds?: VerifiedMatchOdds[];
  basketballStats?: {
    home?: NBATeamStats;
    away?: NBATeamStats;
    [key: string]: any;
  } | null;
  writtenExplanation?: WrittenMatchExplanation;
  lastCheckedAt?: string | null;
  dataFreshness?: string | null;
  [key: string]: any;
}
