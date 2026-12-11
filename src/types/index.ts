export type Sport = 'football' | 'basketball' | 'all';
export type SportFilter = Sport;

export type MatchStatus =
  | 'SCHEDULED'
  | 'TIMED'
  | 'IN_PLAY'
  | 'PAUSED'
  | 'FINISHED'
  | 'POSTPONED'
  | 'CANCELED';

export type ConfidenceTier = 'HIGH' | 'MEDIUM' | 'LOW';
export type RiskTier =
  | ConfidenceTier
  | 'SAFE'
  | 'MODERATE'
  | 'RISKY'
  | 'SPECULATIVE'
  | 'LONGSHOT';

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
  | 'UNQUALIFIED_LOW_CONFIDENCE'
  | 'UNQUALIFIED_LOW_PROBABILITY'
  | 'UNQUALIFIED_MARGINAL'
  | 'ABSTAINED_THIN_HISTORY'
  | 'ABSTAINED_NO_ODDS'
  | 'ABSTAINED_DISQUALIFIED'
  | 'ABSTAINED'
  | string;

export type MarketPeriod =
  | 'REGULAR_TIME'
  | 'FULL_TIME'
  | 'FIRST_HALF'
  | 'SECOND_HALF'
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
  | 'basketball_totals'
  | 'game_total'
  | 'home_total'
  | 'away_total'
  | 'h1_game_total'
  | 'h1_team_total'
  | string;

export interface MarketDefinition {
  code: string;
  name: string;
  category: MarketCategory;
  optionType: SupportedOptionType;
  period: MarketPeriod;
  description?: string;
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

export interface FixtureStateTagInfo {
  tag: StateTag;
  label: string;
  description: string;
  uncertaintyMultiplier?: number;
  affectedMarkets?: MarketCategory[];
  hypothesis?: string;
  impactNote?: string;
  severity?: 'low' | 'medium' | 'high';
  category?: string;
  [key: string]: any;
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
  direction: 'positive' | 'negative' | 'neutral';
  impactDescription: string;
  magnitude: number;
  [key: string]: any;
}

export interface MissingFactorFlag {
  factorCode?: FactorCode;
  factorName: string;
  reason: string;
  uncertaintyPenalty: number;
  [key: string]: any;
}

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
  freeFixturesProvider?: string | null;
  [key: string]: any;
}

export interface Team {
  id: string;
  name: string;
  shortName?: string | null;
  tla?: string | null;
  crestUrl?: string | null;
  fallbackCrestUrl?: string | null;
  logoUrl?: string | null;
  logoSource?: string | null;
  competitionId?: string | null;
  competitionCode?: string | null;
  providerTeamId?: string | null;
  storedMatchCount?: number;
  attackRating?: number;
  defenseRating?: number;
  cornerAttackRating?: number;
  disciplineRating?: number;
  sampleMatches?: number;
  isPromoted?: boolean;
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
  gamesPlayed?: number;
  avgPointsFor?: number;
  avgPointsAgainst?: number;
}

export interface VerifiedMatchOdds {
  bookmakerName?: string;
  fetchedAt?: string;
  isFresh?: boolean;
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
  totals?: Record<string, { over?: number; under?: number }>;
  [key: string]: any;
}

export interface LeagueColumnCapabilities {
  competitionCode: string;
  leagueCode?: string;
  leagueGroup?: 'UK_WITH_REF' | 'EURO_NO_REF' | 'EXTRA_GOALS_ONLY';
  hasGoals?: boolean;
  hasHalfTimeGoals: boolean;
  hasCorners: boolean;
  hasCards: boolean;
  hasShots?: boolean;
  hasReferee: boolean;
  hasOdds?: boolean;
  hasAsianHandicapPrices?: boolean;
  sampleSizeMatches?: number;
  cornersSampleSize?: number;
  cardsSampleSize?: number;
  halfTimeSampleSize?: number;
  refereeSampleSize?: number;
  minSampleMatches?: number;
  [key: string]: any;
}

export interface MultiGoalsMeta {
  scope: 'full_match' | 'home' | 'away' | 'first_half';
  minGoals?: number;
  maxGoals?: number | null;
  span?: number;
  band?: string;
  expectedTotalGoals?: number;
  last10Hits?: number;
  last10Total?: number;
  teamName?: string;
  [key: string]: any;
}

export interface GoalRunsMeta {
  scope?: 'match' | 'home' | 'away' | string;
  outcome?: string;
  streakProb?: number;
  streakLength?: number;
  homeXg?: number;
  awayXg?: number;
  totalXg?: number;
  minGoals?: number;
  maxGoals?: number | null;
  exactGoals?: number;
  direction?: 'over' | 'under' | 'exact' | 'range' | string;
  bandLabel?: string;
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
  activeMode: 'baseline' | 'h2h' | string;
  baselineProbWithoutH2H?: number;
  h2hProbWithH2H?: number;
  [key: string]: any;
}

export interface ExplanationDriverTile {
  label: string;
  value: string;
  tone?: 'positive' | 'negative' | 'neutral' | 'warn';
}

export type MarketBoardReason =
  | 'disabled by policy'
  | 'not enough history'
  | 'below the confidence threshold'
  | 'no data for this market'
  | 'excluded by market gate'
  | 'speculative line'
  | 'sanity tripwire'
  | string;

export interface MarketBoardEntry {
  marketCode: string;
  marketName: string;
  marketScope?: string;
  optionType: string;
  marketCategory: string;
  selection: string;
  calibratedProbability: number | null;
  modelProbability?: number | null;
  recommended: boolean;
  isTopPick: boolean;
  isExperimental: boolean;
  experimentalLabel?: string;
  reasonNotRecommended?: MarketBoardReason;
  confidenceTier?: ConfidenceTier;
  marketOdds?: number | null;
  deviggedProbability?: number | null;
  [key: string]: any;
}

export interface WrittenMatchAlternate {
  marketCode?: string;
  marketName?: string;
  marketScope?: string;
  optionType?: string;
  marketCategory?: string;
  selection?: string;
  label?: string;
  note?: string;
  calibratedProbability?: number;
  modelProbability?: number;
  confidenceTier?: ConfidenceTier;
  reason?: string;
  [key: string]: any;
}

export interface WrittenMatchExplanation {
  oneLineSummary: string;
  fullSummary: string;
  driverTiles?: ExplanationDriverTile[];
  marketBoard?: MarketBoardEntry[];
  alternates?: WrittenMatchAlternate[];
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
  tierLocked?: boolean;
  reasoning?: Record<string, any>;
  generatedAt?: string;
  [key: string]: any;
}

export interface Fixture {
  id: string;
  providerId?: string;
  sport?: Sport;
  competition: Competition;
  competitionId?: string;
  competitionCode?: string;
  season?: string | null;
  matchweek?: number | null;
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
  homeShots?: number | null;
  awayShots?: number | null;
  homeShotsOnTarget?: number | null;
  awayShotsOnTarget?: number | null;
  verifiedOdds?: VerifiedMatchOdds;
  writtenExplanation?: WrittenMatchExplanation;
  basketballStats?: any;
  dataSource?: string;
  lastSyncedAt?: string;
  [key: string]: any;
}

export interface FixtureContext {
  fixtureId: string;
  competitionCode: string;
  homeTeamName: string;
  awayTeamName: string;
  kickoffTime?: string;
  venue?: string | null;
  referee?: string | null;
  matchweek?: number;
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
  homeCornerSampleCount?: number;
  awayCornerSampleCount?: number;
  hasRealTeamStrength?: boolean;
  insufficientData?: boolean;
  noRecommendationReason?: string;
  stateTags?: StateTag[];
  lineupConfirmed?: boolean;
  verifiedOdds?: VerifiedMatchOdds;
  h2hModeOverride?: 'baseline' | 'h2h';
  leagueCapabilities?: LeagueColumnCapabilities;
  [key: string]: any;
}

export interface PickEvidence {
  fittedStrengths?: Record<string, any>;
  expectedValue?: number | null;
  deviggedMarketProb?: number | null;
  sampleSizes?: Record<string, any>;
  referee?: Record<string, any>;
  h2h?: Record<string, any>;
  [key: string]: any;
}

export interface PredictionExplanation {
  summary: string;
  keyReasons?: string[];
  riskWarnings?: string[];
  factorContributions?: FactorContribution[];
  missingFactors?: MissingFactorFlag[];
  [key: string]: any;
}

export interface SubstituteOption {
  marketCode: string;
  selection: string;
  probability?: number;
  reason?: string;
  [key: string]: any;
}

export interface MarketPrediction {
  id?: string;
  fixtureId?: string;
  marketCode: string;
  optionType: SupportedOptionType;
  marketCategory: MarketCategory;
  marketName: string;
  marketScope?: string;
  selection: string;
  line?: number;
  handicapLine?: number;
  period: MarketPeriod;
  settlementRule?: string;
  modelProbability: number;
  rawModelProbability?: number;
  calibratedProbability?: number;
  baselineProbability?: number;
  impliedProbability?: number;
  deviggedProbability?: number;
  edge?: number;
  expectedValue?: number;
  marketOdds?: number;
  bookmakerName?: string;
  priceSource?: string;
  fairOdds?: number;
  uncertaintySpread?: number;
  confidenceTier?: ConfidenceTier;
  riskTier?: RiskTier;
  modelConfidence?: ModelConfidence;
  qualificationStatus: QualificationStatus;
  isTopPick?: boolean;
  isValidated?: boolean;
  isSpeculative?: boolean;
  sanityTripwire?: boolean;
  rankingScore?: number;
  abstainReason?: string;
  headlineSelectionReason?: string;
  plainEnglishReason?: string;
  experimentalLabel?: string;
  multiGoalsMeta?: MultiGoalsMeta;
  goalRunsMeta?: GoalRunsMeta;
  evidence?: PickEvidence;
  explanation?: PredictionExplanation;
  settlementStatus?: SettlementStatus;
  actualStatValue?: number | string | null;
  lineComparisonText?: string | null;
  h2hWeightApplied?: number;
  h2hConflictDetected?: boolean;
  h2hConflictReason?: string;
  h2hEffectLine?: string;
  baselineProbabilityWithoutH2H?: number;
  h2hAdjustedProbability?: number;
  lowerVarianceSubstitute?: SubstituteOption | null;
  [key: string]: any;
}

export type ModelConfidence = ConfidenceTier | 'VERY_HIGH' | 'SPECULATIVE' | string;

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
  position: 'GK' | 'DF' | 'MF' | 'FW' | string;
  jerseyNumber?: number;
  isStarter?: boolean;
  isKeyPlayer?: boolean;
  isCaptain?: boolean;
  minutesPlayed?: number;
  goals?: number;
  assists?: number;
  status?: 'fit' | 'injured' | 'suspended' | 'doubtful' | string;
}

export interface TeamLineup {
  teamId?: string;
  teamName: string;
  formation?: string;
  status?: 'predicted' | 'confirmed' | string;
  starters: LineupPlayer[];
  bench?: LineupPlayer[];
  confirmed?: boolean;
  fetchedAt?: string;
  updatedAt?: string;
}

export interface LineupComparison {
  homeKeyMissing?: string[];
  awayKeyMissing?: string[];
  homeStrengthDelta?: number;
  awayStrengthDelta?: number;
  summary?: string;
  [key: string]: any;
}

export interface FixtureLineupState {
  fixtureId: string;
  status: 'confirmed' | 'expected' | 'unavailable' | string;
  homeLineup?: TeamLineup;
  awayLineup?: TeamLineup;
  comparison?: LineupComparison;
  confirmedAt?: string;
  [key: string]: any;
}

export interface PickRevisionRecord {
  id?: string;
  fixtureId: string;
  timestamp?: string;
  previousPick?: string;
  newPick?: string;
  reason?: string;
  previousProbability?: number;
  newProbability?: number;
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
  | 'balanced_competitive'
  | string;

export interface GoalMarginDistribution {
  homeWinBy1?: number;
  homeWinBy2Plus?: number;
  draw?: number;
  awayWinBy1?: number;
  awayWinBy2Plus?: number;
  [key: string]: any;
}

export interface AttackingDefendingMatchup {
  homeAttackVsAwayDefense?: number;
  awayAttackVsHomeDefense?: number;
  summary?: string;
  [key: string]: any;
}

export interface SituationalPatternInsight {
  code?: string;
  title?: string;
  name?: string;
  category?: string;
  description: string;
  impact?: string;
  [key: string]: any;
}

export interface SimilarFixturesComparison {
  sampleCount?: number;
  similarMatchesCount?: number;
  similarMatches?: Array<Record<string, any>>;
  marketHitRate?: number;
  marketSampleSize?: number;
  ci95?: [number, number];
  divergenceFromModel?: number;
  divergenceWarning?: boolean;
  summary?: string;
  matches?: Array<Record<string, any>>;
  [key: string]: any;
}

export interface PlayerContribution {
  playerId?: string;
  playerName: string;
  teamName?: string;
  goals?: number;
  assists?: number;
  xgShare?: number;
  importanceScore?: number;
  [key: string]: any;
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
  monochromeMode?: boolean;
  [key: string]: any;
}
