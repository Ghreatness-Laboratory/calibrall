import { NextResponse } from 'next/server';
import { requireAdminApiUser } from '@/lib/supabase/serverAuth';
import { checkRateLimit } from '@/lib/auth/rateLimit';
import { fetchMissingTeamLogos } from '@/lib/data/teamLogosService';
import { writeAdminAuditLog } from '@/lib/admin/adminService';
import { serverCache } from '@/lib/cache/serverCache';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const maxDuration = 60;

function isSameOriginMutation(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return true;
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host');
  if (!host) return false;
  try {
    const parsedOrigin = new URL(origin);
    return parsedOrigin.host.toLowerCase() === host.toLowerCase();
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  const auth = await requireAdminApiUser(request);
  if (!auth.authorized) {
    return auth.errorResponse;
  }

  if (!isSameOriginMutation(request)) {
    return NextResponse.json(
      { error: 'Forbidden cross-origin request.' },
      { status: 403, headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  }

  const rl = checkRateLimit({
    key: `admin:logos:fetch:${auth.session.user.id}`,
    limit: 20,
    windowMs: 5 * 60_000,
    message: 'Logo fetch rate limit exceeded. Wait briefly before retrying.',
  });
  if (!rl.allowed) return rl.errorResponse!;

  try {
    const body = await request.json().catch(() => ({}));
    const rawLimit = Number(body?.limit);
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(200, Math.floor(rawLimit)) : 40;
    const rawBudget = Number(body?.timeBudgetMs);
    const timeBudgetMs =
      Number.isFinite(rawBudget) && rawBudget > 0
        ? Math.min(52_000, Math.max(5_000, Math.floor(rawBudget)))
        : 45_000;
    const competitions = Array.isArray(body?.competitions)
      ? body.competitions.filter((c: unknown): c is string => typeof c === 'string' && c.trim().length > 0)
      : undefined;
    const skipLeagueBatch = Boolean(body?.skipLeagueBatch);

    const report = await fetchMissingTeamLogos({
      limit,
      timeBudgetMs,
      competitions,
      skipLeagueBatch,
    });

    await serverCache.bust('live_fixtures:');

    try {
      await writeAdminAuditLog({
        adminSession: auth.session,
        action: 'logos.fetch_missing',
        entityType: 'teams',
        beforeState: {
          withLogo: report.before.withLogo,
          missing: report.before.missing,
        },
        afterState: {
          withLogo: report.after.withLogo,
          missing: report.after.missing,
          updatedCount: report.updatedCount,
          updatedBySource: report.updatedBySource,
        },
        note: `Fetched missing team logos (${report.updatedCount} updated; ${report.remainingMissingCount} remaining)`,
      });
    } catch {
      // Non-fatal audit error
    }

    return NextResponse.json(report, {
      headers: { 'Cache-Control': 'no-store, max-age=0' },
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to fetch missing team logos.' },
      { status: 500, headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  }
}
