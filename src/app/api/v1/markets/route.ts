import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/supabase/serverAuth';
import { resolveMarketFinderPolicyFromSession } from '@/lib/auth/tierAccess';
import { logApiResponseTime } from '@/lib/data/apiResponseLogger';
import {
  queryMarketFinder,
  type MarketFinderDay,
  type MarketFinderMinTier,
  type MarketFinderSort,
} from '@/lib/markets/marketFinderService';
import { isHiddenOrUnsupportedMarketCode } from '@/lib/markets/marketFinderCatalog';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const startTime = Date.now();
  const auth = await requireApiUser(request);
  if (!auth.authorized) {
    void logApiResponseTime({
      route: '/api/v1/markets',
      method: 'GET',
      durationMs: Date.now() - startTime,
      statusCode: auth.errorResponse.status,
      rowCount: 0,
      sport: 'football',
    });
    return auth.errorResponse;
  }

  try {
    const url = new URL(request.url);
    const family = url.searchParams.get('family') || undefined;
    const rawMarket = url.searchParams.get('market') || undefined;
    if (rawMarket && isHiddenOrUnsupportedMarketCode(rawMarket)) {
      void logApiResponseTime({
        route: '/api/v1/markets',
        method: 'GET',
        durationMs: Date.now() - startTime,
        statusCode: 400,
        rowCount: 0,
        sport: 'football',
      });
      return NextResponse.json(
        { error: 'Requested market is disabled or not supported by the model.' },
        { status: 400 }
      );
    }

    const rawDay = String(url.searchParams.get('day') || 'today').toLowerCase();
    const day: MarketFinderDay =
      rawDay === 'tomorrow' ? 'tomorrow' : rawDay === 'next7' ? 'next7' : 'today';
    const league = url.searchParams.get('league') || 'ALL';
    const rawTier = String(url.searchParams.get('minTier') || 'MEDIUM').toUpperCase();
    const minTier: MarketFinderMinTier =
      rawTier === 'HIGH' ? 'HIGH' : rawTier === 'LOW' ? 'LOW' : 'MEDIUM';
    const rawSort = String(url.searchParams.get('sort') || 'confidence').toLowerCase();
    const sort: MarketFinderSort =
      rawSort === 'probability' ? 'probability' : rawSort === 'kickoff' ? 'kickoff' : 'confidence';

    const tierPolicy = resolveMarketFinderPolicyFromSession(auth.session);
    const payload = await queryMarketFinder({
      query: {
        family,
        market: rawMarket,
        day,
        league,
        minTier,
        sort,
      },
      tierPolicy,
    });

    const durationMs = Date.now() - startTime;
    void logApiResponseTime({
      route: '/api/v1/markets',
      method: 'GET',
      durationMs,
      statusCode: 200,
      rowCount: payload.rows.length,
      sport: 'football',
    });

    const res = NextResponse.json(payload);
    res.headers.set('Cache-Control', 'private, max-age=120');
    return res;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to load market finder';
    const durationMs = Date.now() - startTime;
    void logApiResponseTime({
      route: '/api/v1/markets',
      method: 'GET',
      durationMs,
      statusCode: 500,
      rowCount: 0,
      sport: 'football',
    });
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
