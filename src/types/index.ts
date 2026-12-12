// Core domain types for Calibrall

export type Sport = 'football' | 'basketball';
export type SportFilter = Sport | 'all';

export type MatchStatus =
  | 'SCHEDULED'
  | 'TIMED'
  | 'IN_PLAY'
  | 'PAUSED'
  | 'FINISHED'
  | 'POSTPONED'
  | 'CANCELED';

export type ConfidenceTier = 'HIGH' | 'MEDIUM' | 'LOW';
export type ModelConfidence = ConfidenceTier | 'MODERATE' | 'HIGH' | 'MEDIUM' | 'LOW' | string;
export type RiskTier = 'LOW' | 'MEDIUM' | 'HIGH' | 'SPECULATIVE' | string;

export type QualificationStatus =
  | 'QUALIFIED_VALUE'
  | 'QUALIFIED_PROBABILITY'
  | 'SUBSTITUTE_QUALIFIED'
  | 'UNQUALIFIED_MARGINAL'
  | 'UNQUALIFIED_HIGH_UNCERTAINTY'
  | 'SPECULATIVE'
  | 'ABSTAIN_NO_VALUE'
  | 'ABSTAIN_LOW_CONFIDENCE'
  | 'ABSTAIN_INSUFFICIENT_DATA'
  | 'ABSTAIN_UNSTABLE'
  | string;

export type SettlementStatus =
  | 'PENDING'
  | 'WON'
  | 'HALF_WON'
  | 'LOST'
  | 'HALF_LOST'
  | 'PUSH'
  | 'VOID'
  | 'AWAITING_GOAL_DATA';

export type MarketPeriod = 'REGULAR_TIME' | 'FULL_TIME' | 'FIRST_HALF' | 'SECOND_HALF' | string;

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
  | 'combos'
  | 'multi_goals'
  | 'goal_runs'
  | 'moneyline'
  | 'spread'
  | 'total_points'
  | 'team_totals'
  | string;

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
  | 'referee_discipline'
  | 'weather_pitch'
  | 'head_to_head'
  | 'manager_stability'
  | 'market_movement'
  | string;

export type StateTag =
  | 'high-stakes'
  | 'key-absences'
  | 'lineup-unconfirmed'
  | 'fixture-congested'
  | 'high-fatigue'
  | 'derby'
  | 'dead-rubber'
  | 'title-race'
  | 'relegation-battle'
  | 'new-manager'
  | 'promoted-team'
  | 'low-sample'
  | 'wing-heavy'
  | 'slow-starter'
  | 'weather-impact'
  | 'referee-strict'
  | 'high-tempo'
  | 'low-block'
  | 'sparse-data'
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
  crest?: string;
  crestUrl?: string;
  fallbackCrestUrl?: string;
  logoUrl?: string;
  logoSource?: string;
  providerTeamId?: string | number;
  storedMatchCount?: number;
  competitionId?: string;
  competitionCode?: string;
  recentForm?: ('W' | 'D' | 'L')[] | string;
  lastMatchDate?: string;
  daysSinceLastMatch?: number;
  matchesInLast120Days?: number;
  hasRealTeamStrength?: boolean;
  attackRating?: number;
  defenseRating?: number;
  cornerAttackRating?: number;
  disciplineRating?: number;
  sampleMatches?: number;
  isPromoted?: boolean;
}

export interface VerifiedMatchOdds {
  provider?: string;
  bookmakerName?: string;
  fetchedAt?: string;
  observedAt?: string;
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
  totalPointsLine?: number;
  totalPointsOver?: number;
  totalPointsUnder?: number;
  moneylineHome?: number;
  moneylineAway?: number;
  spreadLine?: number;
  spreadHome?: number;
  spreadAway?: number;
  [key: string]: any;
}

export interface LeagueColumnCapabilities {
  competitionCode?: string;
  hasGoals?: boolean;
  hasHalves?: boolean;
  hasHalfTimeGoals?: boolean;
  hasCorners?: boolean;
  hasCards?: boolean;
  hasShots?: boolean;
  hasFouls?: boolean;
  hasReferee?: boolean;
  hasXg?: boolean;
  [key: string]: any;
}

export interface ContextFactorMeasurement {
  code?: FactorCode;
  name?: string;
  isMeasured: boolean;
  rawValue?: number | string | null;
  normalizedImpact?: number;
  shrinkageApplied?: number;
  description?: string;
  confidence?: number;
  [key: string]: any;
}

export interface FactorContribution {
  code?: FactorCode;
  factorCode?: FactorCode;
  name?: string;
  factorName?: string;
  weight?: number;
  impact?: number;
  direction?: 'positive' | 'negative' | 'neutral' | string;
  description?: string;
  [key: string]: any;
}

export interface MissingFactorFlag {
  code?: FactorCode | string;
  factorCode?: FactorCode | string;
  factorName?: string;
  reason: string;
  uncertaintyPenalty?: number;
}

export interface FixtureStateTagInfo {
  tag: StateTag;
  label: string;
  description?: string;
  severity?: 'info' | 'warn' | 'high' | string;
  uncertaintyMultiplier?: number;
  affectedMarkets?: MarketCategory[];
  hypothesis?: string;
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
  status: 'confirmed_starter' | 'doubtful' | 'absent' | string;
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
  status?: 'confirmed_starter' | 'doubtful' | 'absent' | 'sidelined' | string;
}

export interface TeamLineup {
  teamId?: string;
  teamName?: string;
  formation?: string;
  status?: 'predicted' | 'confirmed' | string;
  starters: LineupPlayer[];
  bench: LineupPlayer[];
  fetchedAt?: string;
}

export interface LineupComparison {
  teamId?: string;
  teamName?: string;
  expectedFormation?: string;
  confirmedFormation?: string;
  formationChanged?: boolean;
  rotationCount?: number;
  confirmedChangesCount?: number;
  missingKeyPlayers?: LineupPlayer[];
  surpriseStarters?: LineupPlayer[];
  addedPlayers?: LineupPlayer[];
  missingPlayers?: LineupPlayer[];
  impactSummary?: string[];
  hasKeyPlayerOut?: boolean;
  keyPlayerOutNames?: string[];
  changes?: Array<{
    expectedPlayer?: string;
    confirmedPlayer?: string;
    impact?: string;
    isKeyPlayer?: boolean;
  }>;
  keyPlayersOut?: string[];
  summary?: string;
  [key: string]: any;
}

export interface FixtureLineupState {
  fixtureId?: string;
  status: 'expected' | 'pending' | 'confirmed' | 'unreleased_late' | string;
  expectedReleaseTimeFormatted: string;
  isWithin30MinsOfKickoff?: boolean;
  anyKeyPlayerOut?: boolean;
  firstKeyPlayerOutName?: string;
  pickReviewRequired?: boolean;
  impactSummaries?: string[];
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
}

export interface PickRevisionRecord {
  id?: string;
  pickId?: string;
  fixtureId?: string;
  revisionNumber: number;
  label?: string;
  timestamp?: string;
  recordedAt?: string;
  kickoffTime?: string;
  marketCode: string;
  marketName?: string;
  selection: string;
  probability: number;
  previousProbability?: number;
  odds?: number;
  changeSummary?: string;
  lineupStatus?: 'pre-lineup' | 'confirmed' | string;
  keyPlayerOutFlag?: boolean;
  keyPlayerOutName?: string;
  recordHash?: string;
  gradingStatus?: string;
  settlementStatus?: SettlementStatus;
  actualScore?: string;
  brierError?: number;
  logLoss?: number;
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
  homeStrengthLabel?: string;
  awayStrengthLabel?: string;
  summary?: string;
  [key: string]: any;
}

export interface SituationalPatternInsight {
  id?: string;
  title?: string;
  name?: string;
  category?: string;
  description: string;
  sampleSize: number;
  hitRate?: number;
  observedHitRate?: number;
  leagueBaseline?: number;
  shrunkRate?: number;
  shrunkHitRate?: number;
  confidenceInterval?: [number, number];
  confidenceInterval95?: [number, number];
  isAblationValidated?: boolean;
  ablationGainBrier?: number;
  effectDirection?: string;
  [key: string]: any;
}

export interface SimilarFixturesComparison {
  sampleCount?: number;
  similarMatchesCount?: number;
  similarMatches?: any[];
  marketHitRate?: number;
  marketSampleSize?: number;
  ci95?: [number, number];
  divergenceFromModel?: number;
  divergenceWarning?: boolean;
  avgTotalGoals?: number;
  avgHomeGoals?: number;
  avgAwayGoals?: number;
  homeWinRate?: number;
  drawRate?: number;
  awayWinRate?: number;
  over25Rate?: number;
  bttsRate?: number;
  matches?: any[];
  [key: string]: any;
}

export interface SubstituteOption {
  id?: string;
  originalPredictionId?: string;
  marketCode: string;
  marketName?: string;
  optionType: SupportedOptionType;
  selection: string;
  probability?: number;
  modelProbability?: number;
  baselineProbability?: number;
  edgeOverBaseline?: number;
  odds?: number;
  impliedProbability?: number;
  expectedValue?: number | null;
  varianceReductionPct?: number;
  fragilityScore?: number;
  reasonForSwap?: string;
  reason?: string;
  isValidated?: boolean;
  marginDetails?: GoalMarginDistribution;
  [key: string]: any;
}

export interface MultiGoalsMeta {
  scope: 'full_match' | 'home' | 'away' | 'first_half';
  band: string;
  minGoals: number;
  maxGoals: number;
  span?: number;
  expectedTotalGoals?: number;
  last10Hits?: number;
  last10Total?: number;
  [key: string]: any;
}

export interface GoalRunsMeta {
  streakLength: number;
  streakProb: number;
  outcome?: string;
  calibratedProb?: number;
  homeXg?: number;
  awayXg?: number;
  totalXg?: number;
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
  activeMode?: 'baseline' | 'h2h';
  [key: string]: any;
}

export interface PickEvidence {
  whyLineChosen?: string;
  walkForwardValidation?: {
    matches?: number;
    samples?: number;
    modelBrier?: number;
    baseBrier?: number;
    brierSkill?: number;
    ci95Lower?: number;
    [key: string]: any;
  };
  h2h?: {
    meetingsCount?: number;
    activeMode?: 'baseline' | 'h2h';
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
    effectLine?: string;
    [key: string]: any;
  };
  cardsEvidence?: {
    homeTeamName: string;
    awayTeamName: string;
    homeCardedCount: number | null;
    homeCardedSample: number;
    awayCardedCount: number | null;
    awayCardedSample: number;
    leagueBaseRate: number | null;
    leagueAvgCards: number | null;
    refereeName: string | null;
    refereeAnnounced: boolean;
    refereeAvgCardsPerGame: number | null;
    refereeMatchCount: number;
  };
  [key: string]: any;
}

export interface PredictionExplanation {
  summary: string;
  drivers?: string[];
  risks?: string[];
  dataPoints?: Array<{ metricName: string; value: string | number }>;
  [key: string]: any;
}

export interface MarketPrediction {
  id?: string;
  fixtureId?: string;
  marketCode: string;
  optionType: SupportedOptionType;
  marketCategory: MarketCategory;
  marketFamily?: string;
  side?: 'match' | 'home' | 'away' | string;
  marketName: string;
  marketScope?: string;
  selection: string;
  line?: number;
  period: MarketPeriod;
  settlementRule: string;
  modelProbability: number;
  rawProbability?: number;
  calibratedProbability?: number;
  marketOdds?: number;
  impliedProbability?: number;
  deviggedProb?: number;
  expectedValue?: number | null;
  edgeOverMarket?: number;
  edgeOverBaseline?: number;
  confidenceTier?: ConfidenceTier;
  confidenceScore?: number;
  riskTier?: RiskTier;
  qualificationStatus: QualificationStatus;
  isTopPick?: boolean;
  isValidated?: boolean;
  isSpeculative?: boolean;
  experimentalLabel?: string;
  sanityTripwire?: boolean;
  abstainReason?: string;
  rankingScore?: number;
  uncertaintySpread?: number;
  uncertaintyScore?: number;
  dataCompleteness?: number;
  priceSource?: string;
  bookmakerName?: string;
  oddsRecordedAt?: string;
  explanation?: PredictionExplanation;
  evidence?: PickEvidence;
  whyPanel?: {
    headline?: string;
    factorsFor: string[];
    factorsAgainst: string[];
    riskFlags: string[];
    uncertaintySummary?: string;
    dataCompletenessPct?: number;
    [key: string]: any;
  };
  riskFlags?: string[];
  plainEnglishReason?: string;
  multiGoalsMeta?: MultiGoalsMeta;
  goalRunsMeta?: GoalRunsMeta;
  pushProbability?: number;
  winProb?: number;
  halfWinProb?: number;
  pushProb?: number;
  halfLossProb?: number;
  lossProb?: number;
  handicapLine?: number;
  handicapType?: 'asian' | 'european';
  homeAdvantageDelta?: number;
  homeAdvantageUnit?: 'goals' | 'corners' | 'cards' | string;
  h2hConflictDetected?: boolean;
  h2hConflictReason?: string;
  fragilityScore?: number;
  fragilityFlags?: string[];
  substituteOptions?: SubstituteOption[];
  [key: string]: any;
}

export interface MarketDefinition {
  type: SupportedOptionType;
  title: string;
  category: MarketCategory;
  period: MarketPeriod;
  description: string;
  settlementRule: string;
  isEnabled: boolean;
}

export type MarketBoardReason =
  | 'disabled by policy'
  | 'not enough history'
  | 'below the confidence threshold'
  | 'no data for this market'
  | 'stale data'
  | string;

export interface MarketBoardEntry {
  marketCode: string;
  marketName: string;
  marketScope?: string;
  optionType: SupportedOptionType | 'game_total' | 'home_total' | 'away_total' | 'h1_game_total' | 'h1_team_total';
  marketCategory: MarketCategory;
  selection: string;
  probability?: number;
  calibratedProbability?: number;
  confidenceTier?: ConfidenceTier;
  recommended: boolean;
  isTopPick: boolean;
  isExperimental: boolean;
  experimentalLabel?: string;
  reasonNotRecommended?: MarketBoardReason;
  marketOdds?: number;
  priceSource?: string;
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
  label?: string;
  note?: string;
  confidenceTier?: ConfidenceTier;
  marketOdds?: number;
  priceSource?: string;
  [key: string]: any;
}

export interface WrittenMatchExplanation {
  summary?: string;
  oneLineSummary?: string;
  fullSummary?: string;
  activePickMarketCode?: string | null;
  driverTiles?: ExplanationDriverTile[];
  reasoning?: Record<string, any>;
  alternates?: WrittenMatchAlternate[];
  marketBoard?: MarketBoardEntry[];
  h2hPanel?: H2HPanelData;
  modelVersion?: string;
  generatedAt?: string;
  [key: string]: any;
}

export interface FixtureContext {
  fixtureId?: string;
  homeTeamId?: string;
  awayTeamId?: string;
  homeTeamName?: string;
  awayTeamName?: string;
  competitionCode?: string;
  competitionName?: string;
  kickoffTime?: string;
  venue?: string;
  homeAttackRating?: number;
  homeDefenseRating?: number;
  awayAttackRating?: number;
  awayDefenseRating?: number;
  homeXg: number;
  awayXg: number;
  expectedCornersHome: number;
  expectedCornersAway: number;
  expectedCards: number;
  expectedCardsHome?: number;
  expectedCardsAway?: number;
  homeSampleMatches?: number;
  awaySampleMatches?: number;
  sampleSizeMatches: number;
  dataCoverageScore: number | null;
  uncertaintyScore: number | null;
  hasRealTeamStrength?: boolean;
  insufficientData?: boolean;
  noRecommendationReason?: string;
  lineupConfirmed?: boolean;
  stateTags?: StateTag[];
  odds?: VerifiedMatchOdds;
  verifiedOdds?: VerifiedMatchOdds;
  referee?: string;
  refereeAnnounced?: boolean;
  refereeMatchCount?: number;
  refereeRawAvgCards?: number | null;
  refereeShrunkRate?: number;
  refereeLeagueBaseline?: number;
  isDerby?: boolean;
  derbyName?: string;
  homeAvgScored?: number;
  homeAvgConceded?: number;
  awayAvgScored?: number;
  awayAvgConceded?: number;
  homeAvgCornersFor?: number | null;
  homeAvgCornersAgainst?: number | null;
  awayAvgCornersFor?: number | null;
  awayAvgCornersAgainst?: number | null;
  homeAvgCardsFor?: number | null;
  homeAvgCardsAgainst?: number | null;
  awayAvgCardsFor?: number | null;
  awayAvgCardsAgainst?: number | null;
  homeAvgYellowCards?: number | null;
  homeAvgRedCards?: number | null;
  awayAvgYellowCards?: number | null;
  awayAvgRedCards?: number | null;
  homeCardsWindow?: number;
  awayCardsWindow?: number;
  homeVenueCardedCount?: number;
  homeVenueCardedSample?: number;
  awayVenueCardedCount?: number;
  awayVenueCardedSample?: number;
  homeCardForRating?: number;
  awayCardForRating?: number;
  homeCardAgainstRating?: number;
  awayCardAgainstRating?: number;
  homeAvgFoulsCommitted?: number | null;
  awayAvgFoulsCommitted?: number | null;
  foulsSampleCount?: number | null;
  pairCardsMultiplier?: number;
  standingsPosGap?: number;
  standingsPosGapCardsMultiplier?: number;
  standingsContext?: {
    motivationHomeShift?: number;
    asymmetricMotivation?: 'home' | 'away' | string;
    [key: string]: any;
  };
  rollingCardsBaseline?: {
    avgTotalCards: number;
    [key: string]: any;
  };
  shadowDataDerivedRivalry?: {
    active: boolean;
    promoted: boolean;
    flagged: boolean;
    excessCards: number | null;
    meetingsCount: number;
    [key: string]: any;
  };
  homeAdvantageGoalsDelta?: number;
  homeAdvantageCornersDelta?: number;
  leagueAvgHomeGoals?: number;
  leagueAvgAwayGoals?: number;
  leagueAvgHomeCorners?: number;
  leagueAvgAwayCorners?: number;
  leagueCapabilities?: LeagueColumnCapabilities;
  shadowVenueRatings?: {
    active: boolean;
    promoted?: boolean;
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
  factors?: Partial<Record<FactorCode, ContextFactorMeasurement>>;
  h2hMatches?: any[];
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

export interface Fixture {
  id: string;
  providerId?: string;
  providerName?: string;
  source?: string;
  sport?: Sport;
  competition: Competition;
  competitionId?: string;
  seasonYear?: string;
  matchday?: number;
  kickoffTime: string;
  status: MatchStatus;
  statusDetail?: string;
  minute?: number;
  venue?: string;
  referee?: string;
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
  goalEvents?: Array<{
    scorer: string;
    minute: number;
    isPenalty?: boolean;
    isOwnGoal?: boolean;
    team: 'home' | 'away';
  }>;
  odds?: VerifiedMatchOdds;
  verifiedOdds?: VerifiedMatchOdds;
  lineupState?: FixtureLineupState;
  serverStats?: FixtureContext;
  writtenExplanation?: WrittenMatchExplanation;
  basketballStats?: any;
  hasRealTeamStrength?: boolean;
  insufficientData?: boolean;
  noRecommendationReason?: string;
  isDerby?: boolean;
  derbyName?: string;
  missingDataFlags?: Record<string, any>;
  lastCheckedAt?: string;
  dataFreshness?: string;
  fetchTime?: string;
  isDemo?: boolean;
  [key: string]: any;
}

export interface NBATeamStats {
  teamId?: string;
  teamAbbr?: string;
  abbreviation?: string;
  teamName?: string;
  conference?: string;
  division?: string;
  season?: string;
  offEff?: number;
  defEff?: number;
  offensiveEfficiency?: number;
  defensiveEfficiency?: number;
  pace?: number;
  possessions?: number;
  gamesPlayed?: number;
  source?: string;
  lastUpdated?: string;
  [key: string]: any;
}

export interface CalibrationBucket {
  binRange: string;
  binCenter?: number;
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
  [key: string]: any;
}
