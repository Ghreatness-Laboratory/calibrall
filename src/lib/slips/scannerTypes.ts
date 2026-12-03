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
