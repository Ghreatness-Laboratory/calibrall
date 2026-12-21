import { NextResponse } from 'next/server';
import { CALIBRATED_BASKETBALL_PARAMS } from '@/lib/basketball/calibratedParams';
import { queryBasketballForwardRecords } from '@/lib/basketball/settlementService';
import { queryFootballForwardRecord } from '@/lib/prediction/footballForwardRecord';
import { resolveTierFromSession, FREE_DAILY_SUMMARY_LIMIT } from '@/lib/auth/tierAccess';
import { hasPlanFeature } from '@/lib/tiers';
import { requireApiUser } from '@/lib/supabase/serverAuth';
import { cleanDisplayText } from '@/lib/utils/formatText';
import { serverCache } from '@/lib/cache/serverCache';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

function firstSentenceSummary(text?: string): string | undefined {
  if (!text) return undefined;
  const cleaned = cleanDisplayText(text).trim();
  const match = cleaned.match(/^(.+?[.!?])(?:\s+|$)/);
  return match ? match[1].trim() : cleaned;
}

function parsePositiveInt(raw: string | null, fallback: number, max: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(max, Math.floor(n));
}

export async function GET(request: Request) {
  const auth = await requireApiUser(request);
  if (!auth.authorized) {
    return auth.errorResponse;
  }
  const userTier = resolveTierFromSession(auth.session);
  const { searchParams } = new URL(request.url);
  const sport = searchParams.get('sport')?.toLowerCase() || 'football';

  const page = parsePositiveInt(searchParams.get('page'), 1, 10000);
  const pageSize = parsePositiveInt(searchParams.get('pageSize'), 20, 50);
  const league = searchParams.get('league') || 'ALL';
  const market = searchParams.get('market') || 'ALL';
  const tierFilter = searchParams.get('tier') || 'ALL';
  const result = searchParams.get('result') || 'ALL';
  const dateFrom = searchParams.get('dateFrom') || '';
  const dateTo = searchParams.get('dateTo') || '';

  const cacheKey = `perf_summary:${sport}:${league}:${market}:${tierFilter}:${result}:${dateFrom}:${dateTo}:${page}:${pageSize}`;

  if (sport === 'basketball') {
    let res = await serverCache.get<Awaited<ReturnType<typeof queryBasketballForwardRecords>>>(cacheKey);
    if (!res) {
      res = await queryBasketballForwardRecords({
        league,
        market,
        tier: tierFilter,
        result,
        dateFrom,
        dateTo,
        page,
        pageSize,
      });
      await serverCache.set(cacheKey, res, 120);
    }

    const hasFullRecordDetail = hasPlanFeature(userTier, 'fullRecordDetail', auth.session.isAdmin);
    let summaryIdx = 0;
    const forwardPicks = res.items.map((row) => {
      if (hasFullRecordDetail) return row;
      const hasSummary = Boolean(row.summary);
      const allowed = hasSummary && summaryIdx < FREE_DAILY_SUMMARY_LIMIT;
      if (hasSummary) summaryIdx++;
      return {
        ...row,
        summary: hasSummary
          ? allowed
            ? firstSentenceSummary(row.summary)
            : 'Upgrade to Premium for full record detail'
          : undefined,
        reasoning: undefined,
        alternates: undefined,
      };
    });

    return NextResponse.json(
      {
        sport: 'basketball',
        tier: userTier,
        fullRecordLocked: !hasFullRecordDetail,
        detailRequiredPlan: hasFullRecordDetail ? null : 'premium',
        walkForward: CALIBRATED_BASKETBALL_PARAMS,
        forwardSummary: res.summary,
        forwardPicks,
        pagination: {
          page: res.page,
          pageSize: res.pageSize,
          totalFiltered: res.totalFiltered,
          totalPages: res.totalPages,
        },
        filterOptions: res.filterOptions,
        timestamp: new Date().toISOString(),
        auditStatus: 'SEPARATE_BASKETBALL_LEDGER',
      },
      {
        headers: {
          'Cache-Control': 'private, no-store, max-age=0',
        },
      }
    );
  }

  let res = await serverCache.get<Awaited<ReturnType<typeof queryFootballForwardRecord>>>(cacheKey);
  if (!res) {
    res = await queryFootballForwardRecord({
      league,
      market,
      tier: tierFilter,
      result,
      dateFrom,
      dateTo,
      page,
      pageSize,
    });
    await serverCache.set(cacheKey, res, 120);
  }

  const hasFullFootballDetail = hasPlanFeature(userTier, 'fullRecordDetail', auth.session.isAdmin);
  const footballPicks = hasFullFootballDetail
    ? res.items
    : res.items.map((item: any) => ({
        ...item,
        reasoning: undefined,
        alternates: undefined,
        driverTiles: undefined,
        detailLocked: true,
      }));

  return NextResponse.json(
    {
      sport: 'football',
      tier: userTier,
      fullRecordLocked: !hasFullFootballDetail,
      detailRequiredPlan: hasFullFootballDetail ? null : 'premium',
      summary: res.summary,
      forwardPicks: footballPicks,
      pagination: {
        page: res.page,
        pageSize: res.pageSize,
        totalFiltered: res.totalFiltered,
        totalPages: res.totalPages,
      },
      filterOptions: res.filterOptions,
      timestamp: new Date().toISOString(),
      auditStatus: 'LIVE_PRE_KICKOFF_RECORD',
    },
    {
      headers: {
        'Cache-Control': 'private, no-store, max-age=0',
      },
    }
  );
}
