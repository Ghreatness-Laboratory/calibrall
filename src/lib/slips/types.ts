export type SlipSportFilter = 'football' | 'basketball' | 'all';
export type SlipDayFilter = 'ALL' | 'today' | 'tomorrow' | 'upcoming' | string;
export type SlipMinTierFilter = 'ALL' | 'MEDIUM' | 'HIGH';
export type SlipSelectionMode = 'auto' | 'manual' | 'daily_best' | 'fixtures' | 'builder' | string;
export type SlipOddsBasis = 'real' | 'model' | 'model_fair' | 'blended' | string;
export type SlipOddsBandId = string;
export type SlipLegCountOption = {
  legsCount: 1 | 2 | 3 | 4;
  isBest: boolean;
  reasonIfUnavailable?: string | null;
  slip?: BuiltSlip | null;
  [key: string]: any;
};
export type SlipMarketGroupKey =
  | 'goals'
  | 'multi_goals'
  | 'corners'
  | 'cards'
  | 'results'
  | 'double_chance'
  | 'btts'
  | 'handicap'
  | 'halves'
  | 'totals'
  | string;

export type SlipVariantKey = 'safe' | 'balanced' | 'bold' | string;
export type SlipProbabilitySourceType = 'market_primary' | 'calibrated_model' | 'raw_model' | 'manual' | string;
export type SlipCalibrationStatus = 'calibrated' | 'uncalibrated_small_sample';
export type SlipAbGateStatus = {
  status?: 'PASS' | 'FAIL' | 'PENDING' | 'INSUFFICIENT_DATA' | string;
  servedVariant: 'builder' | 'control';
  passesGate?: boolean;
  reason?: string;
  [key: string]: any;
};

export type SlipApiErrorCode =
  | 'AUTH_REQUIRED'
  | 'QUOTA_EXCEEDED'
  | 'INVALID_INPUT'
  | 'NO_CANDIDATES'
  | 'TARGET_UNREACHABLE'
  | 'RATE_LIMITED'
  | 'SERVER_ERROR'
  | string;

export const SLIP_MARKET_OPTIONS: Array<{
  key: SlipMarketGroupKey;
  label: string;
  description?: string;
  sport?: 'football' | 'basketball' | 'all';
}> = [
  { key: 'goals', label: 'Goals (Over/Under)', sport: 'football' },
  { key: 'multi_goals', label: 'Multi Goals', sport: 'football' },
  { key: 'btts', label: 'Both Teams to Score', sport: 'football' },
  { key: 'results', label: 'Match Result (1X2)', sport: 'football' },
  { key: 'double_chance', label: 'Double Chance', sport: 'football' },
  { key: 'corners', label: 'Corners', sport: 'football' },
  { key: 'cards', label: 'Cards', sport: 'football' },
  { key: 'handicap', label: 'Handicap', sport: 'football' },
];

export interface SlipBookmakerQuote {
  bookmaker: string;
  bookmakerName?: string;
  decimalOdds: number;
  impliedProbability?: number;
  capturedAt?: string;
  isFresh?: boolean;
  source?: string;
  [key: string]: any;
}

export interface SlipCandidateLeg {
  id?: string;
  matchId: string;
  fixtureId?: string;
  sport: 'football' | 'basketball' | string;
  competitionCode?: string;
  competitionName: string;
  homeTeamName: string;
  awayTeamName: string;
  matchLabel: string;
  kickoffTime: string;
  marketCode: string;
  marketName: string;
  marketGroup?: SlipMarketGroupKey;
  selection: string;
  decimalOdds: number;
  bookmakerName: string;
  quotes?: SlipBookmakerQuote[];
  calibratedProbability: number;
  rawProbability?: number;
  marketProbability?: number | null;
  edge?: number | null;
  expectedValue?: number | null;
  confidenceTier: 'HIGH' | 'MEDIUM' | 'LOW';
  probabilitySource?: SlipProbabilitySourceType;
  isUltraShort?: boolean;
  oddsCapturedAt?: string | null;
  [key: string]: any;
}

export interface BuiltSlip {
  slipId: string;
  style: SlipVariantKey;
  legs: SlipCandidateLeg[];
  combinedOdds: number;
  estimatedHitChancePct: number;
  expectedValuePct?: number | null;
  honestNotice: string;
  riskLabel?: string;
  oddsBasis?: SlipOddsBasis;
  createdAt?: string;
  [key: string]: any;
}

export interface SlipVariantTabEntry {
  key?: SlipVariantKey;
  variant?: SlipVariantKey;
  label: string;
  slip: BuiltSlip | null;
  available?: boolean;
  reason?: string | null;
  unavailableReason?: string | null;
  [key: string]: any;
}

export interface SlipBuildRequest {
  sport?: SlipSportFilter;
  day?: SlipDayFilter;
  targetOdds?: number;
  legCount?: SlipLegCountOption;
  riskLevel?: string;
  style?: SlipVariantKey;
  selectedMarkets?: SlipMarketGroupKey[];
  competitionIds?: string[];
  minTier?: SlipMinTierFilter;
  maxPriceAgeMinutes?: number;
  oddsBasis?: SlipOddsBasis;
  excludeMatchIds?: string[];
  [key: string]: any;
}

export interface SlipBuildDiagnostics {
  fixturesConsidered?: number;
  candidatesEvaluated?: number;
  candidatesPassingGates?: number;
  rejectedReasons?: Record<string, number>;
  elapsedMs?: number;
  [key: string]: any;
}

export interface SlipBuildResponse {
  ok?: boolean;
  slip?: BuiltSlip | null;
  variants?: SlipVariantTabEntry[];
  diagnostics?: SlipBuildDiagnostics;
  error?: string;
  errorCode?: SlipApiErrorCode;
  quota?: Record<string, any>;
  [key: string]: any;
}

export interface DailyBestPick {
  fixtureId?: string;
  matchId?: string;
  sport?: string;
  matchLabel: string;
  competitionName: string;
  kickoffTime: string;
  marketCode: string;
  marketName?: string;
  selection: string;
  decimalOdds?: number | null;
  bookmakerName?: string | null;
  calibratedProbability: number;
  confidenceTier: string;
  score?: number;
  [key: string]: any;
}

export interface DailyBestBacktestRow {
  period?: string;
  picks?: number;
  wins?: number;
  hitRate?: number;
  avgOdds?: number;
  roiPct?: number;
  brierScore?: number;
  [key: string]: any;
}

export interface DailyBestResponse {
  date?: string;
  picks: DailyBestPick[];
  backtestSummary?: DailyBestBacktestRow[];
  generatedAt?: string;
  [key: string]: any;
}

export interface DailySlipLegRecord {
  matchId: string;
  matchLabel: string;
  marketCode: string;
  selection: string;
  decimalOdds: number;
  calibratedProbability: number;
  status?: string;
  actualLabel?: string | null;
  [key: string]: any;
}

export interface DailySlipRecordRow {
  id: string;
  date?: string;
  recordDate?: string;
  style: SlipVariantKey;
  combinedOdds: number;
  estimatedHitChancePct?: number;
  status: 'PENDING' | 'WON' | 'LOST' | 'VOID';
  legs: DailySlipLegRecord[];
  createdAt?: string;
  settledAt?: string | null;
  [key: string]: any;
}

export interface SlipRecordSummary {
  totalSlips: number;
  settledSlips: number;
  wonSlips: number;
  lostSlips: number;
  pendingSlips: number;
  hitRatePct: number | null;
  avgCombinedOdds?: number | null;
  roiPct?: number | null;
  [key: string]: any;
}

export interface SlipCalibrationBandRow {
  band?: SlipOddsBandId;
  label?: string;
  count?: number;
  predictedHitPct?: number;
  actualHitPct?: number;
  brierScore?: number;
  calibrationGapPct?: number;
  [key: string]: any;
}

export interface SlipCalibrationLegRow {
  marketCode?: string;
  count?: number;
  predictedHitPct?: number;
  actualHitPct?: number;
  [key: string]: any;
}

export interface SlipCalibrationOverTimePoint {
  date: string;
  predictedHitPct?: number;
  actualHitPct?: number;
  count?: number;
  [key: string]: any;
}

export interface SlipCalibrationTable {
  status?: SlipCalibrationStatus;
  bands?: SlipCalibrationBandRow[];
  byMarket?: SlipCalibrationLegRow[];
  overTime?: SlipCalibrationOverTimePoint[];
  updatedAt?: string;
  [key: string]: any;
}

export interface SlipAbBandStats {
  band?: string;
  count?: number;
  aHitRate?: number;
  bHitRate?: number;
  aBrier?: number;
  bBrier?: number;
  [key: string]: any;
}

export interface SlipAbComparisonSummary {
  status?: SlipAbGateStatus;
  totalCompared?: number;
  bands?: SlipAbBandStats[];
  [key: string]: any;
}

export interface SlipModeExpectationSummary {
  mode?: string;
  riskLevel?: string;
  label?: string;
  minLegProbPct?: number;
  maxLegs?: number;
  ceilingPct?: number;
  ceilingText?: string;
  predictedHitChancePct?: number;
  reachableInBand?: boolean;
  expectedHitPct?: number;
  expectedOdds?: number;
  sampleSize?: number;
  [key: string]: any;
}
