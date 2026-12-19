import type { SlipBuildStyle, SlipRiskLevel } from '@/lib/tiers';

export type SlipDayFilter = 'today' | 'tomorrow' | 'next7' | 'ALL';
export type SlipSportFilter = 'football' | 'basketball' | 'all';
export type SlipOddsBasis = 'best_available' | 'single_bookmaker' | 'consensus' | 'real' | 'model_estimate' | string;
export type SlipMinTierFilter = 'HIGH' | 'MEDIUM' | 'LOW';
export type SlipSelectionMode = 'auto' | 'builder' | 'fixtures' | 'best' | 'safest' | 'balanced' | 'bold' | 'value';
export interface SlipLegCountOption {
  legsCount: 1 | 2 | 3 | 4;
  slip: BuiltSlip | null;
  isBest: boolean;
  reasonIfUnavailable?: string | null;
  [key: string]: any;
}
export type SlipVariantKey = 'closest' | 'safest' | 'balanced' | 'bold' | 'fewer_legs' | 'max_odds' | string;
export type SlipProbabilitySourceType =
  | 'calibrated_model'
  | 'demargined_market'
  | 'blended'
  | 'model_estimate';

export type SlipMarketGroupKey =
  | 'goals'
  | 'total_goals'
  | 'multi_goals'
  | 'goal_runs'
  | 'btts'
  | 'results'
  | 'match_result'
  | 'double_chance'
  | 'handicap'
  | 'corners'
  | 'cards'
  | 'halves'
  | 'game_total'
  | 'team_total'
  | 'basketball_totals'
  | string;

export const SLIP_MARKET_OPTIONS: Array<{
  key: SlipMarketGroupKey;
  label: string;
  sport: 'football' | 'basketball' | 'all';
}> = [
  { key: 'goals', label: 'Goals O/U', sport: 'football' },
  { key: 'multi_goals', label: 'Multi Goals', sport: 'football' },
  { key: 'btts', label: 'Both Teams Score', sport: 'football' },
  { key: 'results', label: 'Match Result', sport: 'football' },
  { key: 'double_chance', label: 'Double Chance', sport: 'football' },
  { key: 'handicap', label: 'Handicap', sport: 'football' },
  { key: 'corners', label: 'Corners', sport: 'football' },
  { key: 'cards', label: 'Cards', sport: 'football' },
  { key: 'halves', label: 'Half Markets', sport: 'football' },
  { key: 'game_total', label: 'Game Total', sport: 'basketball' },
  { key: 'team_total', label: 'Team Total', sport: 'basketball' },
];

export type SlipOddsBandId =
  | '1.5_to_2.5'
  | '2.5_to_4.5'
  | '4.5_to_10'
  | '10_to_50'
  | '50_plus';

export interface SlipAbGateStatus {
  bandId?: SlipOddsBandId;
  bandLabel?: string;
  sampleSize?: number;
  passesGate?: boolean;
  servedVariant?: 'builder' | 'control';
  statusLabel?: string;
  [key: string]: any;
}

export type SlipApiErrorCode =
  | 'AUTH_REQUIRED'
  | 'TIER_LOCKED'
  | 'DAILY_LIMIT_REACHED'
  | 'NO_CANDIDATES'
  | 'NO_FRESH_PRICES'
  | 'INVALID_REQUEST'
  | 'SERVER_ERROR'
  | string;

export type SlipCalibrationStatus = 'calibrated' | 'uncalibrated_small_sample';

export interface SlipBookmakerQuote {
  bookmaker: string;
  decimalOdds: number;
  observedAt: string | null;
  ageMinutes: number | null;
  ageLabel: string;
  isConsensus?: boolean;
  [key: string]: any;
}

export interface SlipCandidateLeg {
  id?: string;
  matchId: string;
  fixtureId?: string;
  sport: 'football' | 'basketball';
  league?: string;
  competitionId: string;
  competitionName: string;
  homeTeamName: string;
  awayTeamName: string;
  matchLabel: string;
  kickoffTime: string;
  marketCode: string;
  marketGroup?: SlipMarketGroupKey | string;
  marketName: string;
  selection: string;
  decimalOdds: number;
  bookmakerName: string;
  bookmakerQuotes?: SlipBookmakerQuote[];
  oddsBasis?: SlipOddsBasis;
  priceObservedAt?: string | null;
  priceAgeMinutes?: number | null;
  priceAgeLabel?: string;
  calibratedProbability: number;
  rawModelProbability?: number;
  demarginedMarketProbability?: number | null;
  probabilitySource?: SlipProbabilitySourceType;
  confidenceTier: 'HIGH' | 'MEDIUM' | 'LOW';
  isUltraShort?: boolean;
  isBoldCandidate?: boolean;
  reason?: string;
  [key: string]: any;
}

export interface BuiltSlip {
  slipId: string;
  variantKey?: SlipVariantKey;
  label?: string;
  style: SlipBuildStyle;
  riskLevel: SlipRiskLevel;
  targetOdds: number;
  combinedOdds: number;
  combinedProbability: number;
  estimatedHitChancePct: number;
  calibratedHitChancePct?: number | null;
  calibrationStatus?: SlipCalibrationStatus;
  oddsBasis?: SlipOddsBasis;
  legs: SlipCandidateLeg[];
  honestNotice: string;
  withinTolerance?: boolean;
  [key: string]: any;
}

export interface SlipBuildRequest {
  targetOdds: number;
  day?: SlipDayFilter;
  sport?: SlipSportFilter;
  competitionIds?: string[];
  markets?: SlipMarketGroupKey[];
  oddsBasis?: SlipOddsBasis;
  riskLevel?: SlipRiskLevel;
  style?: SlipBuildStyle;
  minTier?: SlipMinTierFilter;
  maxLegs?: number;
  legCountOption?: SlipLegCountOption;
  selectionMode?: SlipSelectionMode;
  bestPriceComparison?: boolean;
  [key: string]: any;
}

export interface SlipBuildDiagnostics {
  totalFixturesEvaluated?: number;
  totalCandidates?: number;
  freshPriceCandidates?: number;
  staleFiltered?: number;
  filteredByTier?: number;
  filteredByOdds?: number;
  filteredByMarket?: number;
  durationMs?: number;
  [key: string]: any;
}

export interface SlipVariantTabEntry {
  key?: SlipVariantKey;
  variant?: SlipVariantKey;
  label?: string;
  slip: BuiltSlip | null;
  [key: string]: any;
}

export interface SlipModeExpectationSummary {
  riskLevel?: SlipRiskLevel;
  label: string;
  description?: string;
  minLegProbPct?: number;
  maxLegs?: number;
  ceilingPct?: number;
  ceilingText?: string;
  predictedHitChancePct?: number | null;
  reachableInBand?: boolean;
  estimatedHitRateRange?: string;
  [key: string]: any;
}

export interface SlipAbBandStats {
  bandId: SlipOddsBandId;
  bandLabel: string;
  minOdds?: number;
  maxOdds?: number | null;
  sampleSize: number;
  builderWins?: number;
  builderWon?: number;
  controlWins?: number;
  controlWon?: number;
  builderHitRatePct: number | null;
  controlHitRatePct: number | null;
  diffPctPoints: number | null;
  ci90LowerPctPoints: number | null;
  ci90UpperPctPoints: number | null;
  passesGate?: boolean;
  status?: SlipAbGateStatus;
  statusLabel?: string;
  [key: string]: any;
}

export interface SlipAbComparisonSummary {
  windowDays: number;
  minSamplePerBand: number;
  totalSettledPairs?: number;
  totalSettledComparisons?: number;
  overallStatus?: SlipAbGateStatus;
  bands: SlipAbBandStats[];
  [key: string]: any;
}

export interface SlipBuildResponse {
  ok?: boolean;
  slips: BuiltSlip[];
  variants?: SlipVariantTabEntry[];
  diagnostics?: SlipBuildDiagnostics;
  abSummary?: SlipAbComparisonSummary | null;
  error?: string;
  code?: SlipApiErrorCode;
  remainingToday?: number | null;
  dailyLimit?: number | null;
  [key: string]: any;
}

export interface DailySlipLegRecord {
  matchId: string;
  fixtureId?: string;
  matchLabel?: string;
  competitionName?: string;
  marketCode: string;
  marketName?: string;
  selection?: string;
  decimalOdds?: number;
  bookmakerName?: string;
  calibratedProbability?: number;
  kickoffTime?: string;
  status?: 'PENDING' | 'WON' | 'LOST' | 'PUSH' | 'VOID' | string;
  [key: string]: any;
}

export interface DailySlipRecordRow {
  id: string;
  recordDate: string;
  sport?: SlipSportFilter;
  style: SlipBuildStyle | string;
  riskLevel?: SlipRiskLevel | string;
  oddsBand?: SlipOddsBandId;
  targetOdds: number;
  combinedOdds: number;
  combinedProbability: number;
  estimatedHitChancePct?: number;
  oddsBasis: SlipOddsBasis;
  legs: DailySlipLegRecord[];
  status: 'PENDING' | 'WON' | 'LOST' | 'VOID';
  settledOdds?: number | null;
  createdAt: string;
  settledAt?: string | null;
  [key: string]: any;
}

export interface SlipCalibrationOverTimePoint {
  date?: string;
  predictedPct?: number;
  actualPct?: number;
  sampleSize?: number;
  totalSlips?: number;
  [key: string]: any;
}

export interface SlipRecordSummary {
  totalSlips: number;
  settledSlips: number;
  pendingSlips: number;
  wonSlips: number;
  lostSlips: number;
  voidSlips: number;
  hitRatePct: number | null;
  avgPredictedPct?: number | null;
  calibrationOverTime?: SlipCalibrationOverTimePoint[];
  [key: string]: any;
}

export interface SlipCalibrationLegRow {
  legId?: string;
  legsCount: number;
  sampleSlips: number;
  distinctDates: number;
  predictedHitRatePct: number;
  actualHitRatePct: number;
  diffPctPoints: number;
  calibrationFactor: number;
  status: 'calibrated' | 'uncalibrated_small_sample';
  marketCode?: string;
  predictedProb?: number;
  actualOutcome?: number;
  won?: boolean;
  dateIso?: string;
  [key: string]: any;
}

export interface SlipCalibrationBandRow {
  bandLabel?: string;
  legsCount?: number;
  probBandLabel?: string;
  sampleSlips?: number;
  predictedHitRatePct?: number;
  actualHitRatePct?: number;
  minProb?: number;
  maxProb?: number;
  sampleSize?: number;
  predictedMean?: number;
  observedHitRate?: number;
  adjustmentFactor?: number;
  [key: string]: any;
}

export interface SlipCalibrationTable {
  status?: SlipCalibrationStatus;
  generatedAt: string;
  totalSlips?: number;
  totalDays?: number;
  bands?: SlipCalibrationBandRow[];
  byLegCount?: SlipCalibrationLegRow[];
  byLegAndBand?: SlipCalibrationBandRow[];
  [key: string]: any;
}

export interface DailyBestPick {
  id?: string;
  matchId?: string;
  fixtureId?: string;
  sport?: 'football' | 'basketball';
  matchLabel: string;
  competitionId?: string;
  competitionCode?: string;
  competitionName: string;
  kickoffTime: string;
  marketCode: string;
  marketName: string;
  selection: string;
  decimalOdds?: number | null;
  bookmakerName?: string | null;
  calibratedProbability: number;
  confidenceTier: 'HIGH' | 'MEDIUM' | 'LOW';
  reason?: string;
  oneLineWhy?: string;
  [key: string]: any;
}

export interface DailyBestBacktestRow {
  label?: string;
  sampleSize?: number;
  n?: number;
  hitRatePct?: number;
  roiPct?: number | null;
  hiddenSmallSample?: boolean;
  [key: string]: any;
}

export interface DailyBestResponse {
  dateIso?: string;
  recordDate?: string;
  sport?: SlipSportFilter;
  picks: DailyBestPick[];
  backtest?: DailyBestBacktestRow[];
  backtestRows?: DailyBestBacktestRow[];
  [key: string]: any;
}
