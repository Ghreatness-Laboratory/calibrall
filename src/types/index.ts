export type Sport = 'football' | 'basketball';
export type SportFilter = 'all' | 'football' | 'basketball';

export type MatchStatus =
  | 'SCHEDULED'
  | 'TIMED'
  | 'IN_PLAY'
  | 'PAUSED'
  | 'FINISHED'
  | 'POSTPONED'
  | 'SUSPENDED'
  | 'CANCELED'
  | 'CANCELLED'
  | 'AWARDED'
  | 'UNKNOWN';

export type ConfidenceTier = 'HIGH' | 'MEDIUM' | 'LOW';
export type RiskTier = 'LOW' | 'MEDIUM' | 'HIGH' | 'SPECULATIVE' | 'SAFE' | 'MODERATE' | 'RISKY' | 'LONGSHOT' | string;
export type ModelConfidence = 'HIGH' | 'MEDIUM' | 'LOW' | 'VERY_LOW' | string;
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
export type QualificationStatus =
  | 'QUALIFIED'
  | 'QUALIFIED_VALUE'
  | 'QUALIFIED_PROBABILITY'
  | 'UNQUALIFIED_MARGINAL'
  | 'UNQUALIFIED_HIGH_UNCERTAINTY'
  | 'BORDERLINE'
  | 'ABSTAIN'
  | 'REJECTED'
  | 'GATED'
  | string;
export type MarketPeriod = 'FT' | 'FULL_TIME' | '1H' | 'FIRST_HALF' | '2H' | 'SECOND_HALF' | 'GAME' | 'H1' | 'Q1' | string;
export type LiveStateStatus =
  | 'PRE_MATCH'
  | 'LIVE'
  | 'HALF_TIME'
  | 'FULL_TIME'
  | 'POSTPONED'
  | 'CANCELED'
  | {
      isLive: boolean;
      minute?: number;
      homeScore?: number;
      awayScore?: number;
      homeRedCards: number;
      awayRedCards: number;
      isSupersededByRedCard: boolean;
      statusNotice: string;
      [key: string]: any;
    };

export type MarketCategory =
  | 'MATCH_RESULT'
  | 'DOUBLE_CHANCE'
  | 'DRAW_NO_BET'
  | 'GOALS'
  | 'MULTI_GOALS'
  | 'GOAL_RUNS'
  | 'BTTS'
  | 'CORNERS'
  | 'CARDS'
  | 'HANDICAP'
  | 'ASIAN_HANDICAP'
  | 'HALVES'
  | 'HALF_TIME'
  | 'TEAM_GOALS'
  | 'GOAL_BOUNDS'
  | 'SHOTS'
  | 'CORRECT_SCORE'
  | 'BASKETBALL_TOTAL'
  | 'OTHER'
  | string;

export type SupportedOptionType =
  | 'SINGLE'
  | 'OVER_UNDER'
  | 'RANGE'
  | 'YES_NO'
  | 'THREE_WAY'
  | 'TWO_WAY'
  | 'HANDICAP'
  | 'DOUBLE_CHANCE'
  | 'CORRECT_SCORE'
  | 'CUSTOM'
  | string;

export type StateTag =
  | 'HIGH_TEMPO'
  | 'LOW_TEMPO'
  | 'HOME_DOMINANT'
  | 'AWAY_DOMINANT'
  | 'EVEN_MATCHUP'
  | 'CARD_PRONE'
  | 'CORNER_HEAVY'
  | 'CONGESTED'
  | 'DERBY'
  | 'ROTATION_RISK'
  | 'WEATHER_RISK'
  | 'THIN_HISTORY'
  | string;

export type FactorCode =
  | 'FORM'
  | 'XG'
  | 'H2H'
  | 'REST'
  | 'CONGESTION'
  | 'REFEREE'
  | 'WEATHER'
  | 'LINEUP'
  | 'MANAGER'
  | 'HOME_ADVANTAGE'
  | 'DERBY'
  | 'MARKET_DISAGREEMENT'
  | 'VARIANCE'
  | string;

export interface Competition {
  id: string;
  code: string;
  name: string;
  country?: string;
  emblem?: string;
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
  logo?: string;
  [key: string]: any;
}

export interface VerifiedMatchOdds {
  bookmaker?: string;
  observedAt?: string;
  homeWin?: number;
  draw?: number;
  awayWin?: number;
  over15?: number;
  under15?: number;
  over25?: number;
  under25?: number;
  over35?: number;
  under35?: number;
  bttsYes?: number;
  bttsNo?: number;
  byMarket?: Record<string, number>;
  snapshots?: any[];
  [key: string]: any;
}

export interface LineupPlayer {
  id?: string | number;
  playerId?: string | number;
  name?: string;
  playerName?: string;
  position?: string;
  shirtNumber?: number | null;
  starter?: boolean;
  isStarter?: boolean;
  rating?: number | null;
  isKeyPlayer?: boolean;
  minutesPlayed?: number;
  goals?: number;
  assists?: number;
  [key: string]: any;
}

export interface TeamLineup {
  teamId?: string;
  teamName?: string;
  formation?: string | null;
  coach?: string | null;
  confirmed?: boolean;
  status?: string;
  startingXI?: LineupPlayer[];
  starters?: LineupPlayer[];
  bench?: LineupPlayer[];
  missing?: LineupPlayer[];
  fetchedAt?: string;
  [key: string]: any;
}

export interface LineupComparison {
  homeConfirmed?: TeamLineup | boolean | any;
  awayConfirmed?: TeamLineup | boolean | any;
  homeImpactScore?: number;
  awayImpactScore?: number;
  summary?: string;
  keyAbsences?: string[];
  [key: string]: any;
}

export interface PickRevisionRecord {
  id?: string;
  pickId?: string;
  fixtureId?: string;
  revisedAt?: string;
  recordedAt?: string;
  reason?: string;
  label?: string;
  previousMarketCode?: string | null;
  newMarketCode?: string | null;
  previousProbability?: number | null;
  newProbability?: number | null;
  [key: string]: any;
}

export interface FixtureTeamLineupState {
  expected: TeamLineup;
  confirmed?: TeamLineup | null;
  comparison?: LineupComparison | any;
  [key: string]: any;
}

export interface FixtureLineupState {
  fixtureId?: string;
  status?: 'CONFIRMED' | 'PROBABLE' | 'UNAVAILABLE' | 'PENDING' | 'confirmed' | 'expected' | 'unavailable' | string;
  expectedReleaseTimeFormatted?: string;
  isWithin30MinsOfKickoff?: boolean;
  home?: FixtureTeamLineupState;
  away?: FixtureTeamLineupState;
  comparison?: LineupComparison | null;
  anyKeyPlayerOut?: boolean;
  firstKeyPlayerOutName?: string | null;
  pickReviewRequired?: boolean;
  impactSummaries?: string[];
  lastUpdated?: string | null;
  revisions?: PickRevisionRecord[];
  [key: string]: any;
}

export interface ExplanationDriverTile {
  label: string;
  value: string;
  direction?: 'up' | 'down' | 'neutral' | 'positive' | 'negative';
  detail?: string;
  [key: string]: any;
}

export type MarketBoardReason =
  | string
  | {
      text?: string;
      type?: 'pro' | 'con' | 'info' | string;
      [key: string]: any;
    };

export interface MarketBoardEntry {
  marketCode: string;
  marketName: string;
  selection: string;
  probability?: number | null;
  calibratedProbability?: number | null;
  confidenceTier?: ConfidenceTier;
  reasons?: MarketBoardReason[];
  decimalOdds?: number | null;
  [key: string]: any;
}

export interface WrittenMatchAlternate {
  marketCode: string;
  marketName?: string;
  selection: string;
  probability: number;
  confidenceTier?: ConfidenceTier;
  reason?: string;
  [key: string]: any;
}

export interface WrittenMatchExplanation {
  headline?: string;
  summary?: string;
  activePickMarketCode?: string | null;
  drivers?: ExplanationDriverTile[];
  alternates?: WrittenMatchAlternate[];
  marketBoard?: MarketBoardEntry[];
  risks?: string[];
  reasoning?: {
    status?: string;
    topPick?: {
      marketCode?: string;
      selection?: string;
      probability?: number;
      confidenceTier?: ConfidenceTier;
      [key: string]: any;
    } | null;
    [key: string]: any;
  };
  generatedAt?: string;
  [key: string]: any;
}

export interface MultiGoalsMeta {
  minGoals: number;
  maxGoals: number | null;
  side?: 'total' | 'home' | 'away';
  label?: string;
  [key: string]: any;
}

export interface GoalRunsMeta {
  pattern?: string;
  team?: 'home' | 'away' | 'either' | string;
  homeXg?: number;
  awayXg?: number;
  totalXg?: number;
  streakLength?: number;
  streakProb?: number;
  outcome?: string;
  [key: string]: any;
}

export interface PickEvidence {
  sampleSize?: number;
  baseRate?: number;
  lift?: number;
  signals?: string[];
  [key: string]: any;
}

export interface H2HPanelData {
  matchesPlayed?: number;
  homeWins?: number;
  draws?: number;
  awayWins?: number;
  avgTotalGoals?: number;
  bttsRate?: number;
  over25Rate?: number;
  recentMeetings?: any[];
  resultsSummary?: string;
  sameVenueSummary?: string;
  effectLine?: string;
  conflictRiskLine?: string;
  [key: string]: any;
}

export interface ContextFactorMeasurement {
  code?: FactorCode;
  factorCode?: FactorCode;
  label?: string;
  factorName?: string;
  value?: number | string;
  homeValue?: number | string;
  awayValue?: number | string;
  normalized?: number;
  confidence?: number;
  source?: string;
  [key: string]: any;
}

export interface FactorContribution {
  code?: FactorCode;
  factorCode?: FactorCode;
  label?: string;
  factorName?: string;
  delta?: number;
  direction?: 'up' | 'down' | 'neutral' | 'positive' | 'negative' | string;
  explanation?: string;
  [key: string]: any;
}

export interface MissingFactorFlag {
  code?: FactorCode;
  factorCode?: FactorCode;
  factorName?: string;
  reason: string;
  uncertaintyPenalty?: number;
  [key: string]: any;
}

export interface FixtureStateTagInfo {
  tag: StateTag;
  label: string;
  severity?: 'low' | 'medium' | 'high';
  description?: string;
  [key: string]: any;
}

export interface LeagueColumnCapabilities {
  hasXg?: boolean;
  hasCorners?: boolean;
  hasCards?: boolean;
  hasShots?: boolean;
  hasShotsOnTarget?: boolean;
  hasOdds?: boolean;
  hasHalfTime?: boolean;
  hasReferee?: boolean;
  [key: string]: any;
}

export interface MarketDefinition {
  code: string;
  name: string;
  category: MarketCategory;
  optionType: SupportedOptionType;
  period: MarketPeriod;
  line?: number | null;
  description?: string;
  [key: string]: any;
}

export interface PredictionExplanation {
  summary: string;
  bullets?: string[];
  drivers?: ExplanationDriverTile[];
  risks?: string[];
  [key: string]: any;
}

export interface MarketPrediction {
  id?: string;
  fixtureId?: string;
  marketCode: string;
  marketName: string;
  marketCategory?: MarketCategory;
  marketScope?: string;
  marketOdds?: number | null;
  priceSource?: string | null;
  uncertaintySpread?: number | null;
  handicapLine?: number | null;
  category?: MarketCategory;
  optionType?: SupportedOptionType;
  period?: MarketPeriod;
  selection: string;
  line?: number | null;
  modelProbability: number;
  rawModelProbability?: number;
  calibratedProbability?: number;
  impliedProbability?: number | null;
  demarginedMarketProbability?: number | null;
  edge?: number | null;
  decimalOdds?: number | null;
  bookmakerName?: string | null;
  confidenceTier?: ConfidenceTier;
  modelConfidence?: ModelConfidence;
  riskTier?: RiskTier;
  qualificationStatus?: QualificationStatus;
  explanation?: PredictionExplanation;
  evidence?: PickEvidence;
  multiGoalsMeta?: MultiGoalsMeta;
  goalRunsMeta?: GoalRunsMeta;
  settlementStatus?: SettlementStatus;
  actualStatValue?: number | string | null;
  lineComparisonText?: string | null;
  isTopPick?: boolean;
  isSpeculative?: boolean;
  isExperimental?: boolean;
  experimentalLabel?: string | null;
  headlineSelectionReason?: string | null;
  plainEnglishReason?: string | null;
  [key: string]: any;
}

export interface Fixture {
  id: string;
  providerId?: string;
  sport?: Sport;
  competition: Competition;
  competitionId?: string;
  competitionCode?: string;
  homeTeam: Team;
  awayTeam: Team;
  kickoffTime: string;
  status: MatchStatus;
  venue?: string | null;
  referee?: string | null;
  matchday?: number | null;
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
  basketballStats?: Record<string, any> | null;
  verifiedOdds?: VerifiedMatchOdds | null;
  writtenExplanation?: WrittenMatchExplanation | null;
  lineupState?: FixtureLineupState | null;
  dataFreshness?: string | null;
  lastCheckedAt?: string | null;
  source?: string | null;
  [key: string]: any;
}

export interface FixtureServerStats {
  homeTeamStats?: Record<string, any>;
  awayTeamStats?: Record<string, any>;
  dataCoveragePct?: number;
  noRecommendationReason?: string | null;
  [key: string]: any;
}

export interface FixtureContext {
  fixture?: Fixture;
  fixtureId?: string;
  stats?: FixtureServerStats;
  homeXg?: number;
  awayXg?: number;
  expectedCorners?: number;
  expectedCards?: number;
  expectedShots?: number;
  factors?: ContextFactorMeasurement[] & Record<string, any>;
  factorContributions?: FactorContribution[];
  missingFactors?: MissingFactorFlag[];
  stateTags?: StateTag[];
  stateTagInfos?: FixtureStateTagInfo[];
  h2h?: H2HPanelData | null;
  capabilities?: LeagueColumnCapabilities;
  isDerby?: boolean;
  noRecommendationReason?: string | null;
  [key: string]: any;
}

export interface CalibrationBucket {
  label?: string;
  binRange: string;
  binCenter?: number;
  minProb?: number;
  maxProb?: number;
  predictedMean?: number;
  predictedProbMean?: number;
  actualRate?: number;
  observedFrequency?: number;
  sampleSize?: number;
  sampleCount?: number;
  brierScore?: number;
  [key: string]: any;
}

export interface NBATeamStats {
  teamId?: string;
  teamName?: string;
  abbreviation?: string;
  pace?: number;
  offRating?: number;
  defRating?: number;
  netRating?: number;
  pointsPerGame?: number;
  pointsAllowedPerGame?: number;
  [key: string]: any;
}

export interface UserPreferences {
  oddsFormat: 'decimal' | 'fractional' | 'american';
  showImpliedProbability: boolean;
  defaultSport: SportFilter;
  monochromeMode: boolean;
  compactCards: boolean;
  minimumConfidence: ConfidenceTier;
  savedCompetitionIds: string[];
  [key: string]: any;
}

export type FixtureProfile = string;

export interface GoalMarginDistribution {
  margin?: number;
  label?: string;
  probability?: number;
  [key: string]: any;
}

export interface AttackingDefendingMatchup {
  metric?: string;
  homeValue?: number;
  awayValue?: number;
  edge?: 'home' | 'away' | 'even' | string;
  [key: string]: any;
}

export interface PlayerContribution {
  playerName: string;
  team: string;
  impact?: number;
  role?: string;
  [key: string]: any;
}

export interface SituationalPatternInsight {
  name?: string;
  label?: string;
  rate?: number;
  sampleSize?: number;
  note?: string;
  [key: string]: any;
}

export interface SimilarFixturesComparison {
  fixtureLabel?: string;
  similarMatchesCount?: number;
  ci95?: [number, number] | number[];
  divergenceFromModel?: number;
  date?: string;
  score?: string;
  similarity?: number;
  [key: string]: any;
}

export interface SubstituteOption {
  marketCode: string;
  selection: string;
  probability?: number;
  modelProbability?: number;
  varianceReductionPct?: number;
  reason?: string;
  [key: string]: any;
}
