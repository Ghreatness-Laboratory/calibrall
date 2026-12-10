// Core shared domain types for Calibrall

export type Sport = 'football' | 'basketball';
export type SportFilter = 'all' | Sport;

export type MatchStatus =
  | 'SCHEDULED'
  | 'TIMED'
  | 'IN_PLAY'
  | 'PAUSED'
  | 'FINISHED'
  | 'POSTPONED'
  | 'CANCELED';

export type SettlementStatus =
  | 'PENDING'
  | 'WON'
  | 'HALF_WON'
  | 'HALF_LOST'
  | 'LOST'
  | 'PUSH'
  | 'VOID'
  | 'AWAITING_GOAL_DATA';

export type ConfidenceTier = 'HIGH' | 'MEDIUM' | 'LOW';
export type ModelConfidence = 'VERY_HIGH' | 'HIGH' | 'MODERATE' | 'MEDIUM' | 'LOW';
export type RiskTier = 'SAFE' | 'MODERATE' | 'RISKY' | 'LONGSHOT' | ConfidenceTier;

export type MarketPeriod = 'REGULAR_TIME' | 'FULL_TIME' | 'FIRST_HALF' | 'SECOND_HALF';

export type MarketCategory =
  | 'match_result'
  | 'double_chance'
  | 'draw_no_bet'
  | 'handicap'
  | 'total_goals'
  | 'team_goals'
  | 'btts'
  | 'multi_goals'
  | 'goal_bounds'
  | 'goal_runs'
  | 'total_corners'
  | 'team_corners'
  | 'bookings'
  | 'half_time'
  | 'combos'
  | 'moneyline'
  | 'spread'
  | 'total_points'
  | 'team_totals';

export type SupportedOptionType =
  | 'win'
  | 'draw'
  | 'double_chance'
  | 'over_under_goals'
  | 'both_teams_to_score'
  | 'corners'
  | 'bookings'
  | 'highest_scoring_half'
  | 'first_half_goals'
  | 'second_half_result'
  | 'draw_no_bet'
  | 'asian_handicap'
  | 'european_handicap'
  | 'goal_bounds'
  | 'team_goal_bounds'
  | 'corner_handicap'
  | 'team_bookings'
  | 'booking_points'
  | 'win_draw_combo'
  | 'multi_goals'
  | 'team_multi_goals'
  | 'first_half_multi_goals'
  | 'goal_runs'
  | 'moneyline'
  | 'spread'
  | 'total_points'
  | 'team_totals';

export type QualificationStatus =
  | 'QUALIFIED_VALUE'
  | 'QUALIFIED_PROBABILITY'
  | 'QUALIFIED_SPECULATIVE'
  | 'NOT_QUALIFIED'
  | 'ABSTAINED'
  | string;

export type FactorCode =
  | 'team_form'
  | 'squad_state'
  | 'match_stakes'
  | 'schedule_fatigue'
  | 'tactical_matchup'
  | 'referee_rules'
  | 'environment'
  | 'head_to_head'
  | 'managerial_changes'
  | 'market_signals';

export type StateTag =
  | 'high-stakes'
  | 'derby'
  | 'dead-rubber'
  | 'fixture-congested'
  | 'key-absences'
  | 'new-manager'
  | 'low-sample'
  | 'lineup-unconfirmed'
  | 'wing-heavy'
  | 'slow-starter'
  | 'high-fatigue';

export type FixtureProfile =
  | 'one_man_dependent'
  | 'congested_rotation'
  | 'discipline_heavy'
  | 'wing_set_piece'
  | 'strong_favourite'
  | 'tight_low_scoring'
  | 'open_high_scoring'
  | 'balanced_competitive';

export interface LiveStateStatus {
  isLive: boolean;
  minute?: number;
  homeScore?: number;
  awayScore?: number;
  homeRedCards: number;
  awayRedCards: number;
  isSupersededByRedCard: boolean;
  statusNotice: string;
  [key: string]: any;
}

export type MarketBoardReason =
  | 'disabled by policy'
  | 'not enough history'
  | 'below the confidence threshold'
  | 'no data for this market'
  | string;

export interface Competition {
  id: string;
  code: string;
  name: string;
  country: string;
  sport?: Sport;
  emblemUrl?: string | null;
  tier?: number;
  avgGoalsPerGame?: number;
  avgCornersPerGame?: number;
  avgCardsPerGame?: number;
  isActive?: boolean;
  [key: string]: any;
}

export interface Team {
  id: string;
  name: string;
  shortName?: string | null;
  tla?: string | null;
  crestUrl?: string | null;
  logoUrl?: string | null;
  logoSource?: string | null;
  attackRating?: number | null;
  defenseRating?: number | null;
  cornerAttackRating?: number | null;
  disciplineRating?: number | null;
  sampleMatches?: number | null;
  isPromoted?: boolean;
  [key: string]: any;
}

export interface VerifiedMatchOdds {
  source?: string;
  bookmakerName?: string;
  fetchedAt?: string;
  isFresh?: boolean;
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
  dc1X?: number | null;
  dcX2?: number | null;
  dc12?: number | null;
  markets?: Record<string, number>;
  [key: string]: any;
}

export interface LeagueColumnCapabilities {
  competitionCode?: string;
  leagueGroup?: 'UK_WITH_REF' | 'EURO_NO_REF' | 'EXTRA_GOALS_ONLY';
  hasGoals?: boolean;
  hasHalfTimeGoals?: boolean;
  hasCorners?: boolean;
  hasCards?: boolean;
  hasYellowRedSplit?: boolean;
  hasReferee?: boolean;
  hasShots?: boolean;
  hasFouls?: boolean;
  hasOdds?: boolean;
  [key: string]: any;
}

export interface MultiGoalsMeta {
  scope?: 'home' | 'away' | 'first_half' | 'full_match';
  minGoals: number;
  maxGoals: number;
  bandLabel?: string;
  side?: 'home' | 'away' | 'match';
  period?: MarketPeriod;
  expectedTotalGoals?: number;
  span?: number;
  last10Hits?: number;
  last10Total?: number;
  [key: string]: any;
}

export interface GoalRunsMeta {
  streakLength: number;
  outcome: 'yes' | 'no' | string;
  streakProb?: number;
  calibratedProb?: number;
  homeXg?: number;
  awayXg?: number;
  totalXg?: number;
  [key: string]: any;
}

export interface ContextFactorMeasurement {
  factorCode: FactorCode;
  factorName: string;
  category: string;
  homeValue?: string;
  awayValue?: string;
  description: string;
  marketWeights: Partial<Record<MarketCategory, number>>;
  isMeasured: boolean;
  isMissing: boolean;
  shrinkageApplied?: number;
  [key: string]: any;
}

export interface FactorContribution {
  factorCode: FactorCode;
  factorName: string;
  weight: number;
  impactDescription?: string;
  direction?: 'positive' | 'negative' | 'neutral';
  ablationGainBrier?: number;
  [key: string]: any;
}

export interface MissingFactorFlag {
  factorCode: FactorCode;
  factorName: string;
  reason: string;
  impact?: string;
  [key: string]: any;
}

export interface FixtureStateTagInfo {
  tag: StateTag;
  label: string;
  description: string;
  uncertaintyMultiplier: number;
  affectedMarkets: MarketCategory[];
  hypothesis: string;
}

export interface GoalMarginDistribution {
  favWinsBy1Prob: number;
  favWinsBy2Prob: number;
  favWinsBy3PlusProb: number;
  drawProb: number;
  underdogWinProb: number;
  totalGoalsDist?: {
    under15Prob: number;
    exact2Prob: number;
    exact3Prob: number;
    over35Prob: number;
  };
  [key: string]: any;
}

export interface PlayerContribution {
  playerId: string;
  playerName: string;
  team: string;
  position: string;
  minutesPlayed: number;
  goals: number;
  assists: number;
  xG: number;
  goalShare: number;
  isPenaltyTaker?: boolean;
  isCornerTaker?: boolean;
  status?: string;
  [key: string]: any;
}

export interface AttackingDefendingMatchup {
  homeAttackVsAwayDefense?: number;
  awayAttackVsHomeDefense?: number;
  summary?: string;
  [key: string]: any;
}

export interface SituationalPatternInsight {
  patternCode?: string;
  title?: string;
  name?: string;
  category?: string;
  description: string;
  historicalSample?: number;
  sampleSize?: number;
  historicalRate?: number;
  observedHitRate?: number;
  leagueBaseline?: number;
  shrunkRate?: number;
  shrunkHitRate?: number;
  confidenceInterval95?: [number, number];
  isAblationValidated?: boolean;
  ablationGainBrier?: number;
  effectDirection?: string;
  relevantMarkets?: MarketCategory[];
  [key: string]: any;
}

export interface SimilarFixturesComparison {
  count?: number;
  similarMatchesCount?: number;
  similarMatches?: any[];
  marketHitRate?: number;
  marketSampleSize?: number;
  ci95?: [number, number];
  divergenceFromModel?: number;
  divergenceWarning?: boolean;
  avgTotalGoals?: number;
  avgTotalCorners?: number;
  avgCards?: number;
  bttsRate?: number;
  homeWinRate?: number;
  drawRate?: number;
  awayWinRate?: number;
  matches?: any[];
  [key: string]: any;
}

export interface SubstituteOption {
  marketCode: string;
  selection: string;
  marketName?: string;
  optionType?: SupportedOptionType;
  modelProbability: number;
  calibratedProbability?: number;
  edgeOverBaseline?: number;
  reason?: string;
  [key: string]: any;
}

export interface PickEvidence {
  walkForwardValidation?: {
    matches?: number;
    samples?: number;
    brierSkill?: number;
    allowed?: boolean;
    reason?: string;
    [key: string]: any;
  };
  dataPoints?: Array<{ metricName: string; value: string | number }>;
  [key: string]: any;
}

export interface PredictionExplanation {
  summary?: string;
  keyReasons?: string[];
  riskWarnings?: string[];
  dataPoints?: Array<{ metricName: string; value: string | number }>;
  [key: string]: any;
}

export interface MarketDefinition {
  marketCode: string;
  optionType: SupportedOptionType;
  marketCategory: MarketCategory;
  marketName: string;
  selection: string;
  period: MarketPeriod;
  line?: number;
  settlementRule?: string;
  [key: string]: any;
}

export interface MarketPrediction {
  id?: string;
  fixtureId?: string;
  marketCode: string;
  optionType: SupportedOptionType;
  marketCategory: MarketCategory;
  marketName: string;
  marketScope?: string;
  selection: string;
  period: MarketPeriod;
  line?: number;
  side?: 'home' | 'away' | 'match';
  settlementRule?: string;
  modelProbability: number;
  rawModelProbability?: number;
  calibratedProbability?: number;
  baselineProbability?: number;
  competitionBaseRate?: number;
  impliedProbability?: number | null;
  marketOdds?: number | null;
  priceSource?: string | null;
  fairOdds?: number | null;
  expectedValue?: number | null;
  edge?: number | null;
  edgeOverBaseline?: number | null;
  rankingScore?: number;
  scorecardChecksPassed?: number;
  scorecardChecksTotal?: number;
  confidenceTier?: ConfidenceTier;
  modelConfidence?: ModelConfidence;
  riskTier?: RiskTier;
  confidenceReason?: string;
  qualificationStatus?: QualificationStatus;
  isTopPick?: boolean;
  isValidated?: boolean;
  isSpeculative?: boolean;
  sanityTripwire?: boolean;
  experimentalLabel?: string;
  abstainReason?: string;
  headlineSelectionReason?: string;
  plainEnglishReason?: string;
  riskFlags?: string[];
  uncertaintySpread?: number;
  dataCompletenessScore?: number;
  dataQualityScore?: number;
  evidenceTier?: string;
  isProbabilityBasedAnalysis?: boolean;
  stateTags?: StateTag[];
  lineupStatus?: string;
  pushProbability?: number;
  winProb?: number;
  pushProb?: number;
  lossProb?: number;
  handicapType?: 'asian' | 'european';
  handicapLine?: number;
  goalBand?: string;
  multiGoalsMeta?: MultiGoalsMeta;
  goalRunsMeta?: GoalRunsMeta;
  settlementStatus?: SettlementStatus;
  actualStatValue?: number | string | null;
  lineComparisonText?: string | null;
  evidence?: PickEvidence;
  explanation?: PredictionExplanation;
  dataPoints?: Array<{ metricName: string; value: string | number }>;
  factorContributions?: FactorContribution[];
  topFactorContributions?: FactorContribution[];
  substituteOption?: SubstituteOption | null;
  h2hWeightApplied?: number;
  h2hDelta?: number;
  baselineProbabilityWithoutH2H?: number;
  h2hAdjustedProbability?: number;
  h2hPromotedForMarket?: boolean;
  v25?: any;
  [key: string]: any;
}

export interface ExplanationDriverTile {
  label: string;
  value: string;
}

export interface WrittenMatchAlternate {
  marketCode: string;
  marketName: string;
  marketScope?: string;
  selection: string;
  calibratedProbability?: number;
  probability?: number;
  confidenceTier?: 'HIGH' | 'MEDIUM' | 'LOW';
  checksPassed?: number;
  totalChecks?: number;
  marketOdds?: number | null;
  expectedValue?: number | null;
  whyNotTopPick?: string;
  [key: string]: any;
}

export interface MarketBoardEntry {
  marketCode: string;
  marketName: string;
  marketScope?: string;
  optionType: SupportedOptionType | string;
  marketCategory: MarketCategory | string;
  selection: string;
  calibratedProbability: number | null;
  recommended: boolean;
  isTopPick: boolean;
  isExperimental: boolean;
  experimentalLabel?: string;
  reasonNotRecommended?: MarketBoardReason;
  probabilityWithoutH2H?: number | null;
  probabilityWithH2H?: number | null;
  h2hDelta?: number;
  h2hPromoted?: boolean;
  confidenceTier?: ConfidenceTier | string;
  line?: number;
  isValidated?: boolean;
  [key: string]: any;
}

export interface H2HPanelData {
  meetingsCount: number;
  homeWins?: number;
  draws?: number;
  awayWins?: number;
  resultsSummaryText?: string;
  avgTotalGoals?: number;
  bttsRate?: number | null;
  over25Rate?: number | null;
  avgTotalCorners?: number | null;
  avgTotalCards?: number | null;
  [key: string]: any;
}

export interface WrittenMatchExplanation {
  summary?: string;
  oneLineSummary?: string;
  fullSummary?: string;
  activePickMarketCode?: string | null;
  activePickMarketName?: string | null;
  activePickMarketScope?: string | null;
  activePickSelection?: string | null;
  headlineSelectionReason?: string;
  driverTiles?: ExplanationDriverTile[];
  alternates?: WrittenMatchAlternate[];
  marketBoard?: MarketBoardEntry[];
  h2hPanel?: H2HPanelData;
  tierLocked?: boolean;
  reasoning?: {
    status?: string;
    topPick?: {
      marketCode?: string;
      selection?: string;
      marketName?: string;
      marketScope?: string;
      calibratedProbability?: number;
      confidenceTier?: ConfidenceTier | string;
      [key: string]: any;
    } | null;
    [key: string]: any;
  };
  [key: string]: any;
}

export interface FixtureContext {
  fixtureId: string;
  homeTeamName: string;
  awayTeamName: string;
  competitionCode: string;
  competitionName?: string;
  kickoffTime?: string;
  homeAttackRating: number;
  homeDefenseRating: number;
  awayAttackRating: number;
  awayDefenseRating: number;
  home1HAttackRating?: number;
  home1HDefenseRating?: number;
  away1HAttackRating?: number;
  away1HDefenseRating?: number;
  home2HAttackRating?: number;
  home2HDefenseRating?: number;
  away2HAttackRating?: number;
  away2HDefenseRating?: number;
  homeCornerForRating?: number;
  homeCornerAgainstRating?: number;
  awayCornerForRating?: number;
  awayCornerAgainstRating?: number;
  homeCornerSampleCount?: number;
  awayCornerSampleCount?: number;
  homeCardForRating?: number;
  homeCardAgainstRating?: number;
  awayCardForRating?: number;
  awayCardAgainstRating?: number;
  homeCardSampleCount?: number;
  awayCardSampleCount?: number;
  homeXg: number;
  awayXg: number;
  expectedCornersHome: number;
  expectedCornersAway: number;
  expectedCards: number;
  expectedCardsHome?: number;
  expectedCardsAway?: number;
  referee?: string;
  refereeAnnounced?: boolean;
  refereeMatchCount?: number;
  refereeShrunkRate?: number;
  refereeLeagueBaseline?: number;
  isDerby?: boolean;
  derbyName?: string;
  derbySource?: string;
  leagueCapabilities?: LeagueColumnCapabilities;
  uncertaintyScore: number | null;
  dataCoverageScore: number | null;
  sampleSizeMatches: number;
  homeSampleMatches?: number;
  awaySampleMatches?: number;
  stateTags?: StateTag[];
  lineupConfirmed?: boolean;
  verifiedOdds?: VerifiedMatchOdds;
  insufficientData?: boolean;
  hasRealTeamStrength?: boolean;
  noRecommendationReason?: string;
  [key: string]: any;
}

export interface Fixture {
  id: string;
  providerId?: string;
  sport?: Sport;
  competitionId?: string;
  competition: Competition;
  season?: string;
  matchday?: number | null;
  homeTeam: Team;
  awayTeam: Team;
  kickoffTime: string;
  status: MatchStatus;
  minute?: number | null;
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
  referee?: string | null;
  venue?: string | null;
  verifiedOdds?: VerifiedMatchOdds;
  insufficientData?: boolean;
  writtenExplanation?: WrittenMatchExplanation;
  basketballStats?: any;
  lastCheckedAt?: string | null;
  dataFreshness?: string | null;
  serverStats?: any;
  [key: string]: any;
}

export interface LineupPlayer {
  playerId: string;
  playerName: string;
  position: string;
  jerseyNumber?: number;
  isStarter: boolean;
  isKeyPlayer?: boolean;
  isCaptain?: boolean;
  minutesPlayed?: number;
  goals?: number;
  assists?: number;
  role?: string;
  status?: string;
  replacedBy?: string;
}

export interface TeamLineup {
  teamId: string;
  teamName: string;
  formation?: string;
  status: 'predicted' | 'confirmed' | string;
  starters: LineupPlayer[];
  bench: LineupPlayer[];
  fetchedAt?: string;
  [key: string]: any;
}

export interface LineupComparison {
  rotationsCount?: number;
  formationChanged?: boolean;
  missingKeyPlayers?: LineupPlayer[] | any[];
  summary?: string;
  [key: string]: any;
}

export interface FixtureLineupState {
  fixtureId: string;
  status: string;
  homeExpected?: TeamLineup;
  awayExpected?: TeamLineup;
  homeConfirmed?: TeamLineup;
  awayConfirmed?: TeamLineup;
  comparison?: LineupComparison;
  confirmedAt?: string;
  [key: string]: any;
}

export interface PickRevisionRecord {
  id?: string;
  pickId?: string;
  fixtureId: string;
  revisionNumber?: number;
  label?: string;
  recordedAt?: string;
  timestamp?: string;
  kickoffTime?: string;
  marketCode?: string;
  marketName?: string;
  selection?: string;
  probability?: number;
  gradingStatus?: string;
  logLoss?: number;
  reason?: string;
  previousPick?: string;
  newPick?: string;
  [key: string]: any;
}

export interface CalibrationBucket {
  binLabel?: string;
  binRange?: string;
  binCenter?: number;
  rangeLabel?: string;
  predictedProbMean: number;
  observedFrequency: number;
  count?: number;
  sampleCount?: number;
  [key: string]: any;
}

export interface NBATeamStats {
  teamId?: string;
  teamAbbr?: string;
  abbreviation?: string;
  teamName?: string;
  conference?: string;
  division?: string;
  season?: string;
  offEff?: number;
  defEff?: number;
  poss?: number;
  offensiveEfficiency?: number;
  defensiveEfficiency?: number;
  possessions?: number;
  pace?: number;
  ortg?: number;
  drtg?: number;
  gamesPlayed?: number;
  lastUpdated?: string;
  source?: string;
  [key: string]: any;
}

export interface UserPreferences {
  timezone: string;
  preferredCompetitions: string[];
  favoriteTeams: string[];
  preferredMarkets: string[];
  preferredOptionTypes: string[];
  minProbabilityThreshold: number;
  minEdgeThreshold: number;
  emailNotificationsEnabled: boolean;
  [key: string]: any;
}
