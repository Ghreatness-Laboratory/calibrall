export type Sport = 'football' | 'basketball';
export type SportFilter = Sport | 'all';

export type MatchStatus =
  | 'SCHEDULED'
  | 'TIMED'
  | 'LIVE'
  | 'IN_PLAY'
  | 'PAUSED'
  | 'FINISHED'
  | 'POSTPONED'
  | 'CANCELED'
  | 'SUSPENDED';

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
export type ModelConfidence =
  | 'VERY_HIGH'
  | 'HIGH'
  | 'MODERATE'
  | 'LOW'
  | 'High'
  | 'Moderate'
  | 'Speculative';

export type RiskTier =
  | ConfidenceTier
  | 'SAFE'
  | 'MODERATE'
  | 'RISKY'
  | 'LONGSHOT'
  | 'Safe'
  | 'Moderate'
  | 'Aggressive';

export type QualificationStatus =
  | 'QUALIFIED_VALUE'
  | 'QUALIFIED_PROBABILITY'
  | 'PROBABILITY_ANALYSIS_ONLY'
  | 'UNQUALIFIED_MARGINAL'
  | 'UNQUALIFIED_HIGH_UNCERTAINTY'
  | 'NO_RECOMMENDATION'
  | 'QUALIFIED'
  | 'NOT_QUALIFIED'
  | 'INSUFFICIENT_DATA'
  | 'DISABLED';

export type MarketPeriod =
  | 'REGULAR_TIME'
  | 'FIRST_HALF'
  | 'SECOND_HALF'
  | 'FULL_TIME'
  | 'FULL_GAME';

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
  | 'shots'
  | 'team_shots'
  | 'shots_on_target'
  | 'team_shots_on_target'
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
  | 'total_shots'
  | 'team_shots'
  | 'total_sot'
  | 'team_sot'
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

export type StateTag =
  | 'high-stakes'
  | 'high-scoring'
  | 'low-scoring'
  | 'derby'
  | 'high-fatigue'
  | 'fixture-congested'
  | 'key-absences'
  | 'new-manager'
  | 'low-sample'
  | 'lineup-unconfirmed'
  | 'wing-heavy'
  | 'slow-starter'
  | 'dead-rubber'
  | 'relegation-battle'
  | 'title-race'
  | 'promoted-side'
  | 'referee-strict'
  | 'referee-lenient'
  | 'weather-impact'
  | 'lineup-confirmed'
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
  | 'market_signals'
  | 'ATTACK_DEFENSE'
  | 'FORM'
  | 'H2H'
  | 'REFEREE'
  | 'REST_FATIGUE'
  | 'LINEUP'
  | 'WEATHER'
  | 'DERBY'
  | 'MARKET_ODDS'
  | 'CORNERS'
  | 'CARDS'
  | string;

export type FixtureProfile =
  | 'tight_low_scoring'
  | 'open_high_scoring'
  | 'strong_favourite'
  | 'discipline_heavy'
  | 'wing_set_piece'
  | 'one_man_dependent'
  | 'congested_rotation'
  | 'balanced_competitive'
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
  aliases?: string[];
  sortOrder?: number;
  hasFreeFixturesSource?: boolean;
  freeFixturesProvider?: string;
}

export interface Team {
  id: string;
  name: string;
  shortName?: string;
  tla?: string;
  crestUrl?: string | null;
  fallbackCrestUrl?: string | null;
  logoUrl?: string | null;
  logoSource?: string | null;
  competitionId?: string;
  providerTeamId?: string | number | null;
  attackRating?: number | null;
  defenseRating?: number | null;
  cornerAttackRating?: number | null;
  disciplineRating?: number | null;
  sampleMatches?: number;
  storedMatchCount?: number;
  lastMatchDate?: string | null;
  daysSinceLastMatch?: number | null;
  matchesInLast120Days?: number;
  recentForm?: any;
  isPromoted?: boolean;
  hasRealTeamStrength?: boolean;
}

export interface VerifiedMatchOdds {
  bookmaker?: string;
  observedAt?: string;
  source?: string;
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
  cornersOver95?: number;
  cornersUnder95?: number;
  cardsOver35?: number;
  cardsUnder35?: number;
  doubleChance1X?: number;
  doubleChanceX2?: number;
  doubleChance12?: number;
  [key: string]: any;
}

export interface LeagueColumnCapabilities {
  competitionCode?: string;
  hasGoals?: boolean;
  hasHalfTime?: boolean;
  hasCorners?: boolean;
  hasCards?: boolean;
  hasShots?: boolean;
  hasShotsOnTarget?: boolean;
  shotsCoverageLast3?: number;
  shotsSampleMatches?: number;
  hasFouls?: boolean;
  hasReferee?: boolean;
  hasYellowCards?: boolean;
  hasRedCards?: boolean;
  sampleMatches?: number;
  [key: string]: any;
}

export interface MultiGoalsMeta {
  scope: 'full_match' | 'home' | 'away' | 'first_half';
  minGoals: number;
  maxGoals: number;
  span?: number;
  band?: string;
  expectedTotalGoals?: number;
  exactLabel?: string;
  [key: string]: any;
}

export interface GoalRunsMeta {
  kind?: string;
  threshold?: number;
  team?: 'home' | 'away' | 'either';
  calibratedProb?: number;
  homeXg?: number;
  awayXg?: number;
  totalXg?: number;
  streakLength?: number;
  streakProb?: number;
  outcome?: string;
  [key: string]: any;
}

export interface PickEvidence {
  fittedStrengths?: {
    homeAttack?: number;
    homeDefense?: number;
    awayAttack?: number;
    awayDefense?: number;
    homeXg?: number;
    awayXg?: number;
    expectedCornersHome?: number;
    expectedCornersAway?: number;
    expectedCards?: number;
    expectedCardsHome?: number;
    expectedCardsAway?: number;
    expectedShotsHome?: number;
    expectedShotsAway?: number;
    expectedSotHome?: number;
    expectedSotAway?: number;
  };
  expectedValue?: number | null;
  deviggedMarketProb?: number | null;
  sampleSizes?: {
    homeMatches?: number;
    awayMatches?: number;
    leagueMatches?: number;
    walkForwardMatches?: number;
    h2hMeetings?: number;
    cornersMatches?: number;
    cardsMatches?: number;
    refereeMatches?: number;
  };
  referee?: {
    announced?: boolean;
    name?: string;
    shrunkCardsPerMatch?: number;
    rawAvgCardsPerMatch?: number | null;
    leagueBaseline?: number;
    explanation?: string;
  };
  h2h?: {
    meetingsCount?: number;
    shrunkGoalDiff?: number;
    weightApplied?: number;
    summary?: string;
    effectLine?: string;
    weightStrength?: string;
    resultsSummary?: string;
    sameVenueSummary?: string;
    avgTotalGoals?: number | null;
    avgTotalCorners?: number | null;
    avgTotalCards?: number | null;
    bttsRate?: number | null;
    over15Rate?: number | null;
    over25Rate?: number | null;
    over35Rate?: number | null;
    sufficientHistory?: boolean;
    activeMode?: 'baseline' | 'h2h';
  };
  derby?: {
    isDerby?: boolean;
    name?: string;
    source?: string;
    cardsMultiplierApplied?: number;
  };
  whyLineChosen?: string;
  walkForwardValidation?: {
    leagueGroup?: string;
    market?: string;
    bss?: number;
    brierSkill?: number;
    ciLower?: number;
    ciUpper?: number;
    ci95Lower?: number;
    ci95Upper?: number;
    matches?: number;
    isAllowed?: boolean;
    allowed?: boolean;
  };
  [key: string]: any;
}

export interface PredictionExplanation {
  summary: string;
  drivers?: string[];
  cautions?: string[];
  dataPoints?: { metricName: string; value: string | number }[];
  [key: string]: any;
}

export interface MarketPrediction {
  id?: string;
  fixtureId?: string;
  marketCode: string;
  optionType: SupportedOptionType;
  marketCategory: MarketCategory;
  marketFamily?: string;
  marketScope?: string | null;
  marketName: string;
  selection: string;
  side?: 'home' | 'away' | 'match';
  line?: number;
  period: MarketPeriod;
  settlementRule?: string;
  modelProbability: number;
  rawModelProbability?: number;
  calibratedProbability?: number;
  baselineProbability?: number;
  impliedProbability?: number | null;
  marketOdds?: number | null;
  bookmakerName?: string | null;
  oddsRecordedAt?: string | null;
  priceSource?: string | null;
  expectedValue?: number | null;
  edgeOverBaseline?: number;
  edge?: number;
  confidence?: ModelConfidence;
  modelConfidence?: ModelConfidence;
  confidenceTier?: ConfidenceTier;
  confidenceReason?: string;
  confidenceScore?: number;
  riskTier?: RiskTier;
  qualificationStatus: QualificationStatus;
  rankingScore?: number;
  isTopPick?: boolean;
  isSubstitute?: boolean;
  isValidated?: boolean;
  validationStatus?: string;
  isExperimental?: boolean;
  experimentalLabel?: string;
  isSpeculative?: boolean;
  isGenericPick?: boolean;
  evidenceTier?: string;
  dataQualityScore?: number;
  isProbabilityBasedAnalysis?: boolean;
  stateTags?: StateTag[];
  lineupStatus?: string;
  topFactorContributions?: FactorContribution[];
  headlineSelectionReason?: string;
  pushProbability?: number;
  winProb?: number;
  pushProb?: number;
  lossProb?: number;
  handicapType?: 'asian' | 'european';
  handicapLine?: number;
  goalBand?: string;
  multiGoalsMeta?: MultiGoalsMeta;
  goalRunsMeta?: GoalRunsMeta;
  plainEnglishReason?: string;
  explanation?: PredictionExplanation;
  evidence?: PickEvidence;
  settlementStatus?: SettlementStatus;
  actualStatValue?: number | string | null;
  lineComparisonText?: string;
  h2hConflictDetected?: boolean;
  h2hConflictReason?: string;
  h2hEffectLine?: string;
  h2hWeightApplied?: number;
  baselineProbabilityWithoutH2H?: number;
  h2hAdjustedProbability?: number;
  uncertaintyLow?: number;
  uncertaintyHigh?: number;
  uncertaintySpread?: number;
  writtenExplanation?: WrittenMatchExplanation;
  [key: string]: any;
}

export interface ExplanationDriverTile {
  label: string;
  value: string;
  detail?: string;
  tone?: 'positive' | 'neutral' | 'caution';
  factor?: FactorCode;
  [key: string]: any;
}

export type MarketBoardReason =
  | 'recommended'
  | 'top pick'
  | 'below threshold'
  | 'not enough history'
  | 'disabled by policy'
  | 'experimental'
  | string;

export interface MarketBoardEntry {
  marketCode: string;
  marketName: string;
  marketScope?: string | null;
  selection: string;
  marketCategory?: MarketCategory | string;
  optionType?: SupportedOptionType | string;
  line?: number;
  probability?: number;
  calibratedProbability?: number | null;
  confidenceTier?: ConfidenceTier;
  recommended: boolean;
  isTopPick: boolean;
  isValidated?: boolean;
  isExperimental?: boolean;
  experimentalLabel?: string;
  reasonNotRecommended?: MarketBoardReason;
  priceSource?: string | null;
  marketOdds?: number | null;
  [key: string]: any;
}

export interface WrittenMatchAlternate {
  marketCode: string;
  marketName: string;
  marketScope?: string | null;
  selection: string;
  probability: number;
  confidenceTier: ConfidenceTier;
  reason?: string;
  marketOdds?: number | null;
  priceSource?: string | null;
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
  reasoning?: {
    status?: string;
    reason?: string;
    topPick?: Partial<MarketPrediction> | Record<string, any> | null;
    summary?: string;
    [key: string]: any;
  };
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
  h2hShadowSummary?: Record<string, any> | null;
  [key: string]: any;
}

export interface Fixture {
  id: string;
  providerId?: string;
  competitionId?: string;
  sport?: Sport;
  homeTeam: Team;
  awayTeam: Team;
  competition: Competition;
  kickoffTime: string;
  matchday?: number;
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
  homeFouls?: number | null;
  awayFouls?: number | null;
  venue?: string | null;
  referee?: string | null;
  source?: string;
  isDemo?: boolean;
  insufficientData?: boolean;
  hasRealTeamStrength?: boolean;
  serverStats?: FixtureServerStats;
  basketballStats?: any;
  verifiedOdds?: VerifiedMatchOdds;
  writtenExplanation?: WrittenMatchExplanation;
  lastCheckedAt?: string;
  dataFreshness?: string;
  [key: string]: any;
}

export interface FixtureServerStats {
  homeXg: number;
  awayXg: number;
  expectedCornersHome: number;
  expectedCornersAway: number;
  expectedCards: number;
  expectedCardsHome?: number;
  expectedCardsAway?: number;
  expectedShotsHome?: number;
  expectedShotsAway?: number;
  expectedSotHome?: number;
  expectedSotAway?: number;
  shotsEligible?: boolean;
  uncertaintyScore: number | null;
  dataCoverageScore: number | null;
  sampleSizeMatches: number;
  homeSampleMatches?: number;
  awaySampleMatches?: number;
  hasRealTeamStrength?: boolean;
  insufficientData?: boolean;
  stateTags?: StateTag[];
  lineupConfirmed?: boolean;
  verifiedOdds?: VerifiedMatchOdds;
  noRecommendationReason?: string;
  homeScore?: number | null;
  awayScore?: number | null;
  [key: string]: any;
}

export interface FixtureContext {
  fixtureId: string;
  homeTeamName: string;
  awayTeamName: string;
  competitionCode: string;
  competitionName: string;
  kickoffTime: string;
  homeAttackRating: number;
  homeDefenseRating: number;
  awayAttackRating: number;
  awayDefenseRating: number;
  homeXg: number;
  awayXg: number;
  expectedCornersHome: number;
  expectedCornersAway: number;
  expectedCards: number;
  expectedCardsHome?: number;
  expectedCardsAway?: number;
  expectedShotsHome?: number;
  expectedShotsAway?: number;
  expectedSotHome?: number;
  expectedSotAway?: number;
  shotsEligible?: boolean;
  homeShotsForRatio?: number;
  homeShotsAgainstRatio?: number;
  awayShotsForRatio?: number;
  awayShotsAgainstRatio?: number;
  homeSotForRatio?: number;
  homeSotAgainstRatio?: number;
  awaySotForRatio?: number;
  awaySotAgainstRatio?: number;
  homeShotsSampleCount?: number;
  awayShotsSampleCount?: number;
  uncertaintyScore: number;
  dataCoverageScore: number;
  sampleSizeMatches: number;
  homeSampleMatches?: number;
  awaySampleMatches?: number;
  stateTags: StateTag[];
  lineupConfirmed: boolean;
  verifiedOdds?: VerifiedMatchOdds;
  insufficientData: boolean;
  hasRealTeamStrength: boolean;
  noRecommendationReason?: string;
  leagueCapabilities?: LeagueColumnCapabilities;
  referee?: string;
  refereeAnnounced?: boolean;
  refereeMatchCount?: number;
  refereeShrunkRate?: number;
  refereeLeagueBaseline?: number;
  isDerby?: boolean;
  derbyName?: string;
  derbySource?: string;
  h2hModeOverride?: 'baseline' | 'h2h';
  h2hMeetingsCount?: number;
  h2hOver25Rate?: number | null;
  [key: string]: any;
}

export interface FactorContribution {
  factorCode?: FactorCode;
  factorName?: string;
  weight?: number;
  direction: 'positive' | 'negative' | 'neutral';
  impactDescription?: string;
  magnitude?: number;
  code?: FactorCode;
  label?: string;
  impact?: number;
  detail?: string;
  available?: boolean;
}

export interface MissingFactorFlag {
  factorCode?: FactorCode;
  factorName?: string;
  reason: string;
  uncertaintyPenalty?: number;
  code?: FactorCode;
  label?: string;
}

export interface ContextFactorMeasurement {
  factorCode?: FactorCode;
  factorName?: string;
  category?: string;
  homeValue?: string;
  awayValue?: string;
  description?: string;
  marketWeights?: Partial<Record<MarketCategory, number>>;
  isMeasured?: boolean;
  isMissing?: boolean;
  shrinkageApplied?: number;
  factor?: FactorCode;
  label?: string;
  value?: number | string;
  impact?: number;
  status?: 'measured' | 'missing' | 'estimated';
  detail?: string;
}

export interface FixtureStateTagInfo {
  tag: StateTag;
  label: string;
  description: string;
  uncertaintyMultiplier?: number;
  affectedMarkets?: MarketCategory[];
  hypothesis?: string;
  severity?: 'info' | 'warning' | 'caution';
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
  homeAttackVsAwayDefense?: number;
  awayAttackVsHomeDefense?: number;
  summary: string;
  [key: string]: any;
}

export interface SituationalPatternInsight {
  name?: string;
  title?: string;
  category?: string;
  description?: string;
  sampleSize: number;
  observedHitRate?: number;
  rate?: number;
  leagueBaseline: number;
  shrunkHitRate?: number;
  confidenceInterval95?: [number, number];
  isAblationValidated?: boolean;
  ablationGainBrier?: number;
  effectDirection?: string;
  summary?: string;
  [key: string]: any;
}

export interface SimilarFixturesComparison {
  similarMatchesCount?: number;
  similarMatches?: any[];
  marketHitRate?: number;
  marketSampleSize?: number;
  ci95?: [number, number];
  divergenceFromModel?: number;
  divergenceWarning?: boolean;
  sampleSize?: number;
  avgTotalGoals?: number;
  bttsRate?: number;
  over25Rate?: number;
  matches?: any[];
  [key: string]: any;
}

export interface SubstituteOption {
  id?: string;
  originalPredictionId?: string;
  marketCode: string;
  marketName: string;
  selection: string;
  optionType?: string;
  modelProbability?: number;
  probability?: number;
  baselineProbability?: number;
  edgeOverBaseline?: number;
  odds?: number | null;
  impliedProbability?: number | null;
  expectedValue?: number | null;
  varianceReductionPct?: number;
  fragilityScore?: number;
  reasonForSwap?: string;
  reason?: string;
  isValidated?: boolean;
  marginDetails?: GoalMarginDistribution;
  [key: string]: any;
}

export interface H2HPanelData {
  meetingsCount: number;
  minMeetings?: number;
  sufficientHistory?: boolean;
  resultsSummary?: string;
  sameVenueSummary?: string;
  avgTotalGoals?: number | null;
  avgTotalCorners?: number | null;
  avgTotalCards?: number | null;
  bttsRate?: number | null;
  over15Rate?: number | null;
  over25Rate?: number | null;
  over35Rate?: number | null;
  weightStrength?: string;
  effectLine?: string;
  conflictDetected?: boolean;
  conflictRiskLine?: string;
  activeMode?: 'baseline' | 'h2h';
  baselineProbWithoutH2H?: number;
  h2hProbWithH2H?: number;
  homeWins?: number;
  draws?: number;
  awayWins?: number;
  summaryText?: string;
  [key: string]: any;
}

export interface MarketDefinition {
  code: string;
  name: string;
  category: MarketCategory;
  optionType: SupportedOptionType;
  period: MarketPeriod;
  line?: number;
}

export interface LineupPlayer {
  playerId: string;
  playerName: string;
  position: string;
  jerseyNumber?: number;
  isStarter?: boolean;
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
  formation: string;
  status: 'expected' | 'confirmed' | 'unreleased' | string;
  starters: LineupPlayer[];
  bench: LineupPlayer[];
  fetchedAt?: string;
}

export interface LineupComparison {
  teamId?: string;
  teamName?: string;
  expectedFormation?: string;
  confirmedFormation?: string;
  formationChanged: boolean;
  rotationCount?: number;
  rotationsCount?: number;
  missingKeyPlayers: (LineupPlayer | string)[];
  surpriseStarters?: LineupPlayer[];
  addedPlayers?: LineupPlayer[];
  missingPlayers?: LineupPlayer[];
  impactSummary?: string[];
  hasKeyPlayerOut?: boolean;
  keyPlayerOutNames?: string[];
  pickImpactFlagged?: boolean;
  summary?: string;
  [key: string]: any;
}

export interface FixtureLineupState {
  fixtureId: string;
  status: 'CONFIRMED' | 'EXPECTED_ONLY' | 'UNRELEASED' | 'confirmed' | 'unreleased_late' | 'pending' | string;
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
  comparison?: LineupComparison;
  [key: string]: any;
}

export interface PickRevisionRecord {
  id: string;
  fixtureId: string;
  marketCode: string;
  selection: string;
  probability: number;
  recordedAt: string;
  reason?: string;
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
  isPenaltyTaker: boolean;
  isCornerTaker: boolean;
  status: 'confirmed_starter' | 'expected_starter' | 'doubtful' | 'absent';
}

export interface CalibrationBucket {
  binRange: string;
  binCenter?: number;
  predictedProbMean: number;
  observedFrequency: number;
  sampleCount: number;
  predictedMean?: number;
  actualRate?: number;
  count?: number;
}

export interface NBATeamStats {
  teamId: string;
  name?: string;
  teamName?: string;
  abbreviation?: string;
  conference?: string;
  division?: string;
  offensiveEfficiency: number;
  defensiveEfficiency: number;
  possessions: number;
  gamesPlayed?: number;
  season?: string;
  lastUpdated?: string;
  source?: string;
  [key: string]: any;
}

export interface UserPreferences {
  monochromeMode?: boolean;
  defaultSport?: SportFilter;
  [key: string]: any;
}
