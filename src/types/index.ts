// Shared domain types for Calibrall

export type Sport = 'football' | 'basketball';
export type SportFilter = Sport | 'all';

export type MatchStatus =
  | 'SCHEDULED'
  | 'TIMED'
  | 'IN_PLAY'
  | 'PAUSED'
  | 'FINISHED'
  | 'POSTPONED'
  | 'CANCELED'
  | 'SUSPENDED'
  | 'LIVE'
  | 'UPCOMING';

export type SupportedOptionType =
  | 'win'
  | 'draw'
  | 'double_chance'
  | 'over_under_goals'
  | 'both_teams_to_score'
  | 'corners'
  | 'bookings'
  | 'booking_points'
  | 'highest_scoring_half'
  | 'first_half_goals'
  | 'second_half_result'
  | 'draw_no_bet'
  | 'asian_handicap'
  | 'european_handicap'
  | 'goal_bounds'
  | 'team_goal_bounds'
  | 'multi_goals'
  | 'team_multi_goals'
  | 'first_half_multi_goals'
  | 'goal_runs'
  | 'team_bookings'
  | 'corner_handicap'
  | 'win_draw_combo'
  | 'moneyline'
  | 'spread'
  | 'total_points'
  | 'team_totals';

export type MarketPeriod =
  | 'REGULAR_TIME'
  | 'FULL_TIME'
  | 'FIRST_HALF'
  | 'SECOND_HALF';

export type MarketCategory =
  | 'match_result'
  | 'double_chance'
  | 'total_goals'
  | 'team_goals'
  | 'btts'
  | 'total_corners'
  | 'team_corners'
  | 'bookings'
  | 'half_time'
  | 'draw_no_bet'
  | 'handicap'
  | 'goal_bounds'
  | 'multi_goals'
  | 'goal_runs'
  | 'combos'
  | 'moneyline'
  | 'spread'
  | 'total_points'
  | 'team_totals';

export type ConfidenceTier = 'HIGH' | 'MEDIUM' | 'LOW';
export type RiskTier =
  | 'SAFE'
  | 'MODERATE'
  | 'HIGH_RISK'
  | 'RISKY'
  | 'LONGSHOT'
  | 'LOW'
  | 'MEDIUM'
  | 'HIGH'
  | 'SPECULATIVE';
export type ModelConfidence = 'VERY_HIGH' | 'HIGH' | 'MODERATE' | 'MEDIUM' | 'LOW';
export type QualificationStatus =
  | 'QUALIFIED_VALUE'
  | 'QUALIFIED_PROBABILITY'
  | 'PROBABILITY_ANALYSIS_ONLY'
  | 'SUBSTITUTE_ONLY'
  | 'ABSTAINED'
  | 'DISQUALIFIED'
  | 'THIN_HISTORY'
  | 'NO_EDGE'
  | 'NO_RECOMMENDATION'
  | 'UNQUALIFIED_HIGH_UNCERTAINTY'
  | 'UNQUALIFIED_MARGINAL';

export type SettlementStatus =
  | 'PENDING'
  | 'AWAITING_GOAL_DATA'
  | 'WON'
  | 'HALF_WON'
  | 'LOST'
  | 'HALF_LOST'
  | 'PUSH'
  | 'VOID';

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

export type StateTag = string;

export type FixtureProfile =
  | string
  | {
      archetype?: string;
      tempo?: string;
      volatility?: string;
      [key: string]: any;
    };

export interface Competition {
  id: string;
  code: string;
  name: string;
  country: string;
  sport?: Sport;
  aliases?: string[];
  sortOrder?: number;
  emblemUrl?: string;
  tier: number;
  avgGoalsPerGame: number;
  avgCornersPerGame: number;
  avgCardsPerGame: number;
  isActive: boolean;
  hasFreeFixturesSource?: boolean;
  freeFixturesProvider?: string;
}

export interface Team {
  id: string;
  providerTeamId?: string;
  name: string;
  shortName: string;
  tla: string;
  crestUrl: string;
  fallbackCrestUrl?: string;
  logoUrl?: string;
  logoSource?: string;
  attackRating?: number;
  defenseRating?: number;
  cornerAttackRating?: number;
  disciplineRating?: number;
  sampleMatches?: number;
  storedMatchCount?: number;
  hasRealTeamStrength?: boolean;
  recentForm?: any;
  isPromoted?: boolean;
  competitionCode?: string;
  [key: string]: any;
}

export interface VerifiedMatchOdds {
  source?: string;
  provider?: string;
  bookmaker?: string;
  fetchedAt?: string;
  timestamp?: string;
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
  homeOrDraw?: number;
  awayOrDraw?: number;
  homeOrAway?: number;
  cornersOver95?: number;
  cornersUnder95?: number;
  cardsOver35?: number;
  cardsUnder35?: number;
  totalLine?: number;
  totalOver?: number;
  totalUnder?: number;
  homeTotalLine?: number;
  homeTotalOver?: number;
  homeTotalUnder?: number;
  awayTotalLine?: number;
  awayTotalOver?: number;
  awayTotalUnder?: number;
  h1TotalLine?: number;
  h1TotalOver?: number;
  h1TotalUnder?: number;
  markets?: Record<string, number>;
  [key: string]: any;
}

export interface LineupPlayer {
  playerId: string;
  playerName: string;
  position: 'GK' | 'DF' | 'MF' | 'FW' | string;
  jerseyNumber?: number;
  isStarter?: boolean;
  isCaptain?: boolean;
  isKeyPlayer?: boolean;
  minutesPlayed?: number;
  goals?: number;
  assists?: number;
  status?: string;
}

export interface TeamLineup {
  teamId?: string;
  teamName: string;
  formation?: string;
  status?: string;
  starters: LineupPlayer[];
  bench: LineupPlayer[];
  confirmed?: boolean;
  source?: string;
  fetchedAt?: string;
  updatedAt?: string;
  missingKeyPlayers?: string[];
}

export interface LineupComparison {
  teamId?: string;
  teamName?: string;
  confirmedAvailable?: boolean;
  homeConfirmed?: boolean;
  awayConfirmed?: boolean;
  expectedFormation?: string;
  confirmedFormation?: string;
  formationChanged?: boolean;
  rotationCount?: number;
  missingKeyPlayers?: LineupPlayer[];
  surpriseStarters?: LineupPlayer[];
  addedPlayers?: LineupPlayer[];
  missingPlayers?: LineupPlayer[];
  hasKeyPlayerOut?: boolean;
  keyPlayerOutNames?: string[];
  homeChangesCount?: number;
  awayChangesCount?: number;
  homeKeyMissing?: string[];
  awayKeyMissing?: string[];
  impactSummary?: string[];
  [key: string]: any;
}

export interface FixtureLineupState {
  fixtureId?: string;
  status: 'expected' | 'confirmed' | 'partial' | 'unavailable' | 'pending' | 'unreleased_late' | string;
  expectedReleaseTimeFormatted?: string;
  isWithin30MinsOfKickoff?: boolean;
  home?: {
    expected: TeamLineup;
    confirmed?: TeamLineup;
    comparison: LineupComparison;
  };
  away?: {
    expected: TeamLineup;
    confirmed?: TeamLineup;
    comparison: LineupComparison;
  };
  homeExpected?: TeamLineup;
  awayExpected?: TeamLineup;
  homeConfirmed?: TeamLineup;
  awayConfirmed?: TeamLineup;
  confirmedAt?: string;
  comparison?: LineupComparison;
  anyKeyPlayerOut?: boolean;
  firstKeyPlayerOutName?: string;
  pickReviewRequired?: boolean;
  impactSummaries?: string[];
  summary?: string;
  [key: string]: any;
}

export interface PickRevisionRecord {
  id: string;
  fixtureId: string;
  revisionNumber: number;
  marketCode: string;
  selection: string;
  probability: number;
  lineupStatus?: 'pre-lineup' | 'confirmed';
  recordedAt: string;
  changeSummary?: string;
  keyPlayerOutFlag?: boolean;
  keyPlayerOutName?: string;
  [key: string]: any;
}

export interface LiveStateStatus {
  isLive: boolean;
  minute?: number;
  homeScore?: number;
  awayScore?: number;
  homeRedCards?: number;
  awayRedCards?: number;
  isSupersededByRedCard?: boolean;
  statusNotice: string;
}

export interface ExplanationDriverTile {
  label: string;
  value: string;
  detail?: string;
  tone?: 'positive' | 'negative' | 'neutral' | 'caution';
  field?: string;
}

export type MarketBoardReason =
  | 'disabled by policy'
  | 'not enough history'
  | 'below the confidence threshold'
  | 'sanitized or flagged'
  | 'experimental only'
  | 'superseded by higher ranked pick'
  | string;

export interface MarketBoardEntry {
  marketCode: string;
  marketName: string;
  marketScope?: string;
  selection: string;
  optionType?: SupportedOptionType | string;
  marketCategory?: MarketCategory | string;
  period?: MarketPeriod | string;
  probability?: number | null;
  calibratedProbability?: number | null;
  confidenceTier?: ConfidenceTier;
  recommended: boolean;
  isTopPick: boolean;
  isValidated?: boolean;
  isExperimental?: boolean;
  experimentalLabel?: string;
  reasonNotRecommended?: MarketBoardReason;
  odds?: number;
  edge?: number;
  priceSource?: string;
  [key: string]: any;
}

export interface WrittenMatchAlternate {
  marketCode?: string;
  marketName?: string;
  marketScope?: string;
  selection?: string;
  label?: string;
  note?: string;
  line?: number;
  probability?: number;
  confidenceTier?: ConfidenceTier;
  tier?: string;
  isModelLine?: boolean;
  marketOdds?: number;
  odds?: number;
  expectedValue?: number;
  edge?: number;
  priceSource?: string;
  family?: string;
  shortReason?: string;
  [key: string]: any;
}

export interface WrittenMatchExplanation {
  fixtureId?: string;
  activePickMarketCode?: string;
  activePickSelection?: string;
  activePickMarketScope?: any;
  activePickProbability?: number;
  activePickTier?: ConfidenceTier;
  modelVersion?: string;
  summary?: string;
  shortSummary?: string;
  oneLineSummary?: string;
  fullSummary?: string;
  headline?: string;
  confidenceLabel?: string;
  drivers?: ExplanationDriverTile[];
  driverTiles?: ExplanationDriverTile[];
  alternates?: WrittenMatchAlternate[];
  marketBoard?: MarketBoardEntry[];
  validationPassed?: boolean;
  fallbackApplied?: boolean;
  reasoning?: {
    status?: string;
    topPick?: {
      marketCode: string;
      marketName?: string;
      selection: string;
      probability: number;
      confidenceTier?: ConfidenceTier;
      odds?: number;
      edge?: number;
      priceSource?: string;
      [key: string]: any;
    } | null;
    summary?: string;
    bullets?: string[];
    [key: string]: any;
  };
  generatedAt?: string;
  [key: string]: any;
}

export interface LeagueColumnCapabilities {
  hasGoals?: boolean;
  hasHalfTime?: boolean;
  hasCorners?: boolean;
  hasCards?: boolean;
  hasReferee?: boolean;
  hasShots?: boolean;
  hasOdds?: boolean;
  [key: string]: any;
}

export interface H2HPanelData {
  meetingsCount: number;
  minMeetings?: number;
  sufficientHistory?: boolean;
  homeWins?: number;
  draws?: number;
  awayWins?: number;
  avgTotalGoals?: number;
  avgTotalCorners?: number;
  avgTotalCards?: number;
  bttsRate?: number;
  over25Rate?: number;
  avgCorners?: number;
  avgCards?: number;
  recentMeetings?: any[];
  resultsSummary?: string;
  sameVenueSummary?: string;
  effectLine?: string;
  conflictRiskLine?: string;
  h2hProbWithH2H?: any;
  summary?: string;
  weightStrength?: string;
  [key: string]: any;
}

export interface MultiGoalsMeta {
  minGoals: number;
  maxGoals: number;
  scope: 'home' | 'away' | 'first_half' | 'full_match';
  bandLabel?: string;
  band?: string;
  span?: any;
  expectedTotalGoals?: number;
  last10Hits?: number;
  last10Total?: number;
}

export interface GoalRunsMeta {
  k?: number;
  scope?: 'match' | 'home' | 'away';
  streakLength?: number;
  streakProb?: number;
  calibratedProb?: number;
  pHomeGoal?: number;
  homeXg?: number;
  awayXg?: number;
  totalXg?: number;
  outcome?: any;
  assumptionNote?: string;
}

export interface PickEvidence {
  sampleSizes?: {
    homeMatches?: number;
    awayMatches?: number;
    h2hMeetings?: number;
    leagueMatches?: number;
    [key: string]: number | undefined;
  };
  referee?: {
    name?: string;
    avgCards?: number;
    sampleMatches?: number;
    [key: string]: any;
  };
  dataCoverageScore?: number;
  uncertaintyScore?: number;
  [key: string]: any;
}

export interface SubstituteOption {
  id?: string;
  originalPredictionId?: string;
  marketCode: string;
  optionType?: SupportedOptionType;
  marketName: string;
  selection: string;
  probability?: number;
  modelProbability?: number;
  baselineProbability?: number;
  edgeOverBaseline?: number;
  marginDetails?: GoalMarginDistribution;
  reason?: string;
  [key: string]: any;
}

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

export interface AttackingDefendingMatchup {
  homeAttackVsAwayDefense?: number;
  awayAttackVsHomeDefense?: number;
  homeScoringReliability?: number;
  awayScoringReliability?: number;
  homeXgOverperformanceShrunk?: number;
  awayXgOverperformanceShrunk?: number;
  homeScorerDependence?: number;
  awayScorerDependence?: number;
  styleTag?: string;
  summary?: string;
  [key: string]: any;
}

export interface SituationalPatternInsight {
  tag?: StateTag;
  title?: string;
  name?: string;
  category?: string;
  description: string;
  sampleSize?: number;
  effectPct?: number;
  observedHitRate?: number;
  leagueBaseline?: number;
  shrunkHitRate?: number;
  confidenceInterval95?: [number, number];
  isAblationValidated?: boolean;
  ablationGainBrier?: number;
  effectDirection?: string;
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
  avgGoals?: number;
  over25Rate?: number;
  bttsRate?: number;
  examples?: any[];
  summary?: string;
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
  xG?: number;
  goalShare: number;
  isPenaltyTaker?: boolean;
  isCornerTaker?: boolean;
  status?: string;
}

export interface ContextFactorMeasurement {
  code?: FactorCode | string;
  factorCode?: FactorCode | string;
  name?: string;
  factorName?: string;
  category?: string;
  homeValue?: string;
  awayValue?: string;
  rawValue?: number;
  normalizedScore?: number;
  shrinkageApplied?: number;
  sampleSize?: number;
  isMeasured?: boolean;
  isMissing?: boolean;
  description?: string;
  marketWeights?: Partial<Record<MarketCategory, number>>;
  summary?: string;
  [key: string]: any;
}

export interface FactorContribution {
  code?: FactorCode | string;
  factorCode?: FactorCode | string;
  name?: string;
  factorName?: string;
  weight?: number;
  contribution?: number;
  direction?: 'positive' | 'negative' | 'neutral';
  detail?: string;
  impactDescription?: string;
  [key: string]: any;
}

export interface MissingFactorFlag {
  code?: FactorCode | string;
  factorCode?: FactorCode | string;
  factorName?: string;
  reason: string;
  impactOnUncertainty?: number;
  uncertaintyPenalty?: number;
  [key: string]: any;
}

export interface FixtureStateTagInfo {
  tag: StateTag;
  label: string;
  description?: string;
  severity?: 'info' | 'warn' | 'high';
  uncertaintyMultiplier?: number;
  affectedMarkets?: string[];
  hypothesis?: string;
}

export interface PredictionExplanation {
  headline: string;
  summary: string;
  bullets?: string[];
  factors?: FactorContribution[];
  warnings?: string[];
  [key: string]: any;
}

export interface MarketDefinition {
  marketCode: string;
  optionType: SupportedOptionType;
  category: MarketCategory;
  period: MarketPeriod;
  name: string;
  selection: string;
  line?: number;
  settlementRule: string;
}

export interface MarketPrediction {
  id?: string;
  fixtureId?: string;
  marketCode: string;
  optionType: SupportedOptionType;
  marketCategory: MarketCategory;
  marketName: string;
  selection: string;
  line?: number;
  period: MarketPeriod;
  settlementRule?: string;
  modelProbability: number;
  calibratedProbability?: number;
  impliedProbability?: number;
  marketOdds?: number;
  odds?: number;
  deviggedProbability?: number;
  edge?: number;
  expectedValue?: number;
  ev?: number;
  confidence?: ModelConfidence;
  confidenceTier?: ConfidenceTier;
  riskTier?: RiskTier;
  qualificationStatus: QualificationStatus;
  isTopPick?: boolean;
  isValidated?: boolean;
  isSpeculative?: boolean;
  sanityTripwire?: boolean;
  abstainReason?: string;
  plainEnglishReason?: string;
  rankingScore?: number;
  uncertaintySpread?: number;
  ci90?: [number, number];
  engineVersion?: string;
  priceSource?: string;
  experimentalLabel?: string;
  multiGoalsMeta?: MultiGoalsMeta;
  goalRunsMeta?: GoalRunsMeta;
  handicapType?: 'asian' | 'european';
  handicapLine?: number;
  pushProbability?: number;
  winProb?: number;
  halfWinProb?: number;
  pushProb?: number;
  halfLossProb?: number;
  lossProb?: number;
  explanation?: PredictionExplanation;
  evidence?: PickEvidence;
  substituteOption?: SubstituteOption;
  fragilityScore?: number;
  fragilityFlags?: string[];
  similarFixturesComparison?: SimilarFixturesComparison;
  liveStateStatus?: LiveStateStatus;
  whyPanel?: any;
  [key: string]: any;
}

export interface FixtureContext {
  fixtureId?: string;
  competitionCode?: string;
  competitionName?: string;
  homeTeam?: string;
  awayTeam?: string;
  homeTeamName?: string;
  awayTeamName?: string;
  kickoffTime?: string;
  expectedHomeGoals?: number;
  expectedAwayGoals?: number;
  homeXg: number;
  awayXg: number;
  expectedHomeCorners?: number;
  expectedAwayCorners?: number;
  expectedCornersHome: number;
  expectedCornersAway: number;
  expectedTotalCards?: number;
  expectedCards: number;
  expectedCardsHome?: number;
  expectedCardsAway?: number;
  homeForm?: any;
  awayForm?: any;
  h2h?: any;
  referee?: any;
  stateTags?: StateTag[];
  capabilities?: LeagueColumnCapabilities;
  leagueCapabilities?: LeagueColumnCapabilities;
  odds?: VerifiedMatchOdds;
  verifiedOdds?: VerifiedMatchOdds;
  lineupState?: FixtureLineupState;
  dataCompletenessScore?: number;
  uncertaintyScore: number | null;
  dataCoverageScore: number | null;
  sampleSizeMatches: number;
  [key: string]: any;
}

export interface Fixture {
  id: string;
  sport?: Sport;
  competitionId?: string;
  competition?: Competition;
  competitionCode?: string;
  competitionName?: string;
  country?: string;
  season?: string;
  seasonYear?: any;
  matchday?: number;
  kickoffTime: string;
  status: MatchStatus;
  minute?: number;
  homeTeam: Team;
  awayTeam: Team;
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
  odds?: VerifiedMatchOdds | null;
  verifiedOdds?: VerifiedMatchOdds | null;
  serverStats?: FixtureContext | null;
  basketballStats?: any;
  writtenExplanation?: WrittenMatchExplanation | null;
  lineupState?: FixtureLineupState | null;
  providerId?: string;
  providerName?: string;
  source?: string;
  fetchTime?: string;
  dataFreshness?: any;
  insufficientData?: boolean;
  goalEvents?: any[];
  [key: string]: any;
}

export interface NBATeamStats {
  teamId: string;
  teamName: string;
  abbreviation: string;
  season?: string;
  gamesPlayed?: number;
  wins?: number;
  losses?: number;
  offensiveRating?: number;
  defensiveRating?: number;
  pace?: number;
  offensiveEfficiency?: number;
  defensiveEfficiency?: number;
  possessions?: number;
  conference?: string;
  division?: string;
  pointsPerGame?: number;
  pointsAllowedPerGame?: number;
  homePointsPerGame?: number;
  awayPointsPerGame?: number;
  netRating?: number;
  last10Pace?: number;
  last10OffRating?: number;
  last10DefRating?: number;
  lastUpdated?: string;
  source?: string;
  [key: string]: any;
}

export interface CalibrationBucket {
  binLabel?: string;
  binRange?: string;
  binCenter?: number;
  predictedProbMean: number;
  observedFrequency: number;
  count?: number;
  sampleCount?: number;
  lowerBound?: number;
  upperBound?: number;
}

export interface UserPreferences {
  timezone: string;
  preferredCompetitions: string[];
  favoriteTeams: string[];
  preferredMarkets: string[];
  preferredOptionTypes: SupportedOptionType[];
  minProbabilityThreshold: number;
  minEdgeThreshold: number;
  emailNotificationsEnabled: boolean;
}
