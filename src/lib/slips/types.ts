export type SlipSportFilter = 'football' | 'basketball' | 'all';
export type SlipDayFilter = 'today' | 'tomorrow' | 'weekend' | 'next7' | 'all' | string;
export interface SlipLegCountOption {
  legsCount: number;
  slip: BuiltSlip | null;
  isBest?: boolean;
  reasonIfUnavailable?: string;
  [key: string]: any;
}
export type SlipMinTierFilter = 'ALL' | 'LOW' | 'MEDIUM' | 'HIGH' | 'VERY_HIGH' | string;
export type SlipOddsBasis = 'market' | 'model' | 'blended' | string;
export type SlipProbabilitySourceType = 'market' | 'model' | 'calibrated' | 'blended' | string;
export type SlipSelectionMode = 'balanced' | 'safe' | 'bold' | 'daily_best' | string;
export type SlipVariantKey = 'safe' | 'balanced' | 'bold' | 'best' | string;

export type SlipMarketGroupKey =
  | 'all'
  | 'goals'
  | 'results'
  | 'btts'
  | 'double_chance'
  | 'corners'
  | 'cards'
  | 'handicap'
  | 'halves'
  | 'moneyline'
  | 'spread'
  | 'totals'
  | string;

export const SLIP_MARKET_OPTIONS: Array<{ key: SlipMarketGroupKey; label: string }> = [
  { key: 'all', label: 'All markets' },
  { key: 'goals', label: 'Goals' },
  { key: 'results', label: 'Match result' },
  { key: 'btts', label: 'BTTS' },
  { key: 'double_chance', label: 'Double chance' },
  { key: 'corners', label: 'Corners' },
  { key: 'cards', label: 'Cards' },
  { key: 'handicap', label: 'Handicap' },
  { key: 'halves', label: 'Halves' },
  { key: 'moneyline', label: 'Moneyline' },
  { key: 'spread', label: 'Spread' },
  { key: 'totals', label: 'Totals' },
];

export interface SlipBookmakerQuote {
  bookmaker: string;
  bookmakerName?: string;
  decimalOdds: number;
  capturedAt?: string;
  [key: string]: any;
}

export interface SlipCandidateLeg {
  matchId: string;
  fixtureId?: string;
  sport?: 'football' | 'basketball' | string;
  competition?: string;
  league?: string;
  matchLabel: string;
  homeTeam?: string;
  awayTeam?: string;
  kickoffTime?: string;
  marketCode: string;
  marketGroup?: SlipMarketGroupKey;
  selection: string;
  decimalOdds: number;
  odds?: number;
  bookmakerName?: string;
  modelProbability: number;
  calibratedProbability?: number;
  marketProbability?: number | null;
  probabilitySource?: SlipProbabilitySourceType;
  riskTier?: string;
  isBoldLeg?: boolean;
  edge?: number | null;
  quotes?: SlipBookmakerQuote[];
  [key: string]: any;
}

export interface BuiltSlip {
  slipId: string;
  variant?: SlipVariantKey;
  style: string;
  label?: string;
  legs: SlipCandidateLeg[];
  combinedOdds: number;
  estimatedHitChancePct: number;
  rawHitChancePct?: number;
  breakEvenPct?: number;
  ev?: number | null;
  honestNotice: string;
  createdAt?: string;
  [key: string]: any;
}

export interface SlipBuildRequest {
  sport?: SlipSportFilter;
  day?: SlipDayFilter;
  targetOdds?: number;
  riskLevel?: string;
  maxLegs?: number;
  exactLegs?: number;
  minTier?: SlipMinTierFilter;
  marketGroups?: SlipMarketGroupKey[];
  leagues?: string[];
  oddsBasis?: SlipOddsBasis;
  selectionMode?: SlipSelectionMode;
  [key: string]: any;
}

export interface SlipBuildDiagnostics {
  candidateCount?: number;
  matchCount?: number;
  maxReachableOdds?: number | null;
  minReachableOdds?: number | null;
  filteredOutReasons?: Record<string, number>;
  message?: string | null;
  [key: string]: any;
}

export interface SlipBuildResponse {
  slips: BuiltSlip[];
  diagnostics: SlipBuildDiagnostics;
  quota?: any;
  abComparison?: SlipAbComparisonSummary;
  [key: string]: any;
}

export interface SlipAbComparisonSummary {
  totalPairs: number;
  settledPairs: number;
  modelWins?: number;
  controlWins?: number;
  hitRateModel?: number | null;
  hitRateControl?: number | null;
  brierModel?: number | null;
  brierControl?: number | null;
  gateStatus?: string;
  [key: string]: any;
}

export interface DailySlipLegRecord {
  matchId: string;
  matchLabel: string;
  marketCode: string;
  selection: string;
  decimalOdds: number;
  probability: number;
  result?: string;
  [key: string]: any;
}

export interface DailySlipRecordRow {
  id: string;
  recordDate: string;
  style: string;
  sport?: string;
  combinedOdds: number;
  estimatedHitChancePct: number;
  legs: DailySlipLegRecord[];
  settlementStatus: string;
  settledAt?: string | null;
  createdAt?: string;
  [key: string]: any;
}

export interface DailyBestPick {
  matchId: string;
  matchLabel: string;
  marketCode: string;
  selection: string;
  probability: number;
  decimalOdds?: number | null;
  league?: string;
  kickoffTime?: string;
  [key: string]: any;
}

export interface DailyBestBacktestRow {
  date?: string;
  picksCount?: number;
  hitRate?: number;
  brier?: number;
  roi?: number;
  [key: string]: any;
}

export interface DailyBestResponse {
  date?: string;
  picks: DailyBestPick[];
  backtest?: DailyBestBacktestRow[];
  [key: string]: any;
}

export interface SlipCalibrationLegRow {
  bucket: string;
  count: number;
  predictedPct: number;
  actualPct: number;
  [key: string]: any;
}

export interface SlipCalibrationOverTimePoint {
  period: string;
  predictedPct: number;
  actualPct: number;
  count: number;
  [key: string]: any;
}

export interface SlipRecordSummary {
  totalSlips: number;
  settledSlips: number;
  wonSlips: number;
  lostSlips: number;
  pendingSlips: number;
  hitRatePct: number | null;
  avgOdds: number | null;
  roiPct: number | null;
  rows: DailySlipRecordRow[];
  calibrationLegs?: SlipCalibrationLegRow[];
  calibrationOverTime?: SlipCalibrationOverTimePoint[];
  [key: string]: any;
}

// Types restored from before the faulty sync removed them (type-only, no runtime effect).
export interface SlipAbBandStats {
  bandId: SlipOddsBandId;
  bandLabel?: string;
  minOdds?: number;
  maxOdds?: number;
  sampleSize?: any;
  builderWon?: number;
  passesGate?: boolean;
  servedVariant?: string;
  status?: string;
  count?: number;
  aHits?: number;
  bHits?: number;
  aBrier?: number | null;
  bBrier?: number | null;
  [key: string]: any;
}

export interface SlipAbGateStatus {
  bandId: string;
  bandLabel: string;
  sampleSize: any;
  passesGate: boolean;
  servedVariant: string;
  statusLabel: string;
  [key: string]: any;
}

export interface SlipCalibrationBandRow {
  band?: string;
  probBandLabel?: string;
  bandId?: SlipOddsBandId;
  legsCount?: number;
  sampleSlips?: number;
  distinctDates?: number;
  predictedHitRatePct?: number;
  actualHitRatePct?: number;
  low?: number;
  high?: number;
  count?: number;
  predictedMean?: number;
  actualRate?: number;
  brierScore?: number | null;
  [key: string]: any;
}

export type SlipCalibrationStatus = 'calibrated' | 'provisional' | 'insufficient_data' | string;

export interface SlipCalibrationTable {
  status?: SlipCalibrationStatus;
  generatedAt?: string;
  method?: string;
  minSampleThreshold?: number;
  minDaysThreshold?: number;
  totalSettledPicksUsed?: number;
  totalSimulatedSlips?: number;
  sampleSize?: number;
  bands?: SlipCalibrationBandRow[];
  legs?: SlipCalibrationLegRow[];
  overTime?: SlipCalibrationOverTimePoint[];
  [key: string]: any;
}

export type SlipOddsBandId = string;

export interface SlipVariantTabEntry {
  key?: SlipVariantKey;
  variant?: SlipVariantKey;
  label: string;
  slip: BuiltSlip | null;
  unavailableReason?: string;
  description?: string;
  [key: string]: any;
}
