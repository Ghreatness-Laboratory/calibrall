import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/supabase/serverAuth';
import { resolveMarketFinderPolicyFromSession } from '@/lib/auth/tierAccess';
import { hasPlanFeature } from '@/lib/tiers';
import { logApiResponseTime } from '@/lib/data/apiResponseLogger';
import {
  queryMarketFinder,
  type MarketFinderDay,
  type MarketFinderMinTier,
  type MarketFinderSort,
  type MarketFinderViewMode,
} from '@/lib/markets/marketFinderService';
import { isHiddenOrUnsupportedMarketCode } from '@/lib/markets/marketFinderCatalog';
import { sanitizeServerErrorMessage } from '@/lib/utils/sanitizeError';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const startTime = Date.now();
  const auth = await requireApiUser(request);
  if (!auth.authorized) {
    return auth.errorResponse;
  }

  if (!hasPlanFeature(auth.session.effectiveTier, 'marketFinder', auth.session.isAdmin)) {
    return NextResponse.json(
      {
        error: 'Market Finder is available on Pro and Premium plans. Upgrade to Pro to unlock draw, correct score, and any team 2+ markets.',
        code: 'MARKET_FINDER_PRO_REQUIRED',
        requiredPlan: 'pro',
        upgradeUrl: '/pricing?feature=market_finder',
      },
      { status: 403, headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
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

    const rawView = String(url.searchParams.get('view') || '').toLowerCase();
    const view: MarketFinderViewMode =
      rawView === 'by_market'
        ? 'by_market'
        : rawView === 'top_picks'
        ? 'top_picks'
        : rawMarket || family
        ? 'by_market'
        : 'top_picks';

    const rawDay = String(url.searchParams.get('day') || 'today').toLowerCase();
    const day: MarketFinderDay =
      rawDay === 'tomorrow' ? 'tomorrow' : rawDay === 'next7' ? 'next7' : 'today';
    const league = url.searchParams.get('league') || 'ALL';
    const rawTier = String(url.searchParams.get('minTier') || 'MEDIUM').toUpperCase();
    const minTier: MarketFinderMinTier =
      rawTier === 'HIGH' ? 'HIGH' : rawTier === 'LOW' ? 'LOW' : 'MEDIUM';
    const rawSort = String(
      url.searchParams.get('sort') || (view === 'top_picks' ? 'lift' : 'confidence')
    ).toLowerCase();
    const sort: MarketFinderSort =
      rawSort === 'lift'
        ? 'lift'
        : rawSort === 'probability'
        ? 'probability'
        : rawSort === 'kickoff'
        ? 'kickoff'
        : 'confidence';
    const q = url.searchParams.get('q') || '';
    const pageRaw = Number(url.searchParams.get('page') || 1);
    const page = Number.isFinite(pageRaw) && pageRaw >= 1 ? Math.floor(pageRaw) : 1;

    const tierPolicy = resolveMarketFinderPolicyFromSession(auth.session);
    const payload = await queryMarketFinder({
      query: {
        view,
        family,
        market: rawMarket,
        day,
        league,
        minTier,
        sort,
        q,
        page,
        pageSize: 20,
      },
      tierPolicy,
    });

    const durationMs = Date.now() - startTime;
    if (durationMs > 250) {
      void logApiResponseTime({
        route: '/api/v1/markets',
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
    const rawMessage = err instanceof Error ? err.message : 'Unable to load market finder';
    const message = sanitizeServerErrorMessage(rawMessage, 'Unable to load market finder');
    console.error('[api/v1/markets GET] error:', message);
    const durationMs = Date.now() - startTime;
    void logApiResponseTime({
      route: '/api/v1/markets',
      method: 'GET',
      durationMs,
      statusCode: 500,
      rowCount: 0,
      sport: 'football',
      meta: { error: message },
    });
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
