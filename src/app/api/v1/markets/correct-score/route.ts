import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/supabase/serverAuth';
import { hasPlanFeature } from '@/lib/tiers';
import { logApiResponseTime } from '@/lib/data/apiResponseLogger';
import {
  queryCorrectScoreMarkets,
  type CorrectScoreSort,
} from '@/lib/markets/correctScoreService';
import type { MarketFinderDay } from '@/lib/markets/marketFinderService';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const startTime = Date.now();
  const auth = await requireApiUser(request);
  if (!auth.authorized) {
    return auth.errorResponse;
  }

  if (!hasPlanFeature(auth.session.effectiveTier, 'marketFinderSpecials', auth.session.isAdmin)) {
    return NextResponse.json(
      {
        error: 'Correct score Market Finder is available on Pro and Premium plans.',
        code: 'CORRECT_SCORE_PRO_REQUIRED',
        requiredPlan: 'pro',
        upgradeUrl: '/pricing?feature=market_finder',
      },
      { status: 403, headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  }

  try {
    const url = new URL(request.url);
    const rawDay = String(url.searchParams.get('day') || 'today').toLowerCase();
    const day: MarketFinderDay =
      rawDay === 'tomorrow' ? 'tomorrow' : rawDay === 'next7' ? 'next7' : 'today';
    const league = url.searchParams.get('league') || 'ALL';
    const rawSort = String(url.searchParams.get('sort') || 'kickoff').toLowerCase();
    const sort: CorrectScoreSort = rawSort === 'top_score' ? 'top_score' : 'kickoff';
    const q = url.searchParams.get('q') || '';
    const pageRaw = Number(url.searchParams.get('page') || 1);
    const page = Number.isFinite(pageRaw) && pageRaw >= 1 ? Math.floor(pageRaw) : 1;
    const pageSizeRaw = Number(url.searchParams.get('pageSize') || 20);
    const pageSize =
      Number.isFinite(pageSizeRaw) && pageSizeRaw >= 1
        ? Math.min(50, Math.floor(pageSizeRaw))
        : 20;

    // Correct score has NO threshold, tier, confidence, abstain, shadow, or per-league cap gate.
    const payload = await queryCorrectScoreMarkets({
      day,
      league,
      sort,
      q,
      page,
      pageSize,
    });

    const durationMs = Date.now() - startTime;
    if (durationMs > 250) {
      void logApiResponseTime({
        route: '/api/v1/markets/correct-score',
        method: 'GET',
        durationMs,
        statusCode: 200,
        rowCount: payload.rows.length,
        sport: 'football',
      });
    }

    const res = NextResponse.json(payload);
    res.headers.set('Cache-Control', 'private, max-age=120');
    return res;
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unable to load correct score matrix';
    void logApiResponseTime({
      route: '/api/v1/markets/correct-score',
      method: 'GET',
      durationMs: Date.now() - startTime,
      statusCode: 500,
      rowCount: 0,
      sport: 'football',
    });
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
