import { NextResponse } from 'next/server';
import { inferMarketFamilyGroup, queryFootballForwardRecord } from '@/lib/prediction/footballForwardRecord';
import { requireApiUser } from '@/lib/supabase/serverAuth';
import { serverCache } from '@/lib/cache/serverCache';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

interface MarketTrackRow {
  label: string;
  settled: number;
  hitRate: number | null;
}

/**
 * Real settled results per market family, for the "track record" line on pick cards.
 * Returns counts only (no picks, no reasoning). Nothing is invented: a family with no
 * settled picks reports 0.
 */
export async function GET(request: Request) {
  const auth = await requireApiUser(request);
  if (!auth.authorized) return auth.errorResponse;

  const code = new URL(request.url).searchParams.get('code') || '';
  if (!code || code.length > 80) {
    return NextResponse.json({ error: 'code is required' }, { status: 400 });
  }
  const fam = inferMarketFamilyGroup(code);

  const cacheKey = 'market_track_families_v1';
  let table = await serverCache.get<Record<string, MarketTrackRow>>(cacheKey);
  if (!table) {
    const res = await queryFootballForwardRecord({ page: 1, pageSize: 1 });
    table = {};
    for (const row of res.summary.byMarket) {
      table[row.key] = {
        label: row.label,
        settled: row.wonCount + row.halfWonCount + row.lostCount,
        hitRate: row.hitRate,
      };
    }
    await serverCache.set(cacheKey, table, 300);
  }

  const row = table[fam.code] || { label: fam.label, settled: 0, hitRate: null };
  return NextResponse.json(
    { family: fam.code, label: row.label, settled: row.settled, hitRate: row.hitRate },
    { headers: { 'Cache-Control': 'private, max-age=120' } }
  );
}
