import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminSecretHeader } from '@/lib/auth/adminAuth';
import { requireAdminApiUser } from '@/lib/supabase/serverAuth';
import { AdminServiceError, triggerCatchupResultsBatch } from '@/lib/admin/adminService';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const maxDuration = 60;

export async function POST(req: NextRequest) {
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

  try {
    const body = await req.json().catch(() => ({}));
    const cursor = typeof body?.cursor === 'number' ? body.cursor : Number(new URL(req.url).searchParams.get('cursor') || 0);
    const maxBatchMs = typeof body?.maxBatchMs === 'number' ? body.maxBatchMs : 32_000;

    const result = await triggerCatchupResultsBatch(adminSession, {
      cursor: Number.isFinite(cursor) ? cursor : 0,
      timeBudgetMs: Number.isFinite(maxBatchMs) ? maxBatchMs : 32_000,
    });

    return NextResponse.json(result, {
      headers: { 'Cache-Control': 'no-store, max-age=0' },
    });
  } catch (err: any) {
    const status = err instanceof AdminServiceError ? err.status : 500;
    return NextResponse.json(
      { success: false, error: err?.message || 'Catch-up results failed.' },
      { status, headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  }
}
