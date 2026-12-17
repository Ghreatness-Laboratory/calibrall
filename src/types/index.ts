export type Sport = 'football' | 'basketball';
export type SportFilter = 'all' | Sport;

export type MatchStatus =
  | 'SCHEDULED'
  | 'TIMED'
  | 'IN_PLAY'
  | 'PAUSED'
  | 'FINISHED'
  | 'POSTPONED'
  | 'SUSPENDED'
  | 'CANCELED';

export type ConfidenceTier = 'HIGH' | 'MEDIUM' | 'LOW';
export type ModelConfidence = 'VERY_HIGH' | 'HIGH' | 'MODERATE' | 'LOW' | 'MEDIUM';

export type QualificationStatus =
  | 'QUALIFIED_VALUE'
  | 'QUALIFIED_PROBABILITY'
  | 'PROBABILITY_ANALYSIS_ONLY'
  | 'UNQUALIFIED_LOW_EV'
  | 'UNQUALIFIED_LOW_EDGE'
  | 'UNQUALIFIED_INSUFFICIENT_DATA'
  | 'UNQUALIFIED_HIGH_UNCERTAINTY'
  | 'UNQUALIFIED_BELOW_THRESHOLD'
  | 'UNQUALIFIED_MARGINAL'
  | 'NO_RECOMMENDATION'
  | 'SPECULATIVE'
  | 'REJECTED';

export type SettlementStatus =
  | 'PENDING'
  | 'WON'
  | 'HALF_WON'
  | 'LOST'
  | 'HALF_LOST'
  | 'PUSH'
  | 'VOID'
  | 'AWAITING_GOAL_DATA';

export type RiskTier =
  | 'SAFE'
  | 'MODERATE'
  | 'RISKY'
  | 'LONGSHOT'
  | 'AGGRESSIVE'
  | 'SPECULATIVE'
  | ConfidenceTier;

export type MarketPeriod =
  | 'REGULAR_TIME'
  | 'FIRST_HALF'
  | 'SECOND_HALF'
  | 'FULL_TIME';

export type MarketCategory =
  | 'match_result'
  | 'double_chance'
  | 'draw_no_bet'
  | 'total_goals'
  | 'team_goals'
  | 'btts'
  | 'handicap'
  | 'goal_bounds'
  | 'multi_goals'
  | 'goal_runs'
  | 'half_time'
  | 'total_corners'
  | 'team_corners'
  | 'bookings'
  | 'total_shots'
  | 'team_shots'
  | 'total_sot'
  | 'team_sot'
  | 'combos'
  | 'moneyline'
  | 'spread'
  | 'total_points'
  | 'team_total'
  | string;

export type SupportedOptionType =
  | 'win'
  | 'draw'
  | 'double_chance'
  | 'draw_no_bet'
  | 'asian_handicap'
  | 'european_handicap'
  | 'over_under_goals'
  | 'team_goals'
  | 'both_teams_to_score'
  | 'goal_bounds'
  | 'multi_goals'
  | 'team_multi_goals'
  | 'first_half_multi_goals'
  | 'goal_runs'
  | 'first_half_goals'
  | 'second_half_result'
  | 'highest_scoring_half'
  | 'corners'
  | 'team_corners'
  | 'bookings'
  | 'team_bookings'
  | 'booking_points'
  | 'total_shots'
  | 'team_shots'
  | 'total_sot'
  | 'team_sot'
  | 'win_draw_combo'
  | 'moneyline'
  | 'spread'
  | 'total_points'
  | 'team_total'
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
  | 'market_odds'
  | string;

export type StateTag =
  | 'high-scoring'
  | 'low-scoring'
  | 'derby'
  | 'high-stakes'
  | 'title-race'
  | 'relegation-battle'
  | 'fixture-congested'
  | 'high-fatigue'
  | 'key-absences'
  | 'lineup-unconfirmed'
  | 'heavy-weather'
  | 'strict-referee'
  | 'lenient-referee'
  | 'new-manager'
  | 'dead-rubber'
  | 'strong-favorite'
  | 'even-matchup'
  | 'high-corners'
  | 'high-cards'
  | string;

export type FixtureProfile =
  | 'tight_low_scoring'
  | 'open_high_scoring'
  | 'strong_favourite'
  | 'discipline_heavy'
  | 'wing_set_piece'
  | 'one_man_dependent'
  | 'congested_rotation'
  | 'balanced_competitive';

export interface Competition {
  id: string;
  code: string;
  name: string;
  country: string;
  emblemUrl?: string;
  tier?: number;
  avgGoalsPerGame?: number;
  avgCornersPerGame?: number;
  avgCardsPerGame?: number;
  isActive?: boolean;
  sport?: Sport;
  aliases?: string[];
  sortOrder?: number;
  freeFixturesProvider?: string;
  [key: string]: any;
}

export interface Team {
  id: string;
  providerTeamId?: string;
  competitionId?: string;
  name: string;
  shortName?: string;
  tla?: string;
  crestUrl?: string;
  fallbackCrestUrl?: string;
  attackRating?: number;
  defenseRating?: number;
  cornerAttackRating?: number;
  disciplineRating?: number;
  recentForm?: Array<'W' | 'D' | 'L'> | string;
  storedMatchCount?: number;
  hasRealTeamStrength?: boolean;
  [key: string]: any;
}

export interface VerifiedMatchOdds {
  provider?: string;
  bookmakerName?: string;
  observedAt?: string;
  recordedAt?: string;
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
  doubleChance1X?: number | null;
  doubleChanceX2?: number | null;
  doubleChance12?: number | null;
  drawNoBetHome?: number | null;
  drawNoBetAway?: number | null;
  cornersOver85?: number | null;
  cornersUnder85?: number | null;
  cornersOver95?: number | null;
  cornersUnder95?: number | null;
  cornersOver105?: number | null;
  cornersUnder105?: number | null;
  cardsOver35?: number | null;
  cardsUnder35?: number | null;
  cardsOver45?: number | null;
  cardsUnder45?: number | null;
  spreadHome?: number | null;
  spreadLine?: number | null;
  spreadAway?: number | null;
  totalOver?: number | null;
  totalUnder?: number | null;
  totalLine?: number | null;
  moneylineHome?: number | null;
  moneylineAway?: number | null;
  raw?: Record<string, any>;
  [key: string]: any;
}

export interface NBATeamStats {
  teamId: string;
  teamName: string;
  abbreviation: string;
  conference: 'East' | 'West' | string;
  division: string;
  offensiveEfficiency: number;
  defensiveEfficiency: number;
  possessions: number;
  season: string;
  lastUpdated?: string;
  source?: string;
  wins?: number;
  losses?: number;
  netRating?: number;
  pace?: number;
  [key: string]: any;
}

export interface LeagueColumnCapabilities {
  competitionCode?: string;
  hasGoals?: boolean;
  hasHalfTime?: boolean;
  hasCorners?: boolean;
  hasCards?: boolean;
  hasReferee?: boolean;
  hasShots?: boolean;
  hasShotsOnTarget?: boolean;
  hasFouls?: boolean;
  [key: string]: any;
}

export interface FixtureServerStats {
  homeXg: number;
  awayXg: number;
  expectedCornersHome: number;
  expectedCornersAway: number;
  expectedCards: number;
  uncertaintyScore: number | null;
  dataCoverageScore: number | null;
  sampleSizeMatches: number;
  homeSampleMatches?: number;
  awaySampleMatches?: number;
  hasRealTeamStrength?: boolean;
  insufficientData?: boolean;
  noRecommendationReason?: string;
  homeAvgScored?: number;
  homeAvgConceded?: number;
  awayAvgScored?: number;
  awayAvgConceded?: number;
  isDerby?: boolean;
  derbyName?: string;
  referee?: string;
  refereeAnnounced?: boolean;
  [key: string]: any;
}

export interface Fixture {
  id: string;
  providerId?: string;
  providerName?: string;
  fetchTime?: string;
  source?: string;
  competitionId: string;
  competition: Competition;
  seasonYear?: string;
  sport?: Sport;
  homeTeam: Team;
  awayTeam: Team;
  kickoffTime: string;
  matchday?: number;
  status: MatchStatus;
  minute?: number | null;
  statusDetail?: string;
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
  venue?: string;
  referee?: string;
  dataFreshness?: string;
  lastCheckedAt?: string;
  verifiedOdds?: VerifiedMatchOdds;
  goalEvents?: Array<{
    scorer?: string;
    minute: number;
    team: 'home' | 'away';
    isPenalty?: boolean;
    isOwnGoal?: boolean;
  }>;
  insufficientData?: boolean;
  serverStats?: FixtureServerStats;
  basketballStats?: Record<string, any>;
  [key: string]: any;
}

export interface ContextFactorMeasurement {
  code?: FactorCode;
  factorCode?: FactorCode;
  name?: string;
  factorName?: string;
  category?: string;
  homeValue?: string | number | null;
  awayValue?: string | number | null;
  value?: number | string | null;
  normalizedScore?: number;
  weight?: number;
  marketWeights?: Partial<Record<string, number>>;
  shrinkageApplied?: number;
  isMeasured: boolean;
  isMissing?: boolean;
  source?: string;
  description?: string;
  impactDirection?: 'positive' | 'negative' | 'neutral';
  [key: string]: any;
}

export interface FactorContribution {
  code?: FactorCode;
  factorCode?: FactorCode;
  name?: string;
  factorName?: string;
  weight: number;
  normalizedSignal?: number;
  impactPoints?: number;
  impactPct?: number;
  direction?: 'up' | 'down' | 'neutral' | 'positive' | 'negative';
  reason?: string;
  impactDescription?: string;
  magnitude?: number;
  isMeasured?: boolean;
  [key: string]: any;
}

export interface MissingFactorFlag {
  code?: FactorCode;
  factorCode?: FactorCode;
  name?: string;
  factorName?: string;
  reason: string;
  uncertaintyPenalty: number;
}

export interface FixtureStateTagInfo {
  tag: StateTag;
  label: string;
  description: string;
  severity?: 'info' | 'warning' | 'alert';
  uncertaintyMultiplier?: number;
  affectedMarkets?: MarketCategory[];
  hypothesis?: string;
  [key: string]: any;
}

export interface FixtureContext {
  fixtureId?: string;
  competitionCode?: string;
  homeTeamName: string;
  awayTeamName: string;
  homeAttackRating: number;
  homeDefenseRating: number;
  awayAttackRating: number;
  awayDefenseRating: number;
  homeXg: number;
  awayXg: number;
  expectedCornersHome: number;
  expectedCornersAway: number;
  expectedCards: number;
  uncertaintyScore?: number | null;
  dataCoverageScore?: number | null;
  sampleSizeMatches: number;
  homeSampleMatches?: number;
  awaySampleMatches?: number;
  hasRealTeamStrength?: boolean;
  insufficientData?: boolean;
  noRecommendationReason?: string;
  stateTags?: StateTag[];
  lineupConfirmed?: boolean;
  verifiedOdds?: VerifiedMatchOdds;
  leagueCapabilities?: LeagueColumnCapabilities;
  factors?: Partial<Record<FactorCode, ContextFactorMeasurement>>;
  homeAvgScored?: number;
  homeAvgConceded?: number;
  awayAvgScored?: number;
  awayAvgConceded?: number;
  homeAvgCornersFor?: number;
  homeAvgCornersAgainst?: number;
  awayAvgCornersFor?: number;
  awayAvgCornersAgainst?: number;
  homeAvgCardsFor?: number;
  awayAvgCardsFor?: number;
  homeAvgYellowCards?: number;
  awayAvgYellowCards?: number;
  homeAvgRedCards?: number;
  awayAvgRedCards?: number;
  homeCardsWindow?: number | null;
  awayCardsWindow?: number | null;
  homeAvgFoulsCommitted?: number;
  awayAvgFoulsCommitted?: number;
  foulsSampleCount?: number;
  homeCardForRating?: number;
  awayCardForRating?: number;
  referee?: string;
  refereeAnnounced?: boolean;
  refereeMatchCount?: number;
  refereeShrunkRate?: number;
  refereeLeagueBaseline?: number;
  isDerby?: boolean;
  derbyName?: string;
  derbySource?: string;
  h2hMeetingsCount?: number;
  h2hAvgTotalGoals?: number | null;
  h2hCardsMeetingsCount?: number;
  h2hAvgTotalCards?: number | null;
  h2hCornersMeetingsCount?: number;
  h2hAvgTotalCorners?: number | null;
  shadowVenueRatings?: {
    active: boolean;
    promoted: boolean;
    promotionReason?: string;
    shrinkageK: number;
    homeVenueMatches: number;
    awayVenueMatches: number;
    homeVenueAttackRating: number;
    homeVenueDefenseRating: number;
    awayVenueAttackRating: number;
    awayVenueDefenseRating: number;
    shadowHomeXg: number;
    shadowAwayXg: number;
    venueGoalsDiffVsAverage: number;
    [key: string]: any;
  };
  [key: string]: any;
}

export interface MultiGoalsMeta {
  scope: 'full_match' | 'home' | 'away' | 'first_half';
  band: string;
  minGoals: number;
  maxGoals: number;
  span: number;
  expectedTotalGoals?: number;
  last10Hits?: number;
  last10Total?: number;
  [key: string]: any;
}

export interface GoalRunsMeta {
  streakLength: number;
  outcome: 'YES' | 'NO';
  homeXg: number;
  awayXg: number;
  totalXg: number;
  pHomeGoal: number;
  streakProb: number;
  calibratedProb: number;
  assumptionNote?: string;
  [key: string]: any;
}

export interface H2HPanelData {
  meetingsCount: number;
  minMeetings: number;
  sufficientHistory: boolean;
  resultsSummary: string;
  sameVenueSummary?: string;
  avgTotalGoals: number | null;
  avgTotalCorners?: number | null;
  avgTotalCards?: number | null;
  bttsRate?: number | null;
  over15Rate?: number | null;
  over25Rate?: number | null;
  over35Rate?: number | null;
  weightStrength: 'none' | 'light' | 'low' | 'moderate' | 'strong';
  effectLine: string;
  conflictDetected?: boolean;
  conflictRiskLine?: string;
  activeMode?: 'baseline' | 'h2h';
  baselineProbWithoutH2H?: number;
  h2hProbWithH2H?: number;
  [key: string]: any;
}

export interface PickEvidence {
  summary?: string;
  whyLineChosen?: string;
  walkForwardValidation?: {
    matches?: number;
    brierSkill?: number;
    allowed?: boolean;
    reason?: string;
    [key: string]: any;
  };
  h2h?: Partial<H2HPanelData>;
  dataPoints?: Array<{
    metricName: string;
    value: string | number;
    baseline?: string | number;
    impact?: string;
  }>;
  [key: string]: any;
}

export interface PredictionExplanation {
  headline: string;
  summary: string;
  topFactors?: FactorContribution[];
  missingFactors?: MissingFactorFlag[];
  stateTags?: StateTag[];
  uncertaintyNotice?: string;
  plainEnglish?: string;
  [key: string]: any;
}

export interface SubstituteOption {
  marketCode: string;
  optionType: SupportedOptionType;
  marketName: string;
  selection: string;
  probability?: number;
  modelProbability?: number;
  calibratedProbability?: number;
  confidenceTier?: ConfidenceTier;
  reason?: string;
  [key: string]: any;
}

export interface MarketPrediction {
  id?: string;
  fixtureId?: string;
  marketCode: string;
  optionType: SupportedOptionType;
  marketCategory: MarketCategory;
  marketFamily?: string;
  marketName: string;
  marketScope?: string;
  selection: string;
  line?: number;
  handicapLine?: number;
  side?: 'home' | 'away' | 'match';
  period: MarketPeriod;
  settlementRule?: string;
  modelProbability: number;
  rawModelProbability?: number;
  rawProbability?: number;
  calibratedProbability?: number;
  uncertaintySpread?: number;
  marketOdds?: number;
  priceSource?: string;
  impliedProbability?: number;
  expectedValue?: number;
  edge?: number;
  confidenceTier?: ConfidenceTier;
  modelConfidence?: ModelConfidence;
  riskTier?: RiskTier;
  qualificationStatus: QualificationStatus;
  rankingScore?: number;
  isTopPick?: boolean;
  isValidated?: boolean;
  isSpeculative?: boolean;
  isExperimental?: boolean;
  experimentalLabel?: string;
  sanityTripwire?: boolean;
  abstainReason?: string;
  plainEnglishReason?: string;
  headlineSelectionReason?: string;
  evidenceTier?: string;
  dataQualityScore?: number;
  isProbabilityBasedAnalysis?: boolean;
  stateTags?: StateTag[];
  lineupStatus?: string;
  topFactorContributions?: FactorContribution[];
  explanation?: PredictionExplanation;
  evidence?: PickEvidence;
  multiGoalsMeta?: MultiGoalsMeta;
  goalRunsMeta?: GoalRunsMeta;
  h2hWeightApplied?: number;
  h2hDelta?: number;
  baselineProbabilityWithoutH2H?: number;
  h2hAdjustedProbability?: number;
  h2hPromotedForMarket?: boolean;
  h2hConflictDetected?: boolean;
  h2hConflictReason?: string;
  pushProbability?: number;
  fragilityScore?: number;
  fragilityFlags?: string[];
  substituteOption?: SubstituteOption;
  [key: string]: any;
}

export interface MarketDefinition {
  code: string;
  optionType: SupportedOptionType;
  category: MarketCategory;
  name: string;
  period: MarketPeriod;
  description?: string;
  settlementRule?: string;
}

export interface ExplanationDriverTile {
  label: string;
  value: string;
  sublabel?: string;
  tone?: 'positive' | 'negative' | 'neutral';
}

export type MarketBoardReason =
  | 'below the confidence threshold'
  | 'not enough history'
  | 'no data for this market'
  | 'disabled by policy'
  | string;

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
  isExperimental?: boolean;
  experimentalLabel?: string;
  reasonNotRecommended?: MarketBoardReason;
  probabilityWithoutH2H?: number | null;
  probabilityWithH2H?: number | null;
  h2hDelta?: number;
  h2hPromoted?: boolean;
  confidenceTier?: ConfidenceTier;
  line?: number;
  isValidated?: boolean;
  [key: string]: any;
}

export interface WrittenMatchAlternate {
  marketCode: string;
  marketName: string;
  marketScope?: string;
  optionType?: SupportedOptionType | string;
  marketCategory?: MarketCategory | string;
  selection: string;
  probability: number;
  calibratedProbability?: number;
  confidenceTier?: ConfidenceTier;
  line?: number | null;
  marketOdds?: number | null;
  expectedValue?: number | null;
  priceSource?: string;
  oneLineWhy?: string;
  reason?: string;
  [key: string]: any;
}

export interface WrittenMatchExplanation {
  oneLineSummary: string;
  fullSummary: string;
  driverTiles: ExplanationDriverTile[];
  marketBoard?: MarketBoardEntry[];
  h2hPanel?: H2HPanelData;
  h2hShadowSummary?: {
    activeMode?: 'baseline' | 'h2h';
    baselineHeadline?: string;
    h2hHeadline?: string;
    changedByH2H?: boolean;
    meetingsCount?: number;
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
  validationPassed?: boolean;
  fallbackApplied?: boolean;
  tierLocked?: boolean;
  reasoning?: Record<string, any>;
  alternates?: WrittenMatchAlternate[];
  generatedAt?: string;
  [key: string]: any;
}

export interface CalibrationBucket {
  binRange?: string;
  binCenter?: number;
  predictedProbMean?: number;
  observedFrequency?: number;
  sampleCount?: number;
  rangeLabel?: string;
  minProb?: number;
  maxProb?: number;
  count?: number;
  avgPredictedProb?: number;
  actualWinRate?: number;
  calibrationError?: number;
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
  status: 'confirmed_starter' | 'bench' | 'injured' | 'suspended' | 'doubtful' | string;
}

export interface AttackingDefendingMatchup {
  homeAttackVsAwayDefense?: number;
  awayAttackVsHomeDefense?: number;
  homeEdgeScore?: number;
  awayEdgeScore?: number;
  summary: string;
  [key: string]: any;
}

export interface SituationalPatternInsight {
  id?: string;
  title?: string;
  name?: string;
  category?: string;
  description: string;
  sampleSize: number;
  rawRate?: number;
  shrunkRate?: number;
  baselineRate?: number;
  observedHitRate?: number;
  leagueBaseline?: number;
  shrunkHitRate?: number;
  affectedMarkets?: MarketCategory[];
  [key: string]: any;
}

export interface SimilarFixturesComparison {
  matchesCount?: number;
  similarMatchesCount?: number;
  avgGoals?: number;
  avgCorners?: number;
  avgCards?: number;
  bttsRate?: number;
  over25Rate?: number;
  homeWinRate?: number;
  matches?: Array<Record<string, any>>;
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
  teamId: string;
  teamName: string;
  formation: string;
  status: 'expected' | 'confirmed' | 'predicted';
  starters: LineupPlayer[];
  bench: LineupPlayer[];
  captain?: string;
  fetchedAt?: string;
  source?: string;
  [key: string]: any;
}

export interface LineupComparison {
  teamName?: string;
  formationChanged: boolean;
  expectedFormation?: string;
  confirmedFormation?: string;
  changesCount?: number;
  rotationCount?: number;
  rotationsCount?: number;
  hasKeyPlayerOut: boolean;
  keyPlayerOutNames: string[];
  missingStarters?: string[];
  unexpectedStarters?: string[];
  impactSummary: string[];
  [key: string]: any;
}

export interface FixtureLineupState {
  fixtureId: string;
  status: 'pending' | 'confirmed' | 'unreleased_late';
  expectedReleaseTimeFormatted: string;
  isWithin30MinsOfKickoff: boolean;
  home: {
    expected: TeamLineup;
    confirmed?: TeamLineup;
    comparison: LineupComparison;
  };
  away: {
    expected: TeamLineup;
    confirmed?: TeamLineup;
    comparison: LineupComparison;
  };
  anyKeyPlayerOut: boolean;
  firstKeyPlayerOutName?: string;
  pickReviewRequired: boolean;
  impactSummaries: string[];
}

export interface PickRevisionRecord {
  id: string;
  pickId: string;
  fixtureId: string;
  revisionNumber: number;
  label: string;
  recordedAt: string;
  kickoffTime: string;
  marketCode: string;
  marketName: string;
  selection: string;
  probability: number;
  odds: number;
  lineupStatus: 'pre-lineup' | 'confirmed' | string;
  changeSummary: string;
  keyPlayerOutFlag: boolean;
  keyPlayerOutName?: string;
  recordHash: string;
  gradingStatus: string;
  settlementStatus?: SettlementStatus | string;
  actualScore?: string;
  brierError?: number;
  logLoss?: number;
}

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

export interface UserPreferences {
  timezone: string;
  preferredCompetitions: string[];
  favoriteTeams: string[];
  preferredMarkets: string[];
  preferredOptionTypes: string[];
  minProbabilityThreshold: number;
  minEdgeThreshold: number;
  emailNotificationsEnabled: boolean;
}
