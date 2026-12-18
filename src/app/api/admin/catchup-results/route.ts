import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminSecretHeader } from '@/lib/auth/adminAuth';
import { requireAdminApiUser } from '@/lib/supabase/serverAuth';
import {
  AdminServiceError,
  getCatchupResultsStatus,
  triggerCatchupResultsBatch,
} from '@/lib/admin/adminService';
import { CATCHUP_TIME_BUDGET_MS } from '@/lib/data/resultsIngestion';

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

    const status = await getCatchupResultsStatus();
    return NextResponse.json(
      {
        success: true,
        timeBudgetMs: CATCHUP_TIME_BUDGET_MS,
        ...status,
      },
      { headers: JSON_HEADERS }
    );
  } catch (err: any) {
    const status = err instanceof AdminServiceError ? err.status : 500;
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to read catch-up status.' },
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
    const rawBudget =
      typeof body?.maxBatchMs === 'number'
        ? body.maxBatchMs
        : typeof body?.timeBudgetMs === 'number'
        ? body.timeBudgetMs
        : CATCHUP_TIME_BUDGET_MS;
    const maxBatchMs = Number.isFinite(rawBudget)
      ? Math.max(2_000, Math.min(CATCHUP_TIME_BUDGET_MS, rawBudget))
      : CATCHUP_TIME_BUDGET_MS;

    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new AdminServiceError('Catch-up batch exceeded safety timeout; resume from saved cursor.', 504));
      }, 55_000);
    });

    const result = await Promise.race([
      triggerCatchupResultsBatch(auth.adminSession, {
        cursor,
        reset,
        timeBudgetMs: maxBatchMs,
      }),
      timeoutPromise,
    ]).finally(() => {
      if (timer) clearTimeout(timer);
    });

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
        error: err?.message || 'Catch-up results failed.',
        routeDurationMs: Math.max(0, Date.now() - t0),
      },
      { status, headers: JSON_HEADERS }
    );
  }
}
