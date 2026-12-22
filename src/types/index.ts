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
  | 'UNKNOWN'
  | string;

export type ConfidenceTier = 'VERY_HIGH' | 'HIGH' | 'MEDIUM' | 'MODERATE' | 'LOW' | 'SPECULATIVE';
export type ModelConfidence = ConfidenceTier;
export type RiskTier = 'VERY_HIGH' | 'HIGH' | 'MEDIUM' | 'LOW' | 'SPECULATIVE' | 'SAFE' | 'BALANCED' | 'AGGRESSIVE' | 'PASS' | string;
export type SettlementStatus =
  | 'PENDING'
  | 'WON'
  | 'HALF_WON'
  | 'LOST'
  | 'HALF_LOST'
  | 'PUSH'
  | 'VOID'
  | 'AWAITING_GOAL_DATA'
  | string;
export type QualificationStatus = 'QUALIFIED' | 'QUALIFIED_LOW_SAMPLE' | 'REJECTED' | 'ABSTAIN' | 'NO_EDGE' | string;
export type MarketCategory = string;
export type MarketPeriod = 'FT' | '1H' | '2H' | 'OT' | string;
export type SupportedOptionType = 'OVER_UNDER' | 'YES_NO' | '1X2' | 'DOUBLE_CHANCE' | 'SPREAD' | 'RANGE' | string;
export interface LiveStateStatus {
  isLive: boolean;
  minute?: any;
  homeScore?: number;
  awayScore?: number;
  homeRedCards?: any;
  awayRedCards?: any;
  isSupersededByRedCard?: boolean;
  statusNotice?: string;
  [key: string]: any;
}
export type FactorCode = string;
export type StateTag = string;
export type FixtureProfile = string;

export interface Team {
  id: string;
  name: string;
  shortName?: string;
  tla?: string;
  crest?: string | null;
  logo?: string | null;
  country?: string;
  league?: string;
  [key: string]: any;
}

export interface Competition {
  id: string;
  code: string;
  name: string;
  country?: string;
  emblem?: string | null;
  sport?: Sport;
  tier?: number;
  [key: string]: any;
}

export interface MarketDefinition {
  code: string;
  name: string;
  category: MarketCategory;
  period?: MarketPeriod;
  optionType?: SupportedOptionType;
  line?: number;
  [key: string]: any;
}

export interface VerifiedMatchOdds {
  bookmakerName?: string;
  source?: string;
  capturedAt?: string;
  homeWin?: number | null;
  draw?: number | null;
  awayWin?: number | null;
  over15?: number | null;
  under15?: number | null;
  over25?: number | null;
  under25?: number | null;
  over35?: number | null;
  under35?: number | null;
  bttsYes?: number | null;
  bttsNo?: number | null;
  markets?: Record<string, number>;
  [key: string]: any;
}

export interface PickEvidence {
  label?: string;
  value?: string | number;
  detail?: string;
  calibratedProb?: number;
  homeXg?: number;
  awayXg?: number;
  direction?: 'for' | 'against' | 'neutral' | string;
  [key: string]: any;
}

export interface MarketPrediction {
  id?: string;
  marketCode: string;
  marketName?: string;
  marketScope?: string;
  category?: MarketCategory;
  period?: any;
  optionType?: any;
  selection: string;
  selectionName?: string;
  modelProbability: number;
  rawProbability?: number;
  rawModelProbability?: number;
  calibratedProbability?: number;
  marketImpliedProbability?: number | null;
  marketOdds?: number | null;
  fairOdds?: number;
  bookmakerOdds?: number | null;
  priceSource?: string | null;
  edge?: number | null;
  expectedValue?: number | null;
  confidenceTier?: ConfidenceTier;
  riskTier?: RiskTier;
  qualificationStatus?: QualificationStatus;
  settlementStatus?: SettlementStatus;
  headlineSelectionReason?: string;
  plainEnglishReason?: string;
  isSpeculative?: boolean;
  experimentalLabel?: string | null;
  actualStatValue?: string | number | null;
  isTopPick?: boolean;
  line?: any;
  handicapLine?: any;
  marketCategory?: any;
  multiGoalsMeta?: any;
  goalRunsMeta?: any;
  uncertaintySpread?: any;
  evidence?: any;
  reasoning?: string;
  [key: string]: any;
}

export interface ExplanationDriverTile {
  label: string;
  value: string;
  detail?: string;
  tone?: 'positive' | 'negative' | 'neutral' | 'warn' | string;
  [key: string]: any;
}

export interface WrittenMatchAlternate {
  marketCode: string;
  selection: string;
  probability?: number;
  tier?: ConfidenceTier;
  reason?: string;
  [key: string]: any;
}

export type MarketBoardReason = string;

export interface MarketBoardEntry {
  marketCode: string;
  label?: string;
  selection?: string;
  probability?: number;
  status?: string;
  reason?: MarketBoardReason;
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
  activePickTier?: ConfidenceTier;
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
  summary: string;
  bullets?: string[];
  factors?: FactorContribution[];
  [key: string]: any;
}

export interface FixtureServerStats {
  homeMatches?: number;
  awayMatches?: number;
  homeScore?: number | null;
  awayScore?: number | null;
  homeXg?: number;
  awayXg?: number;
  expectedCornersHome?: number;
  expectedCornersAway?: number;
  dataCoverage?: number;
  noRecommendationReason?: string;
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
  venue?: string | null;
  referee?: string | null;
  round?: string | number | null;
  season?: string | null;
  odds?: VerifiedMatchOdds | null;
  predictions?: MarketPrediction[];
  topPick?: MarketPrediction | null;
  writtenExplanation?: WrittenMatchExplanation;
  rawWrittenExplanation?: WrittenMatchExplanation;
  serverStats?: any;
  basketballStats?: any;
  lastCheckedAt?: string | null;
  dataFreshness?: string | null;
  predictionLocked?: boolean;
  lockedLabel?: string;
  [key: string]: any;
}

export interface FixtureContext {
  fixture?: Fixture;
  fixtureId?: string;
  homeTeamName?: string;
  awayTeamName?: string;
  competitionCode?: string;
  competitionName?: string;
  kickoffTime?: string;
  homeStats?: Record<string, any>;
  awayStats?: Record<string, any>;
  h2h?: H2HPanelData | Record<string, any>;
  refereeStats?: Record<string, any>;
  odds?: VerifiedMatchOdds | null;
  lineups?: FixtureLineupState | null;
  weather?: Record<string, any> | null;
  [key: string]: any;
}

export interface FactorContribution {
  code?: string;
  label?: string;
  impact?: number;
  factorCode?: string;
  factorName?: string;
  weight?: number;
  impactDescription?: string;
  magnitude?: number;
  value?: number | string;
  direction?: 'up' | 'down' | 'neutral' | 'positive' | 'negative' | string;
  detail?: string;
  [key: string]: any;
}

export interface ContextFactorMeasurement {
  code?: string;
  label?: string;
  factorCode?: string;
  factorName?: string;
  category?: string;
  homeValue?: any;
  awayValue?: any;
  description?: string;
  value?: number | null;
  normalized?: number;
  sampleSize?: number;
  reliability?: number;
  [key: string]: any;
}

export interface MissingFactorFlag {
  code?: string;
  factorCode?: string;
  label?: string;
  severity?: 'low' | 'medium' | 'high' | string;
  reason?: string;
  [key: string]: any;
}

export interface FixtureStateTagInfo {
  tag: StateTag;
  label: string;
  detail?: string;
  [key: string]: any;
}

export interface GoalMarginDistribution {
  [margin: string]: any;
}

export interface GoalRunsMeta {
  streakLength: number;
  outcome: 'YES' | 'NO' | string;
  homeXg: number;
  awayXg: number;
  totalXg: number;
  pHomeGoal?: number;
  streakProb: number;
  calibratedProb?: number;
  assumptionNote?: string;
  [key: string]: any;
}

export interface MultiGoalsMeta {
  [key: string]: any;
}

export interface H2HPanelData {
  meetings?: number;
  homeWins?: number;
  draws?: number;
  awayWins?: number;
  avgGoals?: number;
  recentMatches?: Array<Record<string, any>>;
  [key: string]: any;
}

export interface AttackingDefendingMatchup {
  homeAttack?: number;
  homeDefense?: number;
  awayAttack?: number;
  awayDefense?: number;
  [key: string]: any;
}

export interface CalibrationBucket {
  range?: string;
  binRange?: string;
  binCenter?: number;
  predicted?: number;
  predictedProbMean?: number;
  actual?: number;
  observedFrequency?: number;
  count?: number;
  sampleCount?: number;
  [key: string]: any;
}

export interface LeagueColumnCapabilities {
  hasShots?: boolean;
  hasCorners?: boolean;
  hasCards?: boolean;
  hasFouls?: boolean;
  hasXg?: boolean;
  hasHalfTime?: boolean;
  hasOdds?: boolean;
  [key: string]: any;
}

export interface LineupPlayer {
  id?: string | number;
  playerId?: string | number;
  name?: string;
  playerName?: string;
  position?: string;
  shirtNumber?: number;
  rating?: number;
  isStarter?: boolean;
  isKeyPlayer?: boolean;
  isCaptain?: boolean;
  minutesPlayed?: number;
  goals?: number;
  assists?: number;
  [key: string]: any;
}

export interface TeamLineup {
  teamId?: string;
  teamName?: string;
  formation?: string;
  starters: LineupPlayer[];
  bench?: LineupPlayer[];
  confirmed?: boolean;
  [key: string]: any;
}

export interface FixtureLineupState {
  fixtureId: string;
  home?: any;
  away?: any;
  status?: 'confirmed' | 'projected' | 'missing' | string;
  updatedAt?: string;
  [key: string]: any;
}

export interface LineupComparison {
  homeStrengthDelta?: number;
  awayStrengthDelta?: number;
  summary?: string;
  [key: string]: any;
}

export interface PickRevisionRecord {
  id: string;
  pickId?: string;
  fixtureId: string;
  revisionNumber?: number;
  label?: string;
  previousPick?: string | null;
  newPick?: string | null;
  reason?: string;
  recordedAt?: string;
  createdAt?: string;
  [key: string]: any;
}

export interface PlayerContribution {
  playerId?: string;
  playerName: string;
  team?: string;
  impactScore?: number;
  reason?: string;
  [key: string]: any;
}

export interface SubstituteOption {
  id?: string;
  originalPredictionId?: any;
  marketCode: string;
  marketName?: string;
  selection: string;
  probability?: number;
  reason?: string;
  [key: string]: any;
}

export interface SimilarFixturesComparison {
  sampleSize?: number;
  similarMatchesCount?: number;
  similarMatches?: Array<Record<string, any>>;
  avgTotalGoals?: number;
  homeWinRate?: number;
  bttsRate?: number;
  [key: string]: any;
}

export interface SituationalPatternInsight {
  code?: string;
  title?: string;
  name?: string;
  category?: string;
  description?: string;
  sampleSize?: number;
  observedHitRate?: number;
  impact?: number;
  [key: string]: any;
}

export interface NBATeamStats {
  teamId?: string;
  teamName: string;
  pace?: number;
  offensiveRating?: number;
  defensiveRating?: number;
  netRating?: number;
  ppg?: number;
  oppg?: number;
  [key: string]: any;
}

export interface UserPreferences {
  minProbabilityThreshold: number;
  preferredCompetitions: string[];
  sport?: SportFilter;
  timezone?: string;
  monochrome?: boolean;
  oddsFormat?: 'decimal' | 'fractional' | 'american';
}
