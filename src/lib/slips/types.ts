import type { SlipBuildStyle, SlipRiskLevel, AccountTierId } from '@/lib/tiers';

export type SlipDayFilter = 'today' | 'tomorrow';
export type SlipSportFilter = 'football' | 'basketball' | 'all';
export type SlipOddsBasis = 'real' | 'model_fair';
export type SlipMinTierFilter = 'MEDIUM' | 'HIGH';

export type SlipMarketGroupKey =
  | 'match_result'
  | 'double_chance'
  | 'total_goals'
  | 'btts'
  | 'handicap'
  | 'multi_goals'
  | 'goal_runs'
  | 'corners'
  | 'cards'
  | 'halves'
  | 'basketball_totals';

export interface SlipMarketOptionMeta {
  key: SlipMarketGroupKey;
  label: string;
  sport: 'football' | 'basketball';
}

export const SLIP_MARKET_OPTIONS: SlipMarketOptionMeta[] = [
  { key: 'match_result', label: 'Match result (1X2)', sport: 'football' },
  { key: 'double_chance', label: 'Double chance', sport: 'football' },
  { key: 'total_goals', label: 'Total goals', sport: 'football' },
  { key: 'btts', label: 'Both teams to score', sport: 'football' },
  { key: 'handicap', label: 'Handicap', sport: 'football' },
  { key: 'multi_goals', label: 'Multi goals', sport: 'football' },
  { key: 'goal_runs', label: 'Goal runs (Experimental)', sport: 'football' },
  { key: 'corners', label: 'Corners', sport: 'football' },
  { key: 'cards', label: 'Cards', sport: 'football' },
  { key: 'halves', label: 'Halves', sport: 'football' },
  { key: 'basketball_totals', label: 'Basketball totals', sport: 'basketball' },
];

export interface SlipBookmakerQuote {
  bookmaker: string;
  decimalOdds: number;
  observedAt: string | null;
  ageMinutes: number | null;
  ageLabel: string;
  isConsensus: boolean;
  derivedFrom1X2?: boolean;
  isStalePrice?: boolean;
  isStale?: boolean;
}

export type SlipProbabilitySourceType =
  | 'demargined_market'
  | 'demargined_plus_stacker'
  | 'model_estimate';

export interface SlipCandidateLeg {
  matchId: string;
  sport: 'football' | 'basketball';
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
  marketScope?: string;
  marketName: string;
  selection: string;
  line: number | null;
  decimalOdds: number;
  oddsSourceType: 'real_bookmaker' | 'model_fair';
  oddsSourceLabel?: 'Bookmaker price' | 'Fair odds (no live price)';
  minimumRequiredOdds?: number | null;
  derivedFrom1X2?: boolean;
  isStalePrice?: boolean;
  bookmakerName: string;
  observedAt: string | null;
  priceAgeMinutes: number | null;
  priceAgeLabel: string;
  calibratedProbability: number;
  modelProbability?: number;
  liftOverBaseRate?: number | null;
  fairProbability?: number | null;
  overround?: number | null;
  probabilitySource?: SlipProbabilitySourceType;
  probabilitySourceLabel?: string;
  impliedProbability: number | null;
  marketEdge: number | null;
  expectedValue: number | null;
  confidenceTier: 'HIGH' | 'MEDIUM' | 'LOW';
  isTopPick?: boolean;
  isAlternate?: boolean;
  alternateReason?: string | null;
  isRecommendedByFixtures?: boolean;
  isSpeculative?: boolean;
  isExperimental?: boolean;
  passedBacktest?: boolean;
  scorecardChecksPassed?: number | null;
  scorecardTotalChecks?: number | null;
  rankingScore?: number | null;
  fixturesPickRef?: {
    marketCode: string;
    marketName: string;
    selection: string;
    line: number | null;
    calibratedProbability: number;
    confidenceTier: 'HIGH' | 'MEDIUM' | 'LOW';
  } | null;
  isBold?: boolean;
  isAddedBoldLeg?: boolean;
  isUltraShort?: boolean;
  sampleMatchesCount?: number;
  isThinHistory?: boolean;
  highUncertainty?: boolean;
  teamNewsLowered: boolean;
  teamNewsNote: string | null;
  oneLineWhy: string;
  bookmakerQuotes: SlipBookmakerQuote[];
  bestQuoteApplied?: boolean;
  uncertaintySpread?: number | null;
}

export type SlipCalibrationStatus = 'calibrated' | 'uncalibrated_small_sample';

export interface SlipCalibrationLegRow {
  legsCount: number;
  sampleSlips: number;
  distinctDates: number;
  predictedHitRatePct: number;
  actualHitRatePct: number;
  diffPctPoints: number;
  calibrationFactor: number;
  status: SlipCalibrationStatus;
}

export interface SlipCalibrationBandRow {
  legsCount: number;
  probBandLabel: string;
  sampleSlips: number;
  predictedHitRatePct: number;
  actualHitRatePct: number;
}

export interface SlipCalibrationTable {
  generatedAt: string;
  method: string;
  minSampleThreshold: number;
  minDaysThreshold: number;
  totalSettledPicksUsed: number;
  totalSimulatedSlips: number;
  distinctMatchdays: number;
  byLegCount: SlipCalibrationLegRow[];
  byLegAndBand: SlipCalibrationBandRow[];
}

export interface SlipLegCountOption {
  legsCount: 1 | 2 | 3 | 4;
  slip: BuiltSlip | null;
  isBest: boolean;
  reasonIfUnavailable?: string;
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
  jointFairProbability: number;
  impliedOddsProbability: number;
  totalMarginCostPct: number;
  totalOverroundAvg: number | null;
  marginBreakdownText: string;
  isBestForTarget?: boolean;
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
  closestWarningText?: string | null;
  winFrequencyNote: string | null;
  lotteryWarning: string | null;
  bookmakerCapNote: string | null;
  boldLegsAddedCount?: number;
  boldDeltaText?: string | null;
  bandTradeoffText?: string | null;
  includesModelFairOdds: boolean;
  isBookable: boolean;
  oddsSourceLabel: 'Bookmaker price' | 'Fair odds (no live price)';
  fairTotalOdds: number | null;
  modelFairWarning: string | null;
  averageMarketEdge: number | null;
  weakestLegMatchId: string;
  weakestLegMarketCode: string;
  weakestLegLabel?: string;
  variant?: 'safest' | 'balanced' | 'max_odds';
  variantLabel?: 'Safest' | 'Balanced' | 'Max odds';
  hitChanceRangePct?: [number, number];
  bandId?: '1.50_to_1.55' | '1.55_to_1.60' | null;
  firstKickoffUtc?: string;
  locksAtText?: string;
  startsSoonNotice?: string | null;
  summaryLine?: string;
  mutationDelta?: {
    action: 'make_safer' | 'push_odds_up';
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

export type SlipSelectionMode = 'auto' | 'builder' | 'fixtures';

export type SlipOddsBandId =
  | '1.50_to_1.55'
  | '1.5_to_2.5'
  | '2.5_to_4.5'
  | '4.5_to_10'
  | '10_to_50'
  | '50_plus';

export interface SlipBandRecordCard {
  bandId: string;
  bandLabel: string;
  slips: number;
  settledSlips: number;
  hits: number;
  hitRatePct: number | null;
  sampleSize: number;
  ci90LowerPct: number | null;
  ci90UpperPct: number | null;
  hiddenSmallSample: boolean;
}

export interface DailyBestBacktestRow {
  n: number;
  settledPicks: number;
  wonPicks: number;
  lostPicks: number;
  picksTotal: number;
  activeDays: number;
  totalMatchdays: number;
  picksPerDay: number;
  hitRatePct: number | null;
  ci90LowerPct: number | null;
  ci90UpperPct: number | null;
  hiddenSmallSample: boolean;
}

export interface DailyBestPick {
  matchId: string;
  sport: 'football' | 'basketball';
  matchLabel: string;
  competitionId: string;
  competitionCode: string;
  competitionName: string;
  kickoffTime: string;
  marketCode: string;
  marketGroup: SlipMarketGroupKey;
  marketScope?: string;
  marketName: string;
  selection: string;
  line: number | null;
  calibratedProbability: number;
  liftOverBaseRate: number;
  confidenceTier: 'HIGH' | 'MEDIUM';
  decimalOdds: number | null;
  oddsSourceType: 'real_bookmaker' | 'model_estimate';
  bookmakerName: string | null;
  priceAgeLabel: string | null;
  oneLineWhy: string;
}

export interface DailyBestResponse {
  recordDate: string;
  defaultN: number;
  selectedN: number;
  bestN: number;
  totalQualifyingToday: number;
  picks: DailyBestPick[];
  backtestRows: DailyBestBacktestRow[];
  oosWindowLabel: string;
  oosMatchdays: number;
  savedRecordId: string | null;
  savedToRecord: boolean;
  emptyMessage: string | null;
}

export interface SlipAbBandStats {
  bandId: SlipOddsBandId;
  bandLabel: string;
  minOdds: number;
  maxOdds: number | null;
  sampleSize: number;
  builderWon: number;
  controlWon: number;
  builderHitRatePct: number | null;
  controlHitRatePct: number | null;
  diffPctPoints: number | null;
  ci90LowerPctPoints: number | null;
  ci90UpperPctPoints: number | null;
  passesGate: boolean;
  reverted: boolean;
  servedVariant: 'builder' | 'control';
  statusLabel: string;
}

export interface SlipAbComparisonSummary {
  windowDays: number;
  minSamplePerBand: number;
  totalSettledComparisons: number;
  bands: SlipAbBandStats[];
  generatedAt: string;
}

export interface SlipAbGateStatus {
  bandId: SlipOddsBandId;
  bandLabel: string;
  sampleSize: number;
  passesGate: boolean;
  reverted: boolean;
  servedVariant: 'builder' | 'control';
  statusLabel: string;
}

export interface SlipBuildRequest {
  targetOdds: number;
  bandId?: '1.50_to_1.55' | '1.55_to_1.60' | null;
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

export type SlipEmptyReasonCode =
  | 'NO_UPCOMING_GAMES'
  | 'NO_QUALIFIED_MATCHES'
  | 'NO_REAL_PRICES'
  | 'NO_COMBINATIONS_IN_BAND'
  | 'FEWER_THAN_TWO_ELIGIBLE';

export interface SlipBuildDiagnostics {
  fixturesScanned: number;
  upcomingFixtures: number;
  qualifiedMatches: number;
  candidateLegs: number;
  eligibleAfterRiskAndTier?: number;
  realPricedLegs: number;
  modelFairLegs: number;
  rejectedStalePrices: number;
  rejectedFlaggedExplanations: number;
  rejectedAbstainedOrThin: number;
  rejectedByRiskOrTier?: number;
  rejectedLowOddsOrProb?: number;
  searchDurationMs: number;
  realPricedMatches?: number;
  modelFairAvailableMatches?: number;
  combinationsInBand?: number;
  usedClosestFallback?: boolean;
  maxReachableOdds?: number | null;
  maxReachableLegs?: number;
  maxReachableMessage?: string | null;
  emptyReasonCode?: SlipEmptyReasonCode | null;
  canSuggestModelFair?: boolean;
  latestOddsObservedAt?: string | null;
  timedOut?: boolean;
  partialResults?: boolean;
  cacheHit?: boolean;
}

export type SlipApiErrorCode =
  | 'TIMEOUT'
  | 'NO_FRESH_PRICES'
  | 'NO_VALID_COMBINATION'
  | 'SERVER_ERROR'
  | 'TIER_DAILY_LIMIT_REACHED'
  | 'TIER_TARGET_RESTRICTED'
  | 'TIER_STYLE_RESTRICTED'
  | 'TIER_RESTRICTED';

export type SlipVariantKey = 'safest' | 'balanced' | 'max_odds';

export interface SlipVariantTabEntry {
  variant: SlipVariantKey;
  label: 'Safest' | 'Balanced' | 'Max odds';
  slip: BuiltSlip | null;
  unavailableReason?: string | null;
}

export interface SlipBuildResponse {
  slips: BuiltSlip[];
  variantSlips?: SlipVariantTabEntry[];
  fixtureAlternatives?: Record<string, SlipCandidateLeg[]>;
  bestByLegCount?: SlipLegCountOption[];
  bandTradeoffText?: string | null;
  modeExpectations?: SlipModeExpectationSummary[];
  boldCandidates?: SlipCandidateLeg[];
  emptyMessage: string | null;
  noticeMessage?: string | null;
  errorCode?: SlipApiErrorCode | null;
  request: SlipBuildRequest;
  diagnostics: SlipBuildDiagnostics;
  calibrationTableSummary?: {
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
    allowedStyles: SlipRiskLevel[];
    bestPriceComparison: boolean;
  };
  abGate?: SlipAbGateStatus;
  abComparison?: SlipAbComparisonSummary;
  dailyBest?: DailyBestResponse;
  bandRecords?: SlipBandRecordCard[];
  generatedAt: string;
}

export interface DailySlipLegRecord {
  matchId: string;
  sport: 'football' | 'basketball';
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
  oddsSourceLabel?: 'Bookmaker price' | 'Fair odds (no live price)';
  minimumRequiredOdds?: number | null;
  derivedFrom1X2?: boolean;
  isStalePrice?: boolean;
  bookmakerName: string;
  priceAgeLabel: string;
  calibratedProbability: number;
  probabilitySourceLabel?: string;
  confidenceTier: 'HIGH' | 'MEDIUM' | 'LOW';
  isTopPick?: boolean;
  isAlternate?: boolean;
  alternateReason?: string | null;
  isSpeculative?: boolean;
  isExperimental?: boolean;
  passedBacktest?: boolean;
  pickUpdated?: boolean;
  fixturesCurrentSelection?: string | null;
  fixturesCurrentProb?: number | null;
  fixturesPickRef?: SlipCandidateLeg['fixturesPickRef'];
  targetOdds?: number;
  oneLineWhy: string;
  legStatus: 'PENDING' | 'WON' | 'LOST' | 'VOID' | 'PUSH';
  settledScore?: string | null;
}

export interface DailySlipRecordRow {
  id: string;
  recordSource?: 'daily_preset' | 'built_slip';
  recordDate: string;
  targetOdds: number;
  rankIndex?: number;
  bandId?: string | null;
  style: SlipBuildStyle | 'daily_best';
  oddsBasis: SlipOddsBasis;
  combinedOdds: number;
  combinedProbability: number;
  rawJointProbability?: number | null;
  totalMarginCostPct?: number | null;
  settledOdds: number | null;
  status: 'PENDING' | 'WON' | 'LOST' | 'VOID';
  legsCount: number;
  activeLegsCount: number;
  voidedLegsCount: number;
  legs: DailySlipLegRecord[];
  createdAt: string;
  firstKickoffUtc: string;
  settledAt: string | null;
}

export interface SlipCalibrationOverTimePoint {
  date: string;
  totalSlips: number;
  settledSlips: number;
  wonSlips: number;
  predictedHitRatePct: number;
  realisedHitRatePct: number | null;
  cumPredictedHitRatePct: number | null;
  cumRealisedHitRatePct: number | null;
}

export interface SlipRecordSummary {
  totalSlips: number;
  builtSlipsCount?: number;
  dailyPresetCount?: number;
  settledSlips: number;
  wonSlips: number;
  lostSlips: number;
  voidSlips: number;
  pendingSlips: number;
  hitRatePct: number | null;
  predictedAvgHitRatePct: number | null;
  settledPredictedAvgHitRatePct?: number | null;
  realisedVsPredictedOverTime?: SlipCalibrationOverTimePoint[];
  smallSampleThreshold: number;
  isSmallSample: boolean;
  smallSampleCaveat: string;
  records: DailySlipRecordRow[];
  bandRecords?: SlipBandRecordCard[];
  abComparison?: SlipAbComparisonSummary;
  generatedAt: string;
}
