export type Sport = 'football' | 'basketball';
export type SportFilter = Sport | 'all';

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
  | 'ABANDONED'
  | 'AWARDED'
  | 'LIVE';

export type ConfidenceTier = 'HIGH' | 'MEDIUM' | 'LOW';
export type RiskTier = ConfidenceTier | 'SAFE' | 'MODERATE' | 'RISKY' | 'LONGSHOT' | 'SPECULATIVE';
export type SettlementStatus =
  | 'PENDING'
  | 'WON'
  | 'HALF_WON'
  | 'LOST'
  | 'HALF_LOST'
  | 'PUSH'
  | 'VOID'
  | 'AWAITING_GOAL_DATA';

export type QualificationStatus =
  | 'QUALIFIED_VALUE'
  | 'QUALIFIED_PROBABILITY'
  | 'UNQUALIFIED_MARGINAL'
  | 'UNQUALIFIED_SPECULATIVE'
  | 'ABSTAINED_DATA_GAP'
  | 'ABSTAINED_GATE'
  | string;

export type MarketPeriod =
  | 'REGULAR_TIME'
  | 'FULL_TIME'
  | 'FIRST_HALF'
  | 'SECOND_HALF'
  | 'FIRST_HALF_AND_FULL_TIME'
  | string;

export type MarketCategory =
  | 'match_result'
  | 'total_goals'
  | 'team_goals'
  | 'btts'
  | 'total_corners'
  | 'team_corners'
  | 'bookings'
  | 'half_time'
  | 'double_chance'
  | 'draw_no_bet'
  | 'handicap'
  | 'goal_bounds'
  | 'multi_goals'
  | 'goal_runs'
  | 'combos'
  | 'game_total'
  | 'home_total'
  | 'away_total'
  | 'h1_game_total'
  | 'h1_team_total'
  | string;

export type SupportedOptionType =
  | 'win'
  | 'draw'
  | 'double_chance'
  | 'over_under_goals'
  | 'both_teams_to_score'
  | 'corners'
  | 'corner_handicap'
  | 'bookings'
  | 'team_bookings'
  | 'booking_points'
  | 'highest_scoring_half'
  | 'first_half_goals'
  | 'second_half_result'
  | 'asian_handicap'
  | 'draw_no_bet'
  | 'goal_bounds'
  | 'multi_goals'
  | 'team_multi_goals'
  | 'first_half_multi_goals'
  | 'goal_runs'
  | 'team_goals'
  | 'combos'
  | string;

export type FactorCode =
  | 'team_form'
  | 'squad_state'
  | 'match_stakes'
  | 'schedule_fatigue'
  | 'tactical_matchup'
  | 'referee_rules'
  | 'environment'
  | 'h2h_history'
  | 'management'
  | 'market_signals'
  | string;

export type StateTag =
  | 'DERBY'
  | 'LOCAL_DERBY'
  | 'HIGH_STAKES'
  | 'TITLE_RACE'
  | 'RELEGATION_BATTLE'
  | 'TOP_FOUR_BATTLE'
  | 'DEAD_RUBBER'
  | 'FATIGUE_CONGESTION'
  | 'MIDWEEK_FATIGUE'
  | 'LINEUP_CONFIRMED'
  | 'KEY_ABSENCES'
  | 'KEY_PLAYER_OUT'
  | 'NEW_MANAGER'
  | 'SEVERE_WEATHER'
  | 'PROMOTED_TEAM'
  | 'THIN_HISTORY'
  | 'H2H_CONFLICT'
  | 'HIGH_TEMPO'
  | 'LOW_BLOCK'
  | string;

export interface LiveStateStatus {
  isLive: boolean;
  minute?: number;
  homeScore?: number;
  awayScore?: number;
  homeRedCards: number;
  awayRedCards: number;
  isSupersededByRedCard: boolean;
  statusNotice: string;
}

export type FixtureProfile =
  | 'one_man_dependent'
  | 'congested_rotation'
  | 'discipline_heavy'
  | 'wing_set_piece'
  | 'strong_favourite'
  | 'tight_low_scoring'
  | 'open_high_scoring'
  | 'balanced_competitive'
  | string;

export interface Competition {
  id: string;
  code: string;
  name: string;
  country: string;
  sport?: Sport;
  aliases?: string[];
  sortOrder?: number;
  emblemUrl?: string;
  tier?: number;
  avgGoalsPerGame?: number;
  avgCornersPerGame?: number;
  avgCardsPerGame?: number;
  isActive?: boolean;
  hasFreeFixturesSource?: boolean;
  freeFixturesProvider?: string;
}

export interface Team {
  id: string;
  name: string;
  shortName?: string;
  tla?: string;
  crestUrl?: string;
  fallbackCrestUrl?: string;
  logoUrl?: string;
  logoSource?: string;
  competitionId?: string;
  competitionCode?: string;
  providerTeamId?: string | number;
  attackRating?: number;
  defenseRating?: number;
  cornerAttackRating?: number;
  disciplineRating?: number;
  sampleMatches?: number;
  storedMatchCount?: number;
  daysSinceLastMatch?: number;
  matchesInLast120Days?: number;
  lastMatchDate?: string;
  hasRealTeamStrength?: boolean;
  recentForm?: any;
  isPromoted?: boolean;
}

export interface LeagueColumnCapabilities {
  hasGoals?: boolean;
  hasHalfTime?: boolean;
  hasCorners?: boolean;
  hasCards?: boolean;
  hasReferee?: boolean;
  hasShots?: boolean;
  hasAsianHandicapOdds?: boolean;
  hasClosingOdds?: boolean;
  [key: string]: any;
}

export interface VerifiedMatchOdds {
  bookmaker?: string;
  bookmakerName?: string;
  observedAt?: string;
  fetchedAt?: string;
  snapshotType?: string;
  source?: string;
  homeWin?: number;
  draw?: number;
  awayWin?: number;
  over15?: number;
  under15?: number;
  over15Goals?: number;
  under15Goals?: number;
  over25?: number;
  under25?: number;
  over25Goals?: number;
  under25Goals?: number;
  over35?: number;
  under35?: number;
  over35Goals?: number;
  under35Goals?: number;
  bttsYes?: number;
  bttsNo?: number;
  dc1X?: number;
  dcX2?: number;
  dc12?: number;
  cornersOver85?: number;
  cornersUnder85?: number;
  cornersOver95?: number;
  cornersUnder95?: number;
  cornersOver105?: number;
  cornersUnder105?: number;
  cardsOver35?: number;
  cardsUnder35?: number;
  cardsOver45?: number;
  cardsUnder45?: number;
  asianHandicapLine?: number;
  asianHandicapHome?: Record<string, number>;
  asianHandicapAway?: Record<string, number>;
  markets?: Record<string, { decimalOdds: number; bookmaker?: string; observedAt?: string; source?: string }>;
  snapshots?: Array<{
    marketCode: string;
    selection?: string;
    decimalOdds: number;
    bookmaker?: string;
    observedAt?: string;
    snapshotType?: string;
    source?: string;
  }>;
  [key: string]: any;
}

export interface MultiGoalsMeta {
  scope?: 'full_match' | 'home' | 'away' | 'first_half';
  side?: 'home' | 'away' | 'match';
  minGoals: number;
  maxGoals: number;
  width?: number;
  span?: number;
  isOpenEnded?: boolean;
  [key: string]: any;
}

export interface GoalRunsMeta {
  runLength?: number;
  streakLength?: 2 | 3 | number;
  outcome?: string;
  direction?: 'yes' | 'no';
  homeXg?: number;
  awayXg?: number;
  totalXg?: number;
  pHomeGoal?: number;
  streakProb?: number;
  calibratedProb?: number;
  assumptionNote?: string;
  [key: string]: any;
}

export interface H2HPanelData {
  meetingsCount: number;
  minMeetings?: number;
  filteredRecentCount?: number;
  sufficientHistory?: boolean;
  homeWins?: number;
  draws?: number;
  awayWins?: number;
  avgTotalGoals?: number | null;
  avgTotalCorners?: number | null;
  avgTotalCards?: number | null;
  bttsRate?: number | null;
  over15Rate?: number | null;
  over25Rate?: number | null;
  over35Rate?: number | null;
  summaryLine?: string;
  resultsSummary?: string;
  sameVenueSummary?: string;
  effectLine?: string;
  weightStrength?: string;
  conflictDetected?: boolean;
  conflictRiskLine?: string;
  meetings?: Array<{
    date: string;
    competitionCode?: string;
    homeTeam: string;
    awayTeam: string;
    homeGoals: number;
    awayGoals: number;
    totalCorners?: number | null;
    totalCards?: number | null;
  }>;
  [key: string]: any;
}

export interface PickEvidence {
  fittedStrengths?: Record<string, number | undefined>;
  expectedValue?: number | null;
  deviggedMarketProb?: number | null;
  sampleSizes?: Record<string, number | undefined>;
  referee?: {
    announced: boolean;
    name?: string;
    shrunkCardsPerMatch?: number;
    leagueBaseline?: number;
    explanation?: string;
  };
  h2h?: Record<string, any>;
  derby?: {
    isDerby: boolean;
    name?: string;
    source?: string;
    cardsMultiplierApplied?: number;
  };
  whyLineChosen?: string;
  walkForwardValidation?: Record<string, any>;
  [key: string]: any;
}

export interface MarketDefinition {
  marketCode: string;
  optionType: SupportedOptionType;
  marketCategory: MarketCategory;
  marketName: string;
  period: MarketPeriod;
  line?: number;
  settlementRule?: string;
}

export interface GoalMarginDistribution {
  margin?: number;
  probability?: number;
  label?: string;
  favWinsBy1Prob?: number;
  favWinsBy2Prob?: number;
  favWinsBy3PlusProb?: number;
  drawProb?: number;
  underdogWinProb?: number;
  totalGoalsDist?: Record<string, number>;
  [key: string]: any;
}

export interface SubstituteOption {
  id?: string;
  originalPredictionId?: string;
  marketCode: string;
  marketName?: string;
  selection: string;
  optionType?: SupportedOptionType;
  calibratedProbability?: number;
  modelProbability?: number;
  baselineProbability?: number;
  edgeOverBaseline?: number;
  varianceReductionPct?: number;
  confidenceTier?: ConfidenceTier;
  reason?: string;
  marginDetails?: GoalMarginDistribution;
  [key: string]: any;
}

export interface MarketPrediction {
  id?: string;
  fixtureId?: string;
  liveStateStatus?: LiveStateStatus;
  marketCode: string;
  optionType: SupportedOptionType;
  marketCategory: MarketCategory;
  marketName: string;
  marketScope?: string;
  marketFamily?: string;
  selection: string;
  line?: number;
  side?: 'home' | 'away' | 'match' | string;
  period: MarketPeriod;
  settlementRule?: string;
  modelProbability: number;
  calibratedProbability?: number;
  rawProbability?: number;
  baseRate?: number;
  edgeOverBaseline?: number;
  marketOdds?: number;
  impliedProbability?: number;
  deviggedMarketProbability?: number | null;
  expectedValue?: number | null;
  confidenceScore?: number;
  confidenceTier?: ConfidenceTier;
  modelConfidence?: ModelConfidence;
  riskTier?: RiskTier;
  uncertaintyScore?: number;
  uncertaintyLow?: number;
  uncertaintyHigh?: number;
  dataCoverageScore?: number;
  dataQualityScore?: number;
  sampleSizeMatches?: number;
  evidenceTier?: string;
  isProbabilityBasedAnalysis?: boolean;
  stateTags?: StateTag[];
  lineupStatus?: string;
  topFactorContributions?: FactorContribution[];
  settlementStatus?: SettlementStatus;
  isTopPick?: boolean;
  isValidated?: boolean;
  isSpeculative?: boolean;
  isGenericPick?: boolean;
  sanityTripwire?: boolean;
  qualificationStatus?: QualificationStatus;
  rankingScore?: number;
  abstainReason?: string;
  plainEnglishReason?: string;
  headlineSelectionReason?: string;
  whyPanel?: {
    headline?: string;
    factorsFor: string[];
    factorsAgainst: string[];
    riskFlags: string[];
    uncertaintySummary?: string;
    dataCompletenessPct?: number;
    [key: string]: any;
  };
  evidence?: PickEvidence;
  multiGoalsMeta?: MultiGoalsMeta;
  goalRunsMeta?: GoalRunsMeta;
  fragilityScore?: number;
  substituteOption?: SubstituteOption;
  handicapLine?: number;
  handicapType?: 'asian' | 'european';
  pushProbability?: number;
  winProb?: number;
  halfWinProb?: number;
  pushProb?: number;
  halfLossProb?: number;
  lossProb?: number;
  priceSource?: string;
  experimentalLabel?: string;
  h2hWeightApplied?: number;
  h2hDelta?: number;
  baselineProbabilityWithoutH2H?: number;
  h2hAdjustedProbability?: number;
  h2hPromotedForMarket?: boolean;
  [key: string]: any;
}

export interface ExplanationDriverTile {
  label: string;
  value: string;
  tone?: 'positive' | 'negative' | 'neutral' | string;
}

export type MarketBoardReason =
  | 'disabled by policy'
  | 'not enough history'
  | 'no data for this market'
  | 'below the confidence threshold'
  | 'lower than top pick'
  | string;

export interface MarketBoardEntry {
  marketCode: string;
  marketName: string;
  marketScope?: string;
  optionType: SupportedOptionType;
  marketCategory: MarketCategory;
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
  confidenceTier?: ConfidenceTier;
  line?: number;
  isValidated?: boolean;
}

export interface WrittenMatchAlternate {
  marketCode?: string;
  marketName?: string;
  marketScope?: string;
  selection?: string;
  probability?: number;
  confidenceTier?: ConfidenceTier;
  reason?: string;
  oneLineWhy?: string;
  label?: string;
  note?: string;
  [key: string]: any;
}

export interface WrittenMatchExplanation {
  oneLineSummary: string;
  fullSummary: string;
  driverTiles?: ExplanationDriverTile[];
  marketBoard?: MarketBoardEntry[];
  h2hPanel?: H2HPanelData;
  h2hShadowSummary?: {
    activeMode: 'baseline' | 'h2h' | string;
    baselineHeadline?: string;
    h2hHeadline?: string;
    changedByH2H: boolean;
    meetingsCount: number;
  };
  headlineSelectionReason?: string;
  activePickMarketCode?: string;
  activePickMarketScope?: string;
  activePickSelection?: string;
  activePickProbability?: number;
  activePickTier?: ConfidenceTier;
  confidenceTier?: ConfidenceTier;
  confidenceReason?: string;
  rawProbability?: number;
  calibratedProbability?: number;
  reasoning?: Record<string, any>;
  alternates?: WrittenMatchAlternate[];
  generatedAt?: string;
  validationPassed?: boolean;
  validationIssues?: string[];
  fallbackApplied?: boolean;
  tierLocked?: boolean;
  dailySummaryLimitReached?: boolean;
  [key: string]: any;
}

export interface FixtureContext {
  fixtureId?: string;
  competitionCode: string;
  homeTeamName: string;
  awayTeamName: string;
  kickoffTime?: string;
  venue?: string;
  referee?: string;
  homeXg: number;
  awayXg: number;
  expectedCornersHome: number;
  expectedCornersAway: number;
  expectedCards: number;
  homeAttackRating?: number;
  homeDefenseRating?: number;
  awayAttackRating?: number;
  awayDefenseRating?: number;
  homeSampleMatches?: number;
  awaySampleMatches?: number;
  sampleSizeMatches?: number;
  homeCornerSampleCount?: number;
  awayCornerSampleCount?: number;
  dataCoverageScore?: number | null;
  uncertaintyScore?: number | null;
  insufficientData?: boolean;
  hasRealTeamStrength?: boolean;
  lineupConfirmed?: boolean;
  stateTags?: StateTag[];
  verifiedOdds?: VerifiedMatchOdds;
  leagueCapabilities?: LeagueColumnCapabilities;
  h2hMeetings?: any[];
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
  minute?: number | null;
  matchday?: number | null;
  venue?: string | null;
  referee?: string | null;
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
  goalEvents?: Array<{
    scorer: string;
    minute: number;
    isPenalty?: boolean;
    isOwnGoal?: boolean;
    team: 'home' | 'away';
  }>;
  source?: string;
  isDemo?: boolean;
  verifiedOdds?: VerifiedMatchOdds;
  basketballStats?: any;
  serverStats?: any;
  writtenExplanation?: WrittenMatchExplanation;
  pickRevisions?: PickRevisionRecord[];
  [key: string]: any;
}

export interface PickRevisionRecord {
  id: string;
  pickId?: string;
  fixtureId: string;
  revisionNumber: number;
  label?: string;
  createdAt?: string;
  recordedAt?: string;
  kickoffTime?: string;
  lineupStatus: 'pre-lineup' | 'confirmed' | string;
  marketCode: string;
  marketName?: string;
  selection: string;
  probability: number;
  confidenceTier?: ConfidenceTier;
  changeSummary?: string;
  keyPlayerOutFlag?: boolean;
  keyPlayerOutName?: string;
  recordHash?: string;
  gradingStatus?: string;
  logLoss?: number;
  [key: string]: any;
}

export interface LineupPlayer {
  playerId: string;
  playerName: string;
  position: 'GK' | 'DF' | 'MF' | 'FW' | string;
  jerseyNumber?: number;
  isStarter?: boolean;
  isKeyPlayer?: boolean;
  isCaptain?: boolean;
  minutesPlayed?: number;
  goals?: number;
  assists?: number;
  rating?: number;
  status?: 'fit' | 'injured' | 'suspended' | 'doubtful' | string;
}

export interface TeamLineup {
  teamId?: string;
  teamName?: string;
  formation?: string;
  status?: string;
  isConfirmed?: boolean;
  starters?: LineupPlayer[];
  bench?: LineupPlayer[];
  absences?: LineupPlayer[];
  fetchedAt?: string;
  expected?: TeamLineup;
  confirmed?: TeamLineup;
  comparison?: LineupComparison;
  [key: string]: any;
}

export interface LineupComparison {
  teamId?: string;
  teamName?: string;
  expectedFormation?: string;
  confirmedFormation?: string;
  formationChanged?: boolean;
  rotationCount?: number;
  missingKeyPlayers?: LineupPlayer[];
  surpriseStarters?: LineupPlayer[];
  addedPlayers?: LineupPlayer[];
  missingPlayers?: LineupPlayer[];
  homeDiffs?: string[];
  awayDiffs?: string[];
  changesCount?: number;
  impactSummary: string[];
  hasKeyPlayerOut?: boolean;
  keyPlayerOutNames?: string[];
  [key: string]: any;
}

export interface FixtureLineupState {
  fixtureId: string;
  status: 'EXPECTED' | 'CONFIRMED' | 'PARTIAL' | 'pending' | 'confirmed' | 'unreleased_late' | string;
  confirmedAt?: string;
  expectedReleaseTimeFormatted?: string;
  isWithin30MinsOfKickoff?: boolean;
  anyKeyPlayerOut?: boolean;
  firstKeyPlayerOutName?: string;
  pickReviewRequired?: boolean;
  impactSummaries?: string[];
  home: TeamLineup;
  away: TeamLineup;
  comparison?: LineupComparison;
  [key: string]: any;
}

export interface CalibrationBucket {
  binRange: string;
  binCenter?: number;
  predictedProbMean: number;
  observedFrequency: number;
  sampleCount: number;
  brierScore?: number;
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
  monochromeMode?: boolean;
  [key: string]: any;
}

export interface ContextFactorMeasurement {
  code?: FactorCode;
  factorCode?: FactorCode;
  name?: string;
  factorName?: string;
  category?: string;
  homeValue?: string;
  awayValue?: string;
  description?: string;
  marketWeights?: Partial<Record<string, number>>;
  isMeasured?: boolean;
  score?: number;
  shrinkageApplied?: number;
  isMissing?: boolean;
  detail?: string;
  [key: string]: any;
}

export interface FactorContribution {
  code?: FactorCode;
  factorCode?: FactorCode;
  name?: string;
  factorName?: string;
  weight: number;
  rawSignal?: number;
  contribution?: number;
  direction: 'for' | 'against' | 'neutral' | 'positive' | 'negative' | string;
  detail?: string;
  impactDescription?: string;
  magnitude?: number;
}

export interface MissingFactorFlag {
  code?: FactorCode;
  factorCode?: FactorCode;
  name?: string;
  factorName?: string;
  reason: string;
  uncertaintyPenalty?: number;
}

export interface FixtureStateTagInfo {
  tag: StateTag;
  label: string;
  description?: string;
  uncertaintyMultiplier?: number;
  affectedMarkets?: MarketCategory[];
  hypothesis?: string;
  severity?: 'low' | 'medium' | 'high';
  detail?: string;
}

export type ModelConfidence = 'VERY_HIGH' | 'HIGH' | 'MODERATE' | 'LOW';

export interface NBATeamStats {
  teamId: string;
  teamName: string;
  abbreviation: string;
  conference?: string;
  division?: string;
  offensiveRating?: number;
  defensiveRating?: number;
  offensiveEfficiency?: number;
  defensiveEfficiency?: number;
  netRating?: number;
  pace?: number;
  possessions?: number;
  pointsPerGame?: number;
  pointsAllowedPerGame?: number;
  firstHalfPointsPerGame?: number;
  firstHalfPointsAllowedPerGame?: number;
  gamesPlayed?: number;
  wins?: number;
  losses?: number;
  season?: string;
  lastUpdated?: string;
  source?: string;
  [key: string]: any;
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
  summary?: string;
  [key: string]: any;
}

export interface PlayerContribution {
  playerId?: string;
  playerName: string;
  team: string;
  position?: string;
  minutesPlayed?: number;
  goals?: number;
  assists?: number;
  xG?: number;
  goalShare?: number;
  isPenaltyTaker?: boolean;
  isCornerTaker?: boolean;
  status?: string;
  impactScore?: number;
  note?: string;
  [key: string]: any;
}

export interface SimilarFixturesComparison {
  sampleSize?: number;
  avgTotalGoals?: number;
  homeWinRate?: number;
  drawRate?: number;
  awayWinRate?: number;
  bttsRate?: number;
  summary?: string;
  similarMatchesCount?: number;
  similarMatches?: any[];
  marketHitRate?: number;
  marketSampleSize?: number;
  ci95?: [number, number];
  divergenceFromModel?: number;
  divergenceWarning?: boolean;
  [key: string]: any;
}

export interface SituationalPatternInsight {
  title?: string;
  name?: string;
  category?: string;
  description?: string;
  sampleSize: number;
  hitRate?: number;
  observedHitRate?: number;
  leagueBaseline?: number;
  shrunkHitRate?: number;
  confidenceInterval95?: [number, number];
  isAblationValidated?: boolean;
  ablationGainBrier?: number;
  effectDirection?: string;
  summary?: string;
  [key: string]: any;
}

export interface PredictionExplanation {
  headline: string;
  summary: string;
  drivers?: string[];
  [key: string]: any;
}
