import { NextResponse } from 'next/server';
import { requireAdminApiUser } from '@/lib/supabase/serverAuth';
import { checkRateLimit } from '@/lib/auth/rateLimit';
import { writeAdminAuditLog } from '@/lib/admin/adminService';
import { supabase, isSupabaseConfigured } from '@/lib/supabase/client';
import {
  COMMUNITY_LINK_DEFS,
  getCommunityDef,
  loadAllCommunityLinks,
  sanitizeCommunityUrl,
} from '@/lib/community/communityLinks';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const NO_STORE = { 'Cache-Control': 'no-store, max-age=0' };

export async function GET(request: Request) {
  const auth = await requireAdminApiUser(request);
  if (!auth.authorized) return auth.errorResponse;
  const rl = checkRateLimit({ key: `admin:community:read:${auth.session.user.id}`, limit: 60, windowMs: 60_000 });
  if (!rl.allowed) return rl.errorResponse!;

  const { links, tableReady } = await loadAllCommunityLinks();
  return NextResponse.json(
    {
      links: links.map((l) => ({
        ...l,
        placeholder: getCommunityDef(l.key)?.placeholder ?? '',
      })),
      tableReady,
    },
    { headers: NO_STORE }
  );
}

export async function PUT(request: Request) {
  const auth = await requireAdminApiUser(request);
  if (!auth.authorized) return auth.errorResponse;
  const rl = checkRateLimit({ key: `admin:community:write:${auth.session.user.id}`, limit: 20, windowMs: 60_000 });
  if (!rl.allowed) return rl.errorResponse!;
  if (!isSupabaseConfigured) {
    return NextResponse.json({ error: 'Database not configured.' }, { status: 503, headers: NO_STORE });
  }

  let body: any = null;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400, headers: NO_STORE });
  }
  const incoming: any[] = Array.isArray(body?.links) ? body.links : [];
  const rows: Array<{ key: string; label: string; url: string; enabled: boolean; sort_order: number; updated_at: string; updated_by: string }> = [];
  const errors: Record<string, string> = {};

  for (const def of COMMUNITY_LINK_DEFS) {
    const item = incoming.find((x) => x?.key === def.key);
    if (!item) continue;
    const url = sanitizeCommunityUrl(def.key, item.url);
    if (url === null) {
      errors[def.key] = `Enter a valid ${def.label} link (${def.placeholder}).`;
      continue;
    }
    const enabled = item.enabled === true;
    if (enabled && !url) {
      errors[def.key] = 'Add the link before switching it on.';
      continue;
    }
    rows.push({
      key: def.key,
      label: def.label,
      url,
      enabled,
      sort_order: COMMUNITY_LINK_DEFS.indexOf(def) + 1,
      updated_at: new Date().toISOString(),
      updated_by: auth.session.user.email || auth.session.user.id,
    });
  }
  if (Object.keys(errors).length > 0) {
    return NextResponse.json({ error: 'Some links need fixing.', fieldErrors: errors }, { status: 400, headers: NO_STORE });
  }

  const before = await loadAllCommunityLinks();
  const { error } = await supabase.from('community_links').upsert(rows, { onConflict: 'key' });
  if (error) {
    const missing = /community_links/i.test(error.message || '');
    return NextResponse.json(
      {
        error: missing
          ? 'The community_links table does not exist yet. Run the 20270102010000_community_links migration.'
          : 'Could not save the links.',
      },
      { status: 500, headers: NO_STORE }
    );
  }

  try {
    await writeAdminAuditLog({
      adminSession: auth.session,
      action: 'community_links_update',
      entityType: 'community_links',
      beforeState: Object.fromEntries(before.links.map((l) => [l.key, { url: l.url, enabled: l.enabled }])),
      afterState: Object.fromEntries(rows.map((r) => [r.key, { url: r.url, enabled: r.enabled }])),
      note: 'Updated community links',
    });
  } catch {
    // Non-fatal if the audit table is unavailable.
  }

  const fresh = await loadAllCommunityLinks();
  return NextResponse.json({ links: fresh.links, tableReady: fresh.tableReady }, { headers: NO_STORE });
}
