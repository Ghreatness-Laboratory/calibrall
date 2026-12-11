// CALIBRALL: Central Domain & Prediction Type Definitions
import type { FixtureStatisticalContext } from './lib/data/fixtureStatistics';
export * from './lib/slips/types';

export type Sport = 'football' | 'basketball';
export type SportFilter = 'all' | 'football' | 'basketball';

export type MatchStatus =
  | 'SCHEDULED'
  | 'TIMED'
  | 'IN_PLAY'
  | 'PAUSED'
  | 'FINISHED'
  | 'POSTPONED'
  | 'CANCELED'
  | 'CANCELLED'
  | 'SUSPENDED'
  | 'ABANDONED'
  | 'AWARDED';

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
export type RiskTier = 'HIGH' | 'MEDIUM' | 'LOW' | 'SAFE' | 'MODERATE' | 'RISKY' | 'LONGSHOT';
export type ModelConfidence = 'VERY_HIGH' | 'HIGH' | 'MODERATE' | 'LOW';

export type QualificationStatus =
  | 'QUALIFIED_VALUE'
  | 'QUALIFIED_PROBABILITY'
  | 'PROBABILITY_ANALYSIS_ONLY'
  | 'UNQUALIFIED_MARGINAL'
  | 'UNQUALIFIED_HIGH_UNCERTAINTY'
  | 'NO_RECOMMENDATION';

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
  | 'double_chance'
  | 'draw_no_bet'
  | 'handicap'
  | 'total_goals'
  | 'team_goals'
  | 'btts'
  | 'total_corners'
  | 'team_corners'
  | 'bookings'
  | 'half_time'
  | 'goal_bounds'
  | 'combos'
  | 'multi_goals'
  | 'goal_runs'
  | 'moneyline'
  | 'spread'
  | 'total_points'
  | 'team_totals';

export type MarketPeriod = 'REGULAR_TIME' | 'FIRST_HALF' | 'SECOND_HALF' | 'FULL_TIME';

export interface MarketDefinition {
  code: string;
  optionType: SupportedOptionType;
  category: MarketCategory;
  name: string;
  period: MarketPeriod;
  description?: string;
  settlementRule?: string;
  isEnabled?: boolean;
  [key: string]: any;
}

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
  name: string;
  code: string;
  country: string;
  sport?: Sport;
  emblemUrl?: string;
  tier?: number;
  avgGoalsPerGame?: number;
  avgCornersPerGame?: number;
  avgCardsPerGame?: number;
  aliases?: string[];
  sortOrder?: number;
  isActive?: boolean;
  freeFixturesProvider?: string;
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
  crestUrl?: string;
  fallbackCrestUrl?: string;
  logoUrl?: string;
  logoSource?: string;
  competitionCode?: string;
  competitionId?: string;
  providerTeamId?: string;
  attackRating?: number;
  defenseRating?: number;
  cornerAttackRating?: number;
  disciplineRating?: number;
  sampleMatches?: number;
  isPromoted?: boolean;
  hasRealTeamStrength?: boolean;
  storedMatchCount?: number;
  recentForm?: ('W' | 'D' | 'L')[] | string;
  daysSinceLastMatch?: number;
  lastMatchDate?: string;
  matchesInLast120Days?: number;
  [key: string]: any;
}

export interface VerifiedMatchOdds {
  homeWin?: number;
  draw?: number;
  awayWin?: number;
  over15Goals?: number;
  under15Goals?: number;
  over25Goals?: number;
  under25Goals?: number;
  over35Goals?: number;
  under35Goals?: number;
  bttsYes?: number;
  bttsNo?: number;
  over95Corners?: number;
  under95Corners?: number;
  over45Cards?: number;
  under45Cards?: number;
  asianHandicapHome?: Record<string, number>;
  asianHandicapAway?: Record<string, number>;
  bookmakerName?: string;
  observedAt?: string;
  source?: string;
  [key: string]: any;
}

export interface GoalEvent {
  minute: number;
  team: 'home' | 'away';
  scorer?: string;
  isOwnGoal?: boolean;
  isPenalty?: boolean;
}

export interface MultiGoalsMeta {
  scope: 'full_match' | 'home' | 'away' | 'first_half';
  minGoals: number;
  maxGoals: number;
  span: number;
  band: string;
  expectedTotalGoals: number;
  last10Hits?: number;
  last10Total?: number;
}

export interface GoalRunsMeta {
  streakLength: 2 | 3;
  outcome: 'YES' | 'NO';
  homeXg: number;
  awayXg: number;
  totalXg: number;
  pHomeGoal: number;
  streakProb: number;
  calibratedProb: number;
  assumptionNote: string;
}

export interface FixtureStateTagInfo {
  tag: StateTag;
  label: string;
  description: string;
  uncertaintyMultiplier: number;
  affectedMarkets: MarketCategory[];
  hypothesis: string;
}

export interface ContextFactorMeasurement {
  factorCode: FactorCode;
  factorName: string;
  category: string;
  homeValue: string;
  awayValue: string;
  description: string;
  marketWeights: Partial<Record<MarketCategory, number>>;
  isMeasured: boolean;
  isMissing: boolean;
  shrinkageApplied: number;
  [key: string]: any;
}

export interface FactorContribution {
  factorCode: FactorCode;
  factorName: string;
  weight: number;
  impact?: number;
  direction?: 'positive' | 'negative' | 'neutral' | string;
  description?: string;
  effectSummary?: string;
  isMissingPenalty?: boolean;
  [key: string]: any;
}

export interface MissingFactorFlag {
  factorCode?: FactorCode;
  factorName: string;
  reason: string;
  uncertaintyPenalty: number;
}

export interface LeagueColumnCapabilities {
  hasHalfTimeGoals?: boolean;
  hasCorners?: boolean;
  hasCards?: boolean;
  hasReferee?: boolean;
  hasShots?: boolean;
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
  homeScoringReliability: number;
  awayScoringReliability: number;
  homeXgOverperformanceShrunk: number;
  awayXgOverperformanceShrunk: number;
  homeScorerDependence: number;
  awayScorerDependence: number;
  homeKeyAttackerStatus: 'available' | 'absent' | 'unconfirmed';
  awayKeyAttackerStatus: 'available' | 'absent' | 'unconfirmed';
  homeDefensiveAbsences: boolean;
  awayDefensiveAbsences: boolean;
  matchupAdvantageScore: number;
  summary: string;
}

export interface SituationalPatternInsight {
  name: string;
  category: string;
  description: string;
  sampleSize: number;
  observedHitRate: number;
  leagueBaseline: number;
  shrunkHitRate: number;
  confidenceInterval95: [number, number];
  isAblationValidated: boolean;
  ablationGainBrier: number;
  effectDirection: 'positive' | 'negative' | 'neutral';
}

export interface SimilarFixturesComparison {
  similarMatchesCount: number;
  similarMatches: Array<{
    fixtureName: string;
    date: string;
    score: string;
    similarityScore: number;
  }>;
  marketHitRate: number;
  marketSampleSize: number;
  ci95: [number, number];
  divergenceFromModel: number;
  divergenceWarning: boolean;
}

export interface SubstituteOption {
  id: string;
  originalPredictionId: string;
  marketCode: string;
  marketName: string;
  selection: string;
  optionType: SupportedOptionType;
  modelProbability: number;
  baselineProbability: number;
  edgeOverBaseline?: number;
  odds?: number;
  impliedProbability?: number;
  expectedValue?: number | null;
  varianceReductionPct: number;
  fragilityScore: number;
  reasonForSwap: string;
  isValidated: boolean;
  marginDetails?: GoalMarginDistribution;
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
  rating?: number;
  status?: string;
}

export interface TeamLineup {
  teamId?: string;
  teamName?: string;
  formation: string;
  captain?: string;
  goalkeeper?: string;
  centreBacks?: string[];
  topScorer?: string;
  topAssister?: string;
  starters: LineupPlayer[];
  bench: LineupPlayer[];
  source?: string;
  isConfirmed?: boolean;
  fetchedAt?: string;
  status?: string;
  [key: string]: any;
}

export interface LineupComparison {
  teamId?: string;
  teamName?: string;
  isConfirmed?: boolean;
  formationMatch?: boolean;
  confirmedFormation?: string;
  expectedFormation?: string;
  formationChanged?: boolean;
  rotationCount?: number;
  missingKeyPlayers?: LineupPlayer[];
  surpriseStarters?: LineupPlayer[];
  addedPlayers?: LineupPlayer[];
  missingPlayers?: LineupPlayer[];
  starterChangesCount?: number;
  addedStarters?: string[];
  droppedStarters?: string[];
  hasKeyPlayerOut: boolean;
  keyPlayerOutNames: string[];
  hasGoalkeeperChange?: boolean;
  hasCaptainOut?: boolean;
  impactSummary: string[];
  xgAdjustmentFactor?: number;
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

export interface CalibrationBucket {
  binRange: string;
  binCenter: number;
  predictedProbMean: number;
  observedFrequency: number;
  sampleCount: number;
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

export interface NBATeamStats {
  teamId: string;
  teamName: string;
  abbreviation: string;
  conference: string;
  division: string;
  offensiveEfficiency: number;
  defensiveEfficiency: number;
  possessions: number;
  season: string;
  lastUpdated: string;
  source: string;
}

export interface PickEvidence {
  fittedStrengths: {
    homeAttack: number;
    homeDefense: number;
    awayAttack: number;
    awayDefense: number;
    homeXg: number;
    awayXg: number;
    expectedCornersHome?: number;
    expectedCornersAway?: number;
    expectedCards?: number;
    expectedCardsHome?: number;
    expectedCardsAway?: number;
  };
  expectedValue: number | null;
  deviggedMarketProb: number | null;
  sampleSizes: {
    homeMatches: number;
    awayMatches: number;
    leagueMatches: number;
    walkForwardMatches: number;
    h2hMeetings: number;
    cornersMatches?: number;
    cardsMatches?: number;
    refereeMatches?: number;
  };
  referee: {
    announced: boolean;
    name?: string;
    shrunkCardsPerMatch?: number;
    leagueBaseline?: number;
    explanation: string;
  };
  h2h: {
    meetingsCount: number;
    shrunkGoalDiff: number;
    weightApplied: number;
    summary: string;
    effectLine?: string;
    weightStrength: string;
    resultsSummary?: string;
    sameVenueSummary?: string;
    avgTotalGoals: number | null;
    avgTotalCorners: number | null;
    avgTotalCards: number | null;
    bttsRate: number | null;
    over15Rate: number | null;
    over25Rate: number | null;
    over35Rate: number | null;
    sufficientHistory: boolean;
    activeMode: 'baseline' | 'h2h';
  };
  derby: {
    isDerby: boolean;
    name?: string;
    source?: string;
    cardsMultiplierApplied: number;
  };
  whyLineChosen: string;
  walkForwardValidation: {
    leagueGroup: string;
    market: string;
    brierSkill: number;
    ci95Lower: number;
    ci95Upper: number;
    matches: number;
    allowed: boolean;
  };
}

export interface PredictionExplanation {
  headline?: string;
  summary: string;
  keySupportingFactors: string[];
  counterarguments: string[];
  alternativeComparisons: Array<{
    alternative: string;
    modelProbability: number;
    reasonRejected: string;
  }>;
  dataLimitations?: string[];
  sampleSize?: number;
  generatedAt?: string;
  [key: string]: any;
}

export interface WrittenMatchAlternate {
  marketCode?: string;
  marketName?: string;
  marketScope?: string;
  selection?: string;
  probability?: number;
  confidenceTier?: ConfidenceTier;
  odds?: number;
  expectedValue?: number | null;
  alternateReason?: string;
  label?: string;
  note?: string;
  [key: string]: any;
}

export type MarketBoardReason =
  | 'disabled by policy'
  | 'not enough history'
  | 'below the confidence threshold'
  | 'no data for this market';

export interface MarketBoardEntry {
  marketCode: string;
  marketName: string;
  marketScope?: string;
  optionType: string;
  marketCategory: string;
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

export interface H2HPanelData {
  meetingsCount: number;
  minMeetings: number;
  sufficientHistory: boolean;
  resultsSummary: string;
  sameVenueSummary?: string;
  avgTotalGoals: number | null;
  avgTotalCorners: number | null;
  avgTotalCards: number | null;
  bttsRate: number | null;
  over15Rate: number | null;
  over25Rate: number | null;
  over35Rate: number | null;
  weightStrength: 'none' | 'light' | 'moderate' | 'strong' | string;
  effectLine: string;
  conflictDetected: boolean;
  conflictRiskLine?: string;
  activeMode: 'baseline' | 'h2h';
  baselineProbWithoutH2H?: number;
  h2hProbWithH2H?: number;
  [key: string]: any;
}

export interface ExplanationDriverTile {
  label: string;
  value: string;
  [key: string]: any;
}

export interface WrittenMatchExplanation {
  fixtureId?: string;
  topHeadline?: string;
  matchupSummary?: string;
  topReasons?: string[];
  drivers?: any[];
  oneLineSummary?: string;
  fullSummary?: string;
  driverTiles?: ExplanationDriverTile[];
  marketBoard?: MarketBoardEntry[];
  h2hPanel?: H2HPanelData;
  h2hShadowSummary?: {
    baselinePickCode?: string;
    h2hPickCode?: string;
    changed?: boolean;
    [key: string]: any;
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
  lineupStatus: 'pre-lineup' | 'confirmed';
  changeSummary: string;
  keyPlayerOutFlag: boolean;
  keyPlayerOutName?: string;
  recordHash: string;
  gradingStatus: 'PENDING' | 'GRADED';
  settlementStatus?: SettlementStatus;
  actualScore?: string;
  brierError?: number;
  logLoss?: number;
}

export interface MarketPrediction {
  id?: string;
  fixtureId?: string;
  marketCode: string;
  marketName: string;
  marketScope?: string;
  marketFamily?: string;
  optionType: SupportedOptionType;
  marketCategory: MarketCategory;
  period: MarketPeriod;
  selection: string;
  line?: number;
  handicapLine?: number;
  side?: 'home' | 'away' | 'game' | 'match';
  rawProbability?: number;
  rawModelProbability?: number;
  modelProbability: number;
  calibratedProbability?: number;
  baselineProbability?: number;
  edgeOverBaseline?: number;
  impliedProbability?: number;
  marketOdds?: number;
  expectedValue?: number | null;
  confidenceScore?: number;
  confidenceTier?: ConfidenceTier;
  riskTier?: RiskTier;
  modelConfidence?: ModelConfidence;
  qualificationStatus?: QualificationStatus;
  isTopPick?: boolean;
  isRecommended?: boolean;
  isValidated?: boolean;
  isExperimental?: boolean;
  experimentalLabel?: string;
  isSpeculative?: boolean;
  settlementStatus?: SettlementStatus;
  settlementRule?: string;
  headlineSelectionReason?: string;
  plainEnglishReason?: string;
  uncertaintySpread?: number;
  explanation?: PredictionExplanation;
  evidence?: PickEvidence;
  multiGoalsMeta?: MultiGoalsMeta;
  goalRunsMeta?: GoalRunsMeta;
  fragilityScore?: number;
  fragilityFlags?: string[];
  substituteOption?: SubstituteOption | null;
  similarFixtures?: SimilarFixturesComparison;
  topFactors?: FactorContribution[];
  topFactorContributions?: FactorContribution[];
  h2hWeightApplied?: number;
  h2hDelta?: number;
  h2hEffectLine?: string;
  h2hConflictDetected?: boolean;
  h2hConflictReason?: string;
  h2hPromotedForMarket?: boolean;
  baselineProbabilityWithoutH2H?: number;
  h2hAdjustedProbability?: number;
  reasonNotRecommended?: string;
  priceSource?: string;
  bookmakerName?: string;
  oddsRecordedAt?: string;
  [key: string]: any;
}

export interface FixtureContext {
  fixtureId: string;
  competitionCode: string;
  competitionName?: string;
  homeTeamId?: string;
  awayTeamId?: string;
  homeTeamName: string;
  awayTeamName: string;
  kickoffTime?: string;
  homeAttackRating: number;
  homeDefenseRating: number;
  awayAttackRating: number;
  awayDefenseRating: number;
  homeXg: number;
  awayXg: number;
  expectedCornersHome?: number;
  expectedCornersAway?: number;
  expectedCards?: number;
  sampleSizeMatches: number;
  homeSampleMatches?: number;
  awaySampleMatches?: number;
  homeCornerSampleCount?: number;
  awayCornerSampleCount?: number;
  dataCoverageScore?: number | null;
  uncertaintyScore?: number;
  stateTags?: StateTag[];
  lineupConfirmed?: boolean;
  referee?: string;
  refereeAnnounced?: boolean;
  refereeLeagueBaseline?: number;
  leagueCapabilities?: LeagueColumnCapabilities;
  verifiedOdds?: VerifiedMatchOdds;
  insufficientData?: boolean;
  hasRealTeamStrength?: boolean;
  noRecommendationReason?: string;
  h2hModeOverride?: 'baseline' | 'h2h';
  homeRestDays?: number;
  awayRestDays?: number;
  homeMatchHistory?: any[];
  awayMatchHistory?: any[];
  h2hMatches?: any[];
  [key: string]: any;
}

export interface Fixture {
  id: string;
  sport?: Sport;
  providerId?: string;
  externalId?: string;
  providerName?: string;
  fetchTime?: string;
  source?: string;
  competitionId?: string;
  competition: Competition;
  seasonYear?: string;
  homeTeam: Team;
  awayTeam: Team;
  kickoffTime: string;
  matchday?: number;
  status: MatchStatus;
  minute?: number;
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
  goalEvents?: GoalEvent[];
  venue?: string;
  referee?: string;
  dataFreshness?: string;
  verifiedOdds?: VerifiedMatchOdds;
  writtenExplanation?: WrittenMatchExplanation;
  topPick?: MarketPrediction | null;
  predictions?: MarketPrediction[];
  context?: FixtureContext;
  serverStats?: FixtureStatisticalContext;
  noRecommendationReason?: string;
  basketballStats?: any;
  basketballData?: {
    league?: string;
    season?: string;
    homeAvgScored?: number;
    awayAvgScored?: number;
    homeAvgAllowed?: number;
    awayAvgAllowed?: number;
    pace?: number;
    projectedTotal?: number;
    projectedHome?: number;
    projectedAway?: number;
    [key: string]: any;
  };
  [key: string]: any;
}
