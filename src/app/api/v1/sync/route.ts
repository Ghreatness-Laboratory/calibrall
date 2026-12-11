import { NextResponse } from 'next/server';
import {
  isSupabaseConfigured,
  supabase,
  persistenceBackendInfo,
} from '@/lib/supabase/client';
import { SyncMode } from '@/lib/data/providerBudget';
import {
  ALL_SYNC_STEPS,
  runDailyRetentionIfDue,
  runSyncStep,
  SyncStepName,
} from '@/lib/data/syncStepService';
import { logApiResponseTime } from '@/lib/data/apiResponseLogger';
import { ALL_READ_CACHE_TAGS, invalidateCacheTags } from '@/lib/cache/nextDataCache';
import crypto from 'crypto';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const maxDuration = 60;

function constantTimeMatch(provided: string, expected: string): boolean {
  const bufProvided = Buffer.from(provided, 'utf8');
  const bufExpected = Buffer.from(expected, 'utf8');
  if (bufProvided.length !== bufExpected.length) {
    crypto.timingSafeEqual(bufExpected, bufExpected);
    return false;
  }
  return crypto.timingSafeEqual(bufProvided, bufExpected);
}

function parseStepParam(raw: unknown): SyncStepName | 'all' | null {
  if (typeof raw !== 'string') return null;
  const s = raw.trim().toLowerCase();
  if (!s || s === 'all') return s === 'all' ? 'all' : null;
  if ((ALL_SYNC_STEPS as string[]).includes(s)) return s as SyncStepName;
  return null;
}

async function handleSync(request: Request) {
  const t0 = Date.now();

  // 0a. Fail-closed secret protection: requires SYNC_SECRET, CRON_SECRET, or ADMIN_SECRET via headers only
  const allowedSecrets = [
    process.env.SYNC_SECRET?.trim(),
    process.env.CRON_SECRET?.trim(),
    process.env.ADMIN_SECRET?.trim(),
  ].filter((s): s is string => Boolean(s));

  if (allowedSecrets.length === 0) {
    return NextResponse.json(
      {
        error: 'Service Unavailable: SYNC_SECRET, CRON_SECRET, or ADMIN_SECRET must be configured before invoking /api/v1/sync.',
      },
      { status: 503 }
    );
  }

  const secretHeader =
    request.headers.get('x-sync-secret')?.trim() ||
    request.headers.get('x-admin-secret')?.trim() ||
    request.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim() ||
    '';

  if (!secretHeader) {
    return NextResponse.json(
      {
        error: 'Unauthorized: Missing sync secret (send x-sync-secret, x-admin-secret, or Authorization: Bearer <secret>).',
      },
      { status: 401 }
    );
  }

  const authorized = allowedSecrets.some((expected) => constantTimeMatch(secretHeader, expected));
  if (!authorized) {
    return NextResponse.json(
      { error: 'Unauthorized: Invalid sync secret.' },
      { status: 401 }
    );
  }

  // 0b. Production persistence check: refuse local SQLite fallback in production
  const persistence = persistenceBackendInfo();
  if (persistence.backend === 'misconfigured') {
    return NextResponse.json(
      {
        error: persistence.message,
        persistence,
      },
      { status: 503 }
    );
  }

  const url = new URL(request.url);
  let body: Record<string, any> = {};
  if (request.method === 'POST') {
    body = await request.json().catch(() => ({}));
  }

  const rawSport = String(url.searchParams.get('sport') || body?.sport || 'all').toLowerCase();
  const sportParam: 'all' | 'football' | 'basketball' =
    rawSport === 'football' ? 'football' : rawSport === 'basketball' ? 'basketball' : 'all';

  const rawMode = String(url.searchParams.get('mode') || body?.mode || 'full').toLowerCase();
  const mode: SyncMode =
    rawMode === 'live' || rawMode === 'schedule' || rawMode === 'full' || rawMode === 'results'
      ? rawMode
      : 'full';

  const maxCallsParam = url.searchParams.get('maxCalls') ?? body?.maxCalls;
  const maxCalls =
    maxCallsParam !== undefined && maxCallsParam !== null && !isNaN(Number(maxCallsParam))
      ? Math.max(1, Number(maxCallsParam))
      : undefined;

  const resetCursor =
    url.searchParams.get('reset') === 'true' ||
    url.searchParams.get('resetCursor') === 'true' ||
    Boolean(body?.resetCursor);

  const requestedStep =
    parseStepParam(url.searchParams.get('step')) ||
    parseStepParam(body?.step);

  const results: Record<string, any> = {};

  if (requestedStep && requestedStep !== 'all') {
    const stepOut = await runSyncStep(requestedStep, {
      sport: sportParam,
      mode,
      maxCalls,
      resetCursor,
      persistShadow: requestedStep === 'recompute',
      timeBudgetMs: 42_000,
    });
    results.stepRun = stepOut;
    if (stepOut.ok) {
      invalidateCacheTags(ALL_READ_CACHE_TAGS);
    }

    const statusCode = stepOut.ok ? 200 : 500;
    const durationMs = Math.max(0, Date.now() - t0);
    await logApiResponseTime({
      route: `/api/v1/sync?step=${requestedStep}`,
      method: request.method,
      statusCode,
      durationMs,
      rowCount: stepOut.state.processedItems,
      sport: sportParam,
      meta: { step: requestedStep, status: stepOut.status, cursor: stepOut.state.cursor },
    });

    return NextResponse.json(
      {
        success: stepOut.ok,
        step: requestedStep,
        mode,
        sport: sportParam,
        durationMs,
        stepState: stepOut.state,
        persistence,
        results,
        timestamp: new Date().toISOString(),
      },
      {
        status: statusCode,
        headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate' },
      }
    );
  }

  // Default / 'all' bounded pipeline (stamps under 50s without separate per-step HTTP overhead)
  const stepOutcomes: Record<string, any> = {};
  const fixOut = await runSyncStep('fixtures', {
    sport: sportParam,
    mode,
    maxCalls,
    timeBudgetMs: 18_000,
  });
  stepOutcomes.fixtures = fixOut;

  const elapsedAfterFixtures = Date.now() - t0;
  if (elapsedAfterFixtures < 22_000) {
    const resOut = await runSyncStep('results', {
      sport: sportParam,
      mode,
      timeBudgetMs: Math.max(6_000, 32_000 - elapsedAfterFixtures),
    });
    stepOutcomes.results = resOut;
  }

  const elapsedAfterResults = Date.now() - t0;
  if (elapsedAfterResults < 35_000) {
    const recOut = await runSyncStep('recompute', {
      sport: sportParam,
      mode,
      persistShadow: true,
      timeBudgetMs: Math.max(8_000, 44_000 - elapsedAfterResults),
    });
    stepOutcomes.recompute = recOut;
  }

  const elapsedAfterRecompute = Date.now() - t0;
  if (elapsedAfterRecompute < 44_000) {
    const setOut = await runSyncStep('settlement', {
      sport: sportParam,
      mode,
      timeBudgetMs: Math.max(5_000, 50_000 - elapsedAfterRecompute),
    });
    stepOutcomes.settlement = setOut;
  }

  if (Date.now() - t0 < 48_000) {
    stepOutcomes.retention = await runDailyRetentionIfDue().catch((err: any) => ({
      ran: false,
      reason: err?.message || 'Retention failed',
    }));
  }

  results.steps = stepOutcomes;

  // Quick database health verification
  let dbHealthy = false;
  if (isSupabaseConfigured && supabase) {
    const tDb = Date.now();
    try {
      const [
        { count: fixturesTotalCount, error: fixErr },
        { count: syncStateCount, error: syncErr },
        { count: bbGamesTotalCount },
      ] = await Promise.all([
        supabase.from('fixtures').select('id', { count: 'exact', head: true }),
        supabase.from('provider_sync_state').select('id', { count: 'exact', head: true }),
        supabase.from('bb_games').select('id', { count: 'exact', head: true }),
      ]);
      const dbOk = !fixErr && !syncErr;
      dbHealthy = dbOk;
      results.database = {
        backend: persistence.backend,
        status: dbOk ? 'ONLINE' : 'ERROR',
        fixturesTotalCount: typeof fixturesTotalCount === 'number' ? fixturesTotalCount : null,
        bbGamesTotalCount: typeof bbGamesTotalCount === 'number' ? bbGamesTotalCount : null,
        syncStateTotalCount: typeof syncStateCount === 'number' ? syncStateCount : null,
        latencyMs: Date.now() - tDb,
      };
    } catch (e: any) {
      results.database = { backend: persistence.backend, status: 'ERROR', error: e.message };
    }
  }

  const hasFatalError = !fixOut.ok || !dbHealthy;
  invalidateCacheTags(ALL_READ_CACHE_TAGS);
  const durationMs = Math.max(0, Date.now() - t0);
  await logApiResponseTime({
    route: '/api/v1/sync',
    method: request.method,
    statusCode: hasFatalError ? 500 : 200,
    durationMs,
    rowCount: fixOut.state.processedItems,
    sport: sportParam,
    meta: { step: 'all', stepsExecuted: Object.keys(stepOutcomes) },
  });

  return NextResponse.json(
    {
      success: !hasFatalError,
      step: 'all',
      mode,
      sport: sportParam,
      durationMs,
      timestamp: new Date().toISOString(),
      protection: {
        requiresSecret: true,
        acceptedEnvVars: ['SYNC_SECRET', 'CRON_SECRET', 'ADMIN_SECRET'],
        acceptedHeaders: ['x-sync-secret', 'x-admin-secret', 'Authorization: Bearer <secret>'],
        queryParamsRejected: true,
        timingSafe: true,
        failClosedStatusCodes: { unconfigured: 503, missingOrInvalid: 401 },
      },
      persistence,
      results,
    },
    {
      status: hasFatalError ? 500 : 200,
      headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate' },
    }
  );
}

export async function POST(req: Request) {
  return handleSync(req);
}

export async function GET(req: Request) {
  return handleSync(req);
}
