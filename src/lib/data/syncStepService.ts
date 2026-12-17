import {
  getLocalDatabase,
  isProductionRuntime,
  isSupabaseConfigured,
  supabase,
} from '@/lib/supabase/client';
import { getSupabaseServiceClient } from '@/lib/supabase/serverAuth';
import { serverCache } from '@/lib/cache/serverCache';
import { getFootballDataProvider } from './provider';
import { getFixturesFromDatabase, updateFixtureVerifiedOddsInDatabase } from './fixturesDatabase';
import { matchesStore } from './matchesStore';
import { loadStoredFootballPicksBatch } from '@/lib/prediction/footballPickPersistence';
import {
  RECOMPUTE_BATCH_SIZE,
  RECOMPUTE_TIME_BUDGET_MS,
  runFootballRecomputeBatch,
  type RecomputePersistedJob,
} from '@/lib/prediction/recomputeBatched';
import {
  getStaleFixturesAudit,
  reconcileAndSyncStaleFixtures,
  reconcileStaleFixturesFromMatchesOnly,
  runSeasonCatchupBatch,
  syncRecentResultsAndCompleteness,
} from './resultsIngestion';
import { queryFootballForwardRecord } from '@/lib/prediction/footballForwardRecord';
import { shadowLearningLoop } from '@/lib/prediction/shadowLearningLoop';
import {
  BASKETBALL_SYNC_ENABLED,
  getLeaguePriorityTier,
  PROVIDER_BUDGETS,
  SkippedLeagueRecord,
  SyncMode,
  TIER_2_LEAGUES,
  TIER_3_LEAGUES,
} from './providerBudget';
import {
  getOddsSnapshotsFreshnessSummary,
  getProviderSyncState,
  getTheOddsApiCreditsUsedToday,
  loggedProviderFetch,
  SHARED_DAILY_ODDS_CAP,
  upsertProviderSyncState,
} from './providerCallLogger';
import { lookupCanonicalTeam } from './canonicalTeams';
import {
  recomputeBasketballSlateAndPicks,
  runBasketballSettlement,
  syncBasketballFixturesOnly,
} from '@/lib/basketball/liveSync';
import { pruneOldBasketballOddsSnapshots } from '@/lib/basketball/oddsService';
import { bustBasketballSlateCache } from '@/lib/basketball/readService';
import { ensureDailyRecordSlips, settleDailyRecordSlips } from '@/lib/slips/dailySlipRecord';
import { precomputeDailySlipCandidates } from '@/lib/slips/candidateBuilder';
import { precomputeMarketFinderPool } from '@/lib/markets/marketFinderService';

export type SyncStepName = 'fixtures' | 'results' | 'recompute' | 'settlement';
export const ALL_SYNC_STEPS: SyncStepName[] = ['fixtures', 'results', 'recompute', 'settlement'];

export interface SyncStepStateRecord {
  stepName: SyncStepName;
  status: string;
  sport: string;
  cursor: string | null;
  totalItems: number;
  processedItems: number;
  lastStartedAt: string | null;
  lastFinishedAt: string | null;
  durationMs: number | null;
  lastError: string | null;
  details: Record<string, any>;
  updatedAt: string;
}

export interface SyncStepRunResult {
  step: SyncStepName;
  ok: boolean;
  status: string;
  durationMs: number;
  state: SyncStepStateRecord;
  results: Record<string, any>;
}

const ODDS_API_LEAGUES: Array<{ code: string; name: string; sportKey: string }> = [
  { code: 'PL', name: 'Premier League', sportKey: 'soccer_epl' },
  { code: 'CL', name: 'UEFA Champions League', sportKey: 'soccer_uefa_champs_league' },
  { code: 'PD', name: 'La Liga', sportKey: 'soccer_spain_la_liga' },
  { code: 'BL1', name: 'Bundesliga', sportKey: 'soccer_germany_bundesliga' },
  { code: 'SA', name: 'Serie A', sportKey: 'soccer_italy_serie_a' },
  { code: 'FL1', name: 'Ligue 1', sportKey: 'soccer_france_ligue_one' },
  { code: 'ELC', name: 'Championship', sportKey: 'soccer_efl_champ' },
  { code: 'BSA', name: 'Campeonato Brasileiro Série A', sportKey: 'soccer_brazil_campeonato' },
  { code: 'DED', name: 'Eredivisie', sportKey: 'soccer_netherlands_eredivisie' },
  { code: 'PPL', name: 'Primeira Liga', sportKey: 'soccer_portugal_primeira_liga' },
  { code: 'SC0', name: 'Scottish Premiership', sportKey: 'soccer_spl' },
  { code: 'DNK', name: 'Danish Superliga', sportKey: 'soccer_denmark_superliga' },
];

function safeParseJson<T>(raw: unknown, fallback: T): T {
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw === 'object') return raw as T;
  if (typeof raw === 'string' && raw.trim()) {
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }
  return fallback;
}

function defaultStepState(stepName: SyncStepName): SyncStepStateRecord {
  return {
    stepName,
    status: 'IDLE',
    sport: 'all',
    cursor: null,
    totalItems: 0,
    processedItems: 0,
    lastStartedAt: null,
    lastFinishedAt: null,
    durationMs: null,
    lastError: null,
    details: {},
    updatedAt: '',
  };
}

function mapStepRow(row: any): SyncStepStateRecord {
  return {
    stepName: row.step_name as SyncStepName,
    status: String(row.status || 'IDLE'),
    sport: String(row.sport || 'all'),
    cursor: row.cursor !== null && row.cursor !== undefined ? String(row.cursor) : null,
    totalItems: Number(row.total_items) || 0,
    processedItems: Number(row.processed_items) || 0,
    lastStartedAt: row.last_started_at ? String(row.last_started_at) : null,
    lastFinishedAt: row.last_finished_at ? String(row.last_finished_at) : null,
    durationMs: row.duration_ms !== null && row.duration_ms !== undefined ? Number(row.duration_ms) : null,
    lastError: row.last_error ? String(row.last_error) : null,
    details: safeParseJson<Record<string, any>>(row.details_json, {}),
    updatedAt: String(row.updated_at || ''),
  };
}

export async function readSyncStepStates(): Promise<SyncStepStateRecord[]> {
  const byStep = new Map<SyncStepName, SyncStepStateRecord>();
  for (const name of ALL_SYNC_STEPS) {
    byStep.set(name, defaultStepState(name));
  }

  try {
    const serviceClient = getSupabaseServiceClient();
    if (serviceClient) {
      const { data, error } = await serviceClient.from('sync_step_state').select('*');
      if (!error && Array.isArray(data)) {
        for (const r of data) {
          if (ALL_SYNC_STEPS.includes(r.step_name)) {
            byStep.set(r.step_name as SyncStepName, mapStepRow(r));
          }
        }
      }
      return ALL_SYNC_STEPS.map((name) => byStep.get(name)!);
    }

    if (!isProductionRuntime()) {
      const db = getLocalDatabase();
      if (db) {
        const rows = db.prepare(`SELECT * FROM sync_step_state`).all() as any[];
        for (const r of rows) {
          if (ALL_SYNC_STEPS.includes(r.step_name)) {
            byStep.set(r.step_name as SyncStepName, mapStepRow(r));
          }
        }
      }
    }
  } catch {
    // Non-fatal read fallback
  }

  return ALL_SYNC_STEPS.map((name) => byStep.get(name)!);
}

export async function upsertSyncStepState(
  stepName: SyncStepName,
  patch: Partial<{
    status: string;
    sport: string;
    cursor: string | null;
    totalItems: number;
    processedItems: number;
    lastStartedAt: string | null;
    lastFinishedAt: string | null;
    durationMs: number | null;
    lastError: string | null;
    details: Record<string, any>;
  }>
): Promise<SyncStepStateRecord> {
  const existingList = await readSyncStepStates();
  const prev = existingList.find((s) => s.stepName === stepName) || defaultStepState(stepName);
  const nowIso = new Date().toISOString();

  const merged: SyncStepStateRecord = {
    stepName,
    status: patch.status ?? prev.status,
    sport: patch.sport ?? prev.sport,
    cursor: patch.cursor !== undefined ? patch.cursor : prev.cursor,
    totalItems: patch.totalItems ?? prev.totalItems,
    processedItems: patch.processedItems ?? prev.processedItems,
    lastStartedAt: patch.lastStartedAt !== undefined ? patch.lastStartedAt : prev.lastStartedAt,
    lastFinishedAt: patch.lastFinishedAt !== undefined ? patch.lastFinishedAt : prev.lastFinishedAt,
    durationMs: patch.durationMs !== undefined ? patch.durationMs : prev.durationMs,
    lastError: patch.lastError !== undefined ? patch.lastError : prev.lastError,
    details: patch.details !== undefined ? patch.details : prev.details,
    updatedAt: nowIso,
  };

  try {
    const serviceClient = getSupabaseServiceClient();
    if (serviceClient) {
      await serviceClient.from('sync_step_state').upsert(
        {
          step_name: merged.stepName,
          status: merged.status,
          sport: merged.sport,
          cursor: merged.cursor,
          total_items: merged.totalItems,
          processed_items: merged.processedItems,
          last_started_at: merged.lastStartedAt,
          last_finished_at: merged.lastFinishedAt,
          duration_ms: merged.durationMs,
          last_error: merged.lastError,
          details_json: merged.details,
          updated_at: nowIso,
        },
        { onConflict: 'step_name' }
      );
      return merged;
    }

    if (!isProductionRuntime()) {
      const db = getLocalDatabase();
      if (db) {
        db.prepare(
          `INSERT INTO sync_step_state (
            step_name, status, sport, cursor, total_items, processed_items,
            last_started_at, last_finished_at, duration_ms, last_error, details_json, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(step_name) DO UPDATE SET
            status = excluded.status,
            sport = excluded.sport,
            cursor = excluded.cursor,
            total_items = excluded.total_items,
            processed_items = excluded.processed_items,
            last_started_at = excluded.last_started_at,
            last_finished_at = excluded.last_finished_at,
            duration_ms = excluded.duration_ms,
            last_error = excluded.last_error,
            details_json = excluded.details_json,
            updated_at = excluded.updated_at`
        ).run(
          merged.stepName,
          merged.status,
          merged.sport,
          merged.cursor,
          merged.totalItems,
          merged.processedItems,
          merged.lastStartedAt,
          merged.lastFinishedAt,
          merged.durationMs,
          merged.lastError,
          JSON.stringify(merged.details || {}),
          nowIso
        );
      }
    }
  } catch {
    // Non-fatal state write error
  }

  return merged;
}

const CATCHUP_STEP_KEY = 'catchup';

export interface PersistedCatchupState {
  hasPendingJob: boolean;
  status: 'IDLE' | 'RUNNING' | 'PARTIAL' | 'COMPLETED' | 'ERROR';
  cursor: number;
  completedSteps: number;
  totalSteps: number;
  totalInserted: number;
  ingestedByLeague: Record<string, number>;
  lastLabel: string | null;
  done: boolean;
  rateLimitedPause: boolean;
  errors: string[];
  databaseSizeBytesBefore: number | null;
  databaseSizeBytesAfter: number | null;
  startedAt: string | null;
  updatedAt: string | null;
}

function defaultCatchupState(): PersistedCatchupState {
  return {
    hasPendingJob: false,
    status: 'IDLE',
    cursor: 0,
    completedSteps: 0,
    totalSteps: 0,
    totalInserted: 0,
    ingestedByLeague: {},
    lastLabel: null,
    done: false,
    rateLimitedPause: false,
    errors: [],
    databaseSizeBytesBefore: null,
    databaseSizeBytesAfter: null,
    startedAt: null,
    updatedAt: null,
  };
}

function mapCatchupRow(row: any): PersistedCatchupState {
  const details = safeParseJson<Record<string, any>>(row?.details_json, {});
  const statusRaw = String(row?.status || 'IDLE').toUpperCase();
  const status: PersistedCatchupState['status'] =
    statusRaw === 'RUNNING' ||
    statusRaw === 'PARTIAL' ||
    statusRaw === 'COMPLETED' ||
    statusRaw === 'ERROR'
      ? statusRaw
      : 'IDLE';
  const cursorNum = Math.max(0, Number(row?.cursor ?? details.cursor ?? 0) || 0);
  const totalSteps = Math.max(0, Number(row?.total_items ?? details.totalSteps ?? 0) || 0);
  const completedSteps = Math.max(0, Number(row?.processed_items ?? details.completedSteps ?? 0) || 0);
  const done = Boolean(details.done) || status === 'COMPLETED';
  const hasPendingJob = !done && (status === 'PARTIAL' || status === 'RUNNING' || (totalSteps > 0 && cursorNum > 0 && cursorNum < totalSteps));

  return {
    hasPendingJob,
    status,
    cursor: cursorNum,
    completedSteps,
    totalSteps,
    totalInserted: Math.max(0, Number(details.totalInserted ?? 0) || 0),
    ingestedByLeague:
      details.ingestedByLeague && typeof details.ingestedByLeague === 'object'
        ? (details.ingestedByLeague as Record<string, number>)
        : {},
    lastLabel: typeof details.lastLabel === 'string' ? details.lastLabel : null,
    done,
    rateLimitedPause: Boolean(details.rateLimitedPause),
    errors: Array.isArray(details.errors) ? details.errors.map(String).slice(0, 20) : [],
    databaseSizeBytesBefore:
      typeof details.databaseSizeBytesBefore === 'number' ? details.databaseSizeBytesBefore : null,
    databaseSizeBytesAfter:
      typeof details.databaseSizeBytesAfter === 'number' ? details.databaseSizeBytesAfter : null,
    startedAt: row?.last_started_at ? String(row.last_started_at) : null,
    updatedAt: row?.updated_at ? String(row.updated_at) : null,
  };
}

export async function readCatchupStepState(): Promise<PersistedCatchupState> {
  try {
    const serviceClient = getSupabaseServiceClient();
    if (serviceClient) {
      const { data, error } = await serviceClient
        .from('sync_step_state')
        .select('*')
        .eq('step_name', CATCHUP_STEP_KEY)
        .maybeSingle();
      if (!error && data) {
        return mapCatchupRow(data);
      }
      return defaultCatchupState();
    }

    if (!isProductionRuntime()) {
      const db = getLocalDatabase();
      if (db) {
        const row = db
          .prepare(`SELECT * FROM sync_step_state WHERE step_name = ? LIMIT 1`)
          .get(CATCHUP_STEP_KEY) as any;
        if (row) {
          return mapCatchupRow(row);
        }
      }
    }
  } catch {
    // Non-fatal fallback
  }
  return defaultCatchupState();
}

export async function saveCatchupStepState(
  patch: Partial<PersistedCatchupState>
): Promise<PersistedCatchupState> {
  const prev = await readCatchupStepState();
  const nowIso = new Date().toISOString();
  const merged: PersistedCatchupState = {
    ...prev,
    ...patch,
    updatedAt: nowIso,
  };
  merged.hasPendingJob =
    !merged.done &&
    (merged.status === 'PARTIAL' ||
      merged.status === 'RUNNING' ||
      (merged.totalSteps > 0 && merged.cursor > 0 && merged.cursor < merged.totalSteps));

  const detailsPayload = {
    cursor: merged.cursor,
    completedSteps: merged.completedSteps,
    totalSteps: merged.totalSteps,
    totalInserted: merged.totalInserted,
    ingestedByLeague: merged.ingestedByLeague,
    lastLabel: merged.lastLabel,
    done: merged.done,
    rateLimitedPause: merged.rateLimitedPause,
    errors: merged.errors.slice(0, 20),
    databaseSizeBytesBefore: merged.databaseSizeBytesBefore,
    databaseSizeBytesAfter: merged.databaseSizeBytesAfter,
  };
  const lastErr = merged.errors.length > 0 ? merged.errors.join('; ').slice(0, 800) : null;

  try {
    const serviceClient = getSupabaseServiceClient();
    if (serviceClient) {
      await serviceClient.from('sync_step_state').upsert(
        {
          step_name: CATCHUP_STEP_KEY,
          status: merged.status,
          sport: 'football',
          cursor: String(merged.cursor),
          total_items: merged.totalSteps,
          processed_items: merged.completedSteps,
          last_started_at: merged.startedAt || nowIso,
          last_finished_at: merged.done ? nowIso : null,
          duration_ms: null,
          last_error: lastErr,
          details_json: detailsPayload,
          updated_at: nowIso,
        },
        { onConflict: 'step_name' }
      );
      return merged;
    }

    if (!isProductionRuntime()) {
      const db = getLocalDatabase();
      if (db) {
        db.prepare(
          `INSERT INTO sync_step_state (
            step_name, status, sport, cursor, total_items, processed_items,
            last_started_at, last_finished_at, duration_ms, last_error, details_json, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(step_name) DO UPDATE SET
            status = excluded.status,
            sport = excluded.sport,
            cursor = excluded.cursor,
            total_items = excluded.total_items,
            processed_items = excluded.processed_items,
            last_started_at = excluded.last_started_at,
            last_finished_at = excluded.last_finished_at,
            duration_ms = excluded.duration_ms,
            last_error = excluded.last_error,
            details_json = excluded.details_json,
            updated_at = excluded.updated_at`
        ).run(
          CATCHUP_STEP_KEY,
          merged.status,
          'football',
          String(merged.cursor),
          merged.totalSteps,
          merged.completedSteps,
          merged.startedAt || nowIso,
          merged.done ? nowIso : null,
          null,
          lastErr,
          JSON.stringify(detailsPayload),
          nowIso
        );
      }
    }
  } catch {
    // Non-fatal state write error
  }

  return merged;
}

export async function resetCatchupStepState(): Promise<PersistedCatchupState> {
  return saveCatchupStepState({
    ...defaultCatchupState(),
    startedAt: new Date().toISOString(),
  });
}

function normalizeTeamToken(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\b(fc|afc|cf|sc|ac|as|us|rc|sv|vfb|tsg|bv|1\.|fk|bk|if)\b/g, ' ')
    .replace(/[^a-z0-9]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function oddsTeamMatchesFixture(
  apiTeamName: string,
  fixtureTeamId: string,
  fixtureTeamName: string,
  leagueCode: string
): boolean {
  const canon = lookupCanonicalTeam(apiTeamName, leagueCode);
  if (canon && canon.canonicalId === fixtureTeamId) return true;
  const a = normalizeTeamToken(apiTeamName);
  const b = normalizeTeamToken(fixtureTeamName);
  if (!a || !b) return false;
  if (a === b || a.includes(b) || b.includes(a)) return true;
  const wordsA = a.split(' ').filter((w) => w.length >= 4);
  const wordsB = new Set(b.split(' ').filter((w) => w.length >= 4));
  return wordsA.some((w) => wordsB.has(w));
}

/**
 * Credit-capped Football Odds API refresh using upcoming DB fixtures + stored odds freshness
 * (zero per-request model runs). Refreshes leagues with active fixtures in the next 36h
 * (prioritizing today) whenever odds are missing or >=135m old, keeping <180m SLA inside 500 credits/mo.
 */
export async function syncFootballOddsCapped(
  mode: SyncMode = 'full',
  deadlineMs = Date.now() + 12_000
): Promise<Record<string, any> | null> {
  const oddsApiKey = process.env.ODDS_API_KEY?.trim();
  if (!oddsApiKey || mode === 'live' || Date.now() + 3000 > deadlineMs) {
    return null;
  }

  const attemptIso = new Date().toISOString();
  const STALE_REFRESH_THRESHOLD_MINUTES = 180;
  const creditsTodayBefore = await getTheOddsApiCreditsUsedToday();
  const creditsUsedTodayBeforeRun = creditsTodayBefore.total;

  const dailyCap = SHARED_DAILY_ODDS_CAP;
  const existingOddsState = await getProviderSyncState('provider:the-odds-api');
  const existingRemNum = existingOddsState?.quotaRemaining
    ? Number(existingOddsState.quotaRemaining)
    : NaN;

  // Identify upcoming football fixtures in next 36h (today + tomorrow active window)
  const upcomingFixtures = await getFixturesFromDatabase({ sport: 'football', status: 'TIMED' });
  const nowMs = Date.now();
  const todayYmd = attemptIso.slice(0, 10);
  const windowEndMs = nowMs + 36 * 3600_000;
  const activeFixtures = upcomingFixtures.filter((f) => {
    const kMs = Date.parse(f.kickoffTime);
    return Number.isFinite(kMs) && kMs > nowMs && kMs <= windowEndMs;
  });

  if (activeFixtures.length === 0) {
    const freshness = await getOddsSnapshotsFreshnessSummary(3);
    return {
      provider: 'the-odds-api.com',
      status: 'NO_ACTIVE_FIXTURES',
      callsMade: 0,
      creditsSpentThisRun: 0,
      creditsToday: creditsUsedTodayBeforeRun,
      footballCreditsToday: creditsTodayBefore.football,
      basketballCreditsToday: creditsTodayBefore.basketball,
      dailyCap,
      snapshotsUpserted: 0,
      snapshotsSkipped: 0,
      newestOddsTimestamp: freshness.newestOddsTimestamp,
      freshFixturesCount: freshness.freshFixturesCount,
    };
  }

  const [pickBundles, quotesByMatch] = await Promise.all([
    loadStoredFootballPicksBatch(activeFixtures.map((f) => f.id)),
    matchesStore.getBookmakerQuotesForMatches(activeFixtures.map((f) => f.id)),
  ]);

  const leagueInfo = new Map<
    string,
    {
      allFixtures: typeof activeFixtures;
      todayCount: number;
      pickCount: number;
      newestObservedMs: number | null;
    }
  >();

  for (const f of activeFixtures) {
    const code = f.competition.code.toUpperCase();
    const cur = leagueInfo.get(code) || {
      allFixtures: [],
      todayCount: 0,
      pickCount: 0,
      newestObservedMs: null,
    };
    cur.allFixtures.push(f);
    if (f.kickoffTime.slice(0, 10) === todayYmd) cur.todayCount++;
    if (pickBundles.get(f.id)?.writtenExplanation?.activePickMarketCode) cur.pickCount++;

    const vObs = f.verifiedOdds?.observedAt ? Date.parse(f.verifiedOdds.observedAt) : NaN;
    if (Number.isFinite(vObs) && (cur.newestObservedMs === null || vObs > cur.newestObservedMs)) {
      cur.newestObservedMs = vObs;
    }
    for (const q of quotesByMatch[f.id] || []) {
      const qObs = q.observed_at ? Date.parse(q.observed_at) : NaN;
      if (Number.isFinite(qObs) && (cur.newestObservedMs === null || qObs > cur.newestObservedMs)) {
        cur.newestObservedMs = qObs;
      }
    }
    leagueInfo.set(code, cur);
  }

  const getAgeMinutes = (code: string): number => {
    const obs = leagueInfo.get(code)?.newestObservedMs;
    if (!obs) return Infinity;
    return Math.max(0, (nowMs - obs) / 60_000);
  };

  // Order leagues by: today fixtures first, then stale (>=135m) leagues, then pick count & tier
  const orderedOddsLeagues = [...ODDS_API_LEAGUES]
    .filter((item) => (leagueInfo.get(item.code)?.allFixtures.length || 0) > 0)
    .sort((a, b) => {
      const infoA = leagueInfo.get(a.code)!;
      const infoB = leagueInfo.get(b.code)!;
      if ((infoB.todayCount > 0 ? 1 : 0) !== (infoA.todayCount > 0 ? 1 : 0)) {
        return infoB.todayCount - infoA.todayCount;
      }
      const staleA = getAgeMinutes(a.code) >= STALE_REFRESH_THRESHOLD_MINUTES ? 1 : 0;
      const staleB = getAgeMinutes(b.code) >= STALE_REFRESH_THRESHOLD_MINUTES ? 1 : 0;
      if (staleB !== staleA) return staleB - staleA;
      if (infoB.pickCount !== infoA.pickCount) return infoB.pickCount - infoA.pickCount;
      if (infoB.allFixtures.length !== infoA.allFixtures.length) {
        return infoB.allFixtures.length - infoA.allFixtures.length;
      }
      return getLeaguePriorityTier(a.code) - getLeaguePriorityTier(b.code);
    });

  const oddsSkipped: SkippedLeagueRecord[] = [];
  const appendExcludedTiers = () => {
    for (const code of [...TIER_2_LEAGUES, ...TIER_3_LEAGUES]) {
      if (ODDS_API_LEAGUES.some((o) => o.code === code)) continue;
      oddsSkipped.push({
        leagueCode: code,
        leagueName: code,
        tier: getLeaguePriorityTier(code),
        provider: 'the-odds-api',
        reason: 'Excluded from 500 credits/month free Odds API allowance',
      });
    }
  };

  if (Number.isFinite(existingRemNum) && existingRemNum <= 10) {
    for (const item of orderedOddsLeagues) {
      oddsSkipped.push({
        leagueCode: item.code,
        leagueName: item.name,
        tier: getLeaguePriorityTier(item.code),
        provider: 'the-odds-api',
        reason: `Skipped: monthly Odds API quota low (${existingRemNum} remaining)`,
      });
    }
    appendExcludedTiers();
    return {
      provider: 'the-odds-api.com',
      status: 'SKIPPED_MONTHLY_SAFETY_FLOOR',
      creditsToday: creditsUsedTodayBeforeRun,
      dailyCap,
      quotaRemaining: existingRemNum,
    };
  }

  const CREDITS_PER_LEAGUE = 2;
  const perRunRemainingDaily = Math.max(0, dailyCap - creditsUsedTodayBeforeRun);
  const runCreditCap = Math.min(6, perRunRemainingDaily);
  const leaguesWithOddsUpdated: Array<{ leagueCode: string; matchesUpdated: number; creditsSpent: number }> = [];
  let oddsCalls = 0;
  let creditsSpentThisRun = 0;
  let matchesUpdated = 0;
  let snapshotsUpserted = 0;
  let snapshotsSkipped = 0;
  let snapshotsUnchangedSkipped = 0;
  const snapshotWarnings: string[] = [];
  let lastOk = false;
  let lastStatus: number | null = null;
  let lastErr: string | null = null;
  let lastBody: string | null = null;
  let lastQuotaHeaders: Record<string, string> = existingOddsState?.quotaHeaders || {};
  let lastQuotaRemaining: string | null = existingOddsState?.quotaRemaining || null;
  let abortedEarlyReason: string | null = null;

  for (const item of orderedOddsLeagues) {
    const info = leagueInfo.get(item.code);
    const leagueFixtures = info?.allFixtures || [];
    if (leagueFixtures.length === 0) continue;

    const ageMinutes = getAgeMinutes(item.code);
    if (ageMinutes < STALE_REFRESH_THRESHOLD_MINUTES) {
      oddsSkipped.push({
        leagueCode: item.code,
        leagueName: item.name,
        tier: getLeaguePriorityTier(item.code),
        provider: 'the-odds-api',
        reason: `Fresh (${Math.round(ageMinutes)}m old < ${STALE_REFRESH_THRESHOLD_MINUTES}m threshold)`,
      });
      continue;
    }

    if (abortedEarlyReason || Date.now() + 2500 > deadlineMs) break;
    if (creditsSpentThisRun + CREDITS_PER_LEAGUE > runCreditCap) {
      oddsSkipped.push({
        leagueCode: item.code,
        leagueName: item.name,
        tier: getLeaguePriorityTier(item.code),
        provider: 'the-odds-api',
        reason: `Run/daily Odds API credit cap reached (${creditsUsedTodayBeforeRun + creditsSpentThisRun}/${dailyCap})`,
      });
      continue;
    }

    oddsCalls++;
    const oddsUrl = `https://api.the-odds-api.com/v4/sports/${item.sportKey}/odds/?apiKey=${oddsApiKey}&regions=eu&markets=h2h,totals&oddsFormat=decimal`;
    const res = await loggedProviderFetch('the-odds-api', oddsUrl, {
      leagueCode: item.code,
      syncMode: mode,
      timeoutMs: 6500,
    });
    const headerCost = Number(res.quotaHeaders['x-requests-last']);
    const callCost = Number.isFinite(headerCost) && headerCost > 0 ? headerCost : CREDITS_PER_LEAGUE;
    creditsSpentThisRun += callCost;
    lastStatus = res.status;
    if (Object.keys(res.quotaHeaders).length > 0) lastQuotaHeaders = res.quotaHeaders;
    if (res.quotaRemaining) lastQuotaRemaining = res.quotaRemaining;

    if (res.ok && Array.isArray(res.json)) {
      lastOk = true;
      const updates: Array<{ id: string; providerId: string; verifiedOdds: any }> = [];
      const rawSnapshots: Array<{
        match_id: string;
        bookmaker: string;
        market_code: string;
        selection: string;
        decimal_odds: number;
        observed_at: string;
        snapshot_type: 'live_pre_kickoff';
        source: string;
      }> = [];

      for (const fix of leagueFixtures) {
        const matchedEvent = res.json.find(
          (ev: any) =>
            oddsTeamMatchesFixture(String(ev.home_team || ''), fix.homeTeam.id, fix.homeTeam.name, item.code) &&
            oddsTeamMatchesFixture(String(ev.away_team || ''), fix.awayTeam.id, fix.awayTeam.name, item.code)
        );
        if (!matchedEvent || !Array.isArray(matchedEvent.bookmakers) || matchedEvent.bookmakers.length === 0) {
          continue;
        }

        const homePrices: number[] = [];
        const drawPrices: number[] = [];
        const awayPrices: number[] = [];
        const over15Prices: number[] = [];
        const under15Prices: number[] = [];
        const over25Prices: number[] = [];
        const under25Prices: number[] = [];
        const over35Prices: number[] = [];
        const under35Prices: number[] = [];
        let bookmakerName = '';
        let newestObservedAt = attemptIso;

        for (const bk of matchedEvent.bookmakers) {
          const bkTitle = String(bk.title || bk.key || '').trim() || 'Bookmaker';
          if (!bookmakerName) bookmakerName = bkTitle;
          const observedAt =
            typeof bk.last_update === 'string' && bk.last_update ? bk.last_update : attemptIso;
          if (observedAt > newestObservedAt) newestObservedAt = observedAt;

          const h2hMarket = Array.isArray(bk.markets) ? bk.markets.find((m: any) => m.key === 'h2h') : null;
          if (h2hMarket && Array.isArray(h2hMarket.outcomes)) {
            for (const outcome of h2hMarket.outcomes) {
              const price = Number(outcome.price);
              if (!isFinite(price) || price <= 1.01) continue;
              const outName = String(outcome.name || '');
              if (outName.toLowerCase() === 'draw') {
                drawPrices.push(price);
                rawSnapshots.push({ match_id: fix.id, bookmaker: bkTitle, market_code: '1X2_DRAW', selection: 'Draw', decimal_odds: price, observed_at: observedAt, snapshot_type: 'live_pre_kickoff', source: 'the-odds-api' });
              } else if (outName === matchedEvent.home_team) {
                homePrices.push(price);
                rawSnapshots.push({ match_id: fix.id, bookmaker: bkTitle, market_code: '1X2_HOME', selection: `${fix.homeTeam.name} win`, decimal_odds: price, observed_at: observedAt, snapshot_type: 'live_pre_kickoff', source: 'the-odds-api' });
              } else if (outName === matchedEvent.away_team) {
                awayPrices.push(price);
                rawSnapshots.push({ match_id: fix.id, bookmaker: bkTitle, market_code: '1X2_AWAY', selection: `${fix.awayTeam.name} win`, decimal_odds: price, observed_at: observedAt, snapshot_type: 'live_pre_kickoff', source: 'the-odds-api' });
              }
            }
          }

          const totalsMarket = Array.isArray(bk.markets) ? bk.markets.find((m: any) => m.key === 'totals') : null;
          if (totalsMarket && Array.isArray(totalsMarket.outcomes)) {
            for (const outcome of totalsMarket.outcomes) {
              const price = Number(outcome.price);
              const point = Number(outcome.point);
              const outLabel = String(outcome.name || '').toLowerCase();
              if (!isFinite(price) || price <= 1.01 || !isFinite(point)) continue;
              const roundedPoint = Math.round(point * 10) / 10;
              if (roundedPoint === 1.5) {
                if (outLabel === 'over') over15Prices.push(price);
                else if (outLabel === 'under') under15Prices.push(price);
              } else if (roundedPoint === 2.5) {
                if (outLabel === 'over') over25Prices.push(price);
                else if (outLabel === 'under') under25Prices.push(price);
              } else if (roundedPoint === 3.5) {
                if (outLabel === 'over') over35Prices.push(price);
                else if (outLabel === 'under') under35Prices.push(price);
              }
            }
          }
        }

        const avg = (arr: number[]) =>
          arr.length > 0 ? Math.round((arr.reduce((s, v) => s + v, 0) / arr.length) * 1000) / 1000 : undefined;

        const homeWin = avg(homePrices);
        const draw = avg(drawPrices);
        const awayWin = avg(awayPrices);
        const over15Goals = avg(over15Prices);
        const under15Goals = avg(under15Prices);
        const over25Goals = avg(over25Prices);
        const under25Goals = avg(under25Prices);
        const over35Goals = avg(over35Prices);
        const under35Goals = avg(under35Prices);

        if (homeWin || awayWin || over25Goals || over15Goals) {
          updates.push({
            id: fix.id,
            providerId: fix.providerId,
            verifiedOdds: {
              homeWin,
              draw,
              awayWin,
              over15Goals,
              under15Goals,
              over25Goals,
              under25Goals,
              over35Goals,
              under35Goals,
              bookmakerName: bookmakerName || 'EU Bookmaker Consensus',
              observedAt: newestObservedAt,
            },
          });
        }
      }

      let leagueUpdated = 0;
      if (updates.length > 0) {
        leagueUpdated = await updateFixtureVerifiedOddsInDatabase(updates);
        matchesUpdated += leagueUpdated;
      }
      if (rawSnapshots.length > 0) {
        const snapshotFixIds = new Set(rawSnapshots.map((s) => s.match_id));
        const parentMatches = leagueFixtures
          .filter((f) => snapshotFixIds.has(f.id))
          .map((f) => ({
            id: f.id,
            provider_id: f.id,
            competition_code: f.competition.code,
            season: String(f.seasonYear || new Date().getUTCFullYear()).replace('/', ''),
            matchday: f.matchday ?? null,
            home_team_id: f.homeTeam.id,
            away_team_id: f.awayTeam.id,
            home_team_name: f.homeTeam.name,
            away_team_name: f.awayTeam.name,
            kickoff_time: f.kickoffTime,
            kickoff_date: f.kickoffTime ? f.kickoffTime.slice(0, 10) : null,
            status: 'TIMED' as const,
            home_score: null,
            away_score: null,
            source: f.source || 'the-odds-api',
          }));
        try {
          await matchesStore.ensureParentMatchesForLiveOdds(parentMatches);
        } catch (parentErr: any) {
          snapshotWarnings.push(parentErr?.message || 'Parent match pre-check warning');
        }
        const snapRes = await matchesStore.upsertLiveOddsSnapshotsDetailed(rawSnapshots);
        snapshotsUpserted += snapRes.upserted;
        snapshotsSkipped += snapRes.skipped;
        snapshotsUnchangedSkipped += snapRes.unchangedSkipped ?? 0;
        if (snapRes.errors.length > 0) {
          snapshotWarnings.push(...snapRes.errors.slice(0, 3));
        }
      }
      if (leagueUpdated > 0) {
        leaguesWithOddsUpdated.push({ leagueCode: item.code, matchesUpdated: leagueUpdated, creditsSpent: callCost });
      }
    } else {
      lastErr = res.error || `HTTP ${res.status}`;
      lastBody = res.bodyText.slice(0, 400);
      const rem = res.quotaRemaining ? parseInt(res.quotaRemaining, 10) : NaN;
      if (res.status === 401 || res.status === 429 || (!isNaN(rem) && rem <= 10)) {
        abortedEarlyReason = `Stopped early after ${item.code} (${lastErr})`;
      }
    }
  }

  appendExcludedTiers();
  if (oddsCalls === 0 && !lastErr) {
    lastOk = true;
    lastStatus = 200;
  }

  if (oddsCalls > 0 || !lastOk) {
    await upsertProviderSyncState('provider:the-odds-api', {
      sport: 'odds',
      providerName: 'The Odds API v4',
      status: lastOk ? 'ONLINE' : 'ERROR',
      lastAttemptAt: attemptIso,
      ...(lastOk
        ? { lastSuccessAt: attemptIso, lastError: null, lastHttpStatus: lastStatus ?? 200, lastResponseBody: null }
        : { lastError: lastErr, lastHttpStatus: lastStatus, lastResponseBody: lastBody }),
      quotaRemaining: lastQuotaRemaining,
      quotaHeaders: lastQuotaHeaders,
      skippedLeagues: oddsSkipped,
      callsUsedLastRun: creditsSpentThisRun,
    });
  }

  if (matchesUpdated > 0 || snapshotsUpserted > 0) {
    await serverCache.bust('live_fixtures:');
  }

  const freshness = await getOddsSnapshotsFreshnessSummary(3);

  return {
    provider: 'the-odds-api.com',
    status: lastOk ? 'ONLINE' : 'ERROR',
    callsMade: oddsCalls,
    creditsSpentThisRun,
    creditsToday: creditsUsedTodayBeforeRun + creditsSpentThisRun,
    dailyCap,
    matchesUpdatedWithOdds: matchesUpdated,
    snapshotsUpserted,
    snapshotsSkipped,
    unchangedSkipped: snapshotsUnchangedSkipped,
    newestOddsTimestamp: freshness.newestOddsTimestamp,
    freshFixturesCount: freshness.freshFixturesCount,
    snapshotWarnings: snapshotWarnings.slice(0, 5),
    leaguesWithOddsUpdated,
  };
}

export async function runDailyRetentionIfDue(force = false): Promise<{
  ran: boolean;
  reason?: string;
  football?: {
    deletedExpiredOdds: number;
    deletedIntermediateOdds: number;
    deletedOldCallLogs: number;
  };
  basketballDeleted?: number;
}> {
  const todayUtc = new Date().toISOString().slice(0, 10);
  if (!force) {
    const existing = await getProviderSyncState('job:daily-retention');
    if (existing?.lastSuccessAt && existing.lastSuccessAt.slice(0, 10) === todayUtc) {
      return { ran: false, reason: 'Already ran today' };
    }
  }

  const nowIso = new Date().toISOString();
  try {
    const [football, basketballDeleted] = await Promise.all([
      matchesStore.pruneRetentionData({
        retentionDays: 120,
        intermediateDays: 7,
        callLogDays: 30,
      }),
      pruneOldBasketballOddsSnapshots(120),
    ]);

    await upsertProviderSyncState('job:daily-retention', {
      sport: 'maintenance',
      providerName: 'Daily Odds & Log Retention',
      status: 'ONLINE',
      lastAttemptAt: nowIso,
      lastSuccessAt: nowIso,
      lastError: null,
      callsUsedLastRun: 1,
    });

    return { ran: true, football, basketballDeleted };
  } catch (err: any) {
    await upsertProviderSyncState('job:daily-retention', {
      sport: 'maintenance',
      providerName: 'Daily Odds & Log Retention',
      status: 'ERROR',
      lastAttemptAt: nowIso,
      lastError: err?.message || 'Retention failed',
    }).catch(() => {});
    return { ran: false, reason: err?.message || 'Retention error' };
  }
}

export async function runSyncStep(
  step: SyncStepName,
  options?: {
    sport?: 'all' | 'football' | 'basketball';
    mode?: SyncMode;
    maxCalls?: number;
    resetCursor?: boolean;
    timeBudgetMs?: number;
    allowExtendedBudget?: boolean;
    persistShadow?: boolean;
  }
): Promise<SyncStepRunResult> {
  const t0 = Date.now();
  const startedIso = new Date(t0).toISOString();
  const sport = options?.sport || 'all';
  const mode: SyncMode = options?.mode || 'full';
  const maxBudget = options?.allowExtendedBudget ? 180_000 : 48_000;
  const budgetMs = Math.max(8_000, Math.min(maxBudget, options?.timeBudgetMs ?? 42_000));
  const deadlineMs = t0 + budgetMs;

  const existingStates = await readSyncStepStates();
  const prevState = existingStates.find((s) => s.stepName === step) || defaultStepState(step);
  let preservedRecomputeJob: RecomputePersistedJob | undefined = prevState.details?.recomputeJob;

  await upsertSyncStepState(step, {
    status: 'RUNNING',
    sport,
    lastStartedAt: startedIso,
    lastError: null,
  });

  const results: Record<string, any> = {};
  let nextStatus = 'COMPLETED';
  let nextCursor: string | null = null;
  let totalItems = 0;
  let processedItems = 0;
  const errors: string[] = [];

  try {
    if (step === 'fixtures') {
      if (sport === 'all' || sport === 'basketball') {
        if (!BASKETBALL_SYNC_ENABLED) {
          results.basketball = { enabled: false, status: 'DISABLED', records: 0 };
        } else {
          const bbFix = await syncBasketballFixturesOnly(mode);
          results.basketball = bbFix;
          processedItems += bbFix.totalGamesUpserted;
          if (bbFix.errors.length > 0) errors.push(...bbFix.errors);
        }
      }

      if (sport === 'all' || sport === 'football') {
        const fbProvider = getFootballDataProvider();
        const fbSync = await fbProvider.ensureSynced({
          force: true,
          mode,
          maxCalls: options?.maxCalls,
          skipRecentResults: true,
        });
        results.football = {
          provider: fbSync.providerUsed,
          mode: fbSync.mode,
          status: fbSync.ok ? (fbSync.rateLimited ? 'RATE_LIMITED' : 'ONLINE') : 'ERROR',
          rateLimited: Boolean(fbSync.rateLimited),
          records: fbSync.count,
          rowsWrittenToFixtures: fbSync.rowsWrittenToFixtures,
          rejectedFixtures: fbSync.rejectedFixtures,
          callsMade: fbSync.callsMade,
        };
        processedItems += fbSync.rowsWrittenToFixtures || fbSync.count || 0;
        if (!fbSync.ok && !fbSync.rateLimited) {
          errors.push(`Football fixture sync returned 0 valid rows (${fbSync.providerUsed || 'providers'})`);
        }

        if (Date.now() + 3500 < deadlineMs && mode !== 'live') {
          results.theOddsApi = await syncFootballOddsCapped(mode, deadlineMs);
        }
      }

      totalItems = processedItems;
      await Promise.all([serverCache.bust('live_fixtures:'), bustBasketballSlateCache()]);
      nextStatus = errors.length > 0 && processedItems === 0 ? 'ERROR' : 'COMPLETED';
    } else if (step === 'results') {
      const startCursorStr = options?.resetCursor ? 'recent' : (prevState.cursor || 'recent');
      const allowExt = Boolean(options?.allowExtendedBudget);
      const staleMaxMs = allowExt ? 90_000 : 20_000;
      const recentMaxMs = allowExt ? 60_000 : 18_000;
      const catchupInlineMaxMs = allowExt ? 120_000 : 20_000;
      const catchupResumeMaxMs = allowExt ? 140_000 : 32_000;
      let rateLimitedInStep = false;

      if (startCursorStr === 'recent' || startCursorStr.startsWith('stale:')) {
        const staleStartIdx = startCursorStr.startsWith('stale:')
          ? Math.max(0, parseInt(startCursorStr.slice('stale:'.length), 10) || 0)
          : 0;
        let staleDone = true;

        if (sport === 'all' || sport === 'football') {
          const staleRes = await reconcileAndSyncStaleFixtures({
            syncMode: mode,
            cursor: staleStartIdx,
            minAgeHours: 3,
            timeBudgetMs: Math.min(staleMaxMs, Math.max(8_000, deadlineMs - Date.now() - 2500)),
            allowExtendedBudget: allowExt,
          });
          results.staleResults = staleRes;
          processedItems += staleRes.updatedCount;
          totalItems = Math.max(totalItems, staleRes.totalStaleFound);
          staleDone = staleRes.done;
          if (staleRes.rateLimitedPause) rateLimitedInStep = true;

          if (staleRes.updatedCount > 0) {
            matchesStore.clearPreloadCache();
            getFootballDataProvider().bustCanonicalSlateCache();
            await serverCache.bust('live_fixtures:');
          }
          if (staleRes.errors.length > 0) {
            errors.push(...staleRes.errors.slice(0, 5));
          }
          if (!staleDone) {
            nextCursor = `stale:${staleRes.nextCursor}`;
            nextStatus = 'PARTIAL';
          }
        }

        if (staleDone) {
          if (startCursorStr === 'recent' && (sport === 'all' || sport === 'football') && deadlineMs - Date.now() > 6_000) {
            const recentRes = await syncRecentResultsAndCompleteness({
              syncMode: mode,
              timeBudgetMs: Math.min(recentMaxMs, Math.max(6_000, deadlineMs - Date.now() - 2000)),
              skipFdYesterdayToday: false,
              allowExtendedBudget: allowExt,
            });
            results.recentResults = recentRes;
            processedItems += recentRes.upsertedCount;
            if (recentRes.rateLimitedPause) rateLimitedInStep = true;
            if (recentRes.upsertedCount > 0) {
              matchesStore.clearPreloadCache();
              getFootballDataProvider().bustCanonicalSlateCache();
              await serverCache.bust('live_fixtures:');
            }
            if (recentRes.errors.length > 0) {
              errors.push(...recentRes.errors.slice(0, 5));
            }
          }

          // If ample time remains in budget, advance season catchup starting from cursor 0
          const remainingMs = deadlineMs - Date.now();
          if ((sport === 'all' || sport === 'football') && remainingMs > 10_000) {
            const catchup = await runSeasonCatchupBatch({
              cursor: 0,
              timeBudgetMs: Math.min(catchupInlineMaxMs, remainingMs - 2000),
              allowExtendedBudget: allowExt,
            });
            results.catchup = catchup;
            processedItems += catchup.batchInserted;
            totalItems = Math.max(totalItems, catchup.totalSteps);
            if (catchup.rateLimitedPause) rateLimitedInStep = true;
            if (catchup.batchInserted > 0) {
              const recRes = await reconcileStaleFixturesFromMatchesOnly({ minAgeHours: 3 });
              results.staleReconciledAfterCatchup = recRes;
              processedItems += recRes.updatedCount;
              matchesStore.clearPreloadCache();
              getFootballDataProvider().bustCanonicalSlateCache();
              await serverCache.bust('live_fixtures:');
            }
            if (catchup.done) {
              nextCursor = 'recent';
              nextStatus = 'COMPLETED';
            } else {
              nextCursor = `catchup:${catchup.nextCursor}`;
              nextStatus = 'PARTIAL';
            }
          } else {
            nextCursor = 'recent';
            nextStatus = !rateLimitedInStep && errors.length > 0 && processedItems === 0 ? 'ERROR' : 'COMPLETED';
          }
        }
      } else if (startCursorStr.startsWith('catchup:')) {
        const idx = Math.max(0, parseInt(startCursorStr.slice('catchup:'.length), 10) || 0);
        const catchup = await runSeasonCatchupBatch({
          cursor: idx,
          timeBudgetMs: Math.min(catchupResumeMaxMs, Math.max(8_000, deadlineMs - Date.now() - 2500)),
          allowExtendedBudget: allowExt,
        });
        results.catchup = catchup;
        processedItems = catchup.completedSteps;
        totalItems = catchup.totalSteps;
        if (catchup.rateLimitedPause) rateLimitedInStep = true;

        const recRes = await reconcileStaleFixturesFromMatchesOnly({ minAgeHours: 3 });
        results.staleReconciled = recRes;
        processedItems += recRes.updatedCount;

        if (catchup.batchInserted > 0 || recRes.updatedCount > 0) {
          matchesStore.clearPreloadCache();
          getFootballDataProvider().bustCanonicalSlateCache();
          await serverCache.bust('live_fixtures:');
        }
        if (catchup.done) {
          nextCursor = 'recent';
          nextStatus = 'COMPLETED';
        } else {
          nextCursor = `catchup:${catchup.nextCursor}`;
          nextStatus = 'PARTIAL';
        }
        if (!rateLimitedInStep && catchup.errors.length > 0) {
          errors.push(...catchup.errors.slice(0, 5));
        }
      } else {
        nextCursor = 'recent';
        nextStatus = 'COMPLETED';
      }
    } else if (step === 'recompute') {
      const startCursorStr = options?.resetCursor ? 'fb:0' : (prevState.cursor || 'fb:0');
      const runBasketballOnlyPhase = startCursorStr === 'bb';
      let fbFinishedChunk = runBasketballOnlyPhase;

      if (!runBasketballOnlyPhase && (sport === 'all' || sport === 'football')) {
        const fbBatch = await runFootballRecomputeBatch({
          batchSize: RECOMPUTE_BATCH_SIZE,
          reset: Boolean(options?.resetCursor),
          persistShadow: Boolean(options?.persistShadow),
          previousStepStatus: prevState.status,
          timeBudgetMs: Math.min(
            RECOMPUTE_TIME_BUDGET_MS,
            Math.max(4_000, deadlineMs - Date.now() - 4_000)
          ),
          skipStepStateWrite: true,
        });

        preservedRecomputeJob = fbBatch.recomputeJob;
        totalItems = fbBatch.total;
        processedItems = fbBatch.processed;
        fbFinishedChunk = fbBatch.done;

        if (!fbFinishedChunk) {
          nextCursor = `fb:${fbBatch.nextCursor ?? fbBatch.processed}`;
          nextStatus = 'PARTIAL';
        }

        results.football = {
          batchSize: fbBatch.batchSize,
          processed: fbBatch.processed,
          total: fbBatch.total,
          remaining: fbBatch.remaining,
          nextCursor: fbBatch.nextCursor,
          batchEvaluated: fbBatch.batchEvaluated,
          batchSkippedFresh: fbBatch.batchSkippedFresh,
          persistedInBatch: fbBatch.persistedInBatch,
          persistedCount: fbBatch.persistedPicksCount,
          timedOutEarly: fbBatch.timedOutEarly,
          chunkCompleted: fbFinishedChunk,
        };
      } else {
        fbFinishedChunk = true;
      }

      if (fbFinishedChunk && (sport === 'all' || sport === 'basketball')) {
        if (Date.now() + 6000 > deadlineMs && sport === 'all') {
          nextCursor = 'bb';
          nextStatus = 'PARTIAL';
        } else {
          if (BASKETBALL_SYNC_ENABLED) {
            const bbRec = await recomputeBasketballSlateAndPicks(mode);
            results.basketball = bbRec;
            processedItems += bbRec.picksRecorded;
            if (bbRec.errors.length > 0) errors.push(...bbRec.errors);
          }
          try {
            results.precomputedCandidates = await precomputeDailySlipCandidates();
          } catch (e: any) {
            results.precomputedCandidates = {
              error: e?.message || 'Daily candidate precompute warning',
            };
          }
          try {
            results.marketFinderPool = await precomputeMarketFinderPool();
          } catch (e: any) {
            results.marketFinderPool = {
              error: e?.message || 'Market finder pool precompute warning',
            };
          }
          try {
            results.dailySlips = await ensureDailyRecordSlips();
          } catch (e: any) {
            results.dailySlips = { error: e?.message || 'Daily slips ensure warning' };
          }
          nextCursor = null;
          nextStatus = 'COMPLETED';
        }
      } else if (fbFinishedChunk) {
        try {
          results.precomputedCandidates = await precomputeDailySlipCandidates();
        } catch {}
        try {
          results.marketFinderPool = await precomputeMarketFinderPool();
        } catch {}
        try {
          results.dailySlips = await ensureDailyRecordSlips();
        } catch {}
        nextCursor = null;
        nextStatus = 'COMPLETED';
      }
    } else if (step === 'settlement') {
      if (sport === 'all' || sport === 'football') {
        try {
          const [fbRecord, staleAudit3h, shadowSettled] = await Promise.all([
            queryFootballForwardRecord({ page: 1, pageSize: 1 }),
            getStaleFixturesAudit(3),
            shadowLearningLoop.settlePendingShadowPicksInDb(),
          ]);
          results.football = {
            totalPicks: fbRecord.summary.totalPicks,
            settledCount: fbRecord.summary.settledCount,
            wonCount: fbRecord.summary.wonCount,
            halfWonCount: fbRecord.summary.halfWonCount,
            lostCount: fbRecord.summary.lostCount,
            pushCount: fbRecord.summary.pushCount,
            voidCount: fbRecord.summary.voidCount,
            pendingCount: fbRecord.summary.pendingCount,
            settledTodayCount: fbRecord.summary.settledTodayCount,
            unsettledOver3hCount: staleAudit3h.count,
          };
          results.shadow = shadowSettled;
          processedItems += fbRecord.summary.settledCount + shadowSettled.settledRows + shadowSettled.voidedRows;
          totalItems += fbRecord.summary.totalPicks;
        } catch (e: any) {
          errors.push(`Football settlement audit: ${e?.message || 'failed'}`);
        }
      }

      if (sport === 'all' || sport === 'basketball') {
        const bbSet = await runBasketballSettlement();
        results.basketball = bbSet.settlementResult;
        if (bbSet.settlementResult) {
          processedItems +=
            bbSet.settlementResult.settledWon +
            bbSet.settlementResult.settledLost +
            bbSet.settlementResult.settledPush +
            bbSet.settlementResult.settledVoid;
          totalItems += bbSet.settlementResult.checked;
        }
        if (bbSet.errors.length > 0) errors.push(...bbSet.errors);
      }

      try {
        const slipRes = await settleDailyRecordSlips();
        results.dailySlips = slipRes;
        processedItems += Number((slipRes as any)?.settledCount || 0);
      } catch (e: any) {
        errors.push(`Daily slip settlement: ${e?.message || 'failed'}`);
      }

      await Promise.all([serverCache.bust('live_fixtures:'), bustBasketballSlateCache()]);
      nextStatus = errors.length > 0 && processedItems === 0 ? 'ERROR' : 'COMPLETED';
    }
  } catch (err: any) {
    errors.push(err?.message || `Step ${step} failed`);
    nextStatus = 'ERROR';
  }

  const finishedIso = new Date().toISOString();
  const durationMs = Math.max(0, Date.now() - t0);
  const errorStr = errors.length > 0 ? errors.join('; ').slice(0, 800) : null;

  // Include quick DB counts for observability
  if (isSupabaseConfigured && supabase) {
    try {
      const [{ count: fbCount }, { count: bbCount }] = await Promise.all([
        supabase.from('fixtures').select('id', { count: 'exact', head: true }),
        supabase.from('bb_games').select('id', { count: 'exact', head: true }),
      ]);
      results.dbCounts = {
        fixtures: typeof fbCount === 'number' ? fbCount : null,
        bb_games: typeof bbCount === 'number' ? bbCount : null,
      };
    } catch {}
  }

  const savedState = await upsertSyncStepState(step, {
    status: nextStatus,
    sport,
    cursor: nextCursor,
    totalItems,
    processedItems,
    lastFinishedAt: finishedIso,
    durationMs,
    lastError: errorStr,
    details: {
      mode,
      results,
      ...(step === 'recompute' && preservedRecomputeJob
        ? { recomputeJob: preservedRecomputeJob }
        : {}),
    },
  });

  return {
    step,
    ok: nextStatus !== 'ERROR',
    status: nextStatus,
    durationMs,
    state: savedState,
    results,
  };
}
