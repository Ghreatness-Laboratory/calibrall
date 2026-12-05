export type ConfidenceBand = 'high' | 'medium' | 'low';

export interface FieldConfidence {
  score: number; // 0..1
  band: ConfidenceBand;
  reason?: string;
}

export interface LegFieldConfidences {
  teams: FieldConfidence;
  market: FieldConfidence;
  selection: FieldConfidence;
  line: FieldConfidence;
  odds: FieldConfidence;
  dateLeague: FieldConfidence;
}

export type MarketMappingStatus = 'mapped' | 'unmapped' | 'unsupported';

export interface MappedMarketResult {
  status: MarketMappingStatus;
  marketCode: string | null;
  marketFamily: string;
  canonicalLabel: string;
  normalizedSelection: string;
  line: number | null;
  unsupportedFlag?: "can't analyse";
  unsupportedReason?: string;
}

export type FixtureMatchStatus =
  | 'matched'
  | 'ambiguous'
  | 'already_started_or_finished'
  | 'no_data';

export interface MatchedFixtureCandidate {
  fixtureId: string;
  homeTeamName: string;
  awayTeamName: string;
  competitionId: string;
  competitionCode: string;
  competitionName: string;
  kickoffTime: string;
  status: string;
  confidence: number; // 0..1
  matchReasons: string[];
  swappedHomeAway?: boolean;
  alreadyStartedOrFinished: boolean;
}

export interface RawExtractedLeg {
  homeTeam: string | null;
  awayTeam: string | null;
  league: string | null;
  kickoffDateTime: string | null;
  rawMarketText: string | null;
  selection: string | null;
  line: number | null;
  odds: number | null;
  unreadableReason?: string | null;
  confidence: LegFieldConfidences;
}

export interface ScannedSlipLeg {
  id: string;
  index: number;
  homeTeam: string;
  awayTeam: string;
  league: string;
  kickoffDateTime: string;
  rawMarketText: string;
  selection: string;
  line: number | null;
  odds: number | null;
  isUnreadable: boolean;
  unreadableReason?: string | null;
  confidence: LegFieldConfidences;
  marketMapping: MappedMarketResult;
  matchStatus: FixtureMatchStatus;
  matchConfidence: number; // 0..1
  matchedFixture: MatchedFixtureCandidate | null;
  candidateFixtures: MatchedFixtureCandidate[];
  includedForAnalysis: boolean;
  inferredLeague?: string | null;
  inferredCompetitionCode?: string | null;
  inferredLeagueCovered?: boolean;
}

export interface SlipScanQuotaStatus {
  tier: string;
  isAdmin: boolean;
  enabled: boolean;
  dailyScanLimit: number | null; // null = unlimited
  scansUsedToday: number;
  scansRemainingToday: number | null;
}

export interface SlipExtractionResult {
  sourceMode: 'image' | 'text' | 'manual';
  bookmakerName: string | null;
  totalOddsRead: number | null;
  totalOddsRecomputed: number | null;
  stake: number | null;
  containsBookingCodeNotice: boolean;
  bookingCodeMessage?: string | null;
  cacheHit: boolean;
  scanDurationMs: number;
  legs: ScannedSlipLeg[];
  quota: SlipScanQuotaStatus;
  imageDiscarded: true;
  geminiCallsUsed?: number;
  geminiCallsToday?: number;
}

export interface ConfirmedScannedSlipLeg {
  id: string;
  homeTeam: string;
  awayTeam: string;
  league: string;
  kickoffDateTime: string;
  rawMarketText: string;
  selection: string;
  line: number | null;
  odds: number | null;
  marketCode: string | null;
  marketFamily: string;
  canonicalLabel: string;
  marketStatus: MarketMappingStatus;
  matchStatus: FixtureMatchStatus;
  matchConfidence: number;
  matchedFixtureId: string | null;
  matchedCompetitionCode: string | null;
  matchedKickoffTime: string | null;
}

export interface SavedScannedSlip {
  id: string;
  userId: string;
  bookmakerName: string | null;
  totalOddsRead: number | null;
  totalOddsRecomputed: number | null;
  stake: number | null;
  legs: ConfirmedScannedSlipLeg[];
  confirmedForStage2: boolean;
  createdAt: string;
  updatedAt: string;
}

export function scoreToConfidenceBand(score: number): ConfidenceBand {
  if (!Number.isFinite(score) || score < 0.6) return 'low';
  if (score < 0.85) return 'medium';
  return 'high';
}

export function makeFieldConfidence(score: number, reason?: string): FieldConfidence {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(score) ? score : 0));
  return {
    score: Math.round(clamped * 100) / 100,
    band: scoreToConfidenceBand(clamped),
    ...(reason ? { reason } : {}),
  };
}

export type SlipLegVerdict = 'KEEP' | 'REMOVE' | 'CHANGE' | 'CANT_ANALYSE';

export type SlipLegRemoveReasonCode =
  | 'below_min_probability'
  | 'negative_ev'
  | 'already_started'
  | 'stale_data'
  | 'h2h_conflict'
  | 'thin_history'
  | 'low_lift';

export type Stage2SuggestionOddsSource = 'real_bookmaker' | 'probability_only';

export interface Stage2AlternativeSuggestion {
  kind: 'same_match' | 'other_fixture';
  fixtureId: string;
  matchLabel: string;
  homeTeam: string;
  awayTeam: string;
  league: string;
  competitionId: string | null;
  competitionCode: string | null;
  kickoffTime: string | null;
  marketCode: string;
  marketFamily: string;
  marketName: string;
  selection: string;
  line: number | null;
  calibratedProbability: number;
  baseRate: number;
  lift: number;
  tier: 'HIGH' | 'MEDIUM' | 'LOW';
  hasRealPrice: boolean;
  odds: number | null;
  oddsSource: Stage2SuggestionOddsSource;
  priceLabel: string;
  breakEvenOdds: number | null;
  breakEvenProbability: number | null;
  ev: number | null;
  probGain: number;
  reason: string;
  isSaferSide?: boolean;
}

export interface Stage2LegAnalysis {
  legId: string;
  index: number;
  fixtureId?: string | null;
  homeTeam: string;
  awayTeam: string;
  league: string;
  competitionId: string | null;
  competitionCode: string | null;
  kickoffTime: string | null;
  rawMarketText: string;
  selection: string;
  marketCode: string | null;
  marketFamily: string;
  canonicalLabel: string;
  line: number | null;
  slipOdds: number | null;
  verdict: SlipLegVerdict;
  verdictLabel: string;
  reason: string;
  removeReasonCodes: SlipLegRemoveReasonCode[];
  alreadyStarted: boolean;
  isUnsupportedOrUncovered: boolean;
  abstained: boolean;
  calibratedProbability: number | null;
  marketImpliedProbability?: number | null;
  marketDemarginedProbability?: number | null;
  probabilitySourceLabel?: string | null;
  baseRate: number | null;
  lift: number | null;
  tier: 'HIGH' | 'MEDIUM' | 'LOW' | null;
  dataQualityScore: number | null;
  sampleMatchesCount: number | null;
  isThinHistory: boolean;
  h2hEffect: string | null;
  h2hConflictDetected: boolean;
  h2hMeetingsCount: number;
  teamNewsPending: boolean;
  teamNewsNote: string | null;
  ev: number | null;
  breakEvenOdds: number | null;
  breakEvenProbability?: number | null;
  uncertaintyBand?: number | null;
  valueComparisonLine?: string | null;
  alternative: Stage2AlternativeSuggestion | null;
  sameMatchAlternatives: Stage2AlternativeSuggestion[];
  sameMatchNoBetterReason: string | null;
  replacementLegs: Stage2AlternativeSuggestion[];
  replacementEmptyReason: string | null;
  riskFlags: string[];
}

export type Stage2SuggestionToggleMap = Record<string, boolean>;
export type Stage2SwapSelectionMap = Record<string, Stage2AlternativeSuggestion>;

export interface Stage2WeakestLegInfo {
  legId: string;
  matchLabel: string;
  selection: string;
  calibratedProbability: number;
}

export type ModelHitTone = 'green' | 'amber' | 'red' | 'neutral';

export interface Stage2SlipSummaryMetrics {
  variant: 'current' | 'safer' | 'balanced' | 'custom';
  title: string;
  subtitle: string;
  legsCount: number;
  analysedLegsCount: number;
  unanalysedLegsCount: number;
  includedLegIds: string[];
  droppedLegIds: string[];
  swappedLegIds: string[];
  combinedOdds: number | null;
  combinedOddsIsEstimate: boolean;
  modelFairLegsCount: number;
  unpricedLegsCount?: number;
  rawJointProbability: number | null;
  rawJointPct?: number | null;
  estimatedHitChance: number | null;
  estimatedHitChancePct: number | null;
  marketJointHitChancePct?: number | null;
  marketRawHitChancePct?: number | null;
  breakEvenPct?: number | null;
  modelHitTone?: ModelHitTone;
  adjustmentNote?: string | null;
  hitChanceDeltaPctPoints: number | null;
  calibrationStatus: 'calibrated' | 'uncalibrated_small_sample';
  calibrationFactor: number;
  penaltiesApplied: string[];
  weakestLegs: Stage2WeakestLegInfo[];
  honestNotice: string;
  responsibleFooter: string;
}

export interface Stage2CalibrationRowCompact {
  legsCount: number;
  sampleSlips: number;
  distinctDates: number;
  predictedHitRatePct: number;
  actualHitRatePct: number;
  diffPctPoints: number;
  calibrationFactor: number;
  status: 'calibrated' | 'uncalibrated_small_sample';
}

export interface Stage2AnalysisCounts {
  total: number;
  analysed: number;
  keep: number;
  remove: number;
  change: number;
  cantAnalyse: number;
  abstained: number;
}

export interface Stage2AnalysisResult {
  analyzedAt: string;
  bookmakerName: string | null;
  totalOddsRead: number | null;
  stake: number | null;
  legs: Stage2LegAnalysis[];
  counts: Stage2AnalysisCounts;
  highAbstentionWarning: string | null;
  lowOddsSlipNote?: string | null;
  currentSlip: Stage2SlipSummaryMetrics;
  improvedSlipSafer: Stage2SlipSummaryMetrics;
  improvedSlipBalanced: Stage2SlipSummaryMetrics;
  defaultTogglesSafer: Stage2SuggestionToggleMap;
  defaultTogglesBalanced: Stage2SuggestionToggleMap;
  calibrationTableRows: Stage2CalibrationRowCompact[];
  honestNotice: string;
  responsibleFooter: string;
  quota?: SlipScanQuotaStatus;
}

export interface AdminScannedSlipsSummary {
  totalCount: number;
  totalLegs: number;
  verdictMix: {
    keep: number;
    remove: number;
    change: number;
    cantAnalyse: number;
  };
}

