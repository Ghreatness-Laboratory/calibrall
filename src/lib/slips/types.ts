import type { SlipRiskLevel } from '@/lib/tiers';
export type SlipSportFilter = 'all' | 'football' | 'basketball';
export type SlipDayFilter = 'ALL' | 'today' | 'tomorrow' | 'weekend' | 'next_7_days' | string;
export type SlipOddsBasis = 'real' | 'model_fair' | 'blended';
export type SlipMinTierFilter = 'HIGH' | 'MEDIUM' | 'ALL';
export type SlipSelectionMode = 'auto' | 'manual' | 'fixtures' | 'fixtures_only' | 'builder';
export type SlipVariantKey = 'builder' | 'control' | 'safest' | 'balanced' | 'bold' | string;
export type SlipOddsBandId = 'low' | 'mid' | 'high' | 'extreme' | string;
export interface SlipLegCountOption {
  legsCount: 1 | 2 | 3 | 4;
  slip: BuiltSlip;
  isBest?: boolean;
  [key: string]: any;
}
export type SlipMarketGroupKey =
  | 'goals'
  | 'btts'
  | 'results'
  | 'double_chance'
  | 'multi_goals'
  | 'corners'
  | 'cards'
  | 'handicap'
  | 'halves'
  | 'basketball'
  | string;
export type SlipProbabilitySourceType =
  | 'market_implied'
  | 'calibrated_model'
  | 'blended'
  | 'historical'
  | string;
export type SlipCalibrationStatus = 'calibrated' | 'warming_up' | 'pending' | 'fallback' | string;
export type SlipAbGateStatus = any;
export type SlipApiErrorCode =
  | 'AUTH_REQUIRED'
  | 'TIER_REQUIRED'
  | 'LIMIT_REACHED'
  | 'NO_CANDIDATES'
  | 'NO_SLIP_FOUND'
  | 'VALIDATION_ERROR'
  | 'SERVER_ERROR'
  | string;

export const SLIP_MARKET_OPTIONS: Array<{
  key: SlipMarketGroupKey;
  label: string;
  sport: SlipSportFilter;
}> = [
  { key: 'goals', label: 'Goals O/U', sport: 'football' },
  { key: 'btts', label: 'Both Teams Score', sport: 'football' },
  { key: 'results', label: 'Match Result', sport: 'football' },
  { key: 'double_chance', label: 'Double Chance', sport: 'football' },
  { key: 'multi_goals', label: 'Multi Goals', sport: 'football' },
  { key: 'corners', label: 'Corners', sport: 'football' },
  { key: 'cards', label: 'Cards', sport: 'football' },
  { key: 'handicap', label: 'Handicap', sport: 'football' },
  { key: 'halves', label: 'Halves', sport: 'football' },
  { key: 'basketball', label: 'Basketball Totals', sport: 'basketball' },
];

export interface SlipBookmakerQuote {
  bookmaker?: string;
  bookmakerName?: string;
  decimalOdds: number;
  observedAt?: string | null;
  ageMinutes?: number | null;
  source?: string | null;
  isFresh?: boolean;
  isConsensus?: boolean;
  [key: string]: any;
}

export interface SlipCandidateLeg {
  id?: string;
  fixtureId?: string;
  matchId: string;
  sport?: 'football' | 'basketball' | string;
  league?: string;
  competitionId?: string;
  competitionCode?: string;
  competitionName?: string;
  homeTeam?: string;
  awayTeam?: string;
  homeTeamId?: string;
  awayTeamId?: string;
  homeTeamName?: string;
  awayTeamName?: string;
  matchLabel: string;
  kickoffTime: string;
  marketCode: string;
  marketScope?: string;
  marketName?: string;
  marketGroup?: SlipMarketGroupKey;
  selection: string;
  line?: number | null;
  decimalOdds: number;
  oddsSourceType?: string;
  bookmakerName: string;
  oddsBasis?: SlipOddsBasis;
  allQuotes?: SlipBookmakerQuote[];
  rawProbability?: number;
  calibratedProbability: number;
  marketProbability?: number | null;
  probabilitySource?: SlipProbabilitySourceType;
  confidenceTier: 'HIGH' | 'MEDIUM' | 'LOW';
  edge?: number | null;
  expectedValue?: number | null;
  isUltraShort?: boolean;
  isSpeculative?: boolean;
  isExperimental?: boolean;
  passedBacktest?: boolean;
  isRecommendedByFixtures?: boolean;
  isTopPick?: boolean;
  isFixtureHeadline?: boolean;
  reason?: string;
  [key: string]: any;
}

export interface BuiltSlip {
  slipId: string;
  style: SlipRiskLevel;
  riskLevel?: SlipRiskLevel;
  oddsBasis?: SlipOddsBasis;
  targetOdds: number;
  combinedOdds: number;
  estimatedHitChancePct: number;
  combinedProbability: number;
  rawCombinedProbability?: number;
  correlationAdjusted?: boolean;
  legs: SlipCandidateLeg[];
  legCount?: number;
  legsCount?: number;
  honestNotice: string;
  status?: 'PENDING' | 'WON' | 'LOST' | 'VOID' | 'PARTIAL';
  distanceRatio?: number;
  score?: number;
  [key: string]: any;
}

export interface SlipVariantTabEntry {
  key?: SlipVariantKey;
  variant?: SlipVariantKey;
  label: string;
  slip: BuiltSlip | null;
  reason?: string;
  unavailableReason?: string;
  [key: string]: any;
}

export interface SlipBuildRequest {
  sport?: SlipSportFilter;
  day?: SlipDayFilter;
  targetOdds: number;
  style?: string;
  riskLevel?: SlipRiskLevel;
  minTier?: SlipMinTierFilter;
  maxLegs?: number;
  exactLegs?: number;
  leagueIds?: string[];
  marketGroups?: SlipMarketGroupKey[];
  excludedFixtureIds?: string[];
  oddsBasis?: SlipOddsBasis;
  selectionMode?: SlipSelectionMode;
  includeExperimental?: boolean;
  [key: string]: any;
}

export interface SlipBuildDiagnostics {
  fixturesConsidered?: number;
  fixturesScanned?: number;
  candidatesTotal?: number;
  candidatesWithRealOdds?: number;
  candidatesRejectedByRiskOrTier?: number;
  candidatesRejectedByOddsAge?: number;
  timedOut?: boolean;
  message?: string;
  [key: string]: any;
}

export interface SlipBuildResponse {
  ok?: boolean;
  slips: BuiltSlip[];
  variants?: SlipVariantTabEntry[];
  variantSlips?: SlipVariantTabEntry[];
  bestByLegCount?: SlipLegCountOption[];
  fixtureAlternatives?: Record<string, SlipCandidateLeg[]>;
  diagnostics?: SlipBuildDiagnostics;
  error?: string;
  code?: SlipApiErrorCode;
  remainingBuildsToday?: number;
  dailyLimit?: number;
  [key: string]: any;
}

export interface DailySlipLegRecord {
  fixtureId?: string;
  matchId: string;
  sport?: string;
  matchLabel: string;
  league?: string;
  competitionId?: string;
  competitionCode?: string;
  competitionName?: string;
  kickoffTime: string;
  marketCode: string;
  marketScope?: string;
  marketName?: string;
  selection: string;
  decimalOdds?: number | null;
  calibratedProbability: number;
  bookmakerName?: string | null;
  status?: 'PENDING' | 'WON' | 'LOST' | 'PUSH' | 'VOID' | string;
  legStatus?: 'PENDING' | 'WON' | 'LOST' | 'PUSH' | 'VOID' | string;
  actualResult?: string | null;
  settledScore?: string | null;
  [key: string]: any;
}

export interface DailySlipRecordRow {
  id: string;
  recordDate: string;
  style: string;
  riskLevel?: string;
  oddsBand?: SlipOddsBandId;
  targetOdds?: number;
  combinedOdds: number;
  combinedProbability: number;
  estimatedHitChancePct?: number;
  status: 'PENDING' | 'WON' | 'LOST' | 'VOID';
  settledOdds?: number | null;
  legs: DailySlipLegRecord[];
  createdAt: string;
  settledAt?: string | null;
  [key: string]: any;
}

export interface DailyBestPick {
  fixtureId?: string;
  matchId?: string;
  sport?: string;
  matchLabel: string;
  league?: string;
  competitionId?: string;
  competitionCode?: string;
  competitionName?: string;
  kickoffTime: string;
  marketCode: string;
  marketGroup?: string;
  marketScope?: string;
  marketName?: string;
  selection: string;
  line?: number | null;
  decimalOdds?: number | null;
  oddsSourceType?: string;
  calibratedProbability: number;
  liftOverBaseRate?: number;
  expectedValue?: number | null;
  confidenceTier: 'HIGH' | 'MEDIUM' | 'LOW' | string;
  bookmakerName?: string | null;
  priceAgeLabel?: string | null;
  oneLineWhy?: string;
  rank?: number;
  reason?: string;
  [key: string]: any;
}

export interface DailyBestBacktestRow {
  n?: number;
  date?: string;
  picks?: number;
  settledPicks?: number;
  wins?: number;
  hitRate?: number;
  roiPct?: number;
  avgOdds?: number;
  hiddenSmallSample?: boolean;
  [key: string]: any;
}

export interface DailyBestResponse {
  picks: DailyBestPick[];
  generatedAt?: string;
  recordDate?: string;
  defaultN?: number;
  selectedN?: number;
  bestN?: number;
  totalQualifyingToday?: number;
  backtestRows?: DailyBestBacktestRow[];
  backtest?: DailyBestBacktestRow | Record<string, any>;
  [key: string]: any;
}

export interface SlipCalibrationBandRow {
  band?: string;
  probBandLabel?: string;
  legsCount?: number;
  sampleSlips?: number;
  predictedHitRatePct?: number;
  actualHitRatePct?: number;
  minProb?: number;
  maxProb?: number;
  count?: number;
  predictedAvg?: number;
  actualHitRate?: number;
  gap?: number;
  multiplier?: number;
  [key: string]: any;
}

export interface SlipCalibrationLegRow {
  legsCount?: number;
  sampleSlips?: number;
  distinctDates?: number;
  predictedHitRatePct?: number;
  actualHitRatePct?: number;
  diffPctPoints?: number;
  calibrationFactor?: number;
  status?: 'calibrated' | 'uncalibrated_small_sample';
  predictedProb?: number;
  won?: boolean;
  odds?: number;
  date?: string;
  [key: string]: any;
}

export interface SlipCalibrationOverTimePoint {
  date: string;
  totalSlips?: number;
  settledSlips?: number;
  wonSlips?: number;
  predictedHitRatePct?: number;
  realisedHitRatePct?: number | null;
  cumPredictedHitRatePct?: number;
  cumRealisedHitRatePct?: number | null;
  predictedAvg?: number;
  actualHitRate?: number;
  count?: number;
  brier?: number;
  [key: string]: any;
}

export interface SlipCalibrationTable {
  status?: SlipCalibrationStatus;
  sampleSize?: number;
  brierScore?: number | null;
  bands?: SlipCalibrationBandRow[];
  byLegCount?: SlipCalibrationLegRow[];
  byLegAndBand?: SlipCalibrationBandRow[];
  generatedAt?: string;
  method?: string;
  minSampleThreshold?: number;
  minDaysThreshold?: number;
  totalSettledPicksUsed?: number;
  totalSimulatedSlips?: number;
  distinctMatchdays?: number;
  overTime?: SlipCalibrationOverTimePoint[];
  updatedAt?: string;
  [key: string]: any;
}

export interface SlipAbBandStats {
  bandId?: string;
  bandLabel?: string;
  minOdds?: number;
  maxOdds?: number;
  sampleSize?: number;
  oddsBand?: SlipOddsBandId;
  count?: number;
  builderWon?: number;
  controlWon?: number;
  builderWins?: number;
  controlWins?: number;
  builderHitRate?: number;
  controlHitRate?: number;
  builderHitRatePct?: number | null;
  controlHitRatePct?: number | null;
  diffPctPoints?: number | null;
  ci90LowerPctPoints?: number | null;
  ci90UpperPctPoints?: number | null;
  passesGate?: boolean;
  statusLabel?: string;
  deltaHitRate?: number;
  [key: string]: any;
}

export interface SlipAbComparisonSummary {
  gateStatus?: SlipAbGateStatus;
  windowDays?: number;
  minSamplePerBand?: number;
  totalSettledComparisons?: number;
  bands?: SlipAbBandStats[];
  totalPairs?: number;
  settledPairs?: number;
  builderHitRate?: number;
  controlHitRate?: number;
  builderRoi?: number;
  controlRoi?: number;
  byBand?: SlipAbBandStats[];
  generatedAt?: string;
  [key: string]: any;
}

export interface SlipModeExpectationSummary {
  riskLevel: SlipRiskLevel;
  label: string;
  minLegProbPct?: number;
  maxLegs?: number;
  ceilingPct?: number;
  ceilingText?: string;
  predictedHitChancePct?: number;
  reachableInBand?: boolean;
  expectedHitRateMin?: number;
  expectedHitRateMax?: number;
  avgLegProb?: number;
  description?: string;
  [key: string]: any;
}

export interface SlipRecordSummary {
  totalSlips: number;
  builtSlipsCount?: number;
  dailyPresetCount?: number;
  settledSlips: number;
  wonSlips: number;
  lostSlips: number;
  voidSlips?: number;
  pendingSlips: number;
  hitRate?: number | null;
  hitRatePct?: number | null;
  predictedAvgHitRatePct?: number | null;
  settledPredictedAvgHitRatePct?: number | null;
  realisedVsPredictedOverTime?: SlipCalibrationOverTimePoint[];
  smallSampleThreshold?: number;
  isSmallSample?: boolean;
  smallSampleCaveat?: string;
  records?: DailySlipRecordRow[];
  abComparison?: SlipAbComparisonSummary;
  roiPct?: number | null;
  avgCombinedOdds?: number | null;
  byBand?: Record<string, any>;
  recentSlips?: DailySlipRecordRow[];
  generatedAt?: string;
  [key: string]: any;
}
