import crypto from 'node:crypto';
import type { Fixture, FixtureContext, VerifiedMatchOdds } from '@/types';
import {
  getLocalDatabase,
  isProductionRuntime,
} from '@/lib/supabase/client';
import { getSupabaseServiceClient } from '@/lib/supabase/serverAuth';
import { serverCache } from '@/lib/cache/serverCache';
import { CACHE_TAGS, invalidateCacheTags } from '@/lib/cache/nextDataCache';
import { getFootballDataProvider } from '@/lib/data/provider';
import { getFixturesPageFromDatabase, matchesDayFilter } from '@/lib/data/fixturesDatabase';
import { matchesStore } from '@/lib/data/matchesStore';
import { getFixtureStatistics, buildFixtureContextFromStats } from '@/lib/data/fixtureStatistics';
import { applyCanonicalTopPick } from './canonicalHeadlinePick';
import {
  evaluateFixtureMarkets,
  selectDiversifiedSlatePicks,
  type EvaluatedFixtureResult,
  type SlatePickCandidate,
} from './marketSelection';
import {
  buildFootballPickDbRow,
  CURRENT_FOOTBALL_EXPLANATION_MODEL_VERSION,
  loadStoredFootballPicksBatch,
  upsertFootballPicksBatch,
  type StoredFootballPickBundle,
} from './footballPickPersistence';
import { shadowLearningLoop } from './shadowLearningLoop';
import { cleanDisplayText } from '@/lib/utils/formatText';

export const RECOMPUTE_BATCH_SIZE = 5;
export const RECOMPUTE_MAX_DURATION_SECONDS = 60;
export const RECOMPUTE_EARLY_STOP_RATIO = 20 / 60;
export const RECOMPUTE_TIME_BUDGET_MS = 20_000;
const RESUMABLE_JOB_MAX_AGE_MS = 12 * 3600_000;

export interface RecomputePersistedJob {
  jobId: string;
  dateKey: string;
  fixtureIds: string[];
  cursor: number;
  total: number;
  processed: number;
  evaluatedCount: number;
  skippedFreshCount: number;
  persistedPicksCount: number;
  qualifiedCount: number;
  abstainedCount: number;
  abstainReasonsByCount: Record<string, number>;
  sampleAbstained: Array<{ fixtureId: string; league: string; match: string; reason: string }>;
  databaseSizeBytesBefore: number | null;
  startedAt: string;
  updatedAt: string;
}

export interface RecomputeBatchResponse {
  success: true;
  done: boolean;
  status: 'done' | 'more to do';
  message: 'done' | 'more to do';
  remaining: number;
  nextCursor: number | null;
  processed: number;
  total: number;
  batchSize: number;
  maxDurationSeconds: number;
  earlyStopBudgetMs: number;
  batchDurationMs: number;
  timedOutEarly: boolean;
  resumedFromDb: boolean;
  jobId: string;
  batchProcessed: number;
  batchEvaluated: number;
  batchSkippedFresh: number;
  persistedInBatch: number;
  persistedPicksCount: number;
  skippedFreshCount: number;
  fixturesToday: number;
  qualifiedCount: number;
  abstained: number;
  abstainReasonsByCount: Record<string, number>;
  sampleAbstained: Array<{ fixtureId: string; league: string; match: string; reason: string }>;
  databaseSizeBytesBefore: number | null;
  databaseSizeBytesAfter: number | null;
  timestamp: string;
  recomputeJob?: RecomputePersistedJob;
}

export interface RecomputeJobProgress {
  hasPendingJob: boolean;
  status: 'IDLE' | 'RUNNING' | 'PARTIAL' | 'COMPLETED' | 'ERROR';
  jobId: string | null;
  processed: number;
  total: number;
  remaining: number;
  nextCursor: number | null;
  evaluatedCount: number;
  skippedFreshCount: number;
  persistedPicksCount: number;
  qualifiedCount: number;
  abstained: number;
  abstainReasonsByCount: Record<string, number>;
  fixturesToday: number;
  databaseSizeBytesBefore: number | null;
  databaseSizeBytesAfter: number | null;
  startedAt: string | null;
  updatedAt: string | null;
  lastError: string | null;
}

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

function normalizeVerifiedOddsForHash(odds?: VerifiedMatchOdds): Record<string, unknown> | null {
  if (!odds) return null;
  return {
    bookmakerName: odds.bookmakerName || null,
    observedAt: odds.observedAt || null,
    homeWin: odds.homeWin ?? null,
    draw: odds.draw ?? null,
    awayWin: odds.awayWin ?? null,
    over15: odds.over15 ?? null,
    under15: odds.under15 ?? null,
    over25: odds.over25 ?? null,
    under25: odds.under25 ?? null,
    over35: odds.over35 ?? null,
    under35: odds.under35 ?? null,
    bttsYes: odds.bttsYes ?? null,
    bttsNo: odds.bttsNo ?? null,
    asianHandicapLine: odds.asianHandicapLine ?? null,
    asianHandicapHome: odds.asianHandicapHome ?? null,
    asianHandicapAway: odds.asianHandicapAway ?? null,
    cornersOver95: odds.cornersOver95 ?? null,
    cornersUnder95: odds.cornersUnder95 ?? null,
    cardsOver35: odds.cardsOver35 ?? null,
    cardsUnder35: odds.cardsUnder35 ?? null,
  };
}

export function computeFixtureRecomputeInputsHash(params: {
  fixture: Fixture;
  oddsSnapshotDigest: string;
  lineupDigest: string;
  historyWatermark: string;
  liveFamiliesDigest: string;
}): string {
  const f = params.fixture;
  const canonical = {
    v: CURRENT_FOOTBALL_EXPLANATION_MODEL_VERSION,
    id: f.id,
    comp: f.competition?.code || f.competitionId || '',
    home: f.homeTeam?.id || '',
    away: f.awayTeam?.id || '',
    ko: f.kickoffTime || '',
    st: f.status || '',
    ref: f.referee || '',
    hl: (f.homeLineup || []).map((p) => String(p.id || p.name || '')).sort(),
    al: (f.awayLineup || []).map((p) => String(p.id || p.name || '')).sort(),
    odds: normalizeVerifiedOddsForHash(f.verifiedOdds),
    snaps: params.oddsSnapshotDigest,
    lineup: params.lineupDigest,
    hist: params.historyWatermark,
    live: params.liveFamiliesDigest,
  };
  return crypto.createHash('sha256').update(JSON.stringify(canonical), 'utf8').digest('hex').slice(0, 32);
}

export function isStoredPickFresh(
  stored: StoredFootballPickBundle | undefined,
  expectedInputsHash: string
): boolean {
  if (!stored) return false;
  if (stored.isHidden || stored.voidedReason) return true;
  if (!stored.writtenExplanation) return false;
  if (stored.modelVersion !== CURRENT_FOOTBALL_EXPLANATION_MODEL_VERSION) return false;
  if (!stored.inputsHash || stored.inputsHash !== expectedInputsHash) return false;
  return true;
}

interface InputsWatermarks {
  historyWatermark: string;
  oddsDigestsByMatchId: Map<string, string>;
  lineupDigestsByFixtureId: Map<string, string>;
  liveFamiliesDigest: string;
}

async function loadInputsWatermarksForFixtures(fixtures: Fixture[]): Promise<InputsWatermarks> {
  const oddsDigestsByMatchId = new Map<string, string>();
  const lineupDigestsByFixtureId = new Map<string, string>();
  const liveFamiliesDigest = shadowLearningLoop
    .getFamilyPromotionStates()
    .filter((f) => f.status === 'LIVE')
    .map((f) => f.family)
    .sort()
    .join(',');

  const matchLookupIds = Array.from(
    new Set(
      fixtures.flatMap((f) => [f.id, f.providerId].filter((v): v is string => Boolean(v)))
    )
  );
  const fixtureIds = Array.from(new Set(fixtures.map((f) => f.id).filter(Boolean)));

  let finishedMatchesCount = 0;
  let maxMatchUpdatedAt = '';
  let maxMatchKickoff = '';
  let h2hDigest = '';

  const serviceClient = getSupabaseServiceClient();
  if (serviceClient) {
    try {
      const [cntRes, latestRes, h2hRes] = await Promise.all([
        serviceClient.from('matches').select('id', { count: 'exact', head: true }).eq('status', 'FINISHED'),
        serviceClient
          .from('matches')
          .select('updated_at, kickoff_time')
          .eq('status', 'FINISHED')
          .order('updated_at', { ascending: false })
          .limit(1),
        serviceClient.from('h2h_league_settings').select('competition_code, mode'),
      ]);
      finishedMatchesCount = Number(cntRes.count) || 0;
      const latestRow = Array.isArray(latestRes.data) ? latestRes.data[0] : null;
      maxMatchUpdatedAt = String(latestRow?.updated_at || '');
      maxMatchKickoff = String(latestRow?.kickoff_time || '');
      if (Array.isArray(h2hRes.data)) {
        h2hDigest = h2hRes.data
          .map((r: any) => `${r.competition_code}:${r.mode}`)
          .sort()
          .join('|');
      }
    } catch {
      // Non-fatal
    }

    const oddsGroups = new Map<string, string[]>();
    for (let i = 0; i < matchLookupIds.length; i += 200) {
      const chunk = matchLookupIds.slice(i, i + 200);
      try {
        const { data } = await serviceClient
          .from('odds_snapshots')
          .select('match_id, bookmaker, market_code, decimal_odds, snapshot_type')
          .in('match_id', chunk);
        for (const r of data || []) {
          const mid = String((r as any).match_id || '');
          if (!mid) continue;
          const entry = `${(r as any).market_code}|${(r as any).bookmaker}|${Number((r as any).decimal_odds).toFixed(4)}|${(r as any).snapshot_type}`;
          const list = oddsGroups.get(mid) || [];
          list.push(entry);
          oddsGroups.set(mid, list);
        }
      } catch {
        // Non-fatal
      }
    }
    for (const [mid, entries] of oddsGroups.entries()) {
      oddsDigestsByMatchId.set(mid, entries.sort().join(';'));
    }

    for (let i = 0; i < fixtureIds.length; i += 200) {
      const chunk = fixtureIds.slice(i, i + 200);
      try {
        const { data } = await serviceClient
          .from('lineups')
          .select('fixture_id, home_formation, away_formation, updated_at')
          .in('fixture_id', chunk);
        for (const r of data || []) {
          const fid = String((r as any).fixture_id || '');
          if (!fid) continue;
          lineupDigestsByFixtureId.set(
            fid,
            `${(r as any).home_formation || ''}|${(r as any).away_formation || ''}|${(r as any).updated_at || ''}`
          );
        }
      } catch {
        // Non-fatal
      }
    }
  } else if (!isProductionRuntime()) {
    const db = getLocalDatabase();
    if (db) {
      try {
        const row = db
          .prepare(
            `SELECT COUNT(*) AS c, MAX(updated_at) AS max_u, MAX(kickoff_time) AS max_k
             FROM matches
             WHERE status = 'FINISHED'`
          )
          .get() as { c?: number; max_u?: string; max_k?: string } | undefined;
        finishedMatchesCount = Number(row?.c) || 0;
        maxMatchUpdatedAt = String(row?.max_u || '');
        maxMatchKickoff = String(row?.max_k || '');
      } catch {
        // Non-fatal
      }

      try {
        const h2hRows = db
          .prepare(`SELECT competition_code, mode FROM h2h_league_settings`)
          .all() as Array<{ competition_code: string; mode: string }>;
        h2hDigest = h2hRows
          .map((r) => `${r.competition_code}:${r.mode}`)
          .sort()
          .join('|');
      } catch {
        // Non-fatal
      }

      const oddsGroups = new Map<string, string[]>();
      for (let i = 0; i < matchLookupIds.length; i += 200) {
        const chunk = matchLookupIds.slice(i, i + 200);
        const placeholders = chunk.map(() => '?').join(', ');
        try {
          const rows = db
            .prepare(
              `SELECT match_id, bookmaker, market_code, decimal_odds, snapshot_type
               FROM odds_snapshots
               WHERE match_id IN (${placeholders})`
            )
            .all(...chunk) as any[];
          for (const r of rows) {
            const mid = String(r.match_id || '');
            if (!mid) continue;
            const entry = `${r.market_code}|${r.bookmaker}|${Number(r.decimal_odds).toFixed(4)}|${r.snapshot_type}`;
            const list = oddsGroups.get(mid) || [];
            list.push(entry);
            oddsGroups.set(mid, list);
          }
        } catch {
          // Non-fatal
        }
      }
      for (const [mid, entries] of oddsGroups.entries()) {
        oddsDigestsByMatchId.set(mid, entries.sort().join(';'));
      }

      for (let i = 0; i < fixtureIds.length; i += 200) {
        const chunk = fixtureIds.slice(i, i + 200);
        const placeholders = chunk.map(() => '?').join(', ');
        try {
          const rows = db
            .prepare(
              `SELECT fixture_id, home_formation, away_formation, updated_at
               FROM lineups
               WHERE fixture_id IN (${placeholders})`
            )
            .all(...chunk) as any[];
          for (const r of rows) {
            const fid = String(r.fixture_id || '');
            if (!fid) continue;
            lineupDigestsByFixtureId.set(
              fid,
              `${r.home_formation || ''}|${r.away_formation || ''}|${r.updated_at || ''}`
            );
          }
        } catch {
          // Non-fatal
        }
      }
    }
  }

  return {
    historyWatermark: `${finishedMatchesCount}|${maxMatchUpdatedAt}|${maxMatchKickoff}|${h2hDigest}`,
    oddsDigestsByMatchId,
    lineupDigestsByFixtureId,
    liveFamiliesDigest,
  };
}

interface RawStepStateRow {
  step_name: string;
  status: string;
  sport: string;
  cursor: string | null;
  total_items: number;
  processed_items: number;
  last_started_at: string | null;
  last_finished_at: string | null;
  duration_ms: number | null;
  last_error: string | null;
  details_json: unknown;
  updated_at: string | null;
}

async function readRawRecomputeStepRow(): Promise<RawStepStateRow | null> {
  try {
    const serviceClient = getSupabaseServiceClient();
    if (serviceClient) {
      const { data, error } = await serviceClient
        .from('sync_step_state')
        .select('*')
        .eq('step_name', 'recompute')
        .limit(1);
      if (!error && Array.isArray(data) && data.length > 0) {
        return data[0] as RawStepStateRow;
      }
      return null;
    }

    if (!isProductionRuntime()) {
      const db = getLocalDatabase();
      if (db) {
        const row = db
          .prepare(`SELECT * FROM sync_step_state WHERE step_name = 'recompute' LIMIT 1`)
          .get() as RawStepStateRow | undefined;
        return row || null;
      }
    }
  } catch {
    // Non-fatal
  }
  return null;
}

async function writeRawRecomputeStepRow(params: {
  status: 'IDLE' | 'RUNNING' | 'PARTIAL' | 'COMPLETED' | 'ERROR';
  cursor: string | null;
  totalItems: number;
  processedItems: number;
  lastStartedAt: string | null;
  lastFinishedAt: string | null;
  durationMs: number | null;
  lastError: string | null;
  details: Record<string, any>;
}): Promise<void> {
  const nowIso = new Date().toISOString();
  try {
    const serviceClient = getSupabaseServiceClient();
    if (serviceClient) {
      await serviceClient.from('sync_step_state').upsert(
        {
          step_name: 'recompute',
          status: params.status,
          sport: 'football',
          cursor: params.cursor,
          total_items: params.totalItems,
          processed_items: params.processedItems,
          last_started_at: params.lastStartedAt,
          last_finished_at: params.lastFinishedAt,
          duration_ms: params.durationMs,
          last_error: params.lastError,
          details_json: params.details,
          updated_at: nowIso,
        },
        { onConflict: 'step_name' }
      );
      return;
    }

    if (!isProductionRuntime()) {
      const db = getLocalDatabase();
      if (db) {
        db.prepare(
          `INSERT INTO sync_step_state (
            step_name, status, sport, cursor, total_items, processed_items,
            last_started_at, last_finished_at, duration_ms, last_error, details_json, updated_at
          ) VALUES ('recompute', ?, 'football', ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
          params.status,
          params.cursor,
          params.totalItems,
          params.processedItems,
          params.lastStartedAt,
          params.lastFinishedAt,
          params.durationMs,
          params.lastError,
          JSON.stringify(params.details || {}),
          nowIso
        );
      }
    }
  } catch {
    // Non-fatal
  }
}

function isJobResumable(
  row: RawStepStateRow | null,
  job: RecomputePersistedJob | null,
  overrideStatus?: string
): boolean {
  if (!job) return false;
  const effectiveStatus = overrideStatus || row?.status;
  if (effectiveStatus !== 'PARTIAL') return false;
  if (!Array.isArray(job.fixtureIds) || job.fixtureIds.length === 0) return false;
  if (job.cursor >= job.fixtureIds.length) return false;
  const updatedMs = Date.parse(job.updatedAt || row?.updated_at || '');
  if (Number.isFinite(updatedMs) && Date.now() - updatedMs > RESUMABLE_JOB_MAX_AGE_MS) {
    return false;
  }
  return true;
}

export async function readRecomputeProgress(): Promise<RecomputeJobProgress> {
  const row = await readRawRecomputeStepRow();
  if (!row) {
    return {
      hasPendingJob: false,
      status: 'IDLE',
      jobId: null,
      processed: 0,
      total: 0,
      remaining: 0,
      nextCursor: null,
      evaluatedCount: 0,
      skippedFreshCount: 0,
      persistedPicksCount: 0,
      qualifiedCount: 0,
      abstained: 0,
      abstainReasonsByCount: {},
      fixturesToday: 0,
      databaseSizeBytesBefore: null,
      databaseSizeBytesAfter: null,
      startedAt: null,
      updatedAt: null,
      lastError: null,
    };
  }

  const details = safeParseJson<Record<string, any>>(row.details_json, {});
  const job = (details?.recomputeJob || null) as RecomputePersistedJob | null;
  const pending = isJobResumable(row, job);
  const total = job ? job.total : Number(row.total_items) || 0;
  const processed = job ? job.processed : Number(row.processed_items) || 0;
  const remaining = Math.max(0, total - processed);
  const nextCursor = pending && job ? job.cursor : null;

  return {
    hasPendingJob: pending,
    status: (row.status as RecomputeJobProgress['status']) || 'IDLE',
    jobId: job?.jobId || null,
    processed,
    total,
    remaining,
    nextCursor,
    evaluatedCount: job?.evaluatedCount || 0,
    skippedFreshCount: job?.skippedFreshCount || 0,
    persistedPicksCount: job?.persistedPicksCount || 0,
    qualifiedCount: job?.qualifiedCount || 0,
    abstained: job?.abstainedCount || 0,
    abstainReasonsByCount: job?.abstainReasonsByCount || {},
    fixturesToday: Number(details?.fixturesToday || 0),
    databaseSizeBytesBefore: job?.databaseSizeBytesBefore ?? null,
    databaseSizeBytesAfter: details?.databaseSizeBytesAfter ?? null,
    startedAt: job?.startedAt || row.last_started_at || null,
    updatedAt: job?.updatedAt || row.updated_at || null,
    lastError: row.last_error || null,
  };
}

function summarizeTodaysPicksFromBundles(
  todayFixtures: Fixture[],
  bundles: Map<string, StoredFootballPickBundle>
): {
  fixturesToday: number;
  qualifiedCount: number;
  abstained: number;
  abstainReasonsByCount: Record<string, number>;
  sampleAbstained: Array<{ fixtureId: string; league: string; match: string; reason: string }>;
} {
  let qualifiedCount = 0;
  let abstained = 0;
  const abstainReasonsByCount: Record<string, number> = {};
  const sampleAbstained: Array<{ fixtureId: string; league: string; match: string; reason: string }> = [];

  for (const fx of todayFixtures) {
    const bundle = bundles.get(fx.id);
    const hasPick = Boolean(bundle?.writtenExplanation?.activePickMarketCode);
    if (hasPick) {
      qualifiedCount++;
    } else {
      abstained++;
      const reason = cleanDisplayText(
        bundle?.noRecommendationReason ||
          bundle?.writtenExplanation?.reasoning?.reason ||
          'Qualified criteria not met'
      );
      abstainReasonsByCount[reason] = (abstainReasonsByCount[reason] || 0) + 1;
      if (sampleAbstained.length < 20) {
        sampleAbstained.push({
          fixtureId: fx.id,
          league: fx.competition?.code || '',
          match: cleanDisplayText(`${fx.homeTeam.name} vs ${fx.awayTeam.name}`),
          reason,
        });
      }
    }
  }

  return {
    fixturesToday: todayFixtures.length,
    qualifiedCount,
    abstained,
    abstainReasonsByCount,
    sampleAbstained,
  };
}

/**
 * Processes one resumable batch of up to `RECOMPUTE_BATCH_SIZE` (5) non-fresh pre-kickoff
 * football fixtures, persists their picks, stores the job cursor in DB (`sync_step_state`),
 * skips already-fresh picks, enforces the ~70% maxDuration early-stop budget,
 * and avoids heavy shadow/backtest work unless explicitly enabled.
 */
export async function runFootballRecomputeBatch(options?: {
  batchSize?: number;
  timeBudgetMs?: number;
  cursor?: number;
  reset?: boolean;
  force?: boolean;
  persistShadow?: boolean;
  skipStepStateWrite?: boolean;
  previousStepStatus?: string;
  databaseSizeBytesBefore?: number | null;
}): Promise<RecomputeBatchResponse> {
  const t0 = Date.now();
  const batchSize = Math.max(
    1,
    Math.min(25, Math.floor(options?.batchSize ?? RECOMPUTE_BATCH_SIZE))
  );
  const earlyStopBudgetMs = Math.max(
    20,
    Math.min(
      RECOMPUTE_TIME_BUDGET_MS,
      Math.floor(options?.timeBudgetMs ?? RECOMPUTE_TIME_BUDGET_MS)
    )
  );
  const persistShadow = Boolean(options?.persistShadow);
  const forceRecompute = Boolean(options?.force);

  const provider = getFootballDataProvider();
  const prevRow = await readRawRecomputeStepRow();
  const prevDetails = safeParseJson<Record<string, any>>(prevRow?.details_json, {});
  const prevJob = (prevDetails?.recomputeJob || null) as RecomputePersistedJob | null;

  const canResume =
    !options?.reset && isJobResumable(prevRow, prevJob, options?.previousStepStatus);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  // Load current candidate window (today + all upcoming football fixtures)
  const { fixtures: mainFixtures } = await getFixturesPageFromDatabase({
    sport: 'football',
    view: 'main',
  });
  const preKickoffFixtures = mainFixtures
    .filter((fx) => {
      const st = String(fx.status || '').toUpperCase();
      const kMs = Date.parse(fx.kickoffTime || '');
      return (st === 'TIMED' || st === 'SCHEDULED') && Number.isFinite(kMs) && kMs > nowMs;
    })
    .sort((a, b) => {
      const ta = Date.parse(a.kickoffTime || '');
      const tb = Date.parse(b.kickoffTime || '');
      if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) return ta - tb;
      return a.id.localeCompare(b.id);
    });

  const fixtureById = new Map<string, Fixture>();
  for (const fx of preKickoffFixtures) {
    fixtureById.set(fx.id, fx);
  }

  let job: RecomputePersistedJob;
  let resumedFromDb = false;

  if (canResume && prevJob) {
    resumedFromDb = true;
    const requestedCursor =
      typeof options?.cursor === 'number' && Number.isFinite(options.cursor)
        ? Math.max(0, Math.floor(options.cursor))
        : prevJob.cursor;
    job = {
      ...prevJob,
      cursor: Math.min(Math.max(prevJob.cursor, requestedCursor), prevJob.fixtureIds.length),
      abstainReasonsByCount: { ...(prevJob.abstainReasonsByCount || {}) },
      sampleAbstained: [...(prevJob.sampleAbstained || [])],
      updatedAt: nowIso,
    };
  } else {
    await serverCache.bust('live_fixtures:');
    matchesStore.clearPreloadCache();
    provider.bustCanonicalSlateCache();

    const fixtureIds = preKickoffFixtures.map((f) => f.id);
    job = {
      jobId: `recompute_${nowIso.slice(0, 10)}_${crypto.randomUUID().slice(0, 8)}`,
      dateKey: nowIso.slice(0, 10),
      fixtureIds,
      cursor:
        typeof options?.cursor === 'number' && Number.isFinite(options.cursor)
          ? Math.max(0, Math.min(fixtureIds.length, Math.floor(options.cursor)))
          : 0,
      total: fixtureIds.length,
      processed: 0,
      evaluatedCount: 0,
      skippedFreshCount: 0,
      persistedPicksCount: 0,
      qualifiedCount: 0,
      abstainedCount: 0,
      abstainReasonsByCount: {},
      sampleAbstained: [],
      databaseSizeBytesBefore: options?.databaseSizeBytesBefore ?? null,
      startedAt: nowIso,
      updatedAt: nowIso,
    };
  }

  // Handle empty slate immediately
  if (job.total === 0 || job.cursor >= job.total) {
    const todayFixtures = mainFixtures.filter((fx) => matchesDayFilter(fx.kickoffTime, 'today'));
    const storedToday = await loadStoredFootballPicksBatch(todayFixtures.map((f) => f.id));
    const todaySummary = summarizeTodaysPicksFromBundles(todayFixtures, storedToday);

    job.processed = job.total;
    job.updatedAt = new Date().toISOString();

    if (!options?.skipStepStateWrite) {
      await writeRawRecomputeStepRow({
        status: 'COMPLETED',
        cursor: null,
        totalItems: job.total,
        processedItems: job.processed,
        lastStartedAt: job.startedAt,
        lastFinishedAt: job.updatedAt,
        durationMs: Math.max(0, Date.now() - t0),
        lastError: null,
        details: {
          ...prevDetails,
          recomputeJob: job,
          fixturesToday: todaySummary.fixturesToday,
        },
      });
    }

    return {
      success: true,
      done: true,
      status: 'done',
      message: 'done',
      remaining: 0,
      nextCursor: null,
      processed: job.processed,
      total: job.total,
      batchSize,
      maxDurationSeconds: RECOMPUTE_MAX_DURATION_SECONDS,
      earlyStopBudgetMs,
      batchDurationMs: Math.max(0, Date.now() - t0),
      timedOutEarly: false,
      resumedFromDb,
      jobId: job.jobId,
      batchProcessed: 0,
      batchEvaluated: 0,
      batchSkippedFresh: 0,
      persistedInBatch: 0,
      persistedPicksCount: job.persistedPicksCount,
      skippedFreshCount: job.skippedFreshCount,
      fixturesToday: todaySummary.fixturesToday,
      qualifiedCount: todaySummary.qualifiedCount,
      abstained: todaySummary.abstained,
      abstainReasonsByCount: todaySummary.abstainReasonsByCount,
      sampleAbstained: todaySummary.sampleAbstained,
      databaseSizeBytesBefore: job.databaseSizeBytesBefore,
      databaseSizeBytesAfter: null,
      timestamp: job.updatedAt,
      recomputeJob: job,
    };
  }

  // Load stored picks (for freshness check + slate-wide diversity awareness) and lightweight watermarks
  const allJobFixtures = job.fixtureIds
    .map((id) => fixtureById.get(id))
    .filter((fx): fx is Fixture => Boolean(fx));

  const [storedExisting, watermarks] = await Promise.all([
    loadStoredFootballPicksBatch(job.fixtureIds),
    loadInputsWatermarksForFixtures(allJobFixtures.slice(job.cursor)),
  ]);

  let batchProcessed = 0;
  let batchEvaluated = 0;
  let batchSkippedFresh = 0;
  let persistedInBatch = 0;
  let timedOutEarly = false;
  const newlyEvaluatedById = new Map<string, {
    fixture: Fixture;
    context: FixtureContext;
    evaluation: EvaluatedFixtureResult;
  }>();

  // Process sub-chunks of `batchSize` up to the 20s work budget so each batch stops itself cleanly at 20s and saves its cursor.
  while (job.cursor < job.total) {
    if (Date.now() - t0 >= earlyStopBudgetMs) {
      timedOutEarly = true;
      break;
    }

    let idx = job.cursor;
    const selectedForBatch: Array<{
      jobIndex: number;
      rawFixture: Fixture;
      inputsHash: string;
    }> = [];

    while (idx < job.fixtureIds.length && selectedForBatch.length < batchSize) {
      if (Date.now() - t0 >= earlyStopBudgetMs) {
        timedOutEarly = true;
        break;
      }

      const fid = job.fixtureIds[idx];
      const rawFx = fixtureById.get(fid);
      if (!rawFx) {
        idx++;
        continue;
      }

      const oddsDigest =
        watermarks.oddsDigestsByMatchId.get(rawFx.id) ||
        (rawFx.providerId ? watermarks.oddsDigestsByMatchId.get(rawFx.providerId) : '') ||
        '';
      const lineupDigest = watermarks.lineupDigestsByFixtureId.get(rawFx.id) || '';
      const inputsHash = computeFixtureRecomputeInputsHash({
        fixture: rawFx,
        oddsSnapshotDigest: oddsDigest,
        lineupDigest,
        historyWatermark: watermarks.historyWatermark,
        liveFamiliesDigest: watermarks.liveFamiliesDigest,
      });

      if (!forceRecompute && isStoredPickFresh(storedExisting.get(fid), inputsHash)) {
        batchSkippedFresh++;
        job.skippedFreshCount++;
        idx++;
        continue;
      }

      selectedForBatch.push({
        jobIndex: idx,
        rawFixture: rawFx,
        inputsHash,
      });
      idx++;
    }

    let nextIdx = idx;

    if (selectedForBatch.length > 0) {
      await matchesStore.preloadForFixtures(selectedForBatch.map((s) => s.rawFixture));

      const evaluatedItems: Array<{
        jobIndex: number;
        fixture: Fixture;
        context: FixtureContext;
        evaluation: EvaluatedFixtureResult;
        inputsHash: string;
      }> = [];

      for (const item of selectedForBatch) {
        if (evaluatedItems.length > 0 && Date.now() - t0 >= earlyStopBudgetMs) {
          timedOutEarly = true;
          nextIdx = item.jobIndex;
          break;
        }

        const enriched = provider.buildBaseEnrichedFixture(item.rawFixture);
        const stats = enriched.serverStats || getFixtureStatistics(enriched);
        const context = buildFixtureContextFromStats(enriched, stats);
        const evaluation = evaluateFixtureMarkets(context, undefined, undefined, {
          persistShadow,
        });

        evaluatedItems.push({
          jobIndex: item.jobIndex,
          fixture: enriched,
          context,
          evaluation,
          inputsHash: item.inputsHash,
        });
      }

      const chunkEvaluatedCount = evaluatedItems.length;
      batchEvaluated += chunkEvaluatedCount;
      job.evaluatedCount += chunkEvaluatedCount;

      for (const evItem of evaluatedItems) {
        newlyEvaluatedById.set(evItem.fixture.id, {
          fixture: evItem.fixture,
          context: evItem.context,
          evaluation: evItem.evaluation,
        });
      }

      const slateCandidates: Array<SlatePickCandidate & { locked?: boolean }> = [];
      for (const fid of job.fixtureIds) {
        const evItem = newlyEvaluatedById.get(fid);
        if (evItem) {
          const isCurrentChunk = evaluatedItems.some((e) => e.fixture.id === fid);
          const reconciled = applyCanonicalTopPick(evItem.evaluation, null, evItem.fixture);
          slateCandidates.push({
            fixtureId: evItem.fixture.id,
            competitionCode: evItem.fixture.competition?.code || evItem.context.competitionCode,
            kickoffTime: evItem.fixture.kickoffTime,
            topPick: reconciled.topPick,
            predictions: reconciled.predictions,
            noRecommendationReason: reconciled.noRecommendationReason,
            locked: !isCurrentChunk,
          });
        } else {
          const fx = fixtureById.get(fid);
          const existingBundle = storedExisting.get(fid);
          if (fx && existingBundle?.writtenExplanation) {
            const lockedEval = applyCanonicalTopPick(
              {
                topPick: null,
                predictions: [],
                noRecommendationReason: existingBundle.noRecommendationReason ?? undefined,
              },
              existingBundle.writtenExplanation,
              fx
            );
            slateCandidates.push({
              fixtureId: fx.id,
              competitionCode: fx.competition?.code,
              kickoffTime: fx.kickoffTime,
              topPick: lockedEval.topPick,
              predictions: lockedEval.predictions,
              noRecommendationReason: lockedEval.noRecommendationReason,
              locked: true,
            });
          }
        }
      }

      const diversified = selectDiversifiedSlatePicks(slateCandidates, 0.30, {
        minSlateActiveCount: Math.max(1, Math.round(preKickoffFixtures.length * 0.8)),
        enforceDiversityCap: false,
      });
      const divById = new Map(diversified.map((d) => [d.fixtureId, d]));

      const pickRowsToPersist: Array<Record<string, any>> = [];
      for (const evItem of evaluatedItems) {
        const div = divById.get(evItem.fixture.id);
        const finalEval: EvaluatedFixtureResult = div
          ? {
              ...evItem.evaluation,
              topPick: div.topPick,
              predictions: div.predictions,
              noRecommendationReason: div.noRecommendationReason,
            }
          : evItem.evaluation;
        const canonicalEval = applyCanonicalTopPick(finalEval, null, evItem.fixture);
        newlyEvaluatedById.set(evItem.fixture.id, {
          fixture: evItem.fixture,
          context: evItem.context,
          evaluation: canonicalEval,
        });

        pickRowsToPersist.push(
          buildFootballPickDbRow({
            fixture: evItem.fixture,
            evaluation: canonicalEval,
            context: evItem.context,
            inputsHash: evItem.inputsHash,
          })
        );
      }

      if (pickRowsToPersist.length > 0) {
        const written = await upsertFootballPicksBatch(pickRowsToPersist);
        persistedInBatch += written;
        job.persistedPicksCount += written;
        await serverCache.bust('live_fixtures:');
        invalidateCacheTags([
          CACHE_TAGS.picks,
          CACHE_TAGS.fixtures,
          CACHE_TAGS.markets,
          CACHE_TAGS.performance,
        ]);
      }
      if (options?.persistShadow) {
        await shadowLearningLoop.flushPendingWrites();
      }
    }

    batchProcessed += Math.max(0, nextIdx - job.cursor);
    job.cursor = nextIdx;
    job.processed = nextIdx;
    job.updatedAt = new Date().toISOString();

    if (Date.now() - t0 >= earlyStopBudgetMs && job.cursor < job.total) {
      timedOutEarly = true;
      break;
    }
  }

  const remaining = Math.max(0, job.total - job.cursor);
  const done = remaining === 0;
  const statusText: 'done' | 'more to do' = done ? 'done' : 'more to do';
  const nextCursor = done ? null : job.cursor;

  // When finished (or on final summary), compute today's aggregate pick stats cleanly from DB bundles
  let todaySummary = {
    fixturesToday: Number(prevDetails?.fixturesToday || 0),
    qualifiedCount: job.qualifiedCount,
    abstained: job.abstainedCount,
    abstainReasonsByCount: job.abstainReasonsByCount,
    sampleAbstained: job.sampleAbstained,
  };

  if (done) {
    const todayFixtures = mainFixtures.filter((fx) => matchesDayFilter(fx.kickoffTime, 'today'));
    const storedToday = await loadStoredFootballPicksBatch(todayFixtures.map((f) => f.id));
    todaySummary = summarizeTodaysPicksFromBundles(todayFixtures, storedToday);
    job.qualifiedCount = todaySummary.qualifiedCount;
    job.abstainedCount = todaySummary.abstained;
    job.abstainReasonsByCount = todaySummary.abstainReasonsByCount;
    job.sampleAbstained = todaySummary.sampleAbstained;
  }

  const batchDurationMs = Math.max(0, Date.now() - t0);
  if (!options?.skipStepStateWrite) {
    await writeRawRecomputeStepRow({
      status: done ? 'COMPLETED' : 'PARTIAL',
      cursor: done ? null : String(job.cursor),
      totalItems: job.total,
      processedItems: job.processed,
      lastStartedAt: job.startedAt,
      lastFinishedAt: done ? job.updatedAt : null,
      durationMs: batchDurationMs,
      lastError: null,
      details: {
        ...prevDetails,
        recomputeJob: job,
        fixturesToday: todaySummary.fixturesToday,
        lastBatch: {
          batchEvaluated,
          batchSkippedFresh,
          persistedInBatch,
          timedOutEarly,
          batchDurationMs,
        },
      },
    });
  }

  return {
    success: true,
    done,
    status: statusText,
    message: statusText,
    remaining,
    nextCursor,
    processed: job.processed,
    total: job.total,
    batchSize,
    maxDurationSeconds: RECOMPUTE_MAX_DURATION_SECONDS,
    earlyStopBudgetMs,
    batchDurationMs,
    timedOutEarly,
    resumedFromDb,
    jobId: job.jobId,
    batchProcessed,
    batchEvaluated,
    batchSkippedFresh,
    persistedInBatch,
    persistedPicksCount: job.persistedPicksCount,
    skippedFreshCount: job.skippedFreshCount,
    fixturesToday: todaySummary.fixturesToday,
    qualifiedCount: todaySummary.qualifiedCount,
    abstained: todaySummary.abstained,
    abstainReasonsByCount: todaySummary.abstainReasonsByCount,
    sampleAbstained: todaySummary.sampleAbstained,
    databaseSizeBytesBefore: job.databaseSizeBytesBefore,
    databaseSizeBytesAfter: null,
    timestamp: job.updatedAt,
    recomputeJob: job,
  };
}
