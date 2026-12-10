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
export type RiskTier = ConfidenceTier | 'SAFE' | 'MODERATE' | 'RISKY' | 'LONGSHOT';
export type ModelConfidence = 'VERY_HIGH' | 'HIGH' | 'MODERATE' | 'LOW';

export type QualificationStatus =
  | 'QUALIFIED_VALUE'
  | 'QUALIFIED_PROBABILITY'
  | 'MONITOR_ONLY'
  | 'NOT_QUALIFIED'
  | 'DISQUALIFIED'
  | 'ABSTAIN'
  | 'UNQUALIFIED_MARGINAL'
  | 'UNQUALIFIED_HIGH_UNCERTAINTY'
  | 'PROBABILITY_ANALYSIS_ONLY'
  | 'NO_RECOMMENDATION';

export type MarketPeriod =
  | 'REGULAR_TIME'
  | 'FULL_TIME'
  | 'FIRST_HALF'
  | 'SECOND_HALF'
  | 'FULL_GAME';

export type MarketCategory =
  | 'match_result'
  | 'double_chance'
  | 'draw_no_bet'
  | 'total_goals'
  | 'team_goals'
  | 'btts'
  | 'multi_goals'
  | 'goal_runs'
  | 'goal_bounds'
  | 'half_time'
  | 'total_corners'
  | 'team_corners'
  | 'bookings'
  | 'handicap'
  | 'combos'
  | 'moneyline'
  | 'spread'
  | 'total_points'
  | 'team_totals';

export type SupportedOptionType =
  | 'win'
  | 'draw'
  | 'double_chance'
  | 'draw_no_bet'
  | 'over_under_goals'
  | 'multi_goals'
  | 'team_multi_goals'
  | 'first_half_multi_goals'
  | 'goal_runs'
  | 'goal_bounds'
  | 'team_goal_bounds'
  | 'both_teams_to_score'
  | 'first_half_goals'
  | 'second_half_result'
  | 'highest_scoring_half'
  | 'corners'
  | 'corner_handicap'
  | 'bookings'
  | 'team_bookings'
  | 'booking_points'
  | 'asian_handicap'
  | 'european_handicap'
  | 'win_draw_combo'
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
  | 'derby'
  | 'high-stakes'
  | 'relegation-battle'
  | 'title-race'
  | 'fixture-congested'
  | 'high-fatigue'
  | 'key-absences'
  | 'new-manager'
  | 'low-sample'
  | 'lineup-unconfirmed'
  | 'wing-heavy'
  | 'slow-starter'
  | 'european-hangover'
  | 'dead-rubber'
  | 'weather-impact'
  | 'low-block-matchup'
  | 'high-press-matchup'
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
  crestUrl?: string;
  fallbackCrestUrl?: string;
  logoSource?: string;
  competitionId?: string;
  providerTeamId?: string | number;
  recentForm?: string | ('W' | 'D' | 'L')[];
  lastMatchDate?: string;
  daysSinceLastMatch?: number | null;
  matchesInLast120Days?: number;
  storedMatchCount?: number;
  hasRealTeamStrength?: boolean;
  attackRating?: number;
  defenseRating?: number;
  cornerAttackRating?: number;
  disciplineRating?: number;
  sampleMatches?: number;
  isPromoted?: boolean;
}

export interface VerifiedMatchOdds {
  observedAt?: string;
  bookmakerName?: string;
  source?: string;
  homeWin?: number;
  draw?: number;
  awayWin?: number;
  over15?: number;
  under15?: number;
  over25?: number;
  under25?: number;
  over25Goals?: number;
  under25Goals?: number;
  over35?: number;
  under35?: number;
  bttsYes?: number;
  bttsNo?: number;
  over25AndBttsYes?: number;
  under25AndBttsNo?: number;
  dc1X?: number;
  dcX2?: number;
  dc12?: number;
  dnbHome?: number;
  dnbAway?: number;
  cornersOver85?: number;
  cornersUnder85?: number;
  cornersOver95?: number;
  cornersUnder95?: number;
  over95Corners?: number;
  under95Corners?: number;
  cornersOver105?: number;
  cornersUnder105?: number;
  cardsOver35?: number;
  cardsUnder35?: number;
  cardsOver45?: number;
  cardsUnder45?: number;
  over25Cards?: number;
  over35Cards?: number;
  over45Cards?: number;
  under45Cards?: number;
  over55Cards?: number;
  ahLine?: number;
  ahHome?: number;
  ahAway?: number;
  asianHandicapLine?: number;
  asianHandicapHome?: Record<string, number>;
  asianHandicapAway?: Record<string, number>;
  [key: string]: any;
}

export interface LeagueColumnCapabilities {
  competitionCode?: string;
  leagueCode?: string;
  leagueGroup: 'UK_WITH_REF' | 'EURO_NO_REF' | 'EXTRA_GOALS_ONLY';
  hasGoals?: boolean;
  hasHalves?: boolean;
  hasHalfTimeGoals?: boolean;
  hasAsianHandicapPrices?: boolean;
  hasCorners: boolean;
  hasCards: boolean;
  hasReferee: boolean;
  hasShots?: boolean;
  hasFouls?: boolean;
  sampleSizeMatches?: number;
  cornersSampleSize?: number;
  cardsSampleSize?: number;
  halfTimeSampleSize?: number;
  refereeSampleSize?: number;
  goalsSample?: number;
  halvesSample?: number;
  cornersSample?: number;
  cardsSample?: number;
  refereeSample?: number;
}

export interface MultiGoalsMeta {
  scope: 'full_match' | 'home' | 'away' | 'first_half';
  minGoals: number;
  maxGoals: number;
  span: number;
  band: string;
  expectedTotalGoals?: number;
  last10Hits?: number;
  last10Total?: number;
}

export interface GoalRunsMeta {
  streakLength: number;
  outcome: 'YES' | 'NO';
  homeXg: number;
  awayXg: number;
  totalXg: number;
  pHomeGoal?: number;
  streakProb?: number;
  calibratedProb?: number;
  assumptionNote?: string;
  exactnessNote?: string;
}

export interface ExplanationDriverTile {
  label: string;
  value: string;
}

export type MarketBoardReason =
  | 'disabled by policy'
  | 'not enough history'
  | 'no data for this market'
  | 'below the confidence threshold'
  | string;

export interface MarketBoardEntry {
  marketCode: string;
  marketName: string;
  marketScope?: string;
  optionType: SupportedOptionType | string;
  marketCategory: MarketCategory | string;
  selection: string;
  rawProbability?: number;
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
  marketCode: string;
  marketName: string;
  marketScope?: string;
  selection: string;
  probability: number;
  confidenceTier?: ConfidenceTier;
  checksPassed?: number;
  totalChecks?: number;
  marketOdds?: number | null;
  priceSource?: string;
  line?: number;
  side?: string;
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
  conflictRiskLine?: string;
  activeMode?: 'baseline' | 'h2h';
  promotedMarkets?: string[];
  [key: string]: any;
}

export interface WrittenMatchExplanation {
  summary?: string;
  oneLineSummary?: string;
  fullSummary?: string;
  oneLiner?: string;
  activePickMarketCode?: string | null;
  modelVersion?: string;
  generatedAt?: string;
  driverTiles?: ExplanationDriverTile[];
  alternates?: WrittenMatchAlternate[];
  marketBoard?: MarketBoardEntry[];
  h2hPanel?: H2HPanelData;
  tierLocked?: boolean;
  reasoning?: Record<string, any>;
  [key: string]: any;
}

export interface Fixture {
  id: string;
  sport?: Sport;
  competitionId?: string;
  competition: Competition;
  season?: string;
  matchday?: number;
  kickoffTime: string;
  status: MatchStatus;
  statusDetail?: string;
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
  referee?: string;
  venue?: string;
  providerId?: string;
  providerName?: string;
  fetchTime?: string;
  source?: string;
  verifiedOdds?: VerifiedMatchOdds;
  insufficientData?: boolean;
  noRecommendationReason?: string;
  writtenExplanation?: WrittenMatchExplanation;
  serverStats?: any;
  basketballStats?: any;
  dataCompletenessScore?: number;
  [key: string]: any;
}

export interface ContextFactorMeasurement {
  factorCode?: FactorCode | string;
  factorName?: string;
  name?: string;
  category?: string;
  isMeasured: boolean;
  isMissing?: boolean;
  rawValue?: number | string | null;
  homeValue?: any;
  awayValue?: any;
  value?: any;
  normalizedScore?: number;
  shrinkageApplied?: number;
  confidence?: number;
  description?: string;
  source?: string;
  marketWeights?: Partial<Record<MarketCategory, number>>;
}

export interface FactorContribution {
  factorCode: FactorCode;
  factorName?: string;
  name?: string;
  weight?: number;
  contribution?: number;
  magnitude?: number;
  direction: 'positive' | 'negative' | 'neutral';
  impactDescription?: string;
  description?: string;
}

export interface MissingFactorFlag {
  factorCode: FactorCode;
  factorName?: string;
  reason: string;
  uncertaintyPenalty?: number;
}

export interface FixtureStateTagInfo {
  tag: StateTag;
  label?: string;
  description: string;
  uncertaintyMultiplier: number;
  affectedMarkets: string[];
  hypothesis: string;
  source?: string;
  confidence?: number;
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
  standingsContext?: Record<string, any> | null;
  rollingCardsBaseline?: Record<string, any> | null;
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
  sampleSizeMatches?: number;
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
    active?: boolean;
    promoted?: boolean;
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
  } | null;
  factors?: Partial<Record<FactorCode | string, ContextFactorMeasurement>>;
  [key: string]: any;
}

export interface PickEvidence {
  fittedStrengths?: Record<string, number>;
  expectedValue?: number;
  deviggedMarketProb?: number | null;
  sampleSizes?: Record<string, number | undefined>;
  referee?: {
    announced?: boolean;
    name?: string;
    shrunkCardsPerMatch?: number;
    leagueBaseline?: number;
    explanation?: string;
  };
  h2h?: Record<string, any>;
  derby?: Record<string, any>;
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
  headline: string;
  summary: string;
  bullets?: string[];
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
  marketScope?: string;
  marketName: string;
  selection: string;
  line?: number;
  side?: 'home' | 'away' | 'match';
  period: MarketPeriod;
  settlementRule: string;
  modelProbability: number;
  calibratedProbability?: number;
  rawModelProbability?: number;
  marketOdds?: number;
  impliedProbability?: number;
  deviggedMarketProb?: number;
  expectedValue?: number;
  edge?: number;
  confidenceTier?: ConfidenceTier;
  confidenceReason?: string;
  riskTier?: RiskTier;
  confidenceScore?: number;
  modelConfidence?: ModelConfidence;
  qualificationStatus?: QualificationStatus;
  rankingScore?: number;
  isTopPick?: boolean;
  settlementStatus?: SettlementStatus;
  actualStatValue?: number | string;
  lineComparisonText?: string;
  evidenceTier?: string;
  dataQualityScore?: number;
  dataCompletenessScore?: number;
  isProbabilityBasedAnalysis?: boolean;
  pushProbability?: number;
  winProb?: number;
  pushProb?: number;
  lossProb?: number;
  plainEnglishReason?: string;
  explanation?: PredictionExplanation;
  stateTags?: StateTag[];
  lineupStatus?: string;
  topFactorContributions?: FactorContribution[];
  handicapType?: 'asian' | 'european';
  handicapLine?: number;
  uncertaintySpread?: number;
  ci90?: [number, number];
  riskFlags?: string[];
  whyPanel?: {
    factorsFor: string[];
    factorsAgainst: string[];
    riskFlags: string[];
    dataCompletenessPct?: number;
    uncertaintySummary?: string;
  };
  engineVersion?: string;
  abstainReason?: string;
  baselineProbability?: number;
  competitionBaseRate?: number;
  homeAdvantageDelta?: number;
  homeAdvantageUnit?: 'goals' | 'corners' | string;
  edgeOverBaseline?: number;
  isGenericPick?: boolean;
  isValidated?: boolean;
  isSpeculative?: boolean;
  experimentalLabel?: string;
  validationStatus?: 'validated' | 'unvalidated' | string;
  brierSkillScore?: number;
  sanityTripwire?: boolean;
  tripwireReason?: string;
  fragilityScore?: number;
  fragilityFlags?: string[];
  skillVsDeviggedMarket?: number;
  equivalentCanonicalKey?: string;
  evidence?: PickEvidence;
  multiGoalsMeta?: MultiGoalsMeta;
  goalRunsMeta?: GoalRunsMeta;
  bookmakerName?: string;
  oddsTimestamp?: string;
  priceSource?: string;
  baselineProbabilityWithoutH2H?: number;
  h2hAdjustedProbability?: number;
  h2hDelta?: number;
  h2hWeightApplied?: number;
  h2hSupportScore?: number;
  h2hConflictDetected?: boolean;
  h2hConflictReason?: string;
  h2hPromotedForMarket?: boolean;
  scorecardChecksPassed?: number;
  scorecardTotalChecks?: number;
  headlineSelectionReason?: string;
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
  homeStyle?: string;
  awayStyle?: string;
  summary?: string;
  [key: string]: any;
}

export interface SituationalPatternInsight {
  patternCode?: string;
  title?: string;
  name?: string;
  category?: string;
  description: string;
  sampleSize: number;
  observedRate?: number;
  observedHitRate?: number;
  leagueBaseline?: number;
  shrunkHitRate?: number;
  ci95?: [number, number];
  confidenceInterval95?: [number, number];
  isAblationValidated?: boolean;
  ablationGainBrier?: number;
  effectDirection?: string;
  [key: string]: any;
}

export interface SimilarFixturesComparison {
  sampleSize?: number;
  avgGoals?: number;
  similarMatchesCount?: number;
  similarMatches?: any[];
  marketHitRate?: number;
  marketSampleSize?: number;
  ci95?: [number, number];
  divergenceFromModel?: number;
  divergenceWarning?: boolean;
  bttsRate?: number;
  over25Rate?: number;
  summary?: string;
  matches?: any[];
  [key: string]: any;
}

export interface SubstituteOption {
  id?: string;
  originalPredictionId?: string;
  marketCode: string;
  marketName?: string;
  selection: string;
  optionType: SupportedOptionType;
  probability?: number;
  modelProbability?: number;
  baselineProbability?: number;
  edgeOverBaseline?: number;
  odds?: number;
  impliedProbability?: number;
  expectedValue?: number;
  varianceReductionPct?: number;
  fragilityScore?: number;
  fragilityDelta?: number;
  reasonForSwap?: string;
  rationale?: string;
  isValidated?: boolean;
  marginDetails?: GoalMarginDistribution;
  [key: string]: any;
}

export type FixtureProfile =
  | 'one_man_dependent'
  | 'congested_rotation'
  | 'discipline_heavy'
  | 'wing_set_piece'
  | 'strong_favourite'
  | 'tight_low_scoring'
  | 'open_high_scoring'
  | 'balanced_competitive';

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
  status?: string;
}

export interface TeamLineup {
  teamId?: string;
  teamName: string;
  formation: string;
  status?: string;
  isConfirmed?: boolean;
  starters: LineupPlayer[];
  bench: LineupPlayer[];
  captain?: string;
  fetchedAt?: string;
  updatedAt?: string;
}

export interface LineupComparison {
  teamId?: string;
  teamName?: string;
  expectedFormation?: string;
  confirmedFormation?: string;
  formationChanged?: boolean;
  rotationCount?: number;
  homeRotations?: number;
  awayRotations?: number;
  homeFormationChanged?: boolean;
  awayFormationChanged?: boolean;
  missingKeyPlayers: any[];
  surpriseStarters?: LineupPlayer[];
  addedPlayers?: LineupPlayer[];
  missingPlayers?: LineupPlayer[];
  impactSummary?: string[];
  hasKeyPlayerOut?: boolean;
  keyPlayerOutNames?: string[];
  summary?: string;
  impactSeverity?: 'none' | 'minor' | 'major';
  [key: string]: any;
}

export interface FixtureLineupState {
  fixtureId: string;
  status: 'expected' | 'confirmed' | 'unreleased' | string;
  homeExpected?: TeamLineup;
  awayExpected?: TeamLineup;
  homeConfirmed?: TeamLineup;
  awayConfirmed?: TeamLineup;
  comparison?: LineupComparison;
  confirmedAt?: string;
  [key: string]: any;
}

export interface PickRevisionRecord {
  id: string;
  pickId?: string;
  fixtureId: string;
  revisionNumber?: number;
  label?: string;
  recordedAt?: string;
  timestamp?: string;
  kickoffTime?: string;
  reason?: string;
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
  settlementStatus?: SettlementStatus;
  actualScore?: string;
  brierError?: number;
  logLoss?: number;
  previousPick?: string;
  newPick?: string;
  lineupDeltaSummary?: string;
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
}

export interface NBATeamStats {
  teamId: string;
  teamName: string;
  abbreviation: string;
  conference: 'East' | 'West';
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
  preferredOptionTypes: string[];
  minProbabilityThreshold: number;
  minEdgeThreshold: number;
  emailNotificationsEnabled: boolean;
}
