export type Sport = 'football' | 'basketball';
export type SportFilter = Sport | 'all';

export type MatchStatus =
  | 'SCHEDULED'
  | 'TIMED'
  | 'IN_PLAY'
  | 'PAUSED'
  | 'LIVE'
  | 'FINISHED'
  | 'POSTPONED'
  | 'SUSPENDED'
  | 'CANCELED'
  | (string & {});

export type ConfidenceTier = 'VERY_HIGH' | 'HIGH' | 'MEDIUM' | 'MODERATE' | 'LOW' | 'SPECULATIVE';
export type ModelConfidence = ConfidenceTier;
export type RiskTier = 'HIGH' | 'MEDIUM' | 'LOW' | 'SPECULATIVE' | 'SAFE' | 'BALANCED' | 'BOLD' | (string & {});
export type QualificationStatus = 'QUALIFIED' | 'PENDING' | 'REJECTED' | 'ABSTAINED' | 'BLOCKED' | (string & {});
export type SettlementStatus = 'PENDING' | 'WON' | 'HALF_WON' | 'LOST' | 'HALF_LOST' | 'PUSH' | 'VOID' | 'AWAITING_GOAL_DATA';

export type MarketCategory =
  | 'RESULT'
  | 'GOALS'
  | 'MULTI_GOALS'
  | 'GOAL_RUNS'
  | 'BTTS'
  | 'CORNERS'
  | 'CARDS'
  | 'HANDICAP'
  | 'HALVES'
  | 'DOUBLE_CHANCE'
  | 'DRAW_NO_BET'
  | 'CORRECT_SCORE'
  | 'SHOTS'
  | 'OTHER'
  | (string & {});

export type MarketPeriod = 'FT' | '1H' | '2H' | 'FULL_TIME' | 'FIRST_HALF' | 'SECOND_HALF' | (string & {});
export type SupportedOptionType = string;

export interface Team {
  id: string;
  name: string;
  shortName?: string;
  tla?: string;
  crest?: string | null;
  logo?: string | null;
  leagueCode?: string;
  abbreviation?: string;
  canonicalId?: string;
  [key: string]: any;
}

export interface Competition {
  id: string;
  name: string;
  code: string;
  country?: string;
  tier?: number;
  emblem?: string | null;
  type?: string;
  sport?: Sport;
  [key: string]: any;
}

export interface VerifiedMatchOdds {
  marketCode?: string;
  selection?: string;
  decimalOdds?: number;
  bookmaker?: string;
  source?: string;
  updatedAt?: string;
  homeWin?: number;
  draw?: number;
  awayWin?: number;
  over25?: number;
  under25?: number;
  bttsYes?: number;
  bttsNo?: number;
  [key: string]: any;
}

export interface LeagueColumnCapabilities {
  hasXg?: boolean;
  hasShots?: boolean;
  hasCorners?: boolean;
  hasCards?: boolean;
  hasHalfTime?: boolean;
  hasOdds?: boolean;
  hasReferee?: boolean;
  [key: string]: any;
}

export interface FixtureServerStats {
  homeMatchesCount?: number;
  awayMatchesCount?: number;
  noRecommendationReason?: string;
  [key: string]: any;
}

export interface Fixture {
  id: string;
  providerId?: string;
  sport?: Sport;
  competition?: Competition;
  competitionId?: string;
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
  homeShots?: number | null;
  awayShots?: number | null;
  homeShotsOnTarget?: number | null;
  awayShotsOnTarget?: number | null;
  venue?: string | null;
  referee?: string | null;
  matchday?: number | null;
  season?: string;
  minute?: number | null;
  odds?: VerifiedMatchOdds | null;
  verifiedOdds?: VerifiedMatchOdds | any | null;
  serverStats?: FixtureServerStats | any;
  writtenExplanation?: WrittenMatchExplanation;
  topPick?: MarketPrediction | null;
  predictions?: MarketPrediction[];
  dataFreshness?: string | null;
  lastCheckedAt?: string | null;
  predictionLocked?: boolean;
  lockedLabel?: string;
  isStale?: boolean;
  basketballStats?: any;
  [key: string]: any;
}

export interface MarketDefinition {
  code: string;
  name: string;
  category: MarketCategory;
  period?: MarketPeriod;
  line?: number;
  description?: string;
  [key: string]: any;
}

export interface PickEvidence {
  metric?: string;
  label?: string;
  value?: string | number;
  detail?: string;
  sentiment?: 'positive' | 'neutral' | 'negative' | 'warning';
  [key: string]: any;
}

export interface MultiGoalsMeta {
  min?: number;
  max?: number;
  bandLabel?: string;
  scope?: 'home' | 'away' | 'first_half' | 'full_match';
  [key: string]: any;
}

export interface GoalRunsMeta {
  side?: string;
  threshold?: number;
  homeXg?: number;
  awayXg?: number;
  totalXg?: number;
  streakLength?: number;
  streakProb?: number;
  outcome?: string;
  [key: string]: any;
}

export interface MarketPrediction {
  id?: string;
  marketCode: string;
  marketName?: string;
  marketScope?: string;
  category?: MarketCategory;
  marketCategory?: MarketCategory;
  optionType?: string;
  handicapLine?: number | null;
  marketOdds?: number | null;
  priceSource?: string;
  uncertaintySpread?: number | null;
  period?: MarketPeriod;
  selection: string;
  line?: number;
  modelProbability: number;
  calibratedProbability?: number;
  marketProbability?: number | null;
  impliedProbability?: number | null;
  fairOdds?: number | null;
  decimalOdds?: number | null;
  edge?: number | null;
  lift?: number | null;
  riskTier?: RiskTier;
  confidenceTier?: ConfidenceTier;
  qualificationStatus?: QualificationStatus;
  rejectionReason?: string;
  settlementStatus?: SettlementStatus;
  actualStatValue?: number | string | null;
  lineComparisonText?: string | null;
  evidence?: PickEvidence | any;
  reasoning?: string;
  headlineSelectionReason?: string;
  rawModelProbability?: number;
  isSpeculative?: boolean;
  experimentalLabel?: string;
  plainEnglishReason?: string;
  isHeadline?: boolean;
  isMarketPrimary?: boolean;
  bookmakerName?: string | null;
  oddsSource?: string | null;
  oddsTimestamp?: string | null;
  multiGoalsMeta?: MultiGoalsMeta;
  goalRunsMeta?: GoalRunsMeta;
  [key: string]: any;
}

export interface ExplanationDriverTile {
  label: string;
  value: string;
  sublabel?: string;
  direction?: 'up' | 'down' | 'flat';
  tone?: 'positive' | 'neutral' | 'negative' | 'accent';
  [key: string]: any;
}

export interface MarketBoardEntry {
  marketCode: string;
  marketName?: string;
  selection?: string;
  probability?: number;
  calibratedProbability?: number;
  marketProbability?: number | null;
  tier?: ConfidenceTier | string;
  status?: MarketBoardReason | string;
  reason?: string;
  [key: string]: any;
}

export type MarketBoardReason =
  | 'SELECTED'
  | 'QUALIFIED'
  | 'REJECTED'
  | 'LOW_PROBABILITY'
  | 'LOW_COVERAGE'
  | 'ABSTAIN'
  | 'VARIANCE'
  | 'UNSUPPORTED'
  | (string & {});

export interface WrittenMatchAlternate {
  marketCode: string;
  marketName?: string;
  selection: string;
  probability?: number;
  calibratedProbability?: number;
  marketProbability?: number | null;
  riskTier?: RiskTier;
  reason?: string;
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
  summary: string;
  bullets?: string[];
  confidenceNote?: string;
  [key: string]: any;
}

export type FactorCode = string;
export type MissingFactorFlag =
  | string
  | {
      factorCode?: string;
      factorName?: string;
      reason?: string;
      uncertaintyPenalty?: number;
      [key: string]: any;
    };
export type StateTag = string;
export type LiveStateStatus = string | Record<string, any>;

export interface FactorContribution {
  code?: FactorCode;
  label?: string;
  factorCode?: string;
  factorName?: string;
  direction?: string;
  impactDescription?: string;
  magnitude?: number;
  weight?: number;
  value?: number;
  impact?: number;
  description?: string;
  [key: string]: any;
}

export interface ContextFactorMeasurement {
  code?: FactorCode;
  label?: string;
  factorCode?: string;
  factorName?: string;
  category?: string;
  homeValue?: number | string | null;
  awayValue?: number | string | null;
  delta?: number | null;
  score?: number | null;
  reliability?: number | null;
  sampleSize?: number | null;
  summary?: string;
  description?: string;
  marketWeights?: Partial<Record<MarketCategory, number>>;
  isMeasured?: boolean;
  isMissing?: boolean;
  shrinkageApplied?: number;
  missing?: boolean;
  [key: string]: any;
}

export interface FixtureStateTagInfo {
  tag: StateTag;
  label: string;
  severity?: 'info' | 'warning' | 'danger' | 'positive';
  description?: string;
  [key: string]: any;
}

export interface SituationalPatternInsight {
  code?: string;
  name?: string;
  category?: string;
  label?: string;
  description?: string;
  impact?: number;
  [key: string]: any;
}

export interface SimilarFixturesComparison {
  sampleSize?: number;
  similarMatchesCount?: number;
  similarMatches?: Array<Record<string, any>>;
  homeWinRate?: number;
  drawRate?: number;
  awayWinRate?: number;
  over25Rate?: number;
  bttsRate?: number;
  avgGoals?: number;
  [key: string]: any;
}

export interface GoalMarginDistribution {
  homeBy3Plus?: number;
  homeBy2?: number;
  homeBy1?: number;
  draw?: number;
  awayBy1?: number;
  awayBy2?: number;
  awayBy3Plus?: number;
  [key: string]: any;
}

export interface AttackingDefendingMatchup {
  homeAttackVsAwayDefense?: number;
  awayAttackVsHomeDefense?: number;
  summary?: string;
  [key: string]: any;
}

export type FixtureProfile =
  | string
  | {
      label?: string;
      tempo?: string;
      goalExpectation?: string;
      volatility?: string;
      [key: string]: any;
    };

export interface H2HPanelData {
  matchesCount?: number;
  homeWins?: number;
  draws?: number;
  awayWins?: number;
  avgGoals?: number;
  bttsRate?: number;
  over25Rate?: number;
  recentMatches?: Array<Record<string, any>>;
  [key: string]: any;
}

export interface FixtureContext {
  fixtureId: string;
  fixture?: Fixture;
  homeTeamName?: string;
  awayTeamName?: string;
  competitionCode?: string;
  homeExpectedGoals?: number;
  awayExpectedGoals?: number;
  expectedCorners?: number;
  expectedCards?: number;
  homeMatchesCount?: number;
  awayMatchesCount?: number;
  dataCoverage?: number;
  factors?: any;
  missingFactors?: MissingFactorFlag[];
  stateTags?: any[];
  h2h?: H2HPanelData;
  odds?: VerifiedMatchOdds | null;
  verifiedOdds?: VerifiedMatchOdds | any | null;
  [key: string]: any;
}

export interface LineupPlayer {
  id?: string | number;
  playerId?: string;
  name?: string;
  playerName?: string;
  number?: number | null;
  position?: string | null;
  grid?: string | null;
  rating?: number | null;
  isCaptain?: boolean;
  isStarter?: boolean;
  isKeyPlayer?: boolean;
  minutesPlayed?: number;
  goals?: number;
  assists?: number;
  [key: string]: any;
}

export interface SubstituteOption {
  id?: string | number;
  name?: string;
  playerName?: string;
  position?: string | null;
  impactScore?: number | null;
  [key: string]: any;
}

export interface PlayerContribution {
  playerId?: string | number;
  name?: string;
  playerName?: string;
  team?: string;
  position?: string | null;
  minutesPlayed?: number;
  goals?: number;
  assists?: number;
  xG?: number;
  goalShare?: number;
  isPenaltyTaker?: boolean;
  isCornerTaker?: boolean;
  contribution?: number;
  rating?: number | null;
  status?: string;
  [key: string]: any;
}

export interface TeamLineup {
  teamId?: string;
  teamName?: string;
  formation?: string | null;
  coach?: string | null;
  startingXI?: LineupPlayer[];
  substitutes?: LineupPlayer[];
  starters?: LineupPlayer[];
  bench?: LineupPlayer[];
  confirmed?: boolean;
  [key: string]: any;
}

export interface LineupComparison {
  homeDelta?: number;
  awayDelta?: number;
  netAdvantage?: number;
  summary?: string;
  [key: string]: any;
}

export interface PickRevisionRecord {
  id?: string;
  timestamp?: string;
  recordedAt?: string;
  previousPick?: string | null;
  newPick?: string | null;
  reason?: string;
  [key: string]: any;
}

export interface FixtureLineupState {
  fixtureId: string;
  status: 'UNAVAILABLE' | 'PREDICTED' | 'CONFIRMED' | (string & {});
  homeLineup?: TeamLineup | null;
  awayLineup?: TeamLineup | null;
  comparison?: LineupComparison | null;
  revisions?: PickRevisionRecord[];
  updatedAt?: string | null;
  [key: string]: any;
}

export interface CalibrationBucket {
  binRange: string;
  binCenter?: number;
  predictedAvg?: number;
  predictedProbMean?: number;
  actualRate?: number;
  observedFrequency?: number;
  count?: number;
  sampleCount?: number;
  [key: string]: any;
}

export interface NBATeamStats {
  teamId?: string;
  teamName?: string;
  abbreviation?: string;
  pace?: number;
  offensiveRating?: number;
  defensiveRating?: number;
  netRating?: number;
  pointsPerGame?: number;
  pointsAllowed?: number;
  winPct?: number;
  [key: string]: any;
}

export interface UserPreferences {
  defaultSport?: SportFilter;
  monochromeMode?: boolean;
  oddsFormat?: 'decimal' | 'american' | 'fractional';
  [key: string]: any;
}
