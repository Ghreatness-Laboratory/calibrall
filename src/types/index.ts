export type Sport = 'football' | 'basketball';
export type SportFilter = Sport | 'all';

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
  | (string & {});

export type ConfidenceTier = 'HIGH' | 'MEDIUM' | 'LOW';
export type ModelConfidence = ConfidenceTier | 'VERY_HIGH' | 'SPECULATIVE' | (string & {});
export type RiskTier = 'HIGH' | 'MEDIUM' | 'LOW' | 'SPECULATIVE' | 'SAFE' | 'BALANCED' | 'VALUE' | (string & {});
export type SettlementStatus = 'PENDING' | 'WON' | 'HALF_WON' | 'LOST' | 'PUSH' | 'VOID' | 'HIT' | 'MISS' | (string & {});
export type QualificationStatus = 'QUALIFIED' | 'PENDING' | 'FILTERED' | 'ABSTAINED' | 'NO_DATA' | (string & {});
export type LiveStateStatus = 'PRE_MATCH' | 'LIVE' | 'PAUSED' | 'FINISHED' | 'UNKNOWN' | (string & {});
export type MarketPeriod = 'FT' | '1H' | '2H' | 'Q1' | 'Q2' | 'Q3' | 'Q4' | 'OT' | (string & {});

export type MarketCategory =
  | '1X2'
  | 'DOUBLE_CHANCE'
  | 'DRAW_NO_BET'
  | 'BTTS'
  | 'GOALS'
  | 'MULTI_GOALS'
  | 'GOAL_RUNS'
  | 'GOAL_BOUNDS'
  | 'CORNERS'
  | 'CARDS'
  | 'BOOKINGS'
  | 'SHOTS'
  | 'HALVES'
  | 'HALF_TIME'
  | 'HANDICAP'
  | 'ASIAN_HANDICAP'
  | 'CORRECT_SCORE'
  | 'TEAM_TOTAL'
  | 'GAME_TOTAL'
  | 'BASKETBALL'
  | (string & {});

export type SupportedOptionType =
  | 'OVER_UNDER'
  | 'THREE_WAY'
  | 'TWO_WAY'
  | 'YES_NO'
  | 'EXACT'
  | 'RANGE'
  | 'HANDICAP'
  | (string & {});

export type FactorCode = string;
export type MissingFactorFlag = string;
export type StateTag = string;
export type MarketBoardReason = string;

export interface Team {
  id: string;
  name: string;
  shortName?: string;
  tla?: string;
  crestUrl?: string;
  logo?: string;
  country?: string;
  league?: string;
  sport?: Sport;
  [key: string]: any;
}

export interface Competition {
  id: string;
  name: string;
  code: string;
  country?: string;
  countryCode?: string;
  logo?: string;
  emblem?: string;
  tier?: number;
  sport?: Sport;
  active?: boolean;
  [key: string]: any;
}

export interface VerifiedMatchOdds {
  bookmaker?: string;
  marketCode?: string;
  selection?: string;
  decimalOdds?: number;
  observedAt?: string;
  home?: number;
  draw?: number;
  away?: number;
  over25?: number;
  under25?: number;
  bttsYes?: number;
  bttsNo?: number;
  [key: string]: any;
}

export interface FixtureServerStats {
  homeMatches?: number;
  awayMatches?: number;
  dataCoverage?: number;
  noRecommendationReason?: string;
  homeXg?: number;
  awayXg?: number;
  expectedCorners?: number;
  expectedCards?: number;
  [key: string]: any;
}

export interface ExplanationDriverTile {
  label: string;
  value: string;
  direction?: 'positive' | 'negative' | 'neutral' | 'up' | 'down' | (string & {});
  detail?: string;
  icon?: string;
  [key: string]: any;
}

export interface WrittenMatchAlternate {
  marketCode: string;
  marketName?: string;
  selection: string;
  probability: number;
  tier?: ConfidenceTier | string;
  reason?: string;
  [key: string]: any;
}

export interface MarketBoardEntry {
  marketCode: string;
  marketName?: string;
  category?: MarketCategory;
  selection: string;
  probability?: number;
  calibratedProbability?: number;
  tier?: ConfidenceTier | string;
  status?: string;
  reason?: MarketBoardReason;
  decimalOdds?: number;
  bookmaker?: string;
  [key: string]: any;
}

export interface WrittenMatchExplanation {
  oneLineSummary: string;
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
  confidenceTier?: ConfidenceTier | string;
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
  summary?: string;
  oneLiner?: string;
  drivers?: string[];
  bullets?: string[];
  [key: string]: any;
}

export interface PickEvidence {
  label: string;
  value: string | number;
  impact?: 'positive' | 'negative' | 'neutral' | string;
  [key: string]: any;
}

export interface MultiGoalsMeta {
  min?: number;
  max?: number;
  rangeLabel?: string;
  probabilities?: Record<string, number>;
  [key: string]: any;
}

export interface GoalRunsMeta {
  team?: 'home' | 'away' | 'either' | string;
  streak?: number;
  [key: string]: any;
}

export interface MarketDefinition {
  code: string;
  name: string;
  category: MarketCategory;
  period?: MarketPeriod;
  optionType?: SupportedOptionType;
  line?: number;
  description?: string;
  [key: string]: any;
}

export interface MarketPrediction {
  id?: string;
  fixtureId?: string;
  marketCode: string;
  marketName?: string;
  category?: MarketCategory;
  period?: MarketPeriod;
  optionType?: SupportedOptionType;
  selection: string;
  line?: number;
  modelProbability: number;
  calibratedProbability?: number;
  rawProbability?: number;
  impliedProbability?: number;
  fairOdds?: number;
  decimalOdds?: number;
  bookmaker?: string;
  edge?: number;
  ev?: number;
  riskTier?: RiskTier;
  confidenceTier?: ConfidenceTier;
  qualificationStatus?: QualificationStatus;
  explanation?: PredictionExplanation;
  evidence?: PickEvidence[];
  settlementStatus?: SettlementStatus;
  actualStatValue?: number | string;
  lineComparisonText?: string;
  multiGoalsMeta?: MultiGoalsMeta;
  goalRunsMeta?: GoalRunsMeta;
  [key: string]: any;
}

export interface Fixture {
  id: string;
  sport?: Sport;
  competition: Competition;
  competitionId?: string;
  homeTeam: Team;
  awayTeam: Team;
  kickoffTime: string;
  status: MatchStatus;
  homeScore?: number | null;
  awayScore?: number | null;
  homeHalfTimeScore?: number | null;
  awayHalfTimeScore?: number | null;
  venue?: string;
  referee?: string;
  round?: string | number;
  season?: string | number;
  odds?: VerifiedMatchOdds | null;
  serverStats?: FixtureServerStats;
  predictions?: MarketPrediction[];
  topPick?: MarketPrediction | null;
  writtenExplanation?: WrittenMatchExplanation;
  lastCheckedAt?: string;
  dataFreshness?: string;
  predictionLocked?: boolean;
  lockedLabel?: string;
  [key: string]: any;
}

export interface FixtureContext {
  fixture: Fixture;
  stats?: FixtureServerStats;
  [key: string]: any;
}

export interface FixtureProfile {
  archetype?: string;
  label?: string;
  description?: string;
  tags?: string[];
  [key: string]: any;
}

export interface FixtureStateTagInfo {
  tag: StateTag;
  label: string;
  severity?: 'info' | 'warning' | 'danger' | 'positive' | string;
  description?: string;
  [key: string]: any;
}

export interface ContextFactorMeasurement {
  code: FactorCode;
  label: string;
  score: number;
  weight?: number;
  detail?: string;
  missing?: boolean;
  [key: string]: any;
}

export interface FactorContribution {
  code: FactorCode;
  label: string;
  delta: number;
  direction?: 'home' | 'away' | 'over' | 'under' | 'neutral' | string;
  [key: string]: any;
}

export interface AttackingDefendingMatchup {
  homeAttack?: number;
  homeDefense?: number;
  awayAttack?: number;
  awayDefense?: number;
  mismatchScore?: number;
  summary?: string;
  [key: string]: any;
}

export interface GoalMarginDistribution {
  [margin: string]: number;
}

export interface H2HPanelData {
  matchesCount: number;
  homeWins: number;
  draws: number;
  awayWins: number;
  avgGoals?: number;
  avgCorners?: number;
  recentMatches?: any[];
  [key: string]: any;
}

export interface SimilarFixturesComparison {
  sampleSize: number;
  summary?: string;
  hitRate?: number;
  [key: string]: any;
}

export interface SituationalPatternInsight {
  title: string;
  detail: string;
  strength?: number;
  [key: string]: any;
}

export interface LineupPlayer {
  id?: string | number;
  name: string;
  position?: string;
  shirtNumber?: number | null;
  rating?: number | null;
  isCaptain?: boolean;
  isStarter?: boolean;
  [key: string]: any;
}

export interface PlayerContribution {
  playerId?: string | number;
  name: string;
  impactScore: number;
  role?: string;
  reason?: string;
  [key: string]: any;
}

export interface SubstituteOption {
  name: string;
  position?: string;
  impactScore?: number;
  [key: string]: any;
}

export interface TeamLineup {
  teamId?: string;
  teamName?: string;
  formation?: string;
  coach?: string;
  starters: LineupPlayer[];
  bench?: LineupPlayer[];
  missingPlayers?: LineupPlayer[];
  [key: string]: any;
}

export interface LineupComparison {
  home?: TeamLineup;
  away?: TeamLineup;
  advantage?: 'home' | 'away' | 'even' | string;
  delta?: number;
  summary?: string;
  [key: string]: any;
}

export interface FixtureLineupState {
  fixtureId: string;
  confirmed: boolean;
  source?: string;
  updatedAt?: string;
  home?: TeamLineup;
  away?: TeamLineup;
  comparison?: LineupComparison;
  [key: string]: any;
}

export interface CalibrationBucket {
  binRange: string;
  predictedAvg: number;
  observedAvg: number;
  count: number;
  [key: string]: any;
}

export interface LeagueColumnCapabilities {
  hasGoals?: boolean;
  hasCorners?: boolean;
  hasCards?: boolean;
  hasShots?: boolean;
  hasXg?: boolean;
  hasHalves?: boolean;
  hasOdds?: boolean;
  [key: string]: any;
}

export interface NBATeamStats {
  teamId: string;
  name?: string;
  pace?: number;
  offensiveRating?: number;
  defensiveRating?: number;
  netRating?: number;
  pointsPerGame?: number;
  pointsAllowedPerGame?: number;
  [key: string]: any;
}

export interface PickRevisionRecord {
  id?: string;
  fixtureId: string;
  previousMarketCode?: string;
  nextMarketCode?: string;
  previousProbability?: number;
  nextProbability?: number;
  reason?: string;
  createdAt: string;
  [key: string]: any;
}

export interface UserPreferences {
  sport?: SportFilter;
  monochrome?: boolean;
  defaultDay?: string;
  oddsFormat?: 'decimal' | 'american' | 'fractional' | string;
  [key: string]: any;
}
