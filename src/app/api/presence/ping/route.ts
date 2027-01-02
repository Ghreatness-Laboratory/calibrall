import { NextResponse } from 'next/server';
import { supabase, isSupabaseConfigured } from '@/lib/supabase/client';
import { checkRateLimit } from '@/lib/auth/rateLimit';
import {
  PRESENCE_RETENTION_MS,
  isValidVisitorId,
  presenceCutoffIso,
} from '@/lib/presence/presence';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const NO_STORE = { 'Cache-Control': 'no-store, max-age=0' };

/** Anonymous heartbeat. Stores only a random id, a timestamp and whether the tab is signed in. */
export async function POST(request: Request) {
  let body: any = null;
  try {
    body = await request.json();
  } catch {
    return new NextResponse(null, { status: 204, headers: NO_STORE });
  }
  if (!isValidVisitorId(body?.visitorId)) {
    return NextResponse.json({ error: 'Invalid id.' }, { status: 400, headers: NO_STORE });
  }
  const rl = checkRateLimit({ key: `presence:${body.visitorId}`, limit: 6, windowMs: 60_000 });
  if (!rl.allowed) return new NextResponse(null, { status: 204, headers: NO_STORE });
  if (!isSupabaseConfigured) return new NextResponse(null, { status: 204, headers: NO_STORE });

  try {
    await supabase.from('site_presence').upsert(
      {
        visitor_id: body.visitorId,
        last_seen: new Date().toISOString(),
        signed_in: body?.signedIn === true,
      },
      { onConflict: 'visitor_id' }
    );
    if (Math.random() < 0.02) {
      await supabase
        .from('site_presence')
        .delete()
        .lt('last_seen', presenceCutoffIso(Date.now(), PRESENCE_RETENTION_MS));
    }
  } catch {
    // A failed heartbeat must never affect the page.
  }
  return new NextResponse(null, { status: 204, headers: NO_STORE });
}
