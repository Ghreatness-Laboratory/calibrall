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

export type ConfidenceTier = 'HIGH' | 'MEDIUM' | 'LOW';
export type RiskTier = 'LOW' | 'MEDIUM' | 'HIGH' | 'SPECULATIVE' | string;
export type ModelConfidence = 'HIGH' | 'MEDIUM' | 'LOW' | 'INSUFFICIENT' | string;
export type QualificationStatus =
  | 'QUALIFIED'
  | 'REJECTED'
  | 'ABSTAIN'
  | 'SHADOW'
  | 'EXPERIMENTAL'
  | string;
export type SettlementStatus =
  | 'PENDING'
  | 'WON'
  | 'HALF_WON'
  | 'LOST'
  | 'HALF_LOST'
  | 'PUSH'
  | 'VOID'
  | string;

export type MarketPeriod = 'FT' | '1H' | '2H' | 'OT' | string;

export type MarketCategory =
  | 'results'
  | 'goals'
  | 'multi_goals'
  | 'goal_runs'
  | 'goal_bounds'
  | 'corners'
  | 'cards'
  | 'handicap'
  | 'btts'
  | 'halves'
  | 'correct_score'
  | 'shots'
  | 'basketball'
  | string;

export type SupportedOptionType =
  | '1x2'
  | 'double_chance'
  | 'draw_no_bet'
  | 'btts'
  | 'over_under'
  | 'goals'
  | 'multi_goals'
  | 'goal_runs'
  | 'corners'
  | 'cards'
  | 'handicap'
  | 'asian_handicap'
  | 'half'
  | 'correct_score'
  | 'shots'
  | string;

export type FactorCode = string;
export type StateTag = string;
export type LiveStateStatus =
  | 'NORMAL'
  | 'CAUTION'
  | 'VOLATILE'
  | 'ABSTAIN'
  | {
      isLive?: boolean;
      minute?: number;
      homeScore?: number;
      awayScore?: number;
      homeRedCards?: number;
      awayRedCards?: number;
      isSupersededByRedCard?: boolean;
      statusNotice?: string;
      [key: string]: any;
    }
  | string;
export interface MissingFactorFlag {
  factorCode?: string;
  factorName?: string;
  reason?: string;
  uncertaintyPenalty?: number;
  [key: string]: any;
}
export type MarketBoardReason = string;

export interface Competition {
  id: string;
  name: string;
  code: string;
  country?: string;
  emblem?: string;
  logo?: string;
  sport?: Sport;
  tier?: number;
  [key: string]: any;
}

export interface Team {
  id: string;
  name: string;
  shortName?: string;
  tla?: string;
  crest?: string;
  crestUrl?: string;
  logoUrl?: string;
  logoSource?: string;
  attackRating?: number;
  defenseRating?: number;
  cornerAttackRating?: number;
  disciplineRating?: number;
  [key: string]: any;
}

export interface VerifiedMatchOdds {
  marketCode?: string;
  selection?: string;
  decimalOdds?: number;
  bookmaker?: string;
  observedAt?: string;
  impliedProbability?: number;
  noVigProbability?: number;
  source?: string;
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
  status?: string;
  [key: string]: any;
}

export interface TeamLineup {
  teamId?: string;
  teamName?: string;
  formation?: string;
  coach?: string;
  status?: string;
  confirmed?: boolean;
  startingXI?: LineupPlayer[];
  starters?: LineupPlayer[];
  bench?: LineupPlayer[];
  missingPlayers?: LineupPlayer[];
  fetchedAt?: string;
  [key: string]: any;
}

export interface LineupComparison {
  home?: any;
  away?: any;
  impactScore?: number;
  summary?: string;
  [key: string]: any;
}

export interface FixtureLineupState {
  fixtureId?: string;
  status?: 'PENDING' | 'PROBABLE' | 'CONFIRMED' | 'UNAVAILABLE' | string;
  home?: any;
  away?: any;
  expectedReleaseTimeFormatted?: string;
  isWithin30MinsOfKickoff?: boolean;
  anyKeyPlayerOut?: boolean;
  firstKeyPlayerOutName?: string | null;
  pickReviewRequired?: boolean;
  impactSummaries?: string[];
  updatedAt?: string | null;
  source?: string | null;
  [key: string]: any;
}

export interface NBATeamStats {
  teamId: string;
  teamName: string;
  gamesPlayed?: number;
  pace?: number;
  offRating?: number;
  defRating?: number;
  netRating?: number;
  pointsPerGame?: number;
  pointsAllowedPerGame?: number;
  [key: string]: any;
}

export interface GoalMarginDistribution {
  mean?: number;
  stdDev?: number;
  probs?: Record<string, number>;
  [key: string]: any;
}

export interface MultiGoalsMeta {
  band?: string;
  minGoals?: number;
  maxGoals?: number;
  team?: 'total' | 'home' | 'away' | string;
  validated?: boolean;
  [key: string]: any;
}

export interface GoalRunsMeta {
  pattern?: string;
  minRun?: number;
  team?: 'home' | 'away' | 'either' | string;
  calibratedProb?: number;
  homeXg?: number;
  awayXg?: number;
  totalXg?: number;
  streakLength?: number;
  streakProb?: number;
  outcome?: string;
  [key: string]: any;
}

export interface MarketDefinition {
  code?: string;
  marketCode?: string;
  name?: string;
  label?: string;
  category?: MarketCategory;
  optionType?: SupportedOptionType;
  period?: MarketPeriod;
  line?: number;
  description?: string;
  [key: string]: any;
}

export interface PickEvidence {
  label?: string;
  value?: string | number;
  direction?: 'up' | 'down' | 'neutral' | 'positive' | 'negative' | string;
  detail?: string;
  sampleSizes?: Record<string, any>;
  referee?: Record<string, any>;
  walkForwardValidation?: Record<string, any>;
  whyLineChosen?: string;
  fittedStrengths?: Record<string, any>;
  expectedValue?: any;
  deviggedMarketProb?: number | null;
  derby?: Record<string, any>;
  h2h?: Record<string, any>;
  [key: string]: any;
}

export interface FactorContribution {
  code?: FactorCode;
  factorCode?: FactorCode;
  label?: string;
  name?: string;
  value?: number | string;
  weight?: number;
  impact?: number;
  direction?: string;
  note?: string;
  [key: string]: any;
}

export interface ContextFactorMeasurement {
  code?: FactorCode;
  factorCode?: FactorCode;
  name?: string;
  factorName?: string;
  category?: string;
  homeValue?: number | string | null;
  awayValue?: number | string | null;
  description?: string;
  marketWeights?: Partial<Record<string, number>>;
  rawValue?: number | string | null;
  normalizedScore?: number | null;
  weight?: number;
  contribution?: number;
  confidence?: number;
  isMeasured?: boolean;
  isMissing?: boolean;
  shrinkageApplied?: number;
  available?: boolean;
  missing?: boolean;
  summary?: string;
  [key: string]: any;
}

export interface FixtureStateTagInfo {
  tag: StateTag;
  label: string;
  severity?: 'info' | 'warn' | 'danger' | string;
  detail?: string;
  [key: string]: any;
}

export interface AttackingDefendingMatchup {
  homeAttackVsAwayDefense?: number;
  awayAttackVsHomeDefense?: number;
  summary?: string;
  [key: string]: any;
}

export interface H2HPanelData {
  matchesPlayed?: number;
  meetingsCount?: number;
  minMeetings?: number;
  sufficientHistory?: boolean;
  homeWins?: number;
  draws?: number;
  awayWins?: number;
  avgGoals?: number;
  bttsRate?: number;
  over25Rate?: number;
  recentMeetings?: Array<Record<string, any>>;
  [key: string]: any;
}

export interface SimilarFixturesComparison {
  sampleSize?: number;
  avgTotalGoals?: number;
  homeWinRate?: number;
  drawRate?: number;
  awayWinRate?: number;
  bttsRate?: number;
  [key: string]: any;
}

export interface SituationalPatternInsight {
  code?: string;
  label?: string;
  detail?: string;
  impact?: string;
  [key: string]: any;
}

export interface PlayerContribution {
  name?: string;
  playerId?: string;
  playerName?: string;
  team?: string;
  teamSide?: 'home' | 'away';
  position?: string;
  role?: string;
  minutesPlayed?: number;
  goals?: number;
  assists?: number;
  xG?: number;
  goalShare?: number;
  xgImpact?: number;
  isPenaltyTaker?: boolean;
  isCornerTaker?: boolean;
  status?: string;
  [key: string]: any;
}

export interface SubstituteOption {
  marketCode?: string;
  selection?: string;
  probability?: number;
  reason?: string;
  [key: string]: any;
}

export interface LeagueColumnCapabilities {
  hasGoals?: boolean;
  hasCorners?: boolean;
  hasCards?: boolean;
  hasShots?: boolean;
  hasHalfTime?: boolean;
  hasHalfTimeGoals?: boolean;
  hasOdds?: boolean;
  hasXg?: boolean;
  hasReferee?: boolean;
  hasAsianHandicapPrices?: boolean;
  [key: string]: any;
}

export type FixtureProfile = string;

export interface CalibrationBucket {
  bucket?: string;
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

export interface ExplanationDriverTile {
  label: string;
  value: string;
  direction?: 'up' | 'down' | 'neutral' | string;
  sublabel?: string;
  detail?: string;
  [key: string]: any;
}

export interface WrittenMatchAlternate {
  marketCode?: string;
  selection?: string;
  probability?: number;
  calibratedProbability?: number | null;
  tier?: ConfidenceTier | string;
  reason?: string;
  odds?: number | null;
  [key: string]: any;
}

export interface MarketBoardEntry {
  marketCode?: string;
  marketName?: string;
  selection?: string;
  probability?: number | null;
  calibratedProbability?: number | null;
  status?: string;
  reason?: MarketBoardReason;
  tier?: ConfidenceTier | string;
  odds?: number | null;
  [key: string]: any;
}

export interface PredictionExplanation {
  summary?: string;
  keyDrivers?: string[];
  risks?: string[];
  [key: string]: any;
}

export interface PickRevisionRecord {
  id?: string;
  fixtureId?: string;
  previousMarketCode?: string | null;
  newMarketCode?: string | null;
  reason?: string;
  revisedAt?: string;
  [key: string]: any;
}

export interface WrittenMatchExplanation {
  oneLineSummary?: string;
  fullSummary?: string;
  driverTiles?: ExplanationDriverTile[];
  headlineSelectionReason?: string;
  activePickMarketCode?: string | null;
  activePickMarketScope?: string | null;
  activePickSelection?: string | null;
  activePickProbability?: number | null;
  activePickTier?: ConfidenceTier | string | null;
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

export interface MarketPrediction {
  id?: string;
  fixtureId?: string;
  marketCode?: string;
  marketName?: string;
  marketCategory?: MarketCategory;
  optionType?: SupportedOptionType;
  period?: MarketPeriod;
  selection?: string;
  line?: number | null;
  rawProbability?: number;
  probability?: number;
  modelProbability?: number;
  calibratedProbability?: number;
  impliedProbability?: number | null;
  marketProbability?: number | null;
  noVigProbability?: number | null;
  baseRate?: number | null;
  edge?: number | null;
  expectedValue?: number | null;
  decimalOdds?: number | null;
  marketOdds?: number | null;
  priceSource?: string | null;
  uncertaintySpread?: any;
  bookmaker?: string | null;
  bookmakerName?: string | null;
  marketScope?: string;
  experimentalLabel?: string;
  plainEnglishReason?: string;
  headlineSelectionReason?: string;
  rawModelProbability?: number;
  handicapLine?: number | null;
  confidenceTier?: any;
  riskTier?: RiskTier;
  qualificationStatus?: QualificationStatus;
  settlementStatus?: SettlementStatus;
  actualStatValue?: number | string | null;
  lineComparisonText?: string | null;
  isTopPick?: boolean;
  isSpeculative?: boolean;
  isExperimental?: boolean;
  isValidated?: boolean;
  abstainReason?: string | null;
  sanityTripwire?: boolean;
  h2hConflictDetected?: boolean;
  multiGoalsMeta?: MultiGoalsMeta;
  goalRunsMeta?: GoalRunsMeta;
  evidence?: PickEvidence;
  explanation?: PredictionExplanation;
  factors?: FactorContribution[];
  [key: string]: any;
}

export interface FixtureServerStats {
  homeMatchesPlayed?: number;
  awayMatchesPlayed?: number;
  homeXg?: number;
  awayXg?: number;
  homeCornersAvg?: number;
  awayCornersAvg?: number;
  homeCardsAvg?: number;
  awayCardsAvg?: number;
  coverage?: number;
  noRecommendationReason?: string;
  [key: string]: any;
}

export interface FixtureContext {
  fixture?: Fixture;
  stats?: FixtureServerStats;
  homeTeam?: Team;
  awayTeam?: Team;
  competition?: Competition;
  factors?: any;
  h2h?: H2HPanelData;
  lineups?: FixtureLineupState | null;
  odds?: VerifiedMatchOdds[];
  [key: string]: any;
}

export interface Fixture {
  id: string;
  sport?: Sport;
  competition: Competition;
  competitionId?: string;
  basketballStats?: any;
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
  homeFirstHalfCorners?: number | null;
  awayFirstHalfCorners?: number | null;
  homeYellowCards?: number | null;
  awayYellowCards?: number | null;
  homeRedCards?: number | null;
  awayRedCards?: number | null;
  homeShots?: number | null;
  awayShots?: number | null;
  homeShotsOnTarget?: number | null;
  awayShotsOnTarget?: number | null;
  homeFouls?: number | null;
  awayFouls?: number | null;
  referee?: string | null;
  venue?: string | null;
  round?: string | null;
  season?: string | null;
  source?: string | null;
  odds?: VerifiedMatchOdds[];
  predictions?: MarketPrediction[];
  topPick?: MarketPrediction | null;
  writtenExplanation?: WrittenMatchExplanation;
  predictionLocked?: boolean;
  lockedLabel?: string;
  lastCheckedAt?: string | null;
  dataFreshness?: string | null;
  [key: string]: any;
}

export interface UserPreferences {
  timezone: string;
  preferredCompetitions: string[];
  favoriteTeams: string[];
  preferredMarkets: string[];
  minProbabilityThreshold: number;
  sport?: SportFilter;
  monochromeMode?: boolean;
  defaultDayFilter?: string;
  defaultMinTier?: string;
  [key: string]: any;
}
