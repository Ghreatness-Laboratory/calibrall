// CALIBRALL: Live Football Pre-Kickoff Forward Record & Summary Service
// Reads strictly from live `football_picks` joined with `fixtures`.
// Never mixes basketball, never injects seeded/demo rows, and never deletes or hides picks.

import {
  CalibrationBucket,
  Fixture,
  MatchStatus,
  MarketPrediction,
  SettlementStatus,
} from '@/types';
import { getLocalDatabase, isProductionRuntime } from '@/lib/supabase/client';
import { getCanonicalCompetition } from '@/lib/data/canonicalCompetitions';
import { cleanDisplayText, containsObjectObject, formatBinRange, getTeamName } from '@/lib/utils/formatText';
import { resolveFootballMarketLabelAndScope } from './marketCatalog';
import {
  computeFootballPickHash,
  CURRENT_FOOTBALL_EXPLANATION_MODEL_VERSION,
} from './footballPickPersistence';
import { extractMatchStats, settleMarketPrediction } from './settlementEngine';
import { demarginOdds } from './marketPrimaryProbability';
import { cachedQuery, CACHE_TAGS } from '@/lib/cache/nextDataCache';
import { dateKey, findStoredMatchStats } from './matchStatsEnrichment';

const FOOTBALL_PICKS_RECORD_COLUMNS =
  'fixture_id, competition_code, kickoff_time, market_code, market_name, selection, line, calibrated_probability, confidence_tier, bookmaker_odds, bookmaker_name, odds_recorded_at, record_hash, reasoning_json, model_version, recorded_at, voided_reason';

const FIXTURES_RECORD_JOIN_COLUMNS =
  'id, competition_id, competition_code, home_team_id, away_team_id, home_team_name, away_team_name, kickoff_time, status, home_score, away_score, updated_at, payload_json';

export const FORWARD_MARKET_COMPARE_MIN_SAMPLE = 200;

export interface FootballForwardModelVsMarketRow {
  familyKey: string;
  label: string;
  settledPricedCount: number;
  minRequired: number;
  readyForPublish: boolean;
  hitRate: number | null;
  avgModelProb: number | null;
  avgMarketProb: number | null;
  modelBrier: number | null;
  marketBrier: number | null;
  /** Positive means model Brier is lower (better) than market Brier */
  brierAdvantageVsMarket: number | null;
}

export type ForwardRecordResultFilter =
  | 'ALL'
  | 'PENDING'
  | 'WON'
  | 'HALF_WON'
  | 'LOST'
  | 'PUSH'
  | 'VOID';

export interface FootballForwardPickItem {
  id: string;
  fixtureId: string;
  matchLabel: string;
  homeTeamName: string;
  awayTeamName: string;
  competitionCode: string;
  competitionName: string;
  kickoffTime: string;
  recordedAt: string;
  modelVersion: string;
  marketCode: string;
  marketName: string;
  marketScope: string;
  selection: string;
  line: number | null;
  calibratedProbability: number;
  confidenceTier: 'HIGH' | 'MEDIUM' | 'LOW';
  hasRealPrice: boolean;
  bookmakerOdds: number | null;
  bookmakerName: string | null;
  oddsRecordedAt: string | null;
  impliedProbability: number | null;
  recordHash: string;
  settlementStatus: 'PENDING' | 'WON' | 'HALF_WON' | 'LOST' | 'PUSH' | 'VOID';
  settledReason: string;
  actualScore: string | null;
  brierError: number | null;
  logLoss: number | null;
  settledAt: string | null;
  isHiddenModerated: boolean;
}

export interface FootballForwardBreakdownRow {
  key: string;
  label: string;
  totalPicks: number;
  settledCount: number;
  wonCount: number;
  halfWonCount: number;
  lostCount: number;
  pushCount: number;
  voidCount: number;
  hitRate: number | null;
  brierScore: number | null;
  logLoss: number | null;
}

export interface FootballForwardSummary {
  sport: 'football';
  totalPicks: number;
  settledCount: number;
  settledTodayCount: number;
  pendingCount: number;
  wonCount: number;
  halfWonCount: number;
  lostCount: number;
  pushCount: number;
  voidCount: number;
  hitRate: number | null;
  brierScore: number | null;
  logLoss: number | null;
  pricedTotalCount: number;
  pricedSettledCount: number;
  yieldRoi: number | null;
  calibrationBuckets: CalibrationBucket[];
  byLeague: FootballForwardBreakdownRow[];
  byMarket: FootballForwardBreakdownRow[];
  modelVsMarketByFamily?: FootballForwardModelVsMarketRow[];
}

export interface FootballForwardQueryFilters {
  league?: string;
  market?: string;
  tier?: string;
  result?: string;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  pageSize?: number;
}

export interface FootballForwardRecordResult {
  summary: FootballForwardSummary;
  items: FootballForwardPickItem[];
  totalFiltered: number;
  page: number;
  pageSize: number;
  totalPages: number;
  filterOptions: {
    leagues: Array<{ code: string; name: string }>;
    markets: Array<{ code: string; name: string }>;
    tiers: string[];
  };
}

function safeParseJson<T = any>(raw: unknown, fallback: T): T {
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return fallback;
    try {
      return JSON.parse(trimmed) as T;
    } catch {
      return fallback;
    }
  }
  if (typeof raw === 'object') return raw as T;
  return fallback;
}

function isRealBookmakerLabel(raw: unknown): boolean {
  if (typeof raw !== 'string') return false;
  const s = raw.trim();
  if (!s) return false;
  return !/model line|probability only|no market price|no price/i.test(s);
}

export function inferMarketFamilyGroup(marketCode: string): { code: string; label: string } {
  const c = marketCode.toUpperCase();
  if (c.startsWith('1X2_')) return { code: '1X2', label: 'Match Result (1X2)' };
  if (c.startsWith('DC_')) return { code: 'DOUBLE_CHANCE', label: 'Double Chance' };
  if (c.startsWith('DNB_') || c.includes('DRAW_NO_BET')) return { code: 'DNB', label: 'Draw No Bet' };
  if (c.startsWith('AH_') || c.includes('ASIAN_HANDICAP')) return { code: 'ASIAN_HANDICAP', label: 'Asian Handicap' };
  if (c.startsWith('EH_')) return { code: 'EUROPEAN_HANDICAP', label: 'European Handicap' };
  if (c.startsWith('BTTS_')) return { code: 'BTTS', label: 'Both Teams to Score' };
  if (c.startsWith('TOTAL_GOALS_')) return { code: 'TOTAL_GOALS', label: 'Total Goals O/U' };
  if (c.startsWith('TEAM_GOALS_')) return { code: 'TEAM_GOALS', label: 'Team Goals O/U' };
  if (c.startsWith('MULTI_GOALS_') || c.startsWith('TEAM_MULTI_GOALS_') || c.startsWith('FH_MULTI_GOALS_')) {
    return { code: 'MULTI_GOALS', label: 'Multi Goals' };
  }
  if (c.startsWith('GOAL_RUN_')) return { code: 'GOAL_RUNS', label: 'Goal Runs' };
  if (c.startsWith('FH_') || c.startsWith('HSH_') || c.startsWith('2H_')) {
    return { code: 'HALF_MARKETS', label: 'Half Time & Scoring Halves' };
  }
  if (c.includes('CORNERS')) return { code: 'CORNERS', label: 'Corners' };
  if (c.includes('CARDS') || c.includes('BOOKINGS')) return { code: 'CARDS', label: 'Cards' };
  if (c.startsWith('COMBO_')) return { code: 'COMBOS', label: 'Match Combos' };
  return { code: c, label: cleanDisplayText(c) };
}

function extractLineNumber(row: any, reasoning: Record<string, any>): number | null {
  if (row.line !== null && row.line !== undefined && Number.isFinite(Number(row.line))) {
    return Number(row.line);
  }
  const top = reasoning?.topPick;
  if (typeof top?.line === 'number' && Number.isFinite(top.line)) return Number(top.line);
  if (typeof top?.handicapLine === 'number' && Number.isFinite(top.handicapLine)) return Number(top.handicapLine);

  const code = String(row.market_code || '').toUpperCase();
  const ouMatch = code.match(/_[OU](\d+)(?:_PUSH)?$/);
  if (ouMatch) {
    const digits = ouMatch[1];
    if (digits.length === 2) return Number(`${digits[0]}.${digits[1]}`);
    if (digits.length === 3) return Number(`${digits.slice(0, 2)}.${digits[2]}`);
    const n = Number(digits);
    return Number.isFinite(n) ? n : null;
  }
  const ahSigned = code.match(/^AH_(?:HOME|AWAY)_(P|M)([0-9]+(?:_[0-9]+)?)$/);
  if (ahSigned) {
    const sign = ahSigned[1] === 'M' ? -1 : 1;
    const n = Number(ahSigned[2].replace('_', '.'));
    return Number.isFinite(n) ? sign * n : null;
  }
  return null;
}

function buildFixtureFromJoinRow(row: any, fixRow: any, reasoning: Record<string, any>): Fixture {
  const payload = safeParseJson<Record<string, any>>(fixRow?.payload_json, {});
  const compCode = String(fixRow?.competition_code || row.competition_code || payload?.competition?.code || 'PL');
  const comp =
    getCanonicalCompetition(fixRow?.competition_id || compCode) || {
      id: `comp_${compCode.toLowerCase()}`,
      code: compCode,
      name: payload?.competition?.name || compCode,
      country: '',
      emblemUrl: '',
      tier: 1,
      avgGoalsPerGame: 2.6,
      avgCornersPerGame: 9.5,
      avgCardsPerGame: 3.8,
      isActive: true,
    };

  const homeName = getTeamName(
    fixRow?.home_team_name || payload?.homeTeam || reasoning?.homeTeam,
    'Home'
  );
  const awayName = getTeamName(
    fixRow?.away_team_name || payload?.awayTeam || reasoning?.awayTeam,
    'Away'
  );

  const rawStatus = String(fixRow?.status || payload?.status || 'SCHEDULED').toUpperCase();
  const status: MatchStatus =
    rawStatus === 'FINISHED' ||
    rawStatus === 'POSTPONED' ||
    rawStatus === 'CANCELED' ||
    rawStatus === 'IN_PLAY' ||
    rawStatus === 'PAUSED' ||
    rawStatus === 'TIMED'
      ? (rawStatus as MatchStatus)
      : 'SCHEDULED';

  const homeScore =
    fixRow?.home_score !== null && fixRow?.home_score !== undefined
      ? Number(fixRow.home_score)
      : typeof payload?.homeScore === 'number'
      ? payload.homeScore
      : undefined;
  const awayScore =
    fixRow?.away_score !== null && fixRow?.away_score !== undefined
      ? Number(fixRow.away_score)
      : typeof payload?.awayScore === 'number'
      ? payload.awayScore
      : undefined;

  return {
    id: String(row.fixture_id),
    providerId: String(row.fixture_id),
    competitionId: comp.id,
    competition: comp,
    seasonYear: String(payload?.seasonYear || ''),
    homeTeam: {
      id: String(fixRow?.home_team_id || payload?.homeTeam?.id || 'home'),
      name: homeName,
      shortName: homeName,
      tla: homeName.slice(0, 3).toUpperCase(),
      crestUrl: String(payload?.homeTeam?.crestUrl || ''),
    },
    awayTeam: {
      id: String(fixRow?.away_team_id || payload?.awayTeam?.id || 'away'),
      name: awayName,
      shortName: awayName,
      tla: awayName.slice(0, 3).toUpperCase(),
      crestUrl: String(payload?.awayTeam?.crestUrl || ''),
    },
    kickoffTime: String(fixRow?.kickoff_time || row.kickoff_time || ''),
    matchday: Number(payload?.matchday || 1),
    status,
    homeScore,
    awayScore,
    homeHalfTimeScore: typeof payload?.homeHalfTimeScore === 'number' ? payload.homeHalfTimeScore : undefined,
    awayHalfTimeScore: typeof payload?.awayHalfTimeScore === 'number' ? payload.awayHalfTimeScore : undefined,
    homeCorners: typeof payload?.homeCorners === 'number' ? payload.homeCorners : fixRow?.__storedStats?.homeCorners,
    awayCorners: typeof payload?.awayCorners === 'number' ? payload.awayCorners : fixRow?.__storedStats?.awayCorners,
    homeYellowCards: typeof payload?.homeYellowCards === 'number' ? payload.homeYellowCards : fixRow?.__storedStats?.homeYellowCards,
    awayYellowCards: typeof payload?.awayYellowCards === 'number' ? payload.awayYellowCards : fixRow?.__storedStats?.awayYellowCards,
    homeRedCards: typeof payload?.homeRedCards === 'number' ? payload.homeRedCards : fixRow?.__storedStats?.homeRedCards,
    awayRedCards: typeof payload?.awayRedCards === 'number' ? payload.awayRedCards : fixRow?.__storedStats?.awayRedCards,
    goalEvents: Array.isArray(payload?.goalEvents) ? payload.goalEvents : undefined,
    dataFreshness: fixRow?.updated_at ? String(fixRow.updated_at) : String(fixRow?.kickoff_time || row.kickoff_time || ''),
  };
}

function buildSettledReason(
  settlementStatus: 'PENDING' | 'WON' | 'HALF_WON' | 'LOST' | 'PUSH' | 'VOID',
  fixture: Fixture,
  marketCode: string,
  lineComparisonText: string,
  voidedReason: string | null
): string {
  if (voidedReason) return cleanDisplayText(voidedReason);
  if (settlementStatus === 'VOID') {
    if (fixture.status === 'POSTPONED') return 'Postponed';
    if (fixture.status === 'CANCELED') return 'Cancelled';
    return cleanDisplayText(lineComparisonText || 'Voided');
  }
  if (settlementStatus === 'PENDING') {
    if (lineComparisonText === 'Awaiting goal data') return 'Awaiting goal data';
    return 'Awaiting final';
  }
  const h = fixture.homeScore;
  const a = fixture.awayScore;
  const code = marketCode.toUpperCase();
  if (
    (code.startsWith('FH_') || code.includes('HT')) &&
    typeof fixture.homeHalfTimeScore === 'number' &&
    typeof fixture.awayHalfTimeScore === 'number'
  ) {
    const htTotal = fixture.homeHalfTimeScore + fixture.awayHalfTimeScore;
    return `HT ${fixture.homeHalfTimeScore} to ${fixture.awayHalfTimeScore}, ${htTotal} ${htTotal === 1 ? 'goal' : 'goals'}`;
  }
  if (typeof h === 'number' && typeof a === 'number') {
    const totalG = h + a;
    if (settlementStatus === 'HALF_WON') {
      return `FT ${h} to ${a}, ${totalG} ${totalG === 1 ? 'goal' : 'goals'} (Half won)`;
    }
    if (settlementStatus === 'PUSH') {
      return `FT ${h} to ${a}, ${totalG} ${totalG === 1 ? 'goal' : 'goals'} (Push)`;
    }
    return `FT ${h} to ${a}, ${totalG} ${totalG === 1 ? 'goal' : 'goals'}`;
  }
  return cleanDisplayText(lineComparisonText || 'Settled');
}

function computeCalibrationBuckets(
  points: Array<{ p: number; outcome: number }>
): CalibrationBucket[] {
  if (points.length === 0) return [];
  const buckets: CalibrationBucket[] = [];
  for (let i = 0; i < 10; i++) {
    const low = i * 0.1;
    const high = (i + 1) * 0.1;
    const members = points.filter((pt) =>
      i === 9 ? pt.p >= low && pt.p <= high + 1e-9 : pt.p >= low && pt.p < high
    );
    if (members.length === 0) continue;
    const predMean = members.reduce((acc, m) => acc + m.p, 0) / members.length;
    const obsMean = members.reduce((acc, m) => acc + m.outcome, 0) / members.length;
    buckets.push({
      binRange: formatBinRange(low, high),
      binCenter: Number(((low + high) / 2).toFixed(2)),
      predictedProbMean: Number(predMean.toFixed(4)),
      observedFrequency: Number(obsMean.toFixed(4)),
      sampleCount: members.length,
    });
  }
  return buckets;
}

export function hydrateFootballPickItem(row: any, fixRow: any): FootballForwardPickItem | null {
  if (!row || !row.fixture_id || !row.market_code) return null;
  const kickoffTime = String(fixRow?.kickoff_time || row.kickoff_time || '');
  const recordedAt = String(row.recorded_at || '');
  const kickoffMs = Date.parse(kickoffTime);
  const recordedMs = Date.parse(recordedAt);
  // Strict pre-kickoff requirement: generated before kickoff
  if (!Number.isFinite(kickoffMs) || !Number.isFinite(recordedMs) || recordedMs >= kickoffMs) {
    return null;
  }

  const compCode = String(fixRow?.competition_code || row.competition_code || '').toUpperCase();
  if (compCode === 'NBA' || String(fixRow?.competition_id || '') === 'comp_nba') {
    return null;
  }

  const reasoning = safeParseJson<Record<string, any>>(row.reasoning_json, {});
  const top = reasoning?.topPick;
  const fixture = buildFixtureFromJoinRow(row, fixRow, reasoning);

  const marketCode = String(row.market_code);
  const line = extractLineNumber(row, reasoning);
  const calProbRaw =
    row.calibrated_probability !== null && row.calibrated_probability !== undefined
      ? Number(row.calibrated_probability)
      : typeof top?.calibratedProbability === 'number'
      ? top.calibratedProbability
      : 0.5;
  const calibratedProbability = Math.max(0.001, Math.min(0.999, calProbRaw));

  const tierRaw = String(row.confidence_tier || top?.confidenceTier || 'MEDIUM').toUpperCase();
  const confidenceTier: 'HIGH' | 'MEDIUM' | 'LOW' =
    tierRaw === 'HIGH' ? 'HIGH' : tierRaw === 'LOW' ? 'LOW' : 'MEDIUM';
  const modelVersion = String(row.model_version || CURRENT_FOOTBALL_EXPLANATION_MODEL_VERSION);

  const resolvedHomeName = getTeamName(fixture.homeTeam, 'Home');
  const resolvedAwayName = getTeamName(fixture.awayTeam, 'Away');
  const rawMarketNameClean = containsObjectObject(row.market_name)
    ? undefined
    : row.market_name || (containsObjectObject(top?.marketName) ? undefined : top?.marketName);
  const rawSelectionClean = containsObjectObject(row.selection)
    ? undefined
    : row.selection || (containsObjectObject(top?.selection) ? undefined : top?.selection);
  const resolvedScope = resolveFootballMarketLabelAndScope({
    marketCode,
    rawMarketName: rawMarketNameClean,
    rawSelection: rawSelectionClean || marketCode,
    homeTeam: resolvedHomeName,
    awayTeam: resolvedAwayName,
    line: line ?? undefined,
    period: top?.period,
    side: top?.side,
    multiGoalsMeta: top?.multiGoalsMeta,
  });

  const safeMarketName = rawMarketNameClean
    ? cleanDisplayText(String(rawMarketNameClean))
    : resolvedScope.marketName || resolvedScope.marketScope || marketCode;
  const safeSelection = rawSelectionClean
    ? cleanDisplayText(String(rawSelectionClean))
    : resolvedScope.selection;

  const marketPred: MarketPrediction = {
    id: `fbp_${String(row.fixture_id)}`,
    fixtureId: String(row.fixture_id),
    marketCode,
    optionType: top?.optionType || 'over_under_goals',
    marketCategory: top?.marketCategory || 'total_goals',
    marketName: resolvedScope.marketScope || safeMarketName,
    selection: safeSelection,
    line: line ?? undefined,
    handicapLine: line ?? undefined,
    period: top?.period || (marketCode.startsWith('FH_') ? 'FIRST_HALF' : 'REGULAR_TIME'),
    settlementRule: '',
    modelProbability: calibratedProbability,
    modelConfidence: 'MODERATE',
    qualificationStatus: 'PROBABILITY_ANALYSIS_ONLY',
    rankingScore: calibratedProbability,
    isTopPick: true,
    settlementStatus: 'PENDING',
    evidenceTier: confidenceTier,
    dataQualityScore: 1,
    isProbabilityBasedAnalysis: true,
    stateTags: [],
    lineupStatus: 'pre-lineup',
    topFactorContributions: [],
    confidenceTier,
    confidenceReason: '',
  };

  const stats = extractMatchStats(fixture);
  const settled = settleMarketPrediction(marketPred, stats);
  const voidedReason = row.voided_reason ? String(row.voided_reason).trim() : null;

  let settlementStatus: FootballForwardPickItem['settlementStatus'];
  if (voidedReason) {
    settlementStatus = 'VOID';
  } else if (settled.settlementStatus === 'AWAITING_GOAL_DATA') {
    settlementStatus = 'PENDING';
  } else {
    settlementStatus = settled.settlementStatus as FootballForwardPickItem['settlementStatus'];
  }

  // Missing official scores even though status is FINISHED -> remain PENDING rather than guessing
  if (
    fixture.status === 'FINISHED' &&
    (fixture.homeScore === undefined || fixture.awayScore === undefined) &&
    settlementStatus !== 'VOID'
  ) {
    settlementStatus = 'PENDING';
  }

  let brierError: number | null = null;
  let logLoss: number | null = null;
  if (settlementStatus === 'WON' || settlementStatus === 'HALF_WON' || settlementStatus === 'LOST') {
    const outcome = settlementStatus === 'WON' ? 1 : settlementStatus === 'HALF_WON' ? 0.75 : 0;
    brierError = Number(Math.pow(calibratedProbability - outcome, 2).toFixed(4));
    logLoss = Number(
      (-(outcome * Math.log(calibratedProbability) + (1 - outcome) * Math.log(1 - calibratedProbability))).toFixed(4)
    );
  }

  const rawOdds = row.bookmaker_odds !== null && row.bookmaker_odds !== undefined ? Number(row.bookmaker_odds) : null;
  const rawBookie = row.bookmaker_name ? String(row.bookmaker_name) : null;
  const rawOddsTs = row.odds_recorded_at ? String(row.odds_recorded_at) : null;
  const hasRealPrice = Boolean(
    rawOdds !== null &&
      Number.isFinite(rawOdds) &&
      rawOdds > 1.0 &&
      isRealBookmakerLabel(rawBookie) &&
      rawOddsTs
  );

  const recordHash =
    row.record_hash && String(row.record_hash).startsWith('0x')
      ? String(row.record_hash)
      : computeFootballPickHash({
          fixtureId: String(row.fixture_id),
          marketCode,
          line,
          probability: calibratedProbability,
          modelVersion,
          createdAt: recordedAt,
        });

  const actualScore =
    typeof fixture.homeScore === 'number' && typeof fixture.awayScore === 'number'
      ? `${fixture.homeScore} to ${fixture.awayScore}`
      : null;

  const settledAt =
    settlementStatus === 'PENDING'
      ? null
      : fixRow?.updated_at
      ? String(fixRow.updated_at)
      : kickoffTime;

  return {
    id: `fbp_${String(row.fixture_id)}`,
    fixtureId: String(row.fixture_id),
    matchLabel: cleanDisplayText(`${resolvedHomeName} vs ${resolvedAwayName}`),
    homeTeamName: resolvedHomeName,
    awayTeamName: resolvedAwayName,
    competitionCode: fixture.competition.code,
    competitionName: cleanDisplayText(fixture.competition.name),
    kickoffTime,
    recordedAt,
    modelVersion,
    marketCode,
    marketName: safeMarketName,
    marketScope: resolvedScope.marketScope || safeMarketName,
    selection: safeSelection,
    line,
    calibratedProbability,
    confidenceTier,
    hasRealPrice,
    bookmakerOdds: hasRealPrice ? rawOdds : null,
    bookmakerName: hasRealPrice ? cleanDisplayText(rawBookie!) : null,
    oddsRecordedAt: hasRealPrice ? rawOddsTs : null,
    impliedProbability: hasRealPrice && rawOdds ? Number((1 / rawOdds).toFixed(4)) : null,
    recordHash,
    settlementStatus,
    settledReason: buildSettledReason(
      settlementStatus,
      fixture,
      marketCode,
      settled.lineComparisonText,
      voidedReason
    ),
    actualScore,
    brierError,
    logLoss,
    settledAt,
    isHiddenModerated: Boolean(row.is_hidden === 1 || row.is_hidden === true),
  };
}

function summarizeFootballRows(items: FootballForwardPickItem[], todayDateUtc: string): FootballForwardSummary {
  let settledCount = 0;
  let settledTodayCount = 0;
  let pendingCount = 0;
  let wonCount = 0;
  let halfWonCount = 0;
  let lostCount = 0;
  let pushCount = 0;
  let voidCount = 0;
  let brierSum = 0;
  let brierN = 0;
  let llSum = 0;
  let llN = 0;
  let pricedTotalCount = 0;
  let pricedSettledCount = 0;
  let pricedProfit = 0;
  const calPoints: Array<{ p: number; outcome: number }> = [];

  type Agg = FootballForwardBreakdownRow & { brierSum: number; llSum: number; gradedCount: number };
  const leagueAgg = new Map<string, Agg>();
  const marketAgg = new Map<string, Agg>();

  const ensureAgg = (map: Map<string, Agg>, key: string, label: string): Agg => {
    const existing = map.get(key);
    if (existing) return existing;
    const created: Agg = {
      key,
      label,
      totalPicks: 0,
      settledCount: 0,
      wonCount: 0,
      halfWonCount: 0,
      lostCount: 0,
      pushCount: 0,
      voidCount: 0,
      hitRate: null,
      brierScore: null,
      logLoss: null,
      brierSum: 0,
      llSum: 0,
      gradedCount: 0,
    };
    map.set(key, created);
    return created;
  };

  type MvmAgg = {
    familyKey: string;
    label: string;
    n: number;
    ySum: number;
    mSum: number;
    mktSum: number;
    brierModelSum: number;
    brierMktSum: number;
  };
  const mvmAgg = new Map<string, MvmAgg>();

  for (const item of items) {
    if (item.hasRealPrice) pricedTotalCount++;

    const lg = ensureAgg(leagueAgg, item.competitionCode, item.competitionName);
    const fam = inferMarketFamilyGroup(item.marketCode);
    const mk = ensureAgg(marketAgg, fam.code, fam.label);

    lg.totalPicks++;
    mk.totalPicks++;

    const settledDay = (item.settledAt || item.kickoffTime || '').slice(0, 10);

    if (item.settlementStatus === 'PENDING') {
      pendingCount++;
    } else if (item.settlementStatus === 'VOID') {
      voidCount++;
      lg.voidCount++;
      mk.voidCount++;
    } else if (item.settlementStatus === 'PUSH') {
      settledCount++;
      pushCount++;
      lg.settledCount++;
      mk.settledCount++;
      lg.pushCount++;
      mk.pushCount++;
      if (settledDay === todayDateUtc) settledTodayCount++;
      if (item.hasRealPrice && item.bookmakerOdds) pricedSettledCount++;
    } else {
      settledCount++;
      lg.settledCount++;
      mk.settledCount++;
      if (settledDay === todayDateUtc) settledTodayCount++;

      const outcome =
        item.settlementStatus === 'WON' ? 1 : item.settlementStatus === 'HALF_WON' ? 0.75 : 0;
      calPoints.push({ p: item.calibratedProbability, outcome });

      if (item.settlementStatus === 'WON') {
        wonCount++;
        lg.wonCount++;
        mk.wonCount++;
      } else if (item.settlementStatus === 'HALF_WON') {
        halfWonCount++;
        lg.halfWonCount++;
        mk.halfWonCount++;
      } else {
        lostCount++;
        lg.lostCount++;
        mk.lostCount++;
      }

      if (item.brierError !== null && item.logLoss !== null) {
        brierSum += item.brierError;
        brierN++;
        llSum += item.logLoss;
        llN++;
        lg.brierSum += item.brierError;
        lg.llSum += item.logLoss;
        lg.gradedCount++;
        mk.brierSum += item.brierError;
        mk.llSum += item.logLoss;
        mk.gradedCount++;
      }

      if (item.hasRealPrice && item.bookmakerOdds) {
        pricedSettledCount++;
        if (item.settlementStatus === 'WON') pricedProfit += item.bookmakerOdds - 1;
        else if (item.settlementStatus === 'HALF_WON') pricedProfit += (item.bookmakerOdds - 1) * 0.5;
        else pricedProfit -= 1;

        const mktProb =
          typeof item.impliedProbability === 'number' &&
          item.impliedProbability > 0.01 &&
          item.impliedProbability < 0.99
            ? item.impliedProbability
            : demarginOdds(item.bookmakerOdds).demargined;
        const pM = Math.max(0.01, Math.min(0.99, item.calibratedProbability));
        let mv = mvmAgg.get(fam.code);
        if (!mv) {
          mv = {
            familyKey: fam.code,
            label: fam.label,
            n: 0,
            ySum: 0,
            mSum: 0,
            mktSum: 0,
            brierModelSum: 0,
            brierMktSum: 0,
          };
          mvmAgg.set(fam.code, mv);
        }
        mv.n++;
        mv.ySum += outcome;
        mv.mSum += pM;
        mv.mktSum += mktProb;
        mv.brierModelSum += (pM - outcome) ** 2;
        mv.brierMktSum += (mktProb - outcome) ** 2;
      }
    }
  }

  const finalizeAgg = (map: Map<string, Agg>): FootballForwardBreakdownRow[] =>
    Array.from(map.values())
      .map((r) => {
        const dec = r.wonCount + r.halfWonCount + r.lostCount;
        return {
          key: r.key,
          label: r.label,
          totalPicks: r.totalPicks,
          settledCount: r.settledCount,
          wonCount: r.wonCount,
          halfWonCount: r.halfWonCount,
          lostCount: r.lostCount,
          pushCount: r.pushCount,
          voidCount: r.voidCount,
          hitRate: dec > 0 ? Math.round(((r.wonCount + 0.5 * r.halfWonCount) / dec) * 10000) / 10000 : null,
          brierScore: r.gradedCount > 0 ? Math.round((r.brierSum / r.gradedCount) * 10000) / 10000 : null,
          logLoss: r.gradedCount > 0 ? Math.round((r.llSum / r.gradedCount) * 10000) / 10000 : null,
        };
      })
      .sort((a, b) => b.totalPicks - a.totalPicks || a.label.localeCompare(b.label));

  const decisive = wonCount + halfWonCount + lostCount;
  return {
    sport: 'football',
    totalPicks: items.length,
    settledCount,
    settledTodayCount,
    pendingCount,
    wonCount,
    halfWonCount,
    lostCount,
    pushCount,
    voidCount,
    hitRate:
      decisive > 0
        ? Math.round(((wonCount + 0.5 * halfWonCount) / decisive) * 10000) / 10000
        : null,
    brierScore: brierN > 0 ? Math.round((brierSum / brierN) * 10000) / 10000 : null,
    logLoss: llN > 0 ? Math.round((llSum / llN) * 10000) / 10000 : null,
    pricedTotalCount,
    pricedSettledCount,
    yieldRoi:
      pricedSettledCount > 0
        ? Math.round(((pricedProfit * 100) / pricedSettledCount) * 100) / 100
        : null,
    calibrationBuckets: computeCalibrationBuckets(calPoints),
    byLeague: finalizeAgg(leagueAgg),
    byMarket: finalizeAgg(marketAgg),
    modelVsMarketByFamily: Array.from(mvmAgg.values())
      .map((r): FootballForwardModelVsMarketRow => {
        const ready = r.n >= FORWARD_MARKET_COMPARE_MIN_SAMPLE;
        const modelBrier = ready ? Math.round((r.brierModelSum / r.n) * 10000) / 10000 : null;
        const marketBrier = ready ? Math.round((r.brierMktSum / r.n) * 10000) / 10000 : null;
        return {
          familyKey: r.familyKey,
          label: cleanDisplayText(r.label),
          settledPricedCount: r.n,
          minRequired: FORWARD_MARKET_COMPARE_MIN_SAMPLE,
          readyForPublish: ready,
          hitRate: ready ? Math.round((r.ySum / r.n) * 10000) / 10000 : null,
          avgModelProb: ready ? Math.round((r.mSum / r.n) * 10000) / 10000 : null,
          avgMarketProb: ready ? Math.round((r.mktSum / r.n) * 10000) / 10000 : null,
          modelBrier,
          marketBrier,
          brierAdvantageVsMarket:
            ready && modelBrier !== null && marketBrier !== null
              ? Math.round((marketBrier - modelBrier) * 10000) / 10000
              : null,
        };
      })
      .sort((a, b) => b.settledPricedCount - a.settledPricedCount),
  };
}

/**
 * Finished fixtures arrive from the live feed without corner and card counts.
 * Look them up in the stored `matches` table (real data only). Failures are ignored,
 * so a pick whose stats are not found simply stays pending.
 */
async function attachStoredMatchStats(
  client: any,
  fixturesById: Map<string, any>,
  chunkArray: <T>(items: T[], size?: number) => T[][]
): Promise<void> {
  try {
    const needing = Array.from(fixturesById.values()).filter((f) => {
      const payload = safeParseJson<Record<string, any>>(f?.payload_json, {});
      return (
        String(f?.status || '').toUpperCase() === 'FINISHED' &&
        (typeof payload?.homeCorners !== 'number' || typeof payload?.homeYellowCards !== 'number')
      );
    });
    if (needing.length === 0) return;
    const dates = Array.from(new Set(needing.map((f) => dateKey(f.kickoff_time)).filter(Boolean)));
    const rows: any[] = [];
    for (const chunk of chunkArray(dates, 40)) {
      const { data } = await client
        .from('matches')
        .select(
          'competition_code, kickoff_date, home_team_name, away_team_name, home_corners, away_corners, home_yellow_cards, away_yellow_cards, home_red_cards, away_red_cards'
        )
        .in('kickoff_date', chunk)
        .limit(5000);
      if (Array.isArray(data)) rows.push(...data);
    }
    if (rows.length === 0) return;
    for (const f of needing) {
      const stats = findStoredMatchStats(f, rows);
      if (stats) f.__storedStats = stats;
    }
  } catch {
    // Best effort: leave picks pending rather than guess.
  }
}

export async function loadRawFootballPickAndFixtureRows(): Promise<{
  picks: any[];
  fixturesById: Map<string, any>;
}> {
  const { getSupabaseServiceClient } = await import('@/lib/supabase/serverAuth');
  const serviceClient = getSupabaseServiceClient();

  if (serviceClient) {
    const { fetchAllRows, chunkArray } = await import('@/lib/supabase/pagination');
    const { data: picks } = await fetchAllRows<any>((from, to) =>
      serviceClient
        .from('football_picks')
        .select(FOOTBALL_PICKS_RECORD_COLUMNS)
        .not('market_code', 'is', null)
        .order('kickoff_time', { ascending: false })
        .range(from, to)
    );
    const pickRows = Array.isArray(picks) ? picks : [];
    const fixturesById = new Map<string, any>();
    const ids = Array.from(new Set(pickRows.map((p) => String(p.fixture_id)).filter(Boolean)));
    for (const chunk of chunkArray(ids, 200)) {
      const { data: fx } = await serviceClient
        .from('fixtures')
        .select(FIXTURES_RECORD_JOIN_COLUMNS)
        .in('id', chunk);
      for (const f of fx || []) {
        fixturesById.set(String(f.id), f);
      }
    }
    await attachStoredMatchStats(serviceClient, fixturesById, chunkArray);
    return { picks: pickRows, fixturesById };
  }

  if (isProductionRuntime()) {
    return { picks: [], fixturesById: new Map() };
  }

  const db = getLocalDatabase();
  if (!db) {
    return { picks: [], fixturesById: new Map() };
  }

  const pickRows = db
    .prepare(
      `SELECT ${FOOTBALL_PICKS_RECORD_COLUMNS}
       FROM football_picks
       WHERE market_code IS NOT NULL
       ORDER BY kickoff_time DESC, recorded_at DESC`
    )
    .all() as any[];

  const fixturesById = new Map<string, any>();
  const ids = Array.from(new Set(pickRows.map((p) => String(p.fixture_id)).filter(Boolean)));
  for (let i = 0; i < ids.length; i += 200) {
    const chunk = ids.slice(i, i + 200);
    const placeholders = chunk.map(() => '?').join(', ');
    const fxRows = db
      .prepare(`SELECT ${FIXTURES_RECORD_JOIN_COLUMNS} FROM fixtures WHERE id IN (${placeholders})`)
      .all(...chunk) as any[];
    for (const f of fxRows) {
      fixturesById.set(String(f.id), f);
    }
  }

  return { picks: pickRows, fixturesById };
}

async function computeFootballForwardRecord(
  filters: FootballForwardQueryFilters = {}
): Promise<FootballForwardRecordResult> {
  const pageSize = Math.max(1, Math.min(50, Number(filters.pageSize) || 20));
  const requestedPage = Math.max(1, Number(filters.page) || 1);

  try {
    const { picks, fixturesById } = await loadRawFootballPickAndFixtureRows();
    const hydrated: FootballForwardPickItem[] = [];

    for (const row of picks) {
      const fixRow = fixturesById.get(String(row.fixture_id)) || null;
      const item = hydrateFootballPickItem(row, fixRow);
      if (item) hydrated.push(item);
    }

    // Sort strictly newest first by kickoffTime DESC, recordedAt DESC
    hydrated.sort((a, b) => {
      const ka = Date.parse(a.kickoffTime) || 0;
      const kb = Date.parse(b.kickoffTime) || 0;
      if (kb !== ka) return kb - ka;
      return (Date.parse(b.recordedAt) || 0) - (Date.parse(a.recordedAt) || 0);
    });

    const todayUtc = new Date().toISOString().slice(0, 10);
    const summary = summarizeFootballRows(hydrated, todayUtc);

    const leagueMap = new Map<string, string>();
    const marketMap = new Map<string, string>();
    const tierSet = new Set<string>();
    for (const item of hydrated) {
      leagueMap.set(item.competitionCode, item.competitionName);
      const fam = inferMarketFamilyGroup(item.marketCode);
      marketMap.set(fam.code, fam.label);
      tierSet.add(item.confidenceTier);
    }

    const filtered = hydrated.filter((item) => {
      if (filters.league && filters.league !== 'ALL' && item.competitionCode !== filters.league) {
        return false;
      }
      if (filters.market && filters.market !== 'ALL') {
        const fam = inferMarketFamilyGroup(item.marketCode);
        if (fam.code !== filters.market && item.marketCode !== filters.market) return false;
      }
      if (filters.tier && filters.tier !== 'ALL' && item.confidenceTier !== filters.tier) {
        return false;
      }
      if (filters.result && filters.result !== 'ALL' && item.settlementStatus !== filters.result) {
        return false;
      }
      const dateStr = item.kickoffTime.slice(0, 10);
      if (filters.dateFrom && dateStr && dateStr < filters.dateFrom) return false;
      if (filters.dateTo && dateStr && dateStr > filters.dateTo) return false;
      return true;
    });

    const totalFiltered = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalFiltered / pageSize));
    const page = Math.min(requestedPage, totalPages);
    const start = (page - 1) * pageSize;
    const items = filtered.slice(start, start + pageSize);

    return {
      summary,
      items,
      totalFiltered,
      page,
      pageSize,
      totalPages,
      filterOptions: {
        leagues: Array.from(leagueMap.entries())
          .map(([code, name]) => ({ code, name }))
          .sort((a, b) => a.name.localeCompare(b.name)),
        markets: Array.from(marketMap.entries())
          .map(([code, name]) => ({ code, name }))
          .sort((a, b) => a.name.localeCompare(b.name)),
        tiers: Array.from(tierSet).sort(),
      },
    };
  } catch {
    return {
      summary: summarizeFootballRows([], new Date().toISOString().slice(0, 10)),
      items: [],
      totalFiltered: 0,
      page: 1,
      pageSize,
      totalPages: 1,
      filterOptions: { leagues: [], markets: [], tiers: [] },
    };
  }
}

export const queryFootballForwardRecord = cachedQuery(
  computeFootballForwardRecord,
  ['football-forward-record-v1'],
  {
    revalidate: 180,
    tags: [CACHE_TAGS.performance, CACHE_TAGS.picks, CACHE_TAGS.fixtures],
  }
);
