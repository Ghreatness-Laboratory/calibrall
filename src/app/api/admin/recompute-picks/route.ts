import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminSecretHeader } from '@/lib/auth/adminAuth';
import { requireAdminApiUser } from '@/lib/supabase/serverAuth';
import { AdminServiceError, recomputeTodaysPicks } from '@/lib/admin/adminService';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const maxDuration = 60;

const JSON_HEADERS = { 'Cache-Control': 'no-store, max-age=0' };

export async function POST(req: NextRequest) {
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

    const result = await recomputeTodaysPicks(adminSession);
    return NextResponse.json(result, { headers: JSON_HEADERS });
  } catch (err: any) {
    const status = err instanceof AdminServiceError ? err.status : 500;
    return NextResponse.json(
      { success: false, error: err?.message || 'Recompute today picks failed.' },
      { status, headers: JSON_HEADERS }
    );
  }
}

