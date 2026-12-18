import type { ConfidenceTier, Sport } from '@/types';
import type { AccountTierId, SlipBuildStyle, SlipRiskLevel } from '@/lib/tiers';

export type SlipDayFilter = 'today' | 'tomorrow';
export type SlipSportFilter = 'football' | 'basketball' | 'all';
export type SlipOddsBasis = 'real' | 'model_fair';
export type SlipMinTierFilter = 'HIGH' | 'MEDIUM';
export type SlipSelectionMode = 'auto' | 'builder' | 'fixtures';
export type SlipVariantKey = 'safest' | 'balanced' | 'best_odds_fit' | 'max_odds';
export type SlipProbabilitySourceType = 'model_estimate';
export type SlipCalibrationStatus =
  | 'calibrated'
  | 'uncalibrated_small_sample';

export type SlipOddsBandId =
  | '1.5_to_2.5'
  | '2.5_to_4.5'
  | '4.5_to_10'
  | '10_to_50'
  | '50_plus'
  | string;

export type SlipApiErrorCode =
  | 'AUTH_REQUIRED'
  | 'TIER_LIMIT'
  | 'TIER_DAILY_LIMIT_REACHED'
  | 'TIER_TARGET_RESTRICTED'
  | 'TIER_STYLE_RESTRICTED'
  | 'DAILY_LIMIT'
  | 'NO_FRESH_PRICES'
  | 'NO_VALID_COMBINATION'
  | 'TIMEOUT'
  | 'SERVER_ERROR'
  | 'INVALID_REQUEST';

export type SlipMarketGroupKey =
  | 'goal_runs'
  | 'multi_goals'
  | 'handicap'
  | 'double_chance'
  | 'btts'
  | 'corners'
  | 'cards'
  | 'halves'
  | 'match_result'
  | 'total_goals'
  | 'basketball_totals';

export const SLIP_MARKET_OPTIONS: Array<{
  key: SlipMarketGroupKey;
  label: string;
  sport: 'football' | 'basketball';
}> = [
  { key: 'double_chance', label: 'Double chance', sport: 'football' },
  { key: 'total_goals', label: 'Total goals', sport: 'football' },
  { key: 'btts', label: 'Both teams to score', sport: 'football' },
  { key: 'match_result', label: 'Match result & DNB', sport: 'football' },
  { key: 'handicap', label: 'Handicaps', sport: 'football' },
  { key: 'multi_goals', label: 'Multi goals', sport: 'football' },
  { key: 'corners', label: 'Corners', sport: 'football' },
  { key: 'cards', label: 'Cards & bookings', sport: 'football' },
  { key: 'halves', label: 'Halves', sport: 'football' },
  { key: 'goal_runs', label: 'Goal runs (Experimental)', sport: 'football' },
  { key: 'basketball_totals', label: 'Basketball totals', sport: 'basketball' },
];

export interface SlipBookmakerQuote {
  bookmaker: string;
  decimalOdds: number;
  observedAt: string | null;
  ageMinutes: number | null;
  ageLabel: string;
  isConsensus?: boolean;
}

export interface SlipFixturesPickRef {
  marketCode: string;
  marketName: string;
  selection: string;
  line: number | null;
  calibratedProbability: number;
  confidenceTier: ConfidenceTier;
}

export interface SlipCandidateLeg {
  matchId: string;
  sport: Sport;
  matchLabel: string;
  homeTeamId: string;
  awayTeamId: string;
  homeTeamName: string;
  awayTeamName: string;
  competitionId: string;
  competitionCode: string;
  competitionName: string;
  kickoffTime: string;
  marketCode: string;
  marketGroup: SlipMarketGroupKey;
  marketScope: string;
  marketName: string;
  selection: string;
  line: number | null;
  decimalOdds: number;
  oddsSourceType: 'real_bookmaker' | 'model_fair';
  bookmakerName: string;
  observedAt: string | null;
  priceAgeMinutes: number | null;
  priceAgeLabel: string;
  calibratedProbability: number;
  modelProbability?: number;
  fairProbability?: number | null;
  overround?: number | null;
  probabilitySource?: SlipProbabilitySourceType;
  probabilitySourceLabel?: string;
  impliedProbability: number | null;
  marketEdge: number | null;
  expectedValue: number | null;
  confidenceTier: ConfidenceTier;
  isTopPick: boolean;
  isAlternate?: boolean;
  alternateReason?: string | null;
  isRecommendedByFixtures?: boolean;
  isSpeculative?: boolean;
  isExperimental: boolean;
  passedBacktest?: boolean;
  scorecardChecksPassed?: number | null;
  scorecardTotalChecks?: number | null;
  rankingScore?: number | null;
  fixturesPickRef?: SlipFixturesPickRef | null;
  liftOverBaseRate?: number | null;
  isBold: boolean;
  isUltraShort?: boolean;
  isAddedBoldLeg?: boolean;
  sampleMatchesCount: number;
  isThinHistory: boolean;
  highUncertainty: boolean;
  teamNewsLowered: boolean;
  teamNewsNote: string | null;
  oneLineWhy: string;
  bookmakerQuotes: SlipBookmakerQuote[];
  bestQuoteApplied: boolean;
  uncertaintySpread?: number | null;
}

export interface BuiltSlip {
  slipId: string;
  rank: number;
  style: SlipBuildStyle;
  riskLevel: SlipRiskLevel;
  minTier: SlipMinTierFilter;
  legs: SlipCandidateLeg[];
  legsCount: number;
  combinedOdds: number;
  rawJointProbability: number;
  correlationAdjustedProbability: number;
  correlationMultiplier: number;
  correlationBreakdownText: string;
  combinedProbability: number;
  estimatedHitChancePct: number;
  hitChanceRangePct: [number, number];
  jointFairProbability: number;
  impliedOddsProbability: number;
  totalMarginCostPct: number;
  totalOverroundAvg: number | null;
  marginBreakdownText: string;
  isBestForTarget: boolean;
  calibrationFactor: number;
  calibrationStatus: SlipCalibrationStatus;
  calibrationSampleSize: number;
  calibrationMessage: string | null;
  penaltiesApplied: string[];
  targetOdds: number;
  targetDeltaPct: number;
  targetProximityLabel: string;
  isClosestFallback: boolean;
  closestLabel: string | null;
  closestWarningText: string | null;
  winFrequencyNote: string | null;
  lotteryWarning: string | null;
  bookmakerCapNote: string | null;
  boldLegsAddedCount: number;
  boldDeltaText: string | null;
  bandTradeoffText: string | null;
  includesModelFairOdds: boolean;
  modelFairWarning: string | null;
  averageMarketEdge: number | null;
  weakestLegMatchId: string;
  weakestLegMarketCode: string;
  weakestLegLabel: string;
  variant: SlipVariantKey;
  variantLabel: 'Safest' | 'Balanced' | 'Max odds';
  firstKickoffUtc: string;
  locksAtText: string;
  startsSoonNotice: string | null;
  summaryLine: string;
  mutationDelta: {
    action: 'make_safer' | 'push_odds_up' | string;
    beforeHitChancePct: number;
    afterHitChancePct: number;
    beforeOdds: number;
    afterOdds: number;
    fromLabel: string;
    toLabel: string;
  } | null;
  independenceNote: string;
  honestNotice: string;
  responsibleFooter: string;
  createdAt: string;
}

export interface SlipVariantTabEntry {
  variant: SlipVariantKey;
  label: string;
  slip: BuiltSlip | null;
  unavailableReason?: string | null;
}

export interface SlipLegCountOption {
  legsCount: 1 | 2 | 3 | 4;
  label?: string;
  slip: BuiltSlip | null;
  isBest?: boolean;
  reasonIfUnavailable?: string | null;
  reasonUnavailable?: string | null;
}

export interface SlipCalibrationLegRow {
  legsCount: number;
  sampleSlips: number;
  distinctDates?: number;
  predictedHitRatePct?: number;
  actualHitRatePct?: number;
  diffPctPoints?: number;
  wonSlips?: number;
  predictedAvgProb?: number;
  realisedHitRate?: number;
  calibrationFactor: number;
  calibrationStatus?: SlipCalibrationStatus;
  status?: SlipCalibrationStatus;
}

export interface SlipCalibrationBandRow {
  legsCount?: number;
  probBandLabel?: string;
  bandLabel?: string;
  sampleSlips: number;
  predictedHitRatePct?: number;
  actualHitRatePct?: number;
  wonSlips?: number;
  predictedAvgProb?: number;
  realisedHitRate?: number;
}

export interface SlipCalibrationTable {
  generatedAt: string;
  method?: string;
  minSampleThreshold?: number;
  minDaysThreshold?: number;
  totalSettledPicksUsed?: number;
  totalSimulatedSlips: number;
  distinctMatchdays: number;
  byLegCount: SlipCalibrationLegRow[];
  byLegAndBand?: SlipCalibrationBandRow[];
  byProbabilityBand?: SlipCalibrationBandRow[];
}

export interface SlipBuildRequest {
  targetOdds: number;
  day: SlipDayFilter;
  sport: SlipSportFilter;
  competitionIds: string[];
  markets: SlipMarketGroupKey[];
  maxLegs: number;
  style: SlipBuildStyle;
  riskLevel: SlipRiskLevel;
  minTier: SlipMinTierFilter;
  oddsBasis: SlipOddsBasis;
  selectionMode?: SlipSelectionMode;
  maxPriceAgeMinutes?: number;
}

export interface SlipBuildDiagnostics {
  fixturesScanned: number;
  upcomingFixtures: number;
  qualifiedMatches: number;
  candidateLegs: number;
  realPricedLegs: number;
  modelFairLegs: number;
  rejectedStalePrices: number;
  rejectedFlaggedExplanations: number;
  rejectedAbstainedOrThin: number;
  rejectedLowOddsOrProb: number;
  searchDurationMs: number;
  realPricedMatches: number;
  modelFairAvailableMatches: number;
  latestOddsObservedAt: string | null;
  eligibleAfterRiskAndTier?: number;
  rejectedByRiskOrTier?: number;
  combinationsInBand?: number;
  usedClosestFallback?: boolean;
  maxReachableOdds?: number | null;
  maxReachableLegs?: number;
  maxReachableMessage?: string | null;
  emptyReasonCode?: string | null;
  canSuggestModelFair?: boolean;
  timedOut?: boolean;
  cacheHit?: boolean;
  [key: string]: any;
}

export interface SlipModeExpectationSummary {
  riskLevel: SlipRiskLevel;
  label: string;
  minLegProbPct: number;
  maxLegs: number;
  ceilingPct: number;
  ceilingText: string;
  predictedHitChancePct: number | null;
  reachableInBand: boolean;
}

export interface SlipAbGateStatus {
  oddsBand?: SlipOddsBandId | string;
  bandId?: SlipOddsBandId;
  bandLabel?: string;
  sampleSize?: number;
  passesGate?: boolean;
  statusLabel?: string;
  gated?: boolean;
  useBuilder?: boolean;
  servedVariant?: 'builder' | 'control';
  builderHitRatePct?: number | null;
  controlHitRatePct?: number | null;
  samplePairs?: number;
  reason?: string;
  [key: string]: any;
}

export interface SlipAbBandStat {
  oddsBand?: string;
  bandId?: SlipOddsBandId;
  bandLabel?: string;
  minOdds?: number;
  maxOdds?: number | null;
  sampleSize?: number;
  builderWon?: number;
  controlWon?: number;
  settledPairs?: number;
  builderWins?: number;
  controlWins?: number;
  builderHitRatePct: number | null;
  controlHitRatePct: number | null;
  builderPredictedPct?: number | null;
  controlPredictedPct?: number | null;
  diffPctPoints?: number | null;
  ci90LowerPctPoints?: number | null;
  ci90UpperPctPoints?: number | null;
  passesGate?: boolean;
  statusLabel?: string;
  deltaPct?: number | null;
}

export type SlipAbBandStats = SlipAbBandStat;

export interface SlipAbComparisonSummary {
  windowDays?: number;
  minSamplePerBand?: number;
  totalSettledComparisons?: number;
  bands?: SlipAbBandStats[];
  totalPairs?: number;
  settledPairs?: number;
  builderWins?: number;
  controlWins?: number;
  builderHitRatePct?: number | null;
  controlHitRatePct?: number | null;
  byBand?: SlipAbBandStat[];
  recommendationNote?: string;
  generatedAt?: string;
  [key: string]: any;
}

export interface SlipBuildResponse {
  slips: BuiltSlip[];
  variantSlips?: SlipVariantTabEntry[];
  fixtureAlternatives: Record<string, SlipCandidateLeg[]>;
  bestByLegCount?: SlipLegCountOption[];
  bandTradeoffText?: string | null;
  modeExpectations: SlipModeExpectationSummary[];
  boldCandidates: SlipCandidateLeg[];
  emptyMessage: string | null;
  noticeMessage: string | null;
  errorCode: SlipApiErrorCode | null;
  request: SlipBuildRequest;
  diagnostics: SlipBuildDiagnostics;
  calibrationTableSummary: {
    generatedAt: string;
    totalSimulatedSlips: number;
    distinctMatchdays: number;
    byLegCount: SlipCalibrationLegRow[];
  };
  quota: {
    tier: AccountTierId;
    isAdmin: boolean;
    dailyBuildLimit: number | null;
    buildsUsedToday: number;
    buildsRemainingToday: number | null;
    maxTargetOdds: number;
    allowedStyles: SlipBuildStyle[];
    bestPriceComparison: boolean;
  };
  abGate?: SlipAbGateStatus;
  abComparison?: SlipAbComparisonSummary | null;
  generatedAt: string;
}

export interface DailySlipLegRecord {
  matchId: string;
  sport: Sport;
  matchLabel: string;
  competitionId: string;
  competitionCode: string;
  competitionName: string;
  kickoffTime: string;
  marketCode: string;
  marketScope?: string;
  marketName: string;
  selection: string;
  line: number | null;
  decimalOdds: number;
  oddsSourceType: 'real_bookmaker' | 'model_fair';
  bookmakerName: string;
  priceAgeLabel: string;
  calibratedProbability: number;
  probabilitySourceLabel?: string;
  confidenceTier: ConfidenceTier;
  isTopPick?: boolean;
  isAlternate?: boolean;
  alternateReason?: string | null;
  isSpeculative?: boolean;
  isExperimental?: boolean;
  passedBacktest?: boolean;
  fixturesPickRef?: SlipFixturesPickRef | null;
  targetOdds?: number;
  oneLineWhy: string;
  legStatus: 'PENDING' | 'WON' | 'LOST' | 'PUSH' | 'VOID';
  settledScore?: string | null;
  pickUpdated?: boolean;
  fixturesCurrentSelection?: string;
  fixturesCurrentProb?: number | null;
  [key: string]: any;
}

export interface DailySlipRecordRow {
  id: string;
  recordSource: 'built_slip' | 'daily_preset';
  recordDate: string;
  targetOdds: number;
  style: SlipBuildStyle | string;
  oddsBasis: SlipOddsBasis;
  combinedOdds: number;
  combinedProbability: number;
  rawJointProbability: number | null;
  totalMarginCostPct: number | null;
  settledOdds: number | null;
  status: 'PENDING' | 'WON' | 'LOST' | 'VOID';
  legsCount: number;
  activeLegsCount: number;
  voidedLegsCount: number;
  rankIndex?: number;
  bandId?: string;
  legs: DailySlipLegRecord[];
  createdAt: string;
  firstKickoffUtc: string;
  settledAt: string | null;
}

export interface DailyBestBacktestRow {
  n: number;
  settledPicks: number;
  wonPicks: number;
  lostPicks?: number;
  picksTotal?: number;
  activeDays?: number;
  totalMatchdays?: number;
  picksPerDay?: number;
  hitRatePct: number | null;
  avgProbPct?: number | null;
  avgLiftPctPoints?: number | null;
  brierScore?: number | null;
  ci90LowerPct?: number;
  ci90UpperPct?: number;
  hiddenSmallSample?: boolean;
  [key: string]: any;
}

export interface DailyBestPick {
  rank?: number;
  matchId: string;
  sport: Sport;
  matchLabel: string;
  competitionId: string;
  competitionCode: string;
  competitionName: string;
  kickoffTime: string;
  marketCode: string;
  marketGroup?: SlipMarketGroupKey | string;
  marketScope?: string;
  marketName: string;
  selection: string;
  line: number | null;
  calibratedProbability: number;
  confidenceTier: ConfidenceTier;
  decimalOdds: number | null;
  oddsSourceType?: 'real_bookmaker' | 'model_fair' | 'model_estimate' | string;
  bookmakerName?: string | null;
  priceAgeLabel?: string | null;
  liftOverBaseRate?: number | null;
  oneLineWhy: string;
  [key: string]: any;
}

export interface DailyBestResponse {
  recordDate?: string;
  defaultN?: number;
  selectedN?: number;
  bestN?: number;
  totalQualifyingToday?: number;
  topN?: number;
  sport?: SlipSportFilter;
  picks: DailyBestPick[];
  backtestRows?: DailyBestBacktestRow[];
  oosWindowLabel?: string;
  oosMatchdays?: number;
  savedRecordId?: string | null;
  savedToRecord?: boolean;
  emptyMessage?: string | null;
  totalEligibleCount?: number;
  backtestSummary?: any;
  generatedAt?: string;
  [key: string]: any;
}

export interface SlipCalibrationOverTimePoint {
  date: string;
  totalSlips: number;
  settledSlips: number;
  wonSlips: number;
  predictedHitRatePct: number;
  realisedHitRatePct: number | null;
  cumPredictedHitRatePct: number;
  cumRealisedHitRatePct: number | null;
}

export interface SlipRecordSummary {
  totalSlips: number;
  builtSlipsCount: number;
  dailyPresetCount: number;
  settledSlips: number;
  wonSlips: number;
  lostSlips: number;
  voidSlips: number;
  pendingSlips: number;
  hitRatePct: number | null;
  predictedAvgHitRatePct: number | null;
  settledPredictedAvgHitRatePct: number | null;
  realisedVsPredictedOverTime: SlipCalibrationOverTimePoint[];
  smallSampleThreshold: number;
  isSmallSample: boolean;
  smallSampleCaveat: string;
  records: DailySlipRecordRow[];
  abComparison?: SlipAbComparisonSummary | null;
  generatedAt: string;
}
