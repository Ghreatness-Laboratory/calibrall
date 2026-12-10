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
export type RiskTier = 'HIGH' | 'MEDIUM' | 'LOW' | 'SAFE' | 'MODERATE' | 'RISKY' | 'LONGSHOT';
export type ModelConfidence = 'VERY_HIGH' | 'HIGH' | 'MODERATE' | 'LOW';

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
  | 'DISQUALIFIED'
  | 'ABSTAINED'
  | 'SPECULATIVE'
  | 'NO_RECOMMENDATION'
  | 'UNQUALIFIED_HIGH_UNCERTAINTY'
  | 'UNQUALIFIED_MARGINAL'
  | 'PROBABILITY_ANALYSIS_ONLY';

export type MarketPeriod = 'REGULAR_TIME' | 'FIRST_HALF' | 'SECOND_HALF' | 'FULL_GAME' | 'FULL_TIME';

export type MarketCategory =
  | 'match_result'
  | 'double_chance'
  | 'draw_no_bet'
  | 'total_goals'
  | 'team_goals'
  | 'btts'
  | 'total_corners'
  | 'team_corners'
  | 'bookings'
  | 'half_time'
  | 'handicap'
  | 'goal_bounds'
  | 'multi_goals'
  | 'goal_runs'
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

export type MarketBoardReason =
  | 'disabled by policy'
  | 'not enough history'
  | 'below the confidence threshold'
  | 'superseded by a higher ranked pick'
  | 'filtered by correlation'
  | 'no bookmaker odds'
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
  attackRating?: number;
  defenseRating?: number;
  cornerAttackRating?: number;
  disciplineRating?: number;
  sampleMatches?: number;
  isPromoted?: boolean;
  providerTeamId?: string;
  competitionId?: string;
  recentForm?: any;
  storedMatchCount?: number;
  hasRealTeamStrength?: boolean;
  daysSinceLastMatch?: number;
  matchesInLast120Days?: number;
  lastMatchDate?: string;
}

export interface VerifiedMatchOdds {
  bookmakerName?: string;
  fetchedAt?: string;
  timestamp?: string;
  isLive?: boolean;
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
  doubleChance1X?: number;
  doubleChanceX2?: number;
  doubleChance12?: number;
  cornersOver95?: number;
  cornersUnder95?: number;
  cardsOver35?: number;
  cardsUnder35?: number;
  cardsOver45?: number;
  cardsUnder45?: number;
  [key: string]: any;
}

export interface LeagueColumnCapabilities {
  leagueGroup?: 'UK_WITH_REF' | 'EURO_NO_REF' | 'EXTRA_GOALS_ONLY';
  hasGoals?: boolean;
  hasHalves?: boolean;
  hasHalfTime?: boolean;
  hasShots?: boolean;
  hasShotsOnTarget?: boolean;
  hasCorners?: boolean;
  hasCards?: boolean;
  hasReferee?: boolean;
  hasOdds?: boolean;
  hasFouls?: boolean;
  [key: string]: any;
}

export interface MultiGoalsMeta {
  scope?: 'home' | 'away' | 'first_half' | 'full_match';
  side?: 'home' | 'away' | 'match';
  minGoals?: number;
  maxGoals?: number;
  bandLabel?: string;
  span?: number;
  last10Hits?: number;
  last10Total?: number;
  calibratedProb?: number;
  [key: string]: any;
}

export interface GoalRunsMeta {
  homeXg?: number;
  awayXg?: number;
  totalXg?: number;
  side?: 'home' | 'away' | 'match';
  minGoals?: number;
  targetGoals?: number;
  streakLength?: number;
  streakProb?: number;
  outcome?: string;
  calibratedProb?: number;
  [key: string]: any;
}

export interface ContextFactorMeasurement {
  factorCode: FactorCode;
  factorName: string;
  category: string;
  homeValue?: string | number;
  awayValue?: string | number;
  delta?: number;
  impactScore?: number;
  shrinkageApplied?: number;
  note?: string;
  [key: string]: any;
}

export interface FactorContribution {
  factorCode: FactorCode;
  factorName: string;
  weight?: number;
  impact?: number;
  direction?: 'positive' | 'negative' | 'neutral';
  summary?: string;
  [key: string]: any;
}

export interface MissingFactorFlag {
  factorCode: FactorCode | string;
  factorName: string;
  reason: string;
  impactSeverity?: 'low' | 'medium' | 'high';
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
    [key: string]: any;
  };
  expectedValue?: number;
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
    [key: string]: any;
  };
  referee?: {
    announced?: boolean;
    name?: string;
    shrunkCardsPerMatch?: number;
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
    brierSkill?: number;
    ci95Lower?: number;
    ci95Upper?: number;
    matches?: number;
    allowed?: boolean;
  };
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
  weightStrength: 'none' | 'weak' | 'moderate' | 'strong' | string;
  effectLine: string;
  conflictDetected: boolean;
  conflictRiskLine?: string;
  activeMode: 'baseline' | 'h2h';
  baselineProbWithoutH2H?: number;
  h2hProbWithH2H?: number;
}

export interface MarketDefinition {
  marketCode: string;
  optionType: SupportedOptionType;
  marketCategory: MarketCategory;
  marketName: string;
  period: MarketPeriod;
  settlementRule: string;
  line?: number;
}

export interface MarketPrediction {
  id: string;
  fixtureId: string;
  marketCode: string;
  optionType: SupportedOptionType;
  marketCategory: MarketCategory;
  marketFamily?: string;
  marketScope?: string;
  marketName: string;
  selection: string;
  line?: number;
  period: MarketPeriod;
  settlementRule: string;
  modelProbability: number;
  marketOdds?: number;
  impliedProbability?: number;
  expectedValue?: number;
  edge?: number;
  confidenceTier?: ConfidenceTier;
  confidenceReason?: string;
  riskTier?: RiskTier;
  confidenceScore?: number;
  modelConfidence?: ModelConfidence;
  qualificationStatus: QualificationStatus;
  rankingScore?: number;
  isTopPick: boolean;
  settlementStatus?: SettlementStatus;
  actualStatValue?: number | string;
  lineComparisonText?: string;
  evidenceTier?: string;
  dataQualityScore?: number;
  dataCompletenessScore?: number;
  isProbabilityBasedAnalysis?: boolean;
  pushProbability?: number;
  winProb?: number;
  halfWinProb?: number;
  pushProb?: number;
  halfLossProb?: number;
  lossProb?: number;
  plainEnglishReason?: string;
  stateTags?: StateTag[];
  lineupStatus?: 'confirmed' | 'pre-lineup';
  topFactorContributions?: FactorContribution[];
  handicapType?: 'asian' | 'european';
  handicapLine?: number;
  calibratedProbability?: number;
  rawModelProbability?: number;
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
  priceSource?: string;
  confidence?: string;
  isBestPick?: boolean;
  dataPoints?: any[];
  writtenExplanation?: WrittenMatchExplanation;
  validationStatus?: string;
  engineVersion?: string;
  abstainReason?: string;
  baselineProbability?: number;
  competitionBaseRate?: number;
  homeAdvantageDelta?: number;
  homeAdvantageUnit?: string;
  edgeOverBaseline?: number;
  isGenericPick?: boolean;
  isValidated?: boolean;
  isSpeculative?: boolean;
  experimentalLabel?: string;
  multiGoalsMeta?: MultiGoalsMeta;
  goalRunsMeta?: GoalRunsMeta;
  side?: 'home' | 'away' | 'match';
  evidence?: PickEvidence;
  sanityTripwire?: boolean;
  headlineSelectionReason?: string;
  h2hWeightApplied?: number;
  h2hConflictDetected?: boolean;
  h2hConflictReason?: string;
  h2hEffectLine?: string;
  baselineProbabilityWithoutH2H?: number;
  h2hAdjustedProbability?: number;
  isMarketPrimary?: boolean;
  bookmakerProbability?: number;
  modelProbabilityEstimate?: number;
  probabilitySource?: string;
  oddsFetchedAt?: string;
  oddsAgeHours?: number;
  bookmakerName?: string;
  [key: string]: any;
}

export interface PredictionExplanation {
  summary: string;
  bullets?: string[];
  [key: string]: any;
}

export interface ExplanationDriverTile {
  label: string;
  value: string;
  detail?: string;
  tone?: 'positive' | 'negative' | 'neutral' | 'warning' | string;
  family?: string;
  [key: string]: any;
}

export interface MarketBoardEntry {
  marketCode: string;
  marketName: string;
  selection: string;
  optionType?: SupportedOptionType | string;
  marketCategory?: MarketCategory | string;
  marketFamily?: string;
  marketScope?: string;
  probability?: number;
  calibratedProbability?: number | null;
  confidenceTier?: ConfidenceTier;
  recommended: boolean;
  isTopPick: boolean;
  isExperimental?: boolean;
  experimentalLabel?: string;
  reasonNotRecommended?: MarketBoardReason;
  odds?: number;
  expectedValue?: number;
  line?: number;
  [key: string]: any;
}

export interface WrittenMatchAlternate {
  marketCode: string;
  marketName?: string;
  selection: string;
  marketScope?: string;
  probability: number;
  confidenceTier: 'HIGH' | 'MEDIUM' | 'LOW';
  optionType?: SupportedOptionType | string;
  marketCategory?: MarketCategory | string;
  marketFamily?: string;
  reason?: string;
  odds?: number;
  expectedValue?: number;
  isMarketPrimary?: boolean;
  [key: string]: any;
}

export interface WrittenMatchExplanation {
  oneLineSummary?: string;
  fullSummary?: string;
  driverTiles?: ExplanationDriverTile[];
  marketBoard?: MarketBoardEntry[];
  h2hPanel?: H2HPanelData;
  h2hShadowSummary?: {
    activeMode: 'baseline' | 'h2h';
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
  reasoning?: Record<string, any>;
  alternates?: WrittenMatchAlternate[];
  generatedAt?: string;
  modelVersion?: string;
  tierLocked?: boolean;
  dailySummaryLimitReached?: boolean;
  validationPassed?: boolean;
  validationIssues?: string[];
  fallbackApplied?: boolean;
  [key: string]: any;
}

export interface Fixture {
  id: string;
  sport?: Sport;
  competition: Competition;
  competitionId?: string;
  homeTeam: Team;
  awayTeam: Team;
  kickoffTime: string;
  status: MatchStatus;
  matchday?: number;
  minute?: number;
  venue?: string;
  referee?: string;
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
  providerId?: string;
  providerName?: string;
  fetchTime?: string;
  source?: string;
  isDemo?: boolean;
  insufficientData?: boolean;
  noRecommendationReason?: string;
  verifiedOdds?: VerifiedMatchOdds;
  writtenExplanation?: WrittenMatchExplanation;
  basketballStats?: Record<string, any>;
  seasonYear?: string;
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
  expectedCornersHome?: number;
  expectedCornersAway?: number;
  expectedCards?: number;
  expectedCardsHome?: number;
  expectedCardsAway?: number;
  pairCardsMultiplier?: number;
  h2hCardsAdjustedAvg?: number | null;
  h2hCardsSameVenueCount?: number;
  h2hCardsSameVenueAvg?: number | null;
  standingsPosGapCardsMultiplier?: number;
  standingsPosGap?: number | null;
  standingsContext?: any;
  rollingCardsBaseline?: any;
  shadowRefereeMultiplier?: number;
  shadowDataDerivedRivalry?: any;
  referee?: string;
  refereeAnnounced?: boolean;
  refereeMatchCount?: number;
  refereeShrunkRate?: number;
  refereeLeagueBaseline?: number;
  isDerby?: boolean;
  derbyName?: string;
  derbySource?: string;
  leagueCapabilities?: LeagueColumnCapabilities;
  uncertaintyScore?: number;
  dataCoverageScore?: number;
  sampleSizeMatches: number;
  homeSampleMatches?: number;
  awaySampleMatches?: number;
  stateTags?: StateTag[];
  lineupConfirmed?: boolean;
  verifiedOdds?: VerifiedMatchOdds;
  insufficientData?: boolean;
  hasRealTeamStrength?: boolean;
  noRecommendationReason?: string;
  h2hModeOverride?: 'baseline' | 'h2h';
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
  shadowVenueRatings?: any;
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

export interface SubstituteOption {
  originalMarketCode?: string;
  substitutePrediction?: MarketPrediction;
  reason?: string;
  probabilityGain?: number;
  fragilityReduction?: number;
  [key: string]: any;
}

export interface SimilarFixturesComparison {
  sampleCount?: number;
  marketHitRate: number;
  divergenceFromModel: number;
  divergenceWarning: boolean;
  summary?: string;
  [key: string]: any;
}

export interface SituationalPatternInsight {
  code?: string;
  name?: string;
  category?: string;
  title?: string;
  description: string;
  impactDirection?: 'positive' | 'negative' | 'neutral';
  effectDirection?: string;
  sampleSize?: number;
  observedHitRate?: number;
  leagueBaseline?: number;
  shrunkHitRate?: number;
  confidenceInterval95?: [number, number];
  isAblationValidated?: boolean;
  ablationGainBrier?: number;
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
  status: 'confirmed_starter' | 'bench' | 'injured' | 'suspended' | 'doubtful' | string;
}

export interface AttackingDefendingMatchup {
  homeAttackVsAwayDefense?: number;
  awayAttackVsHomeDefense?: number;
  homeEdgeSummary?: string;
  awayEdgeSummary?: string;
  summary?: string;
  [key: string]: any;
}

export interface LineupPlayer {
  playerId: string;
  playerName: string;
  position: 'GK' | 'DF' | 'MF' | 'FW' | string;
  jerseyNumber?: number;
  isStarter: boolean;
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
  starters: LineupPlayer[];
  bench: LineupPlayer[];
  source?: string;
  confirmed?: boolean;
  status?: string;
  fetchedAt?: string;
  updatedAt?: string;
  [key: string]: any;
}

export interface LineupComparison {
  teamSide?: 'home' | 'away';
  teamId?: string;
  teamName: string;
  rotationsCount?: number;
  rotationCount?: number;
  formationChanged: boolean;
  expectedFormation?: string;
  confirmedFormation?: string;
  missingKeyPlayers: Array<string | LineupPlayer>;
  addedPlayers: Array<string | LineupPlayer>;
  removedPlayers?: Array<string | LineupPlayer>;
  impactSeverity?: 'none' | 'minor' | 'moderate' | 'major';
  summary?: string;
  [key: string]: any;
}

export interface PickRevisionRecord {
  id: string;
  fixtureId: string;
  timestamp?: string;
  reason?: string;
  previousPick?: string;
  newPick?: string;
  impactNote?: string;
  [key: string]: any;
}

export interface FixtureLineupState {
  fixtureId: string;
  status: 'unreleased' | 'expected_only' | 'confirmed' | string;
  statusMessage?: string;
  homeExpected?: TeamLineup;
  awayExpected?: TeamLineup;
  homeConfirmed?: TeamLineup;
  awayConfirmed?: TeamLineup;
  confirmedAt?: string;
  homeComparison?: LineupComparison;
  awayComparison?: LineupComparison;
  pickAffected?: boolean;
  pickImpactWarning?: string;
  revisions?: PickRevisionRecord[];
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
  rangeLabel?: string;
  predictedMean?: number;
  actualRate?: number;
  count?: number;
  binRange?: string;
  binCenter?: number;
  predictedProbMean?: number;
  observedFrequency?: number;
  sampleCount?: number;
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
  lastUpdated: string;
  source: string;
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
