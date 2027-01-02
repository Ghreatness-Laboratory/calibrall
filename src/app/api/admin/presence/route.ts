import { NextResponse } from 'next/server';
import { requireAdminApiUser } from '@/lib/supabase/serverAuth';
import { checkRateLimit } from '@/lib/auth/rateLimit';
import { supabase, isSupabaseConfigured } from '@/lib/supabase/client';
import {
  PRESENCE_ACTIVE_WINDOW_MS,
  PRESENCE_RETENTION_MS,
  presenceCutoffIso,
} from '@/lib/presence/presence';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const NO_STORE = { 'Cache-Control': 'no-store, max-age=0' };

export async function GET(request: Request) {
  const auth = await requireAdminApiUser(request);
  if (!auth.authorized) return auth.errorResponse;

  const rl = checkRateLimit({
    key: `admin:presence:${auth.session.user.id}`,
    limit: 60,
    windowMs: 60_000,
  });
  if (!rl.allowed) return rl.errorResponse!;

  if (!isSupabaseConfigured) {
    return NextResponse.json({ available: false, reason: 'Database not configured.' }, { headers: NO_STORE });
  }

  const now = Date.now();
  const activeSince = presenceCutoffIso(now, PRESENCE_ACTIVE_WINDOW_MS);
  const daySince = presenceCutoffIso(now, PRESENCE_RETENTION_MS);

  const [active, activeSignedIn, day] = await Promise.all([
    supabase.from('site_presence').select('visitor_id', { count: 'exact', head: true }).gte('last_seen', activeSince),
    supabase
      .from('site_presence')
      .select('visitor_id', { count: 'exact', head: true })
      .gte('last_seen', activeSince)
      .eq('signed_in', true),
    supabase.from('site_presence').select('visitor_id', { count: 'exact', head: true }).gte('last_seen', daySince),
  ]);

  const firstError = active.error || activeSignedIn.error || day.error;
  if (firstError) {
    return NextResponse.json(
      {
        available: false,
        reason: /site_presence/i.test(firstError.message || '')
          ? 'The site_presence table does not exist yet. Run the 20270102000000_site_presence migration.'
          : 'Could not read active visitors.',
      },
      { headers: NO_STORE }
    );
  }

  const activeNow = active.count ?? 0;
  const signedIn = Math.min(activeSignedIn.count ?? 0, activeNow);
  return NextResponse.json(
    {
      available: true,
      activeNow,
      signedIn,
      guests: activeNow - signedIn,
      last24h: day.count ?? 0,
      windowMinutes: Math.round(PRESENCE_ACTIVE_WINDOW_MS / 60000),
    },
    { headers: NO_STORE }
  );
}
