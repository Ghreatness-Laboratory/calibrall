import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminSecretHeader } from '@/lib/auth/adminAuth';
import { requireAdminApiUser } from '@/lib/supabase/serverAuth';
import { AdminServiceError, triggerCatchupResultsBatch } from '@/lib/admin/adminService';
import { ALL_READ_CACHE_TAGS, invalidateCacheTags } from '@/lib/cache/nextDataCache';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const maxDuration = 60;

const JSON_HEADERS = { 'Cache-Control': 'no-store, max-age=0' };

export async function POST(req: NextRequest) {
  const t0 = Date.now();
  try {
    let adminSession = null;
    const hasSecretHeader = Boolean(req.headers.get('x-admin-secret')?.trim());

    if (hasSecretHeader) {
      const secretAuth = verifyAdminSecretHeader(req);
      if (!secretAuth.authorized) {
        return secretAuth.response!;
      }
    } else {
      const sessionAuth = await requireAdminApiUser(req);
      if (!sessionAuth.authorized) {
        return sessionAuth.errorResponse;
      }
      adminSession = sessionAuth.session;
    }

    const body = await req.json().catch(() => ({}));
    const rawCursor = typeof body?.cursor === 'number' ? body.cursor : Number(new URL(req.url).searchParams.get('cursor') || 0);
    const cursor = Number.isFinite(rawCursor) ? Math.max(0, Math.floor(rawCursor)) : 0;
    const rawBudget = typeof body?.maxBatchMs === 'number' ? body.maxBatchMs : 14_000;
    const maxBatchMs = Number.isFinite(rawBudget) ? Math.max(5_000, Math.min(22_000, rawBudget)) : 14_000;

    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new AdminServiceError('Catch-up batch timed out before Vercel gateway limit; resume from current cursor.', 504));
      }, 24_000);
    });

    const result = await Promise.race([
      triggerCatchupResultsBatch(adminSession, {
        cursor,
        timeBudgetMs: maxBatchMs,
      }),
      timeoutPromise,
    ]).finally(() => {
      if (timer) clearTimeout(timer);
    });

    invalidateCacheTags(ALL_READ_CACHE_TAGS);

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

