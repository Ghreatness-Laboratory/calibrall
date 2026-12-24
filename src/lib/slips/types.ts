import type { SlipBuildStyle, SlipRiskLevel } from '@/lib/tiers';

export type SlipDayFilter = 'ALL' | 'today' | 'tomorrow' | 'next_3_days' | 'weekend' | string;
export type SlipSportFilter = 'football' | 'basketball' | 'all';
export type SlipOddsBasis = 'real' | 'model_fair' | 'market' | 'model' | 'best';
export type SlipMinTierFilter = 'ALL' | 'HIGH' | 'MEDIUM' | 'LOW';
export interface SlipLegCountOption {
  legsCount: number;
  slip: BuiltSlip | null;
  isBest?: boolean;
  reasonIfUnavailable?: string;
  [key: string]: any;
}
export type SlipSelectionMode = 'auto' | 'builder' | 'manual';
export type SlipProbabilitySourceType = 'market_implied' | 'model_calibrated' | 'blended' | 'fallback' | string;
export type SlipVariantKey = 'best' | 'safer' | 'higher_odds' | string;
export type SlipOddsBandId = string;
export type SlipCalibrationStatus = 'calibrated' | 'provisional' | 'insufficient_data' | string;
export interface SlipAbGateStatus {
  bandId: string;
  bandLabel: string;
  sampleSize: any;
  passesGate: boolean;
  servedVariant: string;
  statusLabel: string;
  [key: string]: any;
}
export type SlipMarketGroupKey = string;

export const SLIP_MARKET_OPTIONS: Array<{
  key: SlipMarketGroupKey;
  label: string;
  sport?: SlipSportFilter;
}> = [
  { key: 'results', label: 'Match result / Double chance', sport: 'football' },
  { key: 'goals', label: 'Total goals (O/U)', sport: 'football' },
  { key: 'multi_goals', label: 'Multi goals', sport: 'football' },
  { key: 'btts', label: 'Both teams to score', sport: 'football' },
  { key: 'corners', label: 'Corners', sport: 'football' },
  { key: 'cards', label: 'Cards', sport: 'football' },
  { key: 'handicap', label: 'Handicap', sport: 'football' },
  { key: 'halves', label: 'Half markets', sport: 'football' },
  { key: 'basketball_totals', label: 'Basketball totals', sport: 'basketball' },
];

export interface SlipBookmakerQuote {
  bookmakerName?: string;
  bookmaker?: string;
  decimalOdds: number;
  observedAt?: string;
  ageMinutes?: number;
  ageLabel?: string;
  capturedAt?: string;
  source?: string;
  impliedProbability?: number;
  [key: string]: any;
}

export interface SlipCandidateLeg {
  candidateId?: string;
  matchId: string;
  fixtureId?: string;
  sport?: 'football' | 'basketball' | string;
  league?: string;
  competitionId?: any;
  competitionCode?: any;
  competitionName?: string;
  homeTeamId?: string;
  awayTeamId?: string;
  homeTeamName?: string;
  awayTeamName?: string;
  homeTeam?: string;
  awayTeam?: string;
  matchLabel: string;
  kickoffTime: string;
  marketCode: string;
  marketGroup: SlipMarketGroupKey;
  marketLabel?: string;
  selection: string;
  decimalOdds: number;
  bookmakerName: string;
  oddsBasis?: SlipOddsBasis;
  oddsCapturedAt?: string | null;
  priceAgeMinutes?: number | null;
  rawProbability?: number;
  modelProbability?: number;
  marketProbability?: number | null;
  calibratedProbability: number;
  probabilitySource?: SlipProbabilitySourceType;
  confidenceTier?: 'HIGH' | 'MEDIUM' | 'LOW';
  edge?: number | null;
  isUltraShort?: boolean;
  correlationKey?: string;
  quotes?: SlipBookmakerQuote[];
  [key: string]: any;
}

export interface BuiltSlip {
  slipId: string;
  style: SlipBuildStyle;
  riskLevel?: SlipRiskLevel;
  variantKey?: SlipVariantKey;
  label?: string;
  legs: SlipCandidateLeg[];
  combinedOdds: number;
  targetOdds?: number;
  estimatedHitChancePct: number;
  estimatedHitProbability?: number;
  combinedProbability?: number;
  rawJointProbability?: number;
  breakEvenPct?: number;
  expectedValue?: number | null;
  correlationPenalty?: number;
  honestNotice: string;
  warnings?: string[];
  createdAt?: string;
  [key: string]: any;
}

export interface SlipVariantTabEntry {
  key?: SlipVariantKey;
  variant?: SlipVariantKey;
  label: string;
  slip: BuiltSlip | null;
  unavailableReason?: string;
  description?: string;
  [key: string]: any;
}

export interface SlipBuildDiagnostics {
  fixturesScanned?: number;
  upcomingFixtures?: number;
  qualifiedMatches?: number;
  candidateLegs?: number;
  realPricedLegs?: number;
  modelFairLegs?: number;
  totalFixturesConsidered?: number;
  totalCandidateLegs?: number;
  eligibleCandidateLegs?: number;
  filteredOutByOdds?: number;
  filteredOutByProb?: number;
  filteredOutByAge?: number;
  filteredOutByCorrelation?: number;
  searchIterations?: number;
  elapsedMs?: number;
  notes?: string[];
  [key: string]: any;
}

export interface SlipBuildRequest {
  targetOdds: number;
  style?: SlipBuildStyle;
  riskLevel?: SlipRiskLevel;
  day?: SlipDayFilter;
  sport?: SlipSportFilter;
  leagues?: string[];
  markets?: SlipMarketGroupKey[];
  minTier?: SlipMinTierFilter;
  maxLegs?: number;
  exactLegs?: number | null;
  minLegs?: number;
  includeLowerTier?: boolean;
  selectionMode?: SlipSelectionMode;
  lockedLegs?: Array<{ matchId: string; marketCode: string }>;
  excludedMatchIds?: string[];
  oddsBasis?: SlipOddsBasis;
  [key: string]: any;
}

export interface SlipBuildResponse {
  ok?: boolean;
  slip?: BuiltSlip | null;
  variants?: SlipVariantTabEntry[];
  diagnostics?: SlipBuildDiagnostics;
  quota?: Record<string, any>;
  cannotReachTarget?: boolean;
  dayAutoExpandedFrom?: SlipDayFilter | null;
  message?: string;
  error?: string;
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

export interface SlipCalibrationLegRow {
  marketGroup?: string;
  band?: string;
  predicted?: number;
  actual?: number;
  odds?: number;
  settledAt?: string;
  [key: string]: any;
}

export interface SlipCalibrationOverTimePoint {
  date: string;
  count?: number;
  brierScore?: number | null;
  predictedRate?: number | null;
  actualRate?: number | null;
  [key: string]: any;
}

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

export interface DailyBestPick {
  pickId?: string;
  matchId: string;
  matchLabel: string;
  league?: string;
  kickoffTime: string;
  marketCode: string;
  selection: string;
  decimalOdds?: number;
  calibratedProbability?: number;
  edge?: number | null;
  confidenceTier?: string;
  reason?: string;
  [key: string]: any;
}

export interface DailyBestBacktestRow {
  label: string;
  sampleSize: number;
  hitRate: number;
  roiPct?: number | null;
  brierScore?: number | null;
  [key: string]: any;
}

export interface DailyBestResponse {
  dateIso?: string;
  recordDate?: string;
  defaultN?: number;
  selectedN?: number;
  bestN?: number;
  totalQualifyingToday?: number;
  picks: DailyBestPick[];
  backtest?: DailyBestBacktestRow[];
  [key: string]: any;
}

export interface DailySlipLegRecord {
  matchId: string;
  matchLabel: string;
  league?: string;
  marketCode: string;
  selection: string;
  decimalOdds?: number;
  calibratedProbability?: number;
  status?: 'PENDING' | 'WON' | 'LOST' | 'PUSH' | 'VOID' | string;
  [key: string]: any;
}

export interface DailySlipRecordRow {
  id: string;
  recordSource?: 'built_slip' | 'daily_preset';
  recordDate?: string;
  dateIso?: string;
  targetOdds?: number;
  rankIndex?: number;
  bandId?: SlipOddsBandId;
  oddsBasis?: SlipOddsBasis;
  style: SlipBuildStyle | string;
  combinedOdds: number;
  combinedProbability?: number;
  rawJointProbability?: number;
  estimatedHitChancePct?: number;
  status: 'PENDING' | 'WON' | 'LOST' | 'VOID';
  legs: DailySlipLegRecord[];
  createdAt?: string;
  settledAt?: string | null;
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
  avgOdds?: number | null;
  roiPct?: number | null;
  [key: string]: any;
}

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

export interface SlipAbComparisonSummary {
  status?: SlipAbGateStatus;
  windowDays?: number;
  minSamplePerBand?: number;
  totalSettledComparisons?: number;
  totalPairs?: number;
  bands: SlipAbBandStats[];
  deltaBrier?: number | null;
  generatedAt?: string;
  note?: string;
  [key: string]: any;
}
