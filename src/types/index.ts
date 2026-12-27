export type Sport = 'football' | 'basketball';
export type SportFilter = 'all' | 'football' | 'basketball';

export type MatchStatus =
  | 'SCHEDULED'
  | 'TIMED'
  | 'LIVE'
  | 'IN_PLAY'
  | 'PAUSED'
  | 'HALFTIME'
  | 'FINISHED'
  | 'POSTPONED'
  | 'CANCELED'
  | 'CANCELLED'
  | 'SUSPENDED'
  | 'AWARDED'
  | string;

export type RiskTier = 'VERY_HIGH' | 'HIGH' | 'MEDIUM' | 'LOW' | 'SPECULATIVE' | string;
export type ConfidenceTier = 'HIGH' | 'MEDIUM' | 'LOW' | string;
export type ModelConfidence = 'HIGH' | 'MEDIUM' | 'LOW' | 'VERY_HIGH' | string;
export type SettlementStatus = 'PENDING' | 'WON' | 'HALF_WON' | 'LOST' | 'PUSH' | 'VOID' | string;
export type QualificationStatus = 'QUALIFIED' | 'REJECTED' | 'PENDING' | 'ABSTAIN' | string;
export type MarketPeriod = 'FULL_TIME' | 'FIRST_HALF' | 'SECOND_HALF' | 'FULL_GAME' | '1H' | string;
export type MarketCategory =
  | 'goals'
  | 'multi_goals'
  | 'goal_runs'
  | 'corners'
  | 'cards'
  | 'handicap'
  | 'results'
  | 'halves'
  | 'goal_bounds'
  | 'btts'
  | 'moneyline'
  | 'spread'
  | 'game_total'
  | 'home_total'
  | 'away_total'
  | 'team_total'
  | 'h1_game_total'
  | 'h1_team_total'
  | 'h1_moneyline'
  | 'h1_spread'
  | string;

export type SupportedOptionType = string;
export type FactorCode = string;
export type StateTag = string;
export type LiveStateStatus = string;
export type MissingFactorFlag = string;
export type MarketBoardReason = string;

export interface Team {
  id: string;
  name: string;
  shortName?: string;
  code?: string;
  tla?: string;
  crest?: string | null;
  logo?: string | null;
  logoUrl?: string | null;
  country?: string;
  [key: string]: any;
}

export interface Competition {
  id: string;
  code?: string;
  name: string;
  country?: string;
  region?: string;
  tier?: number;
  logo?: string | null;
  emblem?: string | null;
  sport?: Sport;
  [key: string]: any;
}

export interface VerifiedMatchOdds {
  marketCode?: string;
  selection?: string;
  decimalOdds?: number;
  odds?: number;
  bookmaker?: string;
  bookmakerName?: string;
  capturedAt?: string;
  impliedProbability?: number;
  fairProbability?: number;
  marginRemovedProbability?: number;
  [key: string]: any;
}

export interface PickEvidence {
  label?: string;
  value?: string | number;
  direction?: 'up' | 'down' | 'neutral' | string;
  detail?: string;
  [key: string]: any;
}

export interface ExplanationDriverTile {
  key?: string;
  label: string;
  value: string;
  sublabel?: string;
  tone?: 'positive' | 'negative' | 'neutral' | 'warn' | string;
  [key: string]: any;
}

export interface WrittenMatchAlternate {
  marketCode: string;
  marketName?: string;
  selection: string;
  probability?: number;
  calibratedProbability?: number;
  modelProbability?: number;
  odds?: number | null;
  riskTier?: RiskTier;
  reason?: string;
  [key: string]: any;
}

export interface MarketBoardEntry {
  marketCode: string;
  marketName?: string;
  selection?: string;
  probability?: number;
  calibratedProbability?: number;
  modelProbability?: number;
  marketProbability?: number | null;
  odds?: number | null;
  status?: string;
  reason?: MarketBoardReason;
  riskTier?: RiskTier;
  [key: string]: any;
}

export interface WrittenMatchExplanation {
  oneLineSummary?: string;
  fullSummary?: string;
  driverTiles?: ExplanationDriverTile[];
  headlineSelectionReason?: string;
  activePickMarketCode?: string;
  activePickMarketScope?: string;
  activePickSelection?: string;
  activePickProbability?: number;
  activePickTier?: string;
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

export interface MarketDefinition {
  code: string;
  name: string;
  shortName?: string;
  category: MarketCategory;
  period?: MarketPeriod;
  line?: number;
  description?: string;
  [key: string]: any;
}

export interface PredictionExplanation {
  summary?: string;
  factors?: string[];
  bullets?: string[];
  drivers?: ExplanationDriverTile[];
  [key: string]: any;
}

export interface GoalMarginDistribution {
  [margin: string]: number;
}

export interface MultiGoalsMeta {
  [key: string]: any;
}

export interface GoalRunsMeta {
  [key: string]: any;
}

export interface MarketPrediction {
  id?: string;
  fixtureId?: string;
  marketCode: string;
  marketName?: string;
  category?: MarketCategory;
  period?: MarketPeriod;
  selection: string;
  line?: number;
  modelProbability: number;
  calibratedProbability?: number;
  rawProbability?: number;
  marketProbability?: number | null;
  fairProbability?: number | null;
  edge?: number | null;
  ev?: number | null;
  expectedValue?: number | null;
  decimalOdds?: number | null;
  odds?: number | null;
  fairOdds?: number | null;
  bookmaker?: string | null;
  oddsCapturedAt?: string | null;
  oddsFresh?: boolean;
  riskTier?: RiskTier;
  confidenceTier?: ConfidenceTier;
  qualificationStatus?: QualificationStatus;
  disqualificationReasons?: string[];
  evidence?: PickEvidence[];
  explanation?: PredictionExplanation;
  settlementStatus?: SettlementStatus;
  actualValue?: number | string | null;
  score?: number;
  rank?: number;
  probabilitySource?: string;
  multiGoalsMeta?: MultiGoalsMeta;
  goalRunsMeta?: GoalRunsMeta;
  [key: string]: any;
}

export interface Fixture {
  id: string;
  providerId?: string;
  externalId?: string;
  sport?: Sport;
  competition: Competition | any;
  competitionId?: string;
  competitionCode?: string;
  league?: string;
  season?: string | number;
  matchday?: number | null;
  kickoffTime: string;
  kickoffDate?: string;
  status: MatchStatus;
  minute?: number | null;
  homeTeam: Team;
  awayTeam: Team;
  homeScore?: number | null;
  awayScore?: number | null;
  homeHalfTimeScore?: number | null;
  awayHalfTimeScore?: number | null;
  venue?: string | null;
  referee?: string | null;
  stats?: Record<string, any> | null;
  odds?: VerifiedMatchOdds[] | Record<string, any> | null;
  topPick?: MarketPrediction | null;
  predictions?: MarketPrediction[];
  writtenExplanation?: WrittenMatchExplanation;
  rawWrittenExplanation?: WrittenMatchExplanation;
  lineups?: FixtureLineupState | null;
  lastUpdated?: string | null;
  dataSource?: string | null;
  [key: string]: any;
}

export interface FixtureServerStats {
  fixtureId?: string;
  homeExpectedGoals?: number;
  awayExpectedGoals?: number;
  expectedTotalGoals?: number;
  expectedCorners?: number;
  expectedCards?: number;
  coverageScore?: number;
  sampleSize?: number;
  dataQuality?: string;
  noRecommendationReason?: string | null;
  [key: string]: any;
}

export interface FixtureContext {
  fixture: Fixture;
  stats?: FixtureServerStats | any;
  homeForm?: any;
  awayForm?: any;
  h2h?: H2HPanelData | any;
  referee?: any;
  lineups?: FixtureLineupState | any;
  odds?: VerifiedMatchOdds[] | any;
  factors?: ContextFactorMeasurement[];
  [key: string]: any;
}

export interface FixtureProfile {
  [key: string]: any;
}

export interface ContextFactorMeasurement {
  code: FactorCode;
  label: string;
  value: number | string | null;
  normalized?: number;
  weight?: number;
  contribution?: number;
  available?: boolean;
  note?: string;
  [key: string]: any;
}

export interface FactorContribution {
  code?: FactorCode;
  label: string;
  impact?: number;
  direction?: 'up' | 'down' | 'neutral' | string;
  description?: string;
  [key: string]: any;
}

export interface FixtureStateTagInfo {
  tag: StateTag;
  label: string;
  severity?: string;
  description?: string;
  [key: string]: any;
}

export interface AttackingDefendingMatchup {
  [key: string]: any;
}

export interface SimilarFixturesComparison {
  [key: string]: any;
}

export interface SituationalPatternInsight {
  [key: string]: any;
}

export interface H2HPanelData {
  matches?: any[];
  summary?: Record<string, any>;
  [key: string]: any;
}

export interface LineupPlayer {
  id?: string | number;
  name: string;
  position?: string;
  shirtNumber?: number | null;
  rating?: number | null;
  isCaptain?: boolean;
  isKeyPlayer?: boolean;
  status?: string;
  [key: string]: any;
}

export interface TeamLineup {
  teamId?: string;
  teamName?: string;
  formation?: string | null;
  confirmed?: boolean;
  starters: LineupPlayer[];
  bench?: LineupPlayer[];
  absences?: any[];
  manager?: string | null;
  [key: string]: any;
}

export interface LineupComparison {
  [key: string]: any;
}

export interface PlayerContribution {
  [key: string]: any;
}

export interface FixtureLineupState {
  fixtureId?: string;
  status?: string;
  confirmed?: boolean;
  home?: TeamLineup | null;
  away?: TeamLineup | null;
  comparison?: LineupComparison | null;
  updatedAt?: string | null;
  revision?: number;
  [key: string]: any;
}

export interface PickRevisionRecord {
  id?: string;
  fixtureId?: string;
  marketCode?: string;
  selection?: string;
  previousProbability?: number | null;
  newProbability?: number | null;
  reason?: string;
  createdAt?: string;
  [key: string]: any;
}

export interface SubstituteOption {
  [key: string]: any;
}

export interface CalibrationBucket {
  range?: string;
  binLabel?: string;
  predictedAvg?: number;
  actualRate?: number;
  predicted?: number;
  actual?: number;
  count?: number;
  sampleSize?: number;
  [key: string]: any;
}

export interface LeagueColumnCapabilities {
  [key: string]: any;
}

export interface NBATeamStats {
  teamId?: string;
  teamName?: string;
  pace?: number;
  offensiveRating?: number;
  defensiveRating?: number;
  netRating?: number;
  ppg?: number;
  oppPpg?: number;
  [key: string]: any;
}

export interface UserPreferences {
  minProbabilityThreshold?: number;
  preferredCompetitions?: string[];
  sport?: SportFilter;
  timezone?: string;
  theme?: 'dark' | 'light' | 'system' | string;
  monochromeMode?: boolean;
  oddsFormat?: 'decimal' | 'american' | 'fractional' | string;
  notificationsEnabled?: boolean;
  [key: string]: any;
}
