// CALIBRALL: Core Domain & Analytics Type Definitions
import type { FixtureStatisticalContext } from '@/lib/data/fixtureStatistics';
import type { RollingLeagueCardsBaseline } from '@/lib/data/matchesStore';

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
  | 'SUSPENDED';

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
export type RiskTier =
  | 'SAFE'
  | 'MODERATE'
  | 'RISKY'
  | 'LONGSHOT'
  | 'HIGH'
  | 'MEDIUM'
  | 'LOW'
  | 'SPECULATIVE';
export type ModelConfidence = 'VERY_HIGH' | 'HIGH' | 'MODERATE' | 'LOW';

export type QualificationStatus =
  | 'QUALIFIED_VALUE'
  | 'QUALIFIED_PROBABILITY'
  | 'UNQUALIFIED_MARGINAL'
  | 'UNQUALIFIED_HIGH_UNCERTAINTY'
  | 'NO_RECOMMENDATION'
  | 'PROBABILITY_ANALYSIS_ONLY';

export type MarketPeriod =
  | 'REGULAR_TIME'
  | 'FULL_TIME'
  | 'FIRST_HALF'
  | 'SECOND_HALF';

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

export type FixtureProfile =
  | 'tight_low_scoring'
  | 'open_high_scoring'
  | 'strong_favourite'
  | 'discipline_heavy'
  | 'wing_set_piece'
  | 'one_man_dependent'
  | 'congested_rotation'
  | 'balanced_competitive';

export type MarketBoardReason =
  | 'disabled by policy'
  | 'not enough history'
  | 'no data for this market'
  | 'below the confidence threshold'
  | string;

export interface Competition {
  id: string;
  code: string;
  name: string;
  country: string;
  sport?: Sport;
  emblemUrl?: string;
  tier?: number;
  avgGoalsPerGame?: number;
  avgCornersPerGame?: number;
  avgCardsPerGame?: number;
  isActive?: boolean;
  hasFreeFixturesSource?: boolean;
  freeFixturesProvider?: string;
  aliases?: string[];
  sortOrder?: number;
  [key: string]: any;
}

export interface Team {
  id: string;
  providerTeamId?: string;
  name: string;
  shortName?: string;
  tla?: string;
  crestUrl: string;
  fallbackCrestUrl?: string;
  attackRating?: number;
  defenseRating?: number;
  cornerAttackRating?: number;
  disciplineRating?: number;
  recentForm?: string[];
  hasRealTeamStrength?: boolean;
  storedMatchCount?: number;
  isPromoted?: boolean;
  [key: string]: any;
}

export interface VerifiedMatchOdds {
  bookmakerName?: string;
  observedAt?: string;
  source?: string;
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
  dc1X?: number;
  dcX2?: number;
  dc12?: number;
  over85Corners?: number;
  under85Corners?: number;
  over95Corners?: number;
  under95Corners?: number;
  over105Corners?: number;
  under105Corners?: number;
  over35Cards?: number;
  under35Cards?: number;
  over45Cards?: number;
  under45Cards?: number;
  asianHandicapHome?: Record<string, number>;
  asianHandicapAway?: Record<string, number>;
  [key: string]: any;
}

export interface LeagueColumnCapabilities {
  leagueGroup?: 'UK_WITH_REF' | 'EURO_NO_REF' | 'EXTRA_GOALS_ONLY';
  hasGoals?: boolean;
  hasHalfTime?: boolean;
  hasHalfTimeGoals?: boolean;
  hasCorners: boolean;
  hasCards: boolean;
  hasReferee: boolean;
  hasShots?: boolean;
  hasAsianHandicapOdds?: boolean;
  [key: string]: any;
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
  streakLength: number;
  outcome: 'YES' | 'NO';
  homeXg: number;
  awayXg: number;
  totalXg: number;
  pHomeGoal: number;
  streakProb: number;
  calibratedProb: number;
  assumptionNote: string;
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
  weightStrength: 'none' | 'light' | 'moderate' | 'strong';
  effectLine: string;
  conflictDetected?: boolean;
  conflictRiskLine?: string;
  activeMode: 'baseline' | 'h2h';
  baselineProbWithoutH2H?: number;
  h2hProbWithH2H?: number;
  [key: string]: any;
}

export interface ExplanationDriverTile {
  label: string;
  value: string;
}

export interface WrittenMatchAlternate {
  marketCode?: string;
  marketName?: string;
  marketScope?: string;
  selection?: string;
  probability?: number;
  confidenceTier?: ConfidenceTier;
  reason?: string;
  whyBelowTop?: string;
  label?: string;
  note?: string;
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
  confidenceTier?: ConfidenceTier;
  line?: number;
  isValidated?: boolean;
  [key: string]: any;
}

export interface WrittenMatchExplanation {
  oneLineSummary: string;
  fullSummary: string;
  driverTiles?: ExplanationDriverTile[];
  marketBoard?: MarketBoardEntry[];
  h2hPanel?: H2HPanelData;
  h2hShadowSummary?: {
    activeMode: 'baseline' | 'h2h';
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
  alternates: WrittenMatchAlternate[];
  generatedAt: string;
  validationPassed?: boolean;
  validationIssues?: string[];
  fallbackApplied?: boolean;
  modelVersion?: string;
  tierLocked?: boolean;
  [key: string]: any;
}

export interface Fixture {
  id: string;
  providerId?: string;
  providerName?: string;
  fetchTime?: string;
  source?: string;
  competitionId?: string;
  competition: Competition;
  seasonYear?: string;
  sport?: Sport;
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
  venue?: string;
  referee?: string;
  dataFreshness?: string;
  lastCheckedAt?: string;
  verifiedOdds?: VerifiedMatchOdds;
  goalEvents?: Array<Record<string, any>>;
  insufficientData?: boolean;
  noRecommendationReason?: string;
  writtenExplanation?: WrittenMatchExplanation;
  serverStats?: FixtureStatisticalContext;
  basketballStats?: Record<string, any>;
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
  homeCornerAttackRating?: number;
  awayCornerAttackRating?: number;
  homeDisciplineRating?: number;
  awayDisciplineRating?: number;
  homeCardForRating?: number;
  homeCardAgainstRating?: number;
  awayCardForRating?: number;
  awayCardAgainstRating?: number;
  homeCardSampleCount?: number;
  awayCardSampleCount?: number;
  homeCornerSampleCount?: number;
  awayCornerSampleCount?: number;
  homeXg: number;
  awayXg: number;
  expectedCornersHome: number;
  expectedCornersAway: number;
  expectedCards: number;
  expectedCardsHome?: number;
  expectedCardsAway?: number;
  pairCardsMultiplier?: number;
  h2hCardsAdjustedAvg?: number | null;
  h2hCardsSameVenueCount?: number;
  h2hCardsSameVenueAvg?: number | null;
  standingsPosGapCardsMultiplier?: number;
  standingsPosGap?: number | null;
  standingsContext?: {
    motivationHomeShift?: number;
    asymmetricMotivation?: 'home' | 'away' | 'balanced' | null;
    [key: string]: any;
  } | null;
  rollingCardsBaseline?: RollingLeagueCardsBaseline;
  shadowRefereeMultiplier?: number;
  shadowDataDerivedRivalry?: {
    active: boolean;
    promoted: boolean;
    flagged: boolean;
    excessCards: number | null;
    meetingsCount: number;
    [key: string]: any;
  };
  referee?: string;
  refereeAnnounced?: boolean;
  refereeMatchCount?: number;
  refereeShrunkRate?: number;
  refereeLeagueBaseline?: number;
  isDerby?: boolean;
  derbyName?: string;
  derbySource?: string;
  leagueCapabilities?: LeagueColumnCapabilities;
  uncertaintyScore: number;
  dataCoverageScore: number;
  sampleSizeMatches: number;
  homeSampleMatches?: number;
  awaySampleMatches?: number;
  stateTags?: StateTag[];
  lineupConfirmed?: boolean;
  verifiedOdds?: VerifiedMatchOdds;
  insufficientData?: boolean;
  hasRealTeamStrength?: boolean;
  noRecommendationReason?: string;
  homeAvgScored?: number;
  homeAvgConceded?: number;
  awayAvgScored?: number;
  awayAvgConceded?: number;
  homeRecentTotals?: number[];
  awayRecentTotals?: number[];
  homeRecentGoals?: number[];
  awayRecentGoals?: number[];
  h2hMeetingsCount?: number;
  h2hAvgTotalGoals?: number | null;
  h2hCardsMeetingsCount?: number;
  h2hAvgTotalCards?: number | null;
  h2hCornersMeetingsCount?: number;
  h2hAvgTotalCorners?: number | null;
  homeAvgYellowCards?: number;
  homeAvgRedCards?: number;
  homeAvgCardsFor?: number;
  homeAvgCardsAgainst?: number;
  homeCardsWindow?: number;
  awayAvgYellowCards?: number;
  awayAvgRedCards?: number;
  awayAvgCardsFor?: number;
  awayAvgCardsAgainst?: number;
  awayCardsWindow?: number;
  homeAvgCornersFor?: number;
  homeAvgCornersAgainst?: number;
  homeCornersWindow?: number;
  awayAvgCornersFor?: number;
  awayAvgCornersAgainst?: number;
  awayCornersWindow?: number;
  homeAvgFoulsCommitted?: number;
  homeAvgFoulsDrawn?: number;
  awayAvgFoulsCommitted?: number;
  awayAvgFoulsDrawn?: number;
  foulsSampleCount?: number;
  halfTimeSampleCount?: number;
  leagueAvgHomeGoals?: number;
  leagueAvgAwayGoals?: number;
  leagueAvgHomeCorners?: number;
  leagueAvgAwayCorners?: number;
  homeAdvantageGoalsDelta?: number;
  homeAdvantageCornersDelta?: number;
  shadowVenueRatings?: {
    active: boolean;
    promoted: boolean;
    shrinkageK: number;
    homeVenueMatches: number;
    awayVenueMatches: number;
    homeVenueAttackRating: number;
    homeVenueDefenseRating: number;
    awayVenueAttackRating: number;
    awayVenueDefenseRating: number;
    homeVenueCornersForRating?: number;
    homeVenueCornersAgainstRating?: number;
    awayVenueCornersForRating?: number;
    awayVenueCornersAgainstRating?: number;
    homeVenueCardsForRating?: number;
    homeVenueCardsAgainstRating?: number;
    awayVenueCardsForRating?: number;
    awayVenueCardsAgainstRating?: number;
    shadowHomeXg: number;
    shadowAwayXg: number;
    venueGoalsDiffVsAverage: number;
    [key: string]: any;
  };
  factors?: Partial<Record<FactorCode, ContextFactorMeasurement>>;
  [key: string]: any;
}

export interface ContextFactorMeasurement {
  factorCode?: FactorCode;
  factorName?: string;
  category?: string;
  homeValue?: string;
  awayValue?: string;
  description: string;
  marketWeights?: Partial<Record<MarketCategory, number>>;
  isMeasured: boolean;
  isMissing?: boolean;
  shrinkageApplied?: number;
  [key: string]: any;
}

export interface FactorContribution {
  factorCode: FactorCode;
  factorName: string;
  weight: number;
  impactDescription: string;
  direction?: 'positive' | 'negative' | 'neutral';
  [key: string]: any;
}

export interface MissingFactorFlag {
  factorCode: FactorCode;
  factorName: string;
  reason: string;
  uncertaintyPenalty?: number;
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
  position: string;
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
  summary: string;
  homeAttackVsAwayDefense?: number;
  awayAttackVsHomeDefense?: number;
  [key: string]: any;
}

export interface SituationalPatternInsight {
  name: string;
  description: string;
  sampleSize: number;
  shrunkHitRate: number;
  leagueBaseline: number;
  confidenceInterval95: [number, number];
  [key: string]: any;
}

export interface SimilarFixturesComparison {
  sampleSize?: number;
  summary?: string;
  [key: string]: any;
}

export interface SubstituteOption {
  marketCode: string;
  selection: string;
  modelProbability: number;
  reason?: string;
  reasonForSwap?: string;
  [key: string]: any;
}

export interface PickEvidence {
  fittedStrengths: Record<string, number>;
  expectedValue?: number | null;
  deviggedMarketProb?: number | null;
  sampleSizes: Record<string, number | undefined>;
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
  walkForwardValidation?: {
    leagueGroup: string;
    market: string;
    brierSkill: number;
    ci95Lower: number;
    ci95Upper: number;
    matches: number;
    allowed: boolean;
  };
  [key: string]: any;
}

export interface PredictionExplanation {
  summary?: string;
  keySupportingFactors: string[];
  counterarguments: string[];
  dataLimitations: string[];
  [key: string]: any;
}

export interface MarketDefinition {
  code: string;
  name: string;
  category: MarketCategory;
  optionType: SupportedOptionType;
  period: MarketPeriod;
  settlementRule: string;
  [key: string]: any;
}

export interface MarketPrediction {
  id: string;
  fixtureId: string;
  marketCode: string;
  optionType: SupportedOptionType;
  marketCategory: MarketCategory;
  marketFamily?: string;
  side?: 'home' | 'away' | 'match';
  marketScope?: string;
  marketName: string;
  selection: string;
  line?: number;
  period: MarketPeriod;
  settlementRule: string;
  modelProbability: number;
  calibratedProbability?: number;
  rawModelProbability?: number;
  baselineProbability?: number;
  competitionBaseRate?: number;
  edgeOverBaseline?: number;
  isValidated?: boolean;
  isSpeculative?: boolean;
  experimentalLabel?: string;
  validationStatus?: string;
  brierSkillScore?: number;
  marketOdds?: number;
  impliedProbability?: number;
  expectedValue?: number | null;
  edge?: number;
  confidenceTier?: ConfidenceTier;
  confidenceReason?: string;
  riskTier?: RiskTier;
  confidenceScore?: number;
  modelConfidence?: ModelConfidence;
  qualificationStatus: QualificationStatus;
  rankingScore: number;
  isTopPick: boolean;
  isFamilyWinner?: boolean;
  settlementStatus: SettlementStatus;
  actualStatValue?: number | string | null;
  lineComparisonText?: string;
  evidenceTier: string;
  dataQualityScore: number;
  dataCompletenessScore?: number;
  isProbabilityBasedAnalysis: boolean;
  pushProbability?: number;
  winProb?: number;
  pushProb?: number;
  lossProb?: number;
  plainEnglishReason?: string;
  handicapType?: 'asian' | 'european';
  handicapLine?: number;
  goalBand?: string;
  stateTags: StateTag[];
  lineupStatus: 'confirmed' | 'pre-lineup';
  topFactorContributions: FactorContribution[];
  correlationWarnings?: string[];
  alternativesRejected?: Array<{
    alternative: string;
    modelProbability: number;
    reasonRejected: string;
  }>;
  explanation?: PredictionExplanation;
  uncertaintySpread?: number;
  ci90?: [number, number];
  riskFlags?: string[];
  whyPanel?: {
    factorsFor: string[];
    factorsAgainst: string[];
    riskFlags: string[];
    dataCompletenessPct?: number;
    uncertaintySummary?: string;
    [key: string]: any;
  };
  headlineSelectionReason?: string;
  engineVersion?: string;
  abstainReason?: string;
  isGenericPick?: boolean;
  isSubstituteOnly?: boolean;
  sanityTripwire?: boolean;
  tripwireReason?: string;
  fragilityScore?: number;
  fragilityFlags?: string[];
  similarFixturesComparison?: SimilarFixturesComparison;
  attackingDefendingMatchup?: AttackingDefendingMatchup;
  fixtureProfile?: FixtureProfile;
  skillVsDeviggedMarket?: number;
  deviggedMarketProb?: number;
  equivalentCanonicalKey?: string;
  evidence?: PickEvidence;
  multiGoalsMeta?: MultiGoalsMeta;
  goalRunsMeta?: GoalRunsMeta;
  bookmakerName?: string;
  oddsTimestamp?: string;
  priceSource?: string;
  homeAdvantageDelta?: number;
  homeAdvantageUnit?: string;
  baselineProbabilityWithoutH2H?: number;
  h2hAdjustedProbability?: number;
  h2hDelta?: number;
  h2hWeightApplied?: number;
  h2hSupportScore?: number;
  h2hConflictDetected?: boolean;
  h2hConflictReason?: string;
  h2hEffectLine?: string;
  h2hPromotedForMarket?: boolean;
  marketChoiceScore?: number;
  [key: string]: any;
}

export interface LineupPlayer {
  playerId?: string;
  playerName?: string;
  position?: string;
  jerseyNumber?: number;
  isStarter: boolean;
  isKeyPlayer?: boolean;
  isCaptain?: boolean;
  minutesPlayed?: number;
  goals?: number;
  assists?: number;
  [key: string]: any;
}

export interface TeamLineup {
  teamId: string;
  teamName: string;
  formation: string;
  starters: LineupPlayer[];
  bench?: LineupPlayer[];
  fetchedAt?: string;
  status?: string;
  [key: string]: any;
}

export interface LineupComparison {
  teamId: string;
  teamName: string;
  expectedFormation: string;
  confirmedFormation?: string;
  formationChanged: boolean;
  rotationCount: number;
  missingKeyPlayers: LineupPlayer[];
  surpriseStarters: LineupPlayer[];
  addedPlayers: LineupPlayer[];
  missingPlayers: LineupPlayer[];
  impactSummary: string[];
  hasKeyPlayerOut: boolean;
  keyPlayerOutNames: string[];
}

export interface FixtureLineupState {
  fixtureId: string;
  homeConfirmed?: boolean;
  awayConfirmed?: boolean;
  expectedReleaseTimeFormatted?: string;
  isWithin30Mins?: boolean;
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

export interface PickRevisionRecord {
  id?: string;
  parentPickId?: string;
  fixtureId: string;
  revisionNumber: number;
  recordedAt: string;
  marketCode: string;
  marketName?: string;
  selection: string;
  probability: number;
  odds?: number;
  lineupStatus: 'confirmed' | 'pre-lineup' | string;
  changeSummary: string;
  keyPlayerOutFlag: boolean;
  keyPlayerOutName?: string;
  recordHash?: string;
  gradingStatus?: string;
  settlementStatus?: SettlementStatus;
  actualScore?: string;
  brierError?: number;
  logLoss?: number;
  [key: string]: any;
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

export interface CalibrationBucket {
  binRange: string;
  binCenter?: number;
  predictedProbMean: number;
  observedFrequency: number;
  sampleCount: number;
  [key: string]: any;
}

export interface NBATeamStats {
  teamAbbr?: string;
  name?: string;
  offensiveEfficiency: number;
  defensiveEfficiency: number;
  possessions: number;
  season?: string;
  source?: string;
  lastUpdated?: string;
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
