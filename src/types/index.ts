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
  | 'SUSPENDED';

export type ConfidenceTier = 'HIGH' | 'MEDIUM' | 'LOW';
export type RiskTier =
  | 'VERY_HIGH'
  | 'HIGH'
  | 'MODERATE'
  | 'MEDIUM'
  | 'LOW'
  | 'SAFE'
  | 'RISKY'
  | 'LONGSHOT'
  | 'SPECULATIVE';
export type ModelConfidence = 'VERY_HIGH' | 'HIGH' | 'MODERATE' | 'LOW';
export type QualificationStatus =
  | 'QUALIFIED_VALUE'
  | 'QUALIFIED_PROBABILITY'
  | 'QUALIFIED'
  | 'UNQUALIFIED_MARGINAL'
  | 'UNQUALIFIED_HIGH_UNCERTAINTY'
  | 'UNQUALIFIED'
  | 'PROBABILITY_ANALYSIS_ONLY'
  | 'NO_RECOMMENDATION'
  | 'ABSTAINED'
  | 'DISABLED';

export type SettlementStatus =
  | 'PENDING'
  | 'WON'
  | 'HALF_WON'
  | 'LOST'
  | 'HALF_LOST'
  | 'PUSH'
  | 'VOID'
  | 'AWAITING_GOAL_DATA';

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
  | 'combos'
  | 'multi_goals'
  | 'goal_runs'
  | 'moneyline'
  | 'spread'
  | 'total_points'
  | 'team_totals';

export type MarketPeriod = 'REGULAR_TIME' | 'FIRST_HALF' | 'SECOND_HALF' | 'FULL_TIME' | 'FULL_GAME';

export type FactorCode =
  | 'team_form'
  | 'squad_state'
  | 'match_stakes'
  | 'schedule_fatigue'
  | 'tactical_matchup'
  | 'referee_tendency'
  | 'weather_venue'
  | 'h2h_history'
  | 'manager_profile'
  | 'market_consensus'
  | string;

export type StateTag =
  | 'HIGH_STAKES'
  | 'DERBY_RIVALRY'
  | 'CONGESTED_SCHEDULE'
  | 'KEY_ABSENCE'
  | 'ROTATION_RISK'
  | 'THIN_HISTORY'
  | 'WEATHER_IMPACT'
  | 'REFEREE_STRICT'
  | 'REFEREE_LENIENT'
  | 'STALE_ODDS'
  | string;

export interface Team {
  id: string;
  name: string;
  shortName?: string;
  tla?: string;
  competitionId?: string;
  providerTeamId?: string | number | null;
  crestUrl?: string | null;
  fallbackCrestUrl?: string | null;
  logoUrl?: string | null;
  logoSource?: string | null;
  attackRating?: number;
  defenseRating?: number;
  cornerAttackRating?: number;
  disciplineRating?: number;
  sampleMatches?: number;
  storedMatchCount?: number;
  recentForm?: string | string[] | null;
  isPromoted?: boolean;
  hasRealTeamStrength?: boolean;
  [key: string]: any;
}

export interface Competition {
  id: string;
  code: string;
  name: string;
  country: string;
  sport?: Sport;
  aliases?: string[];
  sortOrder?: number;
  emblemUrl?: string | null;
  tier?: number;
  avgGoalsPerGame?: number;
  avgCornersPerGame?: number;
  avgCardsPerGame?: number;
  isActive?: boolean;
  freeFixturesProvider?: string | null;
  [key: string]: any;
}

export interface VerifiedMatchOdds {
  source?: string;
  bookmaker?: string;
  observedAt?: string | null;
  isFresh?: boolean;
  overround?: number | null;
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
  dc1x?: number;
  dcx2?: number;
  dc12?: number;
  markets?: Record<string, number>;
  [key: string]: any;
}

export interface LeagueColumnCapabilities {
  competitionCode: string;
  leagueGroup: 'UK_WITH_REF' | 'EURO_NO_REF' | 'EXTRA_GOALS_ONLY';
  hasGoals: boolean;
  hasHalfTimeGoals: boolean;
  hasCorners: boolean;
  hasCards: boolean;
  hasReferee: boolean;
  hasAsianHandicapPrices: boolean;
  sampleSizeMatches: number;
  cornersSampleSize: number;
  cardsSampleSize: number;
  halfTimeSampleSize: number;
  refereeSampleSize: number;
  hasHalfTime?: boolean;
  hasShots?: boolean;
  hasXg?: boolean;
  hasOdds?: boolean;
  hasLineups?: boolean;
}

export interface LineupPlayer {
  id?: string | number;
  playerId?: string | number;
  name?: string;
  playerName?: string;
  position?: string | null;
  shirtNumber?: number | null;
  minutesPlayed?: number | null;
  isStarter?: boolean;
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
  status?: string;
  releasedAt?: string | null;
  starters: LineupPlayer[];
  substitutes?: LineupPlayer[];
  bench?: LineupPlayer[];
  missingPlayers?: LineupPlayer[];
  [key: string]: any;
}

export interface LineupComparison {
  teamId?: string;
  teamName?: string;
  status?: string;
  expectedFormation?: string | null;
  confirmedFormation?: string | null;
  formationChanged?: boolean;
  rotationCount?: number;
  missingKeyPlayers?: LineupPlayer[];
  surpriseStarters?: LineupPlayer[];
  addedPlayers?: LineupPlayer[];
  missingPlayers?: LineupPlayer[];
  home?: TeamLineup | null;
  away?: TeamLineup | null;
  impactDelta?: number;
  impactSummary: string[];
  hasKeyPlayerOut: boolean;
  keyPlayerOutNames: string[];
  summary?: string;
  [key: string]: any;
}

export interface FixtureLineupState {
  fixtureId: string;
  status: string;
  releaseTimeLabel?: string | null;
  releasedAt?: string | null;
  homeFormation?: string | null;
  awayFormation?: string | null;
  comparison?: LineupComparison | null;
  impactSummary?: string | null;
  [key: string]: any;
}

export interface PickRevisionRecord {
  id?: string;
  pickId?: string;
  fixtureId: string;
  revisionNumber: number;
  label?: string;
  recordedAt: string;
  kickoffTime?: string;
  marketCode?: string;
  marketName?: string;
  selection?: string;
  probability?: number;
  odds?: number;
  previousMarketCode?: string | null;
  newMarketCode?: string | null;
  previousProbability?: number | null;
  newProbability?: number | null;
  lineupStatus?: string;
  changeSummary?: string;
  reason?: string;
  keyPlayerOutFlag?: boolean;
  keyPlayerOutName?: string;
  recordHash?: string;
  gradingStatus?: string;
  settlementStatus?: SettlementStatus;
  actualScore?: string | null;
  brierError?: number | null;
  logLoss?: number | null;
  [key: string]: any;
}

export interface ExplanationDriverTile {
  label: string;
  value?: string;
  detail?: string;
  sentiment?: 'positive' | 'negative' | 'neutral' | 'caution';
  factorCode?: string;
}

export type MarketBoardReason = string;

export interface MarketBoardEntry {
  marketCode: string;
  marketName: string;
  marketScope?: string;
  optionType?: SupportedOptionType | string;
  marketCategory?: MarketCategory | string;
  selection: string;
  probability?: number;
  calibratedProbability?: number | null;
  modelProbability?: number | null;
  baselineProbability?: number | null;
  edgeOverBaseline?: number | null;
  marketOdds?: number | null;
  deviggedMarketProb?: number | null;
  expectedValue?: number | null;
  confidenceTier?: ConfidenceTier;
  recommended?: boolean;
  isTopPick?: boolean;
  isExperimental?: boolean;
  experimentalLabel?: string;
  reasonNotRecommended?: MarketBoardReason;
  reasons?: MarketBoardReason[];
  isValidated?: boolean;
  [key: string]: any;
}

export interface WrittenMatchAlternate {
  marketCode: string;
  marketName: string;
  marketScope?: string;
  selection: string;
  probability: number;
  confidenceTier: ConfidenceTier;
  reason?: string;
  [key: string]: any;
}

export interface WrittenMatchExplanation {
  oneLineSummary: string;
  fullSummary: string;
  driverTiles: ExplanationDriverTile[];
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

export interface Fixture {
  id: string;
  sport?: Sport;
  competitionId?: string;
  competition: Competition;
  season?: string;
  matchday?: number | null;
  kickoffTime: string;
  status: MatchStatus;
  minute?: number | null;
  venue?: string | null;
  referee?: string | null;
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
  homeXg?: number | null;
  awayXg?: number | null;
  homeShots?: number | null;
  awayShots?: number | null;
  homeShotsOnTarget?: number | null;
  awayShotsOnTarget?: number | null;
  verifiedOdds?: VerifiedMatchOdds | null;
  writtenExplanation?: WrittenMatchExplanation;
  dataFreshness?: string | null;
  lastCheckedAt?: string | null;
  lineupState?: FixtureLineupState | null;
  basketballStats?: any;
  [key: string]: any;
}

export interface FixtureServerStats {
  homeAttack?: number;
  homeDefense?: number;
  awayAttack?: number;
  awayDefense?: number;
  homeSamples?: number;
  awaySamples?: number;
  dataCoverageScore?: number;
  noRecommendationReason?: string;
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
  marketWeights?: Partial<Record<MarketCategory, number>>;
  rawValue?: number;
  normalizedScore?: number;
  reliability?: number;
  available?: boolean;
  isMeasured?: boolean;
  isMissing?: boolean;
  shrinkageApplied?: number;
  explanation?: string;
  [key: string]: any;
}

export interface FactorContribution {
  code?: FactorCode;
  factorCode?: FactorCode;
  name?: string;
  factorName?: string;
  weight?: number;
  deltaLogOdds?: number;
  direction?: 'up' | 'down' | 'neutral' | 'positive' | 'negative';
  summary?: string;
  impactDescription?: string;
  [key: string]: any;
}

export interface MissingFactorFlag {
  code?: FactorCode;
  factorCode?: FactorCode;
  factorName?: string;
  reason?: string;
  uncertaintyPenalty?: number;
  [key: string]: any;
}

export interface FixtureStateTagInfo {
  tag: StateTag;
  label?: string;
  severity?: 'info' | 'warn' | 'critical';
  [key: string]: any;
}

export interface H2HPanelData {
  meetingsCount: number;
  minMeetings?: number;
  sufficientHistory?: boolean;
  homeWins?: number;
  draws?: number;
  awayWins?: number;
  avgGoals?: number;
  avgTotalGoals?: number;
  avgTotalCorners?: number;
  avgTotalCards?: number;
  summary?: string;
  resultsSummary?: string;
  sameVenueSummary?: string;
  effectLine?: string;
  conflictRiskLine?: string;
  [key: string]: any;
}

export interface MultiGoalsMeta {
  scope?: 'full_match' | 'home' | 'away' | 'first_half';
  minGoals: number;
  maxGoals: number;
  span: number;
  band?: string;
  bandLabel?: string;
  expectedTotalGoals?: number;
  last10Hits?: number;
  last10Total?: number;
  under15Prob?: number;
  exact2Prob?: number;
  exact3Prob?: number;
  over35Prob?: number;
  [key: string]: any;
}

export interface GoalRunsMeta {
  teamSide?: 'home' | 'away' | 'either';
  targetGoals?: number;
  streakLength?: number;
  streakProb?: number;
  calibratedProb?: number;
  outcome?: string;
  homeXg?: number;
  awayXg?: number;
  totalXg?: number;
  [key: string]: any;
}

export interface PickEvidence {
  summary?: string;
  drivers?: string[];
  riskFlags?: string[];
  [key: string]: any;
}

export interface PredictionExplanation {
  summary?: string;
  drivers?: ExplanationDriverTile[];
  factorsFor?: string[];
  factorsAgainst?: string[];
  riskFlags?: string[];
  uncertaintySummary?: string;
  dataCompletenessPct?: number;
  [key: string]: any;
}

export interface MarketDefinition {
  code: string;
  name: string;
  category: MarketCategory;
  optionType: SupportedOptionType;
  period: MarketPeriod;
  line?: number;
  settlementRule: string;
}

export interface MarketPrediction {
  id?: string;
  fixtureId?: string;
  marketCode: string;
  marketName: string;
  marketScope?: string;
  marketCategory: MarketCategory;
  optionType: SupportedOptionType;
  period?: MarketPeriod;
  selection: string;
  line?: number;
  handicapLine?: number;
  handicapType?: 'asian' | 'european' | string;
  modelProbability: number;
  rawModelProbability?: number;
  calibratedProbability?: number;
  rawProbability?: number;
  baselineProbability?: number;
  edgeOverBaseline?: number;
  marketOdds?: number | null;
  deviggedMarketProb?: number | null;
  impliedProbability?: number | null;
  expectedValue?: number | null;
  priceSource?: string;
  confidenceTier?: ConfidenceTier;
  modelConfidence?: ModelConfidence;
  riskTier?: RiskTier;
  qualificationStatus: QualificationStatus;
  isTopPick?: boolean;
  isSpeculative?: boolean;
  isValidated?: boolean;
  experimentalLabel?: string;
  sanityTripwire?: boolean;
  tripwireReason?: string;
  abstainReason?: string;
  h2hConflictDetected?: boolean;
  h2hConflictReason?: string;
  h2hEffectLine?: string;
  plainEnglishReason?: string;
  headlineSelectionReason?: string;
  settlementRule?: string;
  settlementStatus?: SettlementStatus;
  actualStatValue?: number | string | null;
  lineComparisonText?: string;
  uncertaintyLow?: number;
  uncertaintyHigh?: number;
  uncertaintySpread?: number;
  multiGoalsMeta?: MultiGoalsMeta;
  goalRunsMeta?: GoalRunsMeta;
  evidence?: PickEvidence;
  explanation?: PredictionExplanation;
  riskFlags?: string[];
  fragilityFlags?: string[];
  whyPanel?: {
    factorsFor: string[];
    factorsAgainst: string[];
    riskFlags: string[];
    uncertaintySummary?: string;
    dataCompletenessPct?: number;
  };
  [key: string]: any;
}

export interface SubstituteOption {
  id?: string;
  originalPredictionId?: string;
  marketCode: string;
  marketName: string;
  selection: string;
  optionType?: SupportedOptionType;
  modelProbability?: number;
  baselineProbability?: number;
  edgeOverBaseline?: number;
  odds?: number | null;
  impliedProbability?: number | null;
  expectedValue?: number | null;
  probability?: number;
  confidenceTier?: ConfidenceTier;
  varianceReductionPct?: number;
  fragilityScore?: number;
  reason?: string;
  reasonForSwap?: string;
  isValidated?: boolean;
  marginDetails?: GoalMarginDistribution;
  [key: string]: any;
}

export interface GoalMarginDistribution {
  favWinsBy1Prob?: number;
  favWinsBy2Prob?: number;
  favWinsBy3PlusProb?: number;
  drawProb?: number;
  underdogWinProb?: number;
  totalGoalsDist?: {
    under15Prob: number;
    exact2Prob: number;
    exact3Prob: number;
    over35Prob: number;
  };
  homeBy3Plus?: number;
  homeBy2?: number;
  homeBy1?: number;
  draw?: number;
  awayBy1?: number;
  awayBy2?: number;
  awayBy3Plus?: number;
  [key: string]: any;
}

export interface PlayerContribution {
  playerId?: string | number;
  playerName: string;
  team?: string;
  teamSide?: 'home' | 'away';
  impactScore?: number;
  goalShare?: number;
  role?: string;
  [key: string]: any;
}

export interface AttackingDefendingMatchup {
  homeAttackVsAwayDefense?: number;
  awayAttackVsHomeDefense?: number;
  narrative?: string;
  summary?: string;
  [key: string]: any;
}

export interface SituationalPatternInsight {
  tag?: string;
  name?: string;
  title?: string;
  description?: string;
  sampleSize?: number;
  shrunkHitRate?: number;
  leagueBaseline?: number;
  confidenceInterval95?: [number, number] | number[];
  impact?: string;
  [key: string]: any;
}

export interface SimilarFixturesComparison {
  sampleCount?: number;
  similarMatchesCount?: number;
  avgGoals?: number;
  bttsRate?: number;
  homeWinRate?: number;
  summary?: string;
  [key: string]: any;
}

export type FixtureProfile =
  | string
  | {
      archetype?: string;
      expectedTempo?: 'LOW' | 'MEDIUM' | 'HIGH' | string;
      volatility?: number;
      [key: string]: any;
    };

export interface FixtureContext {
  fixtureId?: string;
  homeTeamName?: string;
  awayTeamName?: string;
  competitionCode?: string;
  competitionName?: string;
  kickoffTime?: string;
  homeAttackRating?: number;
  homeDefenseRating?: number;
  awayAttackRating?: number;
  awayDefenseRating?: number;
  fixture?: Fixture;
  homeTeam?: Team;
  awayTeam?: Team;
  competition?: Competition;
  expectedHomeGoals?: number;
  expectedAwayGoals?: number;
  expectedTotalGoals?: number;
  expectedTotalCorners?: number;
  expectedHomeCorners?: number;
  expectedAwayCorners?: number;
  expectedTotalCards?: number;
  dataCoverageScore: number;
  sampleMatchesHome?: number;
  sampleMatchesAway?: number;
  stateTags?: StateTag[];
  stateTagInfo?: FixtureStateTagInfo[];
  contextFactors?: ContextFactorMeasurement[];
  factorContributions?: FactorContribution[];
  missingFactors?: MissingFactorFlag[];
  capabilities?: LeagueColumnCapabilities;
  verifiedOdds?: VerifiedMatchOdds | null;
  h2hPanel?: H2HPanelData | null;
  noRecommendationReason?: string;
  profile?: FixtureProfile;
  [key: string]: any;
}

export interface CalibrationBucket {
  binRange: string;
  binCenter: number;
  predictedProbMean: number;
  observedFrequency: number;
  sampleCount: number;
}

export interface NBATeamStats {
  teamId?: string;
  teamName: string;
  abbreviation?: string;
  pace?: number;
  offRating?: number;
  defRating?: number;
  netRating?: number;
  ppg?: number;
  oppPpg?: number;
  homePpg?: number;
  awayPpg?: number;
  gamesPlayed?: number;
  [key: string]: any;
}

export interface UserPreferences {
  defaultSport?: SportFilter;
  monochromeMode?: boolean;
  compactCards?: boolean;
  [key: string]: any;
}
