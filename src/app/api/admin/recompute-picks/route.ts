import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminSecretHeader } from '@/lib/auth/adminAuth';
import { requireAdminApiUser } from '@/lib/supabase/serverAuth';
import {
  AdminServiceError,
  getRecomputePicksStatus,
  recomputeTodaysPicks,
} from '@/lib/admin/adminService';
import {
  RECOMPUTE_BATCH_SIZE,
  RECOMPUTE_MAX_DURATION_SECONDS,
  RECOMPUTE_TIME_BUDGET_MS,
} from '@/lib/prediction/recomputeBatched';
import { CACHE_TAGS, invalidateCacheTags } from '@/lib/cache/nextDataCache';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const maxDuration = 60;

const JSON_HEADERS = { 'Cache-Control': 'no-store, max-age=0' };

async function authorizeAdminOrSecret(req: NextRequest) {
  const hasSecretHeader = Boolean(req.headers.get('x-admin-secret')?.trim());
  if (hasSecretHeader) {
    const secretAuth = verifyAdminSecretHeader(req);
    if (!secretAuth.authorized) {
      return { ok: false as const, response: secretAuth.response!, adminSession: null };
    }
    return { ok: true as const, adminSession: null };
  }

  const sessionAuth = await requireAdminApiUser(req);
  if (!sessionAuth.authorized) {
    return { ok: false as const, response: sessionAuth.errorResponse, adminSession: null };
  }
  return { ok: true as const, adminSession: sessionAuth.session };
}

export async function GET(req: NextRequest) {
  try {
    const auth = await authorizeAdminOrSecret(req);
    if (!auth.ok) return auth.response;

    const status = await getRecomputePicksStatus();
    return NextResponse.json(
      {
        success: true,
        batchSize: RECOMPUTE_BATCH_SIZE,
        maxDurationSeconds: RECOMPUTE_MAX_DURATION_SECONDS,
        earlyStopBudgetMs: RECOMPUTE_TIME_BUDGET_MS,
        ...status,
      },
      { headers: JSON_HEADERS }
    );
  } catch (err: any) {
    const status = err instanceof AdminServiceError ? err.status : 500;
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to read recompute progress.' },
      { status, headers: JSON_HEADERS }
    );
  }
}

export async function POST(req: NextRequest) {
  const t0 = Date.now();
  try {
    const auth = await authorizeAdminOrSecret(req);
    if (!auth.ok) return auth.response;

    const url = new URL(req.url);
    const body = await req.json().catch(() => ({}));

    const rawCursor =
      typeof body?.cursor === 'number'
        ? body.cursor
        : url.searchParams.has('cursor')
        ? Number(url.searchParams.get('cursor'))
        : undefined;
    const cursor =
      typeof rawCursor === 'number' && Number.isFinite(rawCursor)
        ? Math.max(0, Math.floor(rawCursor))
        : undefined;

    const reset = Boolean(body?.reset) || url.searchParams.get('reset') === 'true';
    const force = Boolean(body?.force) || url.searchParams.get('force') === 'true';
    const rawBatchSize = typeof body?.batchSize === 'number' ? body.batchSize : RECOMPUTE_BATCH_SIZE;
    const batchSize = Number.isFinite(rawBatchSize)
      ? Math.max(1, Math.min(25, Math.floor(rawBatchSize)))
      : RECOMPUTE_BATCH_SIZE;
    const rawBudget =
      typeof body?.timeBudgetMs === 'number' ? body.timeBudgetMs : RECOMPUTE_TIME_BUDGET_MS;
    const timeBudgetMs = Number.isFinite(rawBudget)
      ? Math.max(1_000, Math.min(RECOMPUTE_TIME_BUDGET_MS, Math.floor(rawBudget)))
      : RECOMPUTE_TIME_BUDGET_MS;

    const result = await recomputeTodaysPicks(auth.adminSession, {
      cursor,
      reset,
      force,
      batchSize,
      timeBudgetMs,
    });
    invalidateCacheTags([CACHE_TAGS.picks, CACHE_TAGS.markets, CACHE_TAGS.performance, CACHE_TAGS.fixtures]);
    return NextResponse.json(
      {
        ...result,
        routeDurationMs: Math.max(0, Date.now() - t0),
      },
      { headers: JSON_HEADERS }
    );
  } catch (err: any) {
    const status = err instanceof AdminServiceError ? err.status : 500;
    return NextResponse.json(
      {
        success: false,
        error: err?.message || 'Recompute today picks failed.',
        routeDurationMs: Math.max(0, Date.now() - t0),
      },
      { status, headers: JSON_HEADERS }
    );
  }
}
