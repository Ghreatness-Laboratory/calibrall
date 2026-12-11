import { NextResponse } from 'next/server';
import { requireAdminApiUser } from '@/lib/supabase/serverAuth';
import { checkRateLimit } from '@/lib/auth/rateLimit';
import { AdminServiceError, triggerAdminSync } from '@/lib/admin/adminService';
import { ALL_READ_CACHE_TAGS, invalidateCacheTags } from '@/lib/cache/nextDataCache';
import type { SyncMode } from '@/lib/data/providerBudget';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const maxDuration = 60;

const JSON_HEADERS = { 'Cache-Control': 'no-store, max-age=0' };

export async function POST(request: Request) {
  try {
    const auth = await requireAdminApiUser(request);
    if (!auth.authorized) {
      return auth.errorResponse;
    }

    const rl = checkRateLimit({
      key: `admin:sync:${auth.session.user.id}`,
      limit: 5,
      windowMs: 5 * 60_000,
      message: 'Manual sync rate limit exceeded. Wait a few minutes before retrying.',
    });
    if (!rl.allowed) return rl.errorResponse!;

    const body = await request.json().catch(() => ({}));
    const rawSport = String(body?.sport || 'all').toLowerCase();
    const sport: 'all' | 'football' | 'basketball' =
      rawSport === 'football' ? 'football' : rawSport === 'basketball' ? 'basketball' : 'all';
    const rawMode = String(body?.mode || 'schedule').toLowerCase();
    const mode: SyncMode =
      rawMode === 'results'
        ? 'results'
        : rawMode === 'full'
          ? 'full'
          : rawMode === 'live'
            ? 'live'
            : 'schedule';

    const rawStep = typeof body?.step === 'string' ? body.step.trim().toLowerCase() : '';
    const step =
      rawStep === 'fixtures' || rawStep === 'results' || rawStep === 'recompute' || rawStep === 'settlement'
        ? rawStep
        : undefined;
    const resetCursor = Boolean(body?.resetCursor);

    const result = await triggerAdminSync(auth.session, { sport, mode, step, resetCursor });
    invalidateCacheTags(ALL_READ_CACHE_TAGS);
    return NextResponse.json(result, { headers: JSON_HEADERS });
  } catch (err: any) {
    const status = err instanceof AdminServiceError ? err.status : 500;
    return NextResponse.json(
      { success: false, error: err?.message || 'Sync execution failed.' },
      { status, headers: JSON_HEADERS }
    );
  }
}

