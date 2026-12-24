import { NextResponse } from 'next/server';
import { getFootballDataProvider } from '@/lib/data/provider';
import { logCompetitionIntegrityError } from '@/lib/data/canonicalCompetitions';
import { parseCompetitionFilterIds } from '@/lib/data/fixturesDatabase';
import {
  getBasketballFixturesAndEvaluations,
  getBasketballFixtureByIdFromDb,
} from '@/lib/basketball/readService';
import {
  resolveTierFromSession,
  redactExplanationForTier,
  applyFreeTierLeagueCapToFixtures,
  getFreeTierUnlockedIds,
  FREE_PREDICTIONS_PER_LEAGUE,
} from '@/lib/auth/tierAccess';
import { requireApiUser } from '@/lib/supabase/serverAuth';
import { logApiResponseTime } from '@/lib/data/apiResponseLogger';
import { Sport } from '@/types';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const maxDuration = 15;

export async function GET(request: Request) {
  const t0 = Date.now();
  const { searchParams } = new URL(request.url);
  const rawSport = (searchParams.get('sport') || 'football').toLowerCase();
  const sport: Sport | 'all' =
    rawSport === 'basketball' ? 'basketball' : rawSport === 'all' ? 'all' : 'football';
  const rawCompetitionId = searchParams.get('competition_id') || searchParams.get('league') || undefined;
  const day = searchParams.get('day') || undefined;
  const tz = searchParams.get('tz') || undefined;
  const status = searchParams.get('status') || undefined;
  const rawView = (searchParams.get('view') || '').toLowerCase();
  const view: 'main' | 'results' | undefined =
    rawView === 'main' || rawView === 'results' ? rawView : undefined;
  const fixtureId = searchParams.get('id') || undefined;
  const rawPage = Number(searchParams.get('page'));
  const rawLimit = Number(searchParams.get('limit'));
  const page = Number.isFinite(rawPage) && rawPage > 0 ? Math.floor(rawPage) : 1;
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(100, Math.floor(rawLimit)) : 25;

  const logAndReturn = async (
    body: Record<string, any>,
    statusCode: number,
    rowCount: number,
    meta?: Record<string, any>
  ) => {
    const durationMs = Math.max(0, Date.now() - t0);
    if (statusCode >= 400 || durationMs > 250) {
      void logApiResponseTime({
        route: '/api/v1/fixtures',
        method: 'GET',
        statusCode,
        durationMs,
        rowCount,
        sport,
        meta: {
          page,
          limit,
          day: day || 'ALL',
          status: status || 'ALL',
          competition: rawCompetitionId || 'ALL',
          ...meta,
        },
      }).catch(() => {});
    }
    return NextResponse.json(
      { ...body, durationMs },
      { status: statusCode, headers: { 'Cache-Control': 'private, no-store, max-age=0' } }
    );
  };

  try {
    const auth = await requireApiUser(request);
    if (!auth.authorized) {
      return auth.errorResponse;
    }

    const tier = resolveTierFromSession(auth.session);

    // Single-fixture fast path (never scans paginated lists)
    if (fixtureId) {
      if (sport === 'basketball') {
        const single = await getBasketballFixtureByIdFromDb(fixtureId);
        let lockedForFree = false;
        if (single && tier === 'free') {
          const leagueKey = single.fixture.competition?.id || single.fixture.competitionId || single.evaluation?.league;
          const leagueRes = await getBasketballFixturesAndEvaluations({
            league: leagueKey,
            competitionId: leagueKey,
            limit: 100,
          });
          const unlockedIds = getFreeTierUnlockedIds(
            leagueRes.fixtures,
            leagueRes.evaluationsById,
            FREE_PREDICTIONS_PER_LEAGUE
          );
          lockedForFree = !unlockedIds.has(single.fixture.id);
        }
        const list = single ? [single.fixture] : [];
        const redactedList = lockedForFree
          ? list.map((f) => ({
              ...f,
              topPick: null,
              predictions: [],
              writtenExplanation: undefined,
              serverStats: undefined,
              predictionLocked: true,
              lockedLabel: 'Upgrade to see all',
            }))
          : list.map((f) => ({
              ...(f.writtenExplanation
                ? { ...f, writtenExplanation: redactExplanationForTier(f.writtenExplanation, tier, 0) }
                : f),
              predictionLocked: false,
            }));
        const evaluationsById: Record<string, any> = {};
        if (single) {
          if (lockedForFree) {
            evaluationsById[fixtureId] = {
              fixtureId,
              league: single.evaluation.league,
              needsHistory: Boolean(single.evaluation.needsHistory),
              abstentionReason: single.evaluation.abstentionReason,
              topPick: null,
              picks: [],
              predictionLocked: true,
              lockedLabel: 'Upgrade to see all',
            };
          } else {
            evaluationsById[fixtureId] = single.evaluation.writtenExplanation
              ? {
                  ...single.evaluation,
                  predictionLocked: false,
                  writtenExplanation:
                    redactedList[0]?.writtenExplanation ??
                    redactExplanationForTier(single.evaluation.writtenExplanation, tier, 0),
                }
              : { ...single.evaluation, predictionLocked: false };
          }
        }
        return logAndReturn(
          {
            sport: 'basketball',
            tier,
            freeLimitPerLeague: tier === 'free' ? FREE_PREDICTIONS_PER_LEAGUE : null,
            lockedCount: lockedForFree ? 1 : 0,
            data: redactedList,
            evaluations: evaluationsById,
            total: redactedList.length,
            page: 1,
            limit: 1,
            totalPages: 1,
            hasMore: false,
            liveDataAvailable: redactedList.length > 0,
            lastUpdated: redactedList[0]?.dataFreshness?.slice(11, 16)
              ? `${redactedList[0].dataFreshness.slice(11, 16)} UTC`
              : 'never',
            filters: { sport, competition_id: rawCompetitionId || 'ALL', day: day || 'ALL', status: status || 'ALL' },
            timestamp: new Date().toISOString(),
          },
          200,
          redactedList.length,
          { fixtureId }
        );
      }

      const provider = getFootballDataProvider();
      let single = await provider.getFixtureById(fixtureId);
      let bbSingle: Awaited<ReturnType<typeof getBasketballFixtureByIdFromDb>> | null = null;
      if (!single && sport === 'all') {
        bbSingle = await getBasketballFixtureByIdFromDb(fixtureId);
        single = bbSingle?.fixture || null;
      }

      let lockedForFree = false;
      if (single && tier === 'free') {
        const leagueKey = single.competition?.id || single.competitionId;
        if (bbSingle) {
          const leagueRes = await getBasketballFixturesAndEvaluations({
            league: leagueKey,
            competitionId: leagueKey,
            limit: 100,
          });
          const unlockedIds = getFreeTierUnlockedIds(
            leagueRes.fixtures,
            leagueRes.evaluationsById,
            FREE_PREDICTIONS_PER_LEAGUE
          );
          lockedForFree = !unlockedIds.has(single.id);
        } else {
          const leagueRes = await provider.getLiveFixtures({
            competitionId: leagueKey,
            limit: 100,
          });
          const unlockedIds = getFreeTierUnlockedIds(
            leagueRes.fixtures,
            undefined,
            FREE_PREDICTIONS_PER_LEAGUE
          );
          lockedForFree = !unlockedIds.has(single.id);
        }
      }

      const list = single ? [single] : [];
      const redactedList = lockedForFree
        ? list.map((f) => ({
            ...f,
            topPick: null,
            predictions: [],
            writtenExplanation: undefined,
            serverStats: undefined,
            predictionLocked: true,
            lockedLabel: 'Upgrade to see all',
          }))
        : list.map((f) => ({
            ...(f.writtenExplanation
              ? { ...f, writtenExplanation: redactExplanationForTier(f.writtenExplanation, tier, 0) }
              : f),
            predictionLocked: false,
          }));
      const evaluationsById: Record<string, any> = {};
      if (bbSingle) {
        if (lockedForFree) {
          evaluationsById[fixtureId] = {
            fixtureId,
            league: bbSingle.evaluation.league,
            needsHistory: Boolean(bbSingle.evaluation.needsHistory),
            abstentionReason: bbSingle.evaluation.abstentionReason,
            topPick: null,
            picks: [],
            predictionLocked: true,
            lockedLabel: 'Upgrade to see all',
          };
        } else {
          evaluationsById[fixtureId] = bbSingle.evaluation.writtenExplanation
            ? {
                ...bbSingle.evaluation,
                predictionLocked: false,
                writtenExplanation:
                  redactedList[0]?.writtenExplanation ??
                  redactExplanationForTier(bbSingle.evaluation.writtenExplanation, tier, 0),
              }
            : { ...bbSingle.evaluation, predictionLocked: false };
        }
      }

      return logAndReturn(
        {
          sport,
          tier,
          freeLimitPerLeague: tier === 'free' ? FREE_PREDICTIONS_PER_LEAGUE : null,
          lockedCount: lockedForFree ? 1 : 0,
          data: redactedList,
          ...(sport === 'all' ? { evaluations: evaluationsById } : {}),
          total: redactedList.length,
          page: 1,
          limit: 1,
          totalPages: 1,
          hasMore: false,
          liveDataAvailable: redactedList.length > 0,
          lastUpdated: redactedList[0]?.dataFreshness?.slice(11, 16)
            ? `${redactedList[0].dataFreshness.slice(11, 16)} UTC`
            : 'never',
          filters: { sport, competition_id: rawCompetitionId || 'ALL', day: day || 'ALL', status: status || 'ALL' },
          timestamp: new Date().toISOString(),
        },
        200,
        redactedList.length,
        { fixtureId }
      );
    }

    if (sport === 'all') {
      const filterIds = parseCompetitionFilterIds(rawCompetitionId);
      if (filterIds !== null && filterIds.length === 0) {
        logCompetitionIntegrityError('api_query', rawCompetitionId, '/api/v1/fixtures');
        return logAndReturn(
          {
            sport: 'all',
            tier,
            data: [],
            evaluations: {},
            total: 0,
            page,
            limit,
            totalPages: 1,
            hasMore: false,
            liveDataAvailable: true,
            lastUpdated: new Date().toISOString().slice(11, 16) + ' UTC',
            error: `Rejected non-canonical competition_id: "${rawCompetitionId}".`,
            filters: { sport, competition_id: rawCompetitionId, day: day || 'ALL', status: status || 'ALL' },
            timestamp: new Date().toISOString(),
          },
          200,
          0
        );
      }

      const footballIds = filterIds?.filter(
        (id) => id !== 'comp_nba' && id !== 'comp_ncaab' && id !== 'comp_euroleague'
      );
      const bbIds = filterIds?.filter(
        (id) => id === 'comp_nba' || id === 'comp_ncaab' || id === 'comp_euroleague'
      );

      const windowLimit = Math.min(200, page * limit);
      const provider = getFootballDataProvider();
      const [fbResult, bbResult] = await Promise.all([
        !filterIds || (footballIds && footballIds.length > 0)
          ? provider.getLiveFixtures({
              competitionId: footballIds && footballIds.length > 0 ? footballIds.join(',') : undefined,
              status,
              day,
              timeZone: tz,
              view,
              page: 1,
              limit: windowLimit,
            })
          : Promise.resolve(null),
        !filterIds || (bbIds && bbIds.length > 0)
          ? getBasketballFixturesAndEvaluations({
              competitionId: bbIds && bbIds.length > 0 ? bbIds.join(',') : undefined,
              status,
              day,
              timeZone: tz,
              view,
              page: 1,
              limit: windowLimit,
            })
          : Promise.resolve(null),
      ]);

      const combined = [
        ...(fbResult?.fixtures || []),
        ...(bbResult?.fixtures || []),
      ].sort((a, b) =>
        view === 'results'
          ? new Date(b.kickoffTime).getTime() - new Date(a.kickoffTime).getTime()
          : new Date(a.kickoffTime).getTime() - new Date(b.kickoffTime).getTime()
      );

      const combinedAllUnlocked =
        tier === 'free'
          ? getFreeTierUnlockedIds(combined, bbResult?.evaluationsById, FREE_PREDICTIONS_PER_LEAGUE)
          : undefined;
      const pagedCombined = combined.slice((page - 1) * limit, page * limit);
      const totalCount =
        (fbResult?.total ?? fbResult?.fixtures.length ?? 0) +
        (bbResult?.total ?? bbResult?.fixtures.length ?? 0);
      const totalPages = Math.max(1, Math.ceil(totalCount / limit));

      let summaryIdx = (page - 1) * limit;
      const redactedAllRaw = pagedCombined.map((f) => {
        if (!f.writtenExplanation) return f;
        const redacted = redactExplanationForTier(f.writtenExplanation, tier, summaryIdx++);
        return { ...f, writtenExplanation: redacted };
      });

      const evaluationsByIdRaw: Record<string, any> = {};
      if (bbResult?.evaluationsById) {
        const pagedIds = new Set(redactedAllRaw.map((f) => f.id));
        for (const [k, rawEv] of Object.entries(bbResult.evaluationsById)) {
          if (!pagedIds.has(k)) continue;
          const ev = rawEv as any;
          const matched = redactedAllRaw.find((f) => f.id === k);
          evaluationsByIdRaw[k] = ev?.writtenExplanation
            ? { ...ev, writtenExplanation: matched?.writtenExplanation ?? redactExplanationForTier(ev.writtenExplanation, tier, 0) }
            : ev;
        }
      }

      const cappedAll = applyFreeTierLeagueCapToFixtures(
        redactedAllRaw,
        evaluationsByIdRaw,
        tier,
        combinedAllUnlocked
      );
      const redactedAll = cappedAll.fixtures;
      const evaluationsById = cappedAll.evaluationsById;

      return logAndReturn(
        {
          sport: 'all',
          tier,
          freeLimitPerLeague: tier === 'free' ? FREE_PREDICTIONS_PER_LEAGUE : null,
          lockedCount: cappedAll.lockedCount,
          data: redactedAll,
          evaluations: evaluationsById,
          total: totalCount,
          page,
          limit,
          totalPages,
          hasMore: page * limit < totalCount,
          liveDataAvailable: Boolean(fbResult?.liveDataAvailable || bbResult?.liveDataAvailable || redactedAll.length > 0),
          lastUpdated: fbResult?.lastUpdated || bbResult?.lastUpdated || 'never',
          lastSyncTimestamp: fbResult?.lastSyncTimestamp || bbResult?.lastSyncTimestamp || null,
          isDelayed: Boolean(fbResult?.isDelayed && bbResult?.isDelayed),
          staleLimitMinutes: fbResult?.staleLimitMinutes || bbResult?.staleLimitMinutes || 4320,
          filters: {
            sport,
            competition_id: filterIds ? filterIds.join(',') : 'ALL',
            day: day || 'ALL',
            status: status || 'ALL',
          },
          timestamp: new Date().toISOString(),
        },
        200,
        redactedAll.length,
        { totalCount }
      );
    }

    if (sport === 'basketball') {
      const result = await getBasketballFixturesAndEvaluations({
        league: rawCompetitionId,
        competitionId: rawCompetitionId,
        status,
        day,
        view,
        timeZone: tz,
        page,
        limit,
      });

      let bbSummaryIdx = (page - 1) * limit;
      const redactedBbFixturesRaw = result.fixtures.map((f) => {
        if (!f.writtenExplanation) return f;
        const redacted = redactExplanationForTier(f.writtenExplanation, tier, bbSummaryIdx++);
        return { ...f, writtenExplanation: redacted };
      });
      const redactedEvalsRaw: typeof result.evaluationsById = {};
      for (const [k, ev] of Object.entries(result.evaluationsById)) {
        const matchedFix = redactedBbFixturesRaw.find((f) => f.id === k);
        redactedEvalsRaw[k] = ev.writtenExplanation
          ? { ...ev, writtenExplanation: matchedFix?.writtenExplanation ?? redactExplanationForTier(ev.writtenExplanation, tier, 0) }
          : ev;
      }

      const cappedBb = applyFreeTierLeagueCapToFixtures(
        redactedBbFixturesRaw,
        redactedEvalsRaw,
        tier
      );
      const redactedBbFixtures = cappedBb.fixtures;
      const redactedEvals = cappedBb.evaluationsById;

      return logAndReturn(
        {
          sport: 'basketball',
          tier,
          freeLimitPerLeague: tier === 'free' ? FREE_PREDICTIONS_PER_LEAGUE : null,
          lockedCount: cappedBb.lockedCount,
          data: redactedBbFixtures,
          evaluations: redactedEvals,
          total: result.total,
          page: result.page,
          limit: result.limit,
          totalPages: result.totalPages,
          hasMore: result.hasMore,
          nextGameDate: result.nextGameDate ?? null,
          liveDataAvailable: result.liveDataAvailable,
          lastUpdated: result.lastUpdated,
          lastSyncTimestamp: result.lastSyncTimestamp,
          isDelayed: result.isDelayed,
          staleLimitMinutes: result.staleLimitMinutes,
          error: result.error,
          failedProvider: result.failedProvider,
          season: result.season,
          filters: { sport, competition_id: rawCompetitionId || 'ALL', status: status || 'ALL', day: day || 'ALL' },
          timestamp: new Date().toISOString(),
        },
        200,
        redactedBbFixtures.length,
        { totalCount: result.total }
      );
    }

    // Rule 3: Filter by canonical competition_id(s) ONLY, combined with day filter.
    const filterIds = parseCompetitionFilterIds(rawCompetitionId);
    if (filterIds !== null && filterIds.length === 0) {
      logCompetitionIntegrityError('api_query', rawCompetitionId, '/api/v1/fixtures');
      return logAndReturn(
        {
          sport: 'football',
          data: [],
          total: 0,
          page,
          limit,
          totalPages: 1,
          hasMore: false,
          liveDataAvailable: true,
          lastUpdated: new Date().toISOString().slice(11, 16) + ' UTC',
          error: `Rejected non-canonical competition_id: "${rawCompetitionId}".`,
          filters: { sport, competition_id: rawCompetitionId, day: day || 'ALL', status: status || 'ALL' },
          timestamp: new Date().toISOString(),
        },
        200,
        0
      );
    }
    const competitionId = filterIds ? filterIds.join(',') : undefined;

    // Strictly DB-only paginated read via provider.getLiveFixtures()
    const provider = getFootballDataProvider();
    const result = await provider.getLiveFixtures({ competitionId, status, day, timeZone: tz, view, page, limit });

    let fbSummaryIdx = (page - 1) * limit;
    const redactedFootballFixturesRaw = result.fixtures.map((f) => {
      if (!f.writtenExplanation) return f;
      const redacted = redactExplanationForTier(f.writtenExplanation, tier, fbSummaryIdx++);
      return { ...f, writtenExplanation: redacted };
    });

    const cappedFb = applyFreeTierLeagueCapToFixtures(
      redactedFootballFixturesRaw,
      undefined,
      tier
    );
    const redactedFootballFixtures = cappedFb.fixtures;

    const totalCount = result.total ?? redactedFootballFixtures.length;
    const totalPages = result.totalPages ?? Math.max(1, Math.ceil(totalCount / limit));
    const hasMore = result.hasMore ?? page * limit < totalCount;

    return logAndReturn(
      {
        sport: 'football',
        tier,
        freeLimitPerLeague: tier === 'free' ? FREE_PREDICTIONS_PER_LEAGUE : null,
        lockedCount: cappedFb.lockedCount,
        data: redactedFootballFixtures,
        total: totalCount,
        page: result.page ?? page,
        limit: result.limit ?? limit,
        totalPages,
        hasMore,
        liveDataAvailable: result.liveDataAvailable,
        lastUpdated: result.lastUpdated,
        lastSyncTimestamp: result.lastSyncTimestamp,
        isDelayed: result.isDelayed,
        staleLimitMinutes: result.staleLimitMinutes,
        hasFreeFixturesSource: result.hasFreeFixturesSource ?? true,
        storedHistoryMode: result.storedHistoryMode ?? false,
        providerUsed: result.providerUsed,
        failedProvider: result.failedProvider,
        quotaHeaders: result.quotaHeaders,
        skippedLeagues: result.skippedLeagues,
        error: result.error,
        dateRange: result.dateRange,
        filters: { sport, competition_id: competitionId || 'ALL', day: day || 'ALL', status: status || 'ALL' },
        timestamp: new Date().toISOString(),
      },
      200,
      redactedFootballFixtures.length,
      { totalCount }
    );
  } catch (err: any) {
    const message = err?.message || 'Internal server error loading fixtures';
    return logAndReturn(
      {
        error: `server error (500): ${message}`,
        reason: message,
        serverStatus: 500,
        isOffline: false,
        data: [],
        total: 0,
        page,
        limit,
        totalPages: 1,
        hasMore: false,
        liveDataAvailable: false,
        timestamp: new Date().toISOString(),
      },
      500,
      0,
      { error: message }
    );
  }
}
