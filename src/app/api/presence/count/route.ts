import { NextResponse } from 'next/server';
import { supabase, isSupabaseConfigured } from '@/lib/supabase/client';
import { checkRateLimit } from '@/lib/auth/rateLimit';
import { serverCache } from '@/lib/cache/serverCache';
import { PRESENCE_ACTIVE_WINDOW_MS, presenceCutoffIso } from '@/lib/presence/presence';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const NO_STORE = { 'Cache-Control': 'no-store, max-age=0' };
const CACHE_KEY = 'presence:active-now';

/** Public: one number, how many visitors were seen in the last 2 minutes. */
export async function GET(request: Request) {
  const ip = (request.headers.get('x-forwarded-for') || 'unknown').split(',')[0].trim();
  const rl = checkRateLimit({ key: `presence-count:${ip}`, limit: 30, windowMs: 60_000 });
  if (!rl.allowed) return rl.errorResponse!;

  if (!isSupabaseConfigured) {
    return NextResponse.json({ available: false }, { headers: NO_STORE });
  }

  const cached = await serverCache.get<number>(CACHE_KEY);
  if (typeof cached === 'number') {
    return NextResponse.json({ available: true, activeNow: cached }, { headers: NO_STORE });
  }

  const { count, error } = await supabase
    .from('site_presence')
    .select('visitor_id', { count: 'exact', head: true })
    .gte('last_seen', presenceCutoffIso(Date.now(), PRESENCE_ACTIVE_WINDOW_MS));
  if (error || typeof count !== 'number') {
    return NextResponse.json({ available: false }, { headers: NO_STORE });
  }
  await serverCache.set(CACHE_KEY, count, 15);
  return NextResponse.json({ available: true, activeNow: count }, { headers: NO_STORE });
}
