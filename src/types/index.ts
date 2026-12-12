export type Sport = 'football' | 'basketball';
export type SportFilter = 'all' | Sport;

export type MatchStatus =
  | 'SCHEDULED'
  | 'TIMED'
  | 'IN_PLAY'
  | 'PAUSED'
  | 'FINISHED'
  | 'POSTPONED'
  | 'CANCELED'
  | 'SUSPENDED'
  | 'ABANDONED';

export type SettlementStatus =
  | 'PENDING'
  | 'WON'
  | 'HALF_WON'
  | 'LOST'
  | 'HALF_LOST'
  | 'PUSH'
  | 'VOID'
  | 'AWAITING_GOAL_DATA';

export type ConfidenceTier = 'HIGH' | 'MEDIUM' | 'LOW';
export type RiskTier = 'SAFE' | 'MODERATE' | 'RISKY' | 'LONGSHOT' | 'HIGH' | 'MEDIUM' | 'LOW';
export type ModelConfidence = 'VERY_HIGH' | 'HIGH' | 'MODERATE' | 'LOW' | 'High' | 'Medium' | 'Low';

export type QualificationStatus =
  | 'QUALIFIED_VALUE'
  | 'QUALIFIED_PROBABILITY'
  | 'PROBABILITY_ANALYSIS_ONLY'
  | 'UNQUALIFIED_NO_EDGE'
  | 'UNQUALIFIED_LOW_PROBABILITY'
  | 'UNQUALIFIED_HIGH_UNCERTAINTY'
  | 'UNQUALIFIED_MARGINAL'
  | 'NO_RECOMMENDATION'
  | 'NEEDS_HISTORY';

export type MarketPeriod = 'REGULAR_TIME' | 'FIRST_HALF' | 'SECOND_HALF' | 'FULL_TIME';

export type MarketCategory =
  | 'match_result'
  | 'double_chance'
  | 'draw_no_bet'
  | 'handicap'
  | 'total_goals'
  | 'team_goals'
  | 'multi_goals'
  | 'goal_bounds'
  | 'goal_runs'
  | 'btts'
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

export interface LeagueColumnCapabilities {
  hasGoals?: boolean;
  hasHalves?: boolean;
  hasCorners?: boolean;
  hasCards?: boolean;
  hasShots?: boolean;
  hasReferee?: boolean;
  hasOdds?: boolean;
  [key: string]: any;
}

export interface Competition {
  id: string;
  code: string;
  name: string;
  country?: string;
  sport?: Sport;
  emblem?: string;
  emblemUrl?: string;
  tier?: number;
  sortOrder?: number;
  aliases?: string[];
  avgGoalsPerGame?: number;
  avgCornersPerGame?: number;
  avgCardsPerGame?: number;
  freeFixturesProvider?: string | null;
  hasFreeFixturesSource?: boolean;
  fixtureCount?: number;
  storedMatchCount?: number;
  [key: string]: any;
}

export interface Team {
  id: string;
  name: string;
  shortName?: string;
  tla?: string;
  crest?: string;
  crestUrl?: string;
  fallbackCrestUrl?: string;
  logoUrl?: string;
  providerTeamId?: string;
  competitionCode?: string;
  attackRating?: number;
  defenseRating?: number;
  cornerAttackRating?: number;
  disciplineRating?: number;
  sampleMatches?: number;
  isPromoted?: boolean;
  [key: string]: any;
}

export interface VerifiedMatchOdds {
  bookmaker?: string;
  bookmakerName?: string;
  recordedAt?: string;
  observedAt?: string;
  homeWin?: number;
  draw?: number;
  awayWin?: number;
  over25?: number;
  under25?: number;
  over15?: number;
  under15?: number;
  over35?: number;
  under35?: number;
  bttsYes?: number;
  bttsNo?: number;
  [key: string]: any;
}

export interface LineupPlayer {
  playerId: string;
  playerName: string;
  position: 'GK' | 'DF' | 'MF' | 'FW' | string;
  jerseyNumber?: number;
  isStarter: boolean;
  isKeyPlayer?: boolean;
  isCaptain?: boolean;
  minutesPlayed?: number;
  goals?: number;
  assists?: number;
  status?: string;
}

export interface TeamLineup {
  teamId?: string;
  teamName?: string;
  formation?: string;
  status?: string;
  starters: LineupPlayer[];
  bench: LineupPlayer[];
  fetchedAt?: string;
  source?: string;
  isConfirmed?: boolean;
  [key: string]: any;
}

export interface LineupComparison {
  teamId?: string;
  teamName?: string;
  expectedFormation?: string;
  confirmedFormation?: string;
  formationChanged?: boolean;
  rotationCount?: number;
  missingKeyPlayers?: any[];
  surpriseStarters?: any[];
  addedPlayers?: any[];
  missingPlayers?: any[];
  impactSummary?: string[];
  hasKeyPlayerOut?: boolean;
  keyPlayerOutNames?: string[];
  similarityPct?: number;
  changesCount?: number;
  droppedKeyPlayers?: string[];
  summary?: string;
  [key: string]: any;
}

export interface FixtureLineupState {
  fixtureId: string;
  status: 'expected' | 'confirmed' | 'unavailable' | 'pending' | 'unreleased_late';
  homeConfirmed?: boolean;
  awayConfirmed?: boolean;
  isWithin30MinsOfKickoff?: boolean;
  expectedReleaseTimeFormatted?: string;
  anyKeyPlayerOut?: boolean;
  firstKeyPlayerOutName?: string;
  home: {
    expected: TeamLineup;
    confirmed?: TeamLineup;
    comparison?: LineupComparison;
  };
  away: {
    expected: TeamLineup;
    confirmed?: TeamLineup;
    comparison?: LineupComparison;
  };
  [key: string]: any;
}

export interface PlayerContribution {
  playerId: string;
  playerName: string;
  team: string;
  position: 'GK' | 'DF' | 'MF' | 'FW' | string;
  minutesPlayed: number;
  goals: number;
  assists: number;
  xG: number;
  goalShare: number;
  isPenaltyTaker: boolean;
  isCornerTaker: boolean;
  status: string;
}

export interface AttackingDefendingMatchup {
  homeAttackVsAwayDefense?: number;
  awayAttackVsHomeDefense?: number;
  homeScoringReliability?: number;
  awayScoringReliability?: number;
  homeXgOverperformanceShrunk?: number;
  awayXgOverperformanceShrunk?: number;
  homeScorerDependence?: number;
  awayScorerDependence?: number;
  homeKeyAttackerStatus?: string;
  awayKeyAttackerStatus?: string;
  homeDefensiveAbsences?: boolean;
  awayDefensiveAbsences?: boolean;
  matchupAdvantageScore?: number;
  summary: string;
  [key: string]: any;
}

export interface ContextFactorMeasurement {
  code?: FactorCode;
  factorCode?: FactorCode | string;
  name?: string;
  factorName?: string;
  category?: string;
  homeValue?: string;
  awayValue?: string;
  description?: string;
  marketWeights?: Partial<Record<MarketCategory, number>>;
  isMeasured?: boolean;
  isMissing?: boolean;
  available?: boolean;
  value?: number;
  normalizedImpact?: number;
  shrinkageApplied?: number;
  weight?: number;
  summary?: string;
  [key: string]: any;
}

export interface FactorContribution {
  factorCode: FactorCode;
  factorName: string;
  weight?: number;
  direction?: string;
  impactDirection?: 'positive' | 'negative' | 'neutral';
  impactDescription?: string;
  magnitude: number;
  description?: string;
  [key: string]: any;
}

export interface MissingFactorFlag {
  factorCode: FactorCode;
  factorName?: string;
  reason: string;
  uncertaintyPenalty?: number;
  uncertaintyImpact?: string;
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

export type FixtureProfile =
  | 'tight_low_scoring'
  | 'open_high_scoring'
  | 'strong_favourite'
  | 'discipline_heavy'
  | 'wing_set_piece'
  | 'one_man_dependent'
  | 'congested_rotation'
  | 'balanced_competitive';

export interface GoalMarginDistribution {
  favWinsBy1Prob: number;
  favWinsBy2Prob: number;
  favWinsBy3PlusProb: number;
  drawProb: number;
  underdogWinProb: number;
  totalGoalsDist: {
    under15Prob: number;
    exact2Prob: number;
    exact3Prob: number;
    over35Prob: number;
  };
}

export interface SituationalPatternInsight {
  title?: string;
  name?: string;
  category?: string;
  description: string;
  sampleSize: number;
  observedRate?: number;
  observedHitRate?: number;
  leagueBaseline?: number;
  shrunkHitRate?: number;
  confidenceInterval?: [number, number];
  confidenceInterval95?: [number, number];
  isAblationValidated?: boolean;
  ablationGainBrier?: number;
  effectDirection?: string;
  [key: string]: any;
}

export interface SimilarFixturesComparison {
  matchesCount?: number;
  summary?: string;
  matches?: any[];
  similarMatchesCount?: number;
  similarMatches?: Array<{
    fixtureName: string;
    date: string;
    score: string;
    similarityScore: number;
    [key: string]: any;
  }>;
  marketHitRate?: number;
  marketSampleSize?: number;
  ci95?: [number, number];
  divergenceFromModel?: number;
  divergenceWarning?: boolean;
  [key: string]: any;
}

export interface SubstituteOption {
  id?: string;
  originalPredictionId?: string;
  marketCode: string;
  marketName?: string;
  selection: string;
  optionType?: string;
  modelProbability?: number;
  baselineProbability?: number;
  edgeOverBaseline?: number;
  odds?: number;
  impliedProbability?: number;
  expectedValue?: number;
  varianceReductionPct?: number;
  fragilityScore?: number;
  reasonForSwap?: string;
  isValidated?: boolean;
  marginDetails?: GoalMarginDistribution;
  probability?: number;
  reason?: string;
  [key: string]: any;
}

export interface LiveStateStatus {
  isLive: boolean;
  isSupersededByRedCard?: boolean;
  statusNotice: string;
  [key: string]: any;
}

export interface MultiGoalsMeta {
  minGoals: number;
  maxGoals: number;
  span?: number;
  band?: string;
  scope?: 'full_match' | 'home' | 'away' | 'first_half';
  side?: 'home' | 'away' | 'match';
  expectedTotalGoals?: number;
  last10Hits?: number;
  last10Total?: number;
  [key: string]: any;
}

export interface GoalRunsMeta {
  runLength?: 2 | 3;
  direction?: 'yes' | 'no';
  streakLength?: 2 | 3;
  outcome?: 'YES' | 'NO' | string;
  homeXg?: number;
  awayXg?: number;
  totalXg?: number;
  pHomeGoal?: number;
  streakProb?: number;
  calibratedProb?: number;
  assumptionNote?: string;
  exactP?: number;
  isExperimental?: boolean;
  [key: string]: any;
}

export interface PickEvidence {
  sampleSizes?: {
    homeMatches?: number;
    awayMatches?: number;
    h2hMeetings?: number;
    [key: string]: any;
  };
  walkForwardValidation?: {
    matches?: number;
    brierScore?: number;
    allowed?: boolean;
    [key: string]: any;
  };
  referee?: {
    name?: string;
    announced?: boolean;
    leagueBaseline?: number;
    explanation?: string;
    [key: string]: any;
  };
  [key: string]: any;
}

export interface H2HPanelData {
  meetingsCount?: number;
  summary?: string;
  resultsSummaryText?: string;
  weightStrength?: string;
  appliedToPick?: boolean;
  [key: string]: any;
}

export interface MarketPrediction {
  id?: string;
  marketCode: string;
  optionType: SupportedOptionType;
  marketCategory: MarketCategory;
  marketScope?: string;
  marketName: string;
  selection: string;
  side?: 'home' | 'away' | 'match';
  line?: number;
  period: MarketPeriod;
  settlementRule?: string;
  modelProbability: number;
  calibratedProbability?: number;
  baselineProbability?: number;
  baselineProbabilityWithoutH2H?: number;
  h2hAdjustedProbability?: number;
  h2hDelta?: number;
  h2hWeightApplied?: number;
  h2hEvidence?: any;
  impliedProbability?: number;
  marketOdds?: number;
  bookmakerName?: string;
  oddsRecordedAt?: string;
  priceSource?: string;
  expectedValue?: number;
  edge?: number;
  confidenceTier?: ConfidenceTier;
  riskTier?: RiskTier;
  confidence?: ModelConfidence;
  qualificationStatus?: QualificationStatus;
  isTopPick?: boolean;
  isValidated?: boolean;
  isSpeculative?: boolean;
  sanityTripwire?: boolean;
  experimentalLabel?: string;
  rankingScore?: number;
  abstainReason?: string;
  plainEnglishReason?: string;
  evidenceTier?: string;
  uncertaintySpread?: number;
  ci90?: [number, number];
  engineVersion?: string;
  pushProbability?: number;
  winProb?: number;
  halfWinProb?: number;
  pushProb?: number;
  halfLossProb?: number;
  lossProb?: number;
  handicapLine?: number;
  handicapType?: 'asian' | 'european';
  goalBand?: string;
  multiGoalsMeta?: MultiGoalsMeta;
  goalRunsMeta?: GoalRunsMeta;
  fragilityScore?: number;
  fragilityFlags?: string[];
  substituteOption?: SubstituteOption;
  similarFixturesComparison?: SimilarFixturesComparison;
  liveStateStatus?: LiveStateStatus;
  whyPanel?: any;
  evidence?: PickEvidence;
  explanation?: PredictionExplanation;
  dataPoints?: Array<{ metricName: string; value: string | number }>;
  [key: string]: any;
}

export interface PredictionExplanation {
  headline?: string;
  summary?: string;
  keyDrivers?: string[];
  dataLimitations?: string[];
  [key: string]: any;
}

export interface ExplanationDriverTile {
  label: string;
  value: string;
  note?: string;
  tone?: 'positive' | 'negative' | 'neutral';
  [key: string]: any;
}

export interface WrittenMatchAlternate {
  marketCode?: string;
  marketScope?: string;
  marketName?: string;
  selection?: string;
  line?: number | null;
  calibratedProbability?: number;
  probability?: number;
  confidenceTier?: ConfidenceTier;
  checksPassed?: number;
  totalChecks?: any;
  marketOdds?: number | null;
  bookmakerName?: string | null;
  summary?: string;
  label?: string;
  note?: string;
  [key: string]: any;
}

export type MarketBoardReason =
  | 'disabled by policy'
  | 'not enough history'
  | 'below the confidence threshold'
  | 'no data for this market'
  | string;

export interface MarketBoardEntry {
  marketCode: string;
  marketScope: string;
  marketName: string;
  selection: string;
  line?: number | null;
  calibratedProbability: number | null;
  baselineProbabilityWithoutH2H?: number | null;
  h2hAdjustedProbability?: number | null;
  h2hDelta?: number | null;
  h2hApplied?: boolean;
  confidenceTier?: ConfidenceTier;
  marketOdds?: number | null;
  bookmakerName?: string | null;
  recommended: boolean;
  isTopPick: boolean;
  isExperimental?: boolean;
  experimentalLabel?: string;
  reasonNotRecommended?: MarketBoardReason;
  [key: string]: any;
}

export interface WrittenMatchExplanation {
  fixtureId?: string;
  summary?: string;
  oneLineSummary?: string;
  fullSummary?: string;
  driverTiles?: ExplanationDriverTile[];
  validationPassed?: boolean;
  fallbackApplied?: boolean;
  headlineSelectionReason?: any;
  activePickMarketCode?: string | null;
  activePickMarketScope?: any;
  activePickSelection?: any;
  dailySummaryLimitReached?: boolean;
  h2hPanel?: H2HPanelData;
  modelVersion?: string;
  generatedAt?: string;
  reasoning?: {
    status?: string;
    primaryCase?: string;
    whyNotOtherMarket?: string;
    topPick?: {
      marketCode: string;
      marketScope?: string;
      marketName?: string;
      selection: string;
      line?: number | null;
      calibratedProbability?: number;
      probability?: number | null;
      confidenceTier?: ConfidenceTier;
      tier?: string;
      isModelLine?: boolean;
      marketOdds?: number | null;
      bookmakerName?: string | null;
      oddsRecordedAt?: string | null;
      priceSource?: string | null;
      [key: string]: any;
    } | null;
    drivers?: ExplanationDriverTile[];
    alternates?: WrittenMatchAlternate[];
    marketBoard?: MarketBoardEntry[];
    h2hPanel?: H2HPanelData;
    noPickReason?: string;
    [key: string]: any;
  };
  alternates?: WrittenMatchAlternate[];
  marketBoard?: MarketBoardEntry[];
  [key: string]: any;
}

export interface FixtureContext {
  fixtureId: string;
  homeTeamName: string;
  awayTeamName: string;
  competitionCode: string;
  kickoffTime?: string;
  homeXg: number;
  awayXg: number;
  expectedCornersHome?: number;
  expectedCornersAway?: number;
  expectedCards?: number;
  sampleSizeMatches: number;
  homeSampleMatches?: number;
  awaySampleMatches?: number;
  dataCoverageScore?: number;
  uncertaintyScore?: number;
  stateTags?: StateTag[];
  lineupConfirmed?: boolean;
  referee?: string;
  refereeAnnounced?: boolean;
  refereeLeagueBaseline?: number;
  leagueCapabilities?: LeagueColumnCapabilities;
  hasRealTeamStrength?: boolean;
  insufficientData?: boolean;
  noRecommendationReason?: string;
  verifiedOdds?: VerifiedMatchOdds;
  [key: string]: any;
}

export interface Fixture {
  id: string;
  providerId?: string;
  sport?: Sport;
  competition: Competition;
  competitionId?: string;
  homeTeam: Team;
  awayTeam: Team;
  kickoffTime: string;
  status: MatchStatus;
  minute?: number;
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
  venue?: string;
  referee?: string;
  verifiedOdds?: VerifiedMatchOdds;
  lineupState?: FixtureLineupState;
  writtenExplanation?: WrittenMatchExplanation;
  serverStats?: any;
  basketballStats?: any;
  lastCheckedAt?: string;
  dataFreshness?: string;
  isDemo?: boolean;
  [key: string]: any;
}

export interface MarketDefinition {
  code: string;
  name: string;
  category: MarketCategory;
  optionType: SupportedOptionType;
  period: MarketPeriod;
  line?: number;
  description?: string;
  [key: string]: any;
}

export interface CalibrationBucket {
  binRange: string;
  binCenter?: number;
  predictedProbMean: number;
  observedFrequency: number;
  sampleCount: number;
}

export interface NBATeamStats {
  teamId?: string;
  teamName: string;
  abbreviation?: string;
  conference?: string;
  division?: string;
  pace?: number;
  offRating?: number;
  defRating?: number;
  offensiveEfficiency?: number;
  defensiveEfficiency?: number;
  possessions?: number;
  netRating?: number;
  ptsPerGame?: number;
  oppPtsPerGame?: number;
  gamesPlayed?: number;
  season?: string;
  lastUpdated?: string;
  source?: string;
  [key: string]: any;
}

export interface PickRevisionRecord {
  id?: string;
  pickId?: string;
  fixtureId: string;
  revisionNumber?: number;
  label?: string;
  recordedAt?: string;
  kickoffTime?: string;
  marketCode?: string;
  marketName?: string;
  selection?: string;
  probability?: number;
  odds?: number;
  lineupStatus?: string;
  changeSummary?: string;
  keyPlayerOutFlag?: boolean;
  keyPlayerOutName?: string;
  recordHash?: string;
  gradingStatus?: string;
  settlementStatus?: SettlementStatus | string;
  actualScore?: string;
  brierError?: number;
  logLoss?: number;
  previousSelection?: string;
  newSelection?: string;
  previousProbability?: number;
  newProbability?: number;
  reason?: string;
  revisedAt?: string;
  [key: string]: any;
}

export interface UserPreferences {
  timezone: string;
  preferredCompetitions: string[];
  favoriteTeams: string[];
  preferredMarkets: MarketCategory[];
  preferredOptionTypes: SupportedOptionType[];
  minProbabilityThreshold: number;
  minEdgeThreshold: number;
  emailNotificationsEnabled: boolean;
}
