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
  isUnlockedTier,
  redactExplanationForTier,
  redactLockedFixture,
  redactLockedEvaluation,
  applyFreeTierCapToFixtures,
  getFreeTierUnlockedIds,
  getFreeVisibleCount,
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
    const isAdmin = Boolean(auth.session.isAdmin);
    const unlockedTier = isUnlockedTier(tier, isAdmin);

    // Single-fixture fast path (never scans paginated lists)
    if (fixtureId) {
      if (sport === 'basketball') {
        const single = await getBasketballFixtureByIdFromDb(fixtureId);
        let lockedForFree = false;
        let visibleLimit: number | null = null;
        let totalGames = single ? 1 : 0;
        if (single && !unlockedTier) {
          const leagueKey = single.fixture.competition?.id || single.fixture.competitionId || single.evaluation?.league;
          const leagueRes = await getBasketballFixturesAndEvaluations({
            league: leagueKey,
            competitionId: leagueKey,
            day,
            timeZone: tz,
            limit: 100,
          });
          totalGames = Math.max(leagueRes.fixtures.length, leagueRes.total ?? 0);
          visibleLimit = getFreeVisibleCount(totalGames);
          const unlockedIds = getFreeTierUnlockedIds(
            leagueRes.fixtures,
            leagueRes.evaluationsById,
            visibleLimit
          );
          lockedForFree = !unlockedIds.has(single.fixture.id);
        }
        const list = single ? [single.fixture] : [];
        const redactedList = lockedForFree
          ? list.map((f) => redactLockedFixture(f))
          : list.map((f) => ({
              ...(f.writtenExplanation
                ? { ...f, writtenExplanation: redactExplanationForTier(f.writtenExplanation, tier, 0, isAdmin) }
                : f),
              predictionLocked: false,
            }));
        const evaluationsById: Record<string, any> = {};
        if (single) {
          if (lockedForFree) {
            evaluationsById[fixtureId] = redactLockedEvaluation(single.evaluation, single.fixture);
          } else {
            evaluationsById[fixtureId] = single.evaluation.writtenExplanation
              ? {
                  ...single.evaluation,
                  predictionLocked: false,
                  writtenExplanation:
                    redactedList[0]?.writtenExplanation ??
                    redactExplanationForTier(single.evaluation.writtenExplanation, tier, 0, isAdmin),
                }
              : { ...single.evaluation, predictionLocked: false };
          }
        }
        return logAndReturn(
          {
            sport: 'basketball',
            tier,
            freeVisibleLimit: unlockedTier ? null : visibleLimit,
            freeTotalGames: unlockedTier ? null : totalGames,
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
      let visibleLimit: number | null = null;
      let totalGames = single ? 1 : 0;
      if (single && !unlockedTier) {
        const leagueKey = single.competition?.id || single.competitionId;
        if (bbSingle) {
          const leagueRes = await getBasketballFixturesAndEvaluations({
            league: leagueKey,
            competitionId: leagueKey,
            day,
            timeZone: tz,
            limit: 100,
          });
          totalGames = Math.max(leagueRes.fixtures.length, leagueRes.total ?? 0);
          visibleLimit = getFreeVisibleCount(totalGames);
          const unlockedIds = getFreeTierUnlockedIds(
            leagueRes.fixtures,
            leagueRes.evaluationsById,
            visibleLimit
          );
          lockedForFree = !unlockedIds.has(single.id);
        } else {
          const leagueRes = await provider.getLiveFixtures({
            competitionId: leagueKey,
            day,
            timeZone: tz,
            limit: 100,
          });
          totalGames = Math.max(leagueRes.fixtures.length, leagueRes.total ?? 0);
          visibleLimit = getFreeVisibleCount(totalGames);
          const unlockedIds = getFreeTierUnlockedIds(
            leagueRes.fixtures,
            undefined,
            visibleLimit
          );
          lockedForFree = !unlockedIds.has(single.id);
        }
      }

      const list = single ? [single] : [];
      const redactedList = lockedForFree
        ? list.map((f) => redactLockedFixture(f))
        : list.map((f) => ({
            ...(f.writtenExplanation
              ? { ...f, writtenExplanation: redactExplanationForTier(f.writtenExplanation, tier, 0, isAdmin) }
              : f),
            predictionLocked: false,
          }));
      const evaluationsById: Record<string, any> = {};
      if (bbSingle) {
        if (lockedForFree) {
          evaluationsById[fixtureId] = redactLockedEvaluation(bbSingle.evaluation, bbSingle.fixture);
        } else {
          evaluationsById[fixtureId] = bbSingle.evaluation.writtenExplanation
            ? {
                ...bbSingle.evaluation,
                predictionLocked: false,
                writtenExplanation:
                  redactedList[0]?.writtenExplanation ??
                  redactExplanationForTier(bbSingle.evaluation.writtenExplanation, tier, 0, isAdmin),
              }
            : { ...bbSingle.evaluation, predictionLocked: false };
        }
      }

      return logAndReturn(
        {
          sport,
          tier,
          freeVisibleLimit: unlockedTier ? null : visibleLimit,
          freeTotalGames: unlockedTier ? null : totalGames,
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

      // For free users, fetch the full filtered window so the dynamic visible cap & ranking
      // reflect the ENTIRE current filtered list (selected day(s), leagues, sport).
      const windowLimit = unlockedTier ? Math.min(200, page * limit) : 200;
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

      const totalCount =
        (fbResult?.total ?? fbResult?.fixtures.length ?? 0) +
        (bbResult?.total ?? bbResult?.fixtures.length ?? 0);
      const effectiveTotal = Math.max(totalCount, combined.length);
      const visibleLimit = unlockedTier ? null : getFreeVisibleCount(effectiveTotal);
      const combinedAllUnlocked = unlockedTier
        ? undefined
        : getFreeTierUnlockedIds(combined, bbResult?.evaluationsById, visibleLimit ?? undefined);
      const pagedCombined = combined.slice((page - 1) * limit, page * limit);
      const totalPages = Math.max(1, Math.ceil(totalCount / limit));

      let summaryIdx = (page - 1) * limit;
      const redactedAllRaw = pagedCombined.map((f) => {
        if (!f.writtenExplanation) return f;
        const redacted = redactExplanationForTier(f.writtenExplanation, tier, summaryIdx++, isAdmin);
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
            ? {
                ...ev,
                writtenExplanation:
                  matched?.writtenExplanation ??
                  redactExplanationForTier(ev.writtenExplanation, tier, 0, isAdmin),
              }
            : ev;
        }
      }

      const cappedAll = applyFreeTierCapToFixtures(
        redactedAllRaw,
        evaluationsByIdRaw,
        tier,
        combinedAllUnlocked,
        { isAdmin, totalGames: effectiveTotal, visibleLimit: visibleLimit ?? undefined }
      );
      const redactedAll = cappedAll.fixtures;
      const evaluationsById = cappedAll.evaluationsById;
      const totalLocked =
        unlockedTier
          ? 0
          : Math.max(0, effectiveTotal - (combinedAllUnlocked?.size ?? visibleLimit ?? 0));

      return logAndReturn(
        {
          sport: 'all',
          tier,
          freeVisibleLimit: unlockedTier ? null : visibleLimit,
          freeTotalGames: unlockedTier ? null : effectiveTotal,
          lockedCount: unlockedTier ? 0 : Math.max(cappedAll.lockedCount, totalLocked),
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
      const fetchPage = unlockedTier ? page : 1;
      const fetchLimit = unlockedTier ? limit : 200;
      const result = await getBasketballFixturesAndEvaluations({
        league: rawCompetitionId,
        competitionId: rawCompetitionId,
        status,
        day,
        view,
        timeZone: tz,
        page: fetchPage,
        limit: fetchLimit,
      });

      const effectiveTotal = Math.max(result.total ?? 0, result.fixtures.length);
      const visibleLimit = unlockedTier ? null : getFreeVisibleCount(effectiveTotal);
      const allUnlockedIds = unlockedTier
        ? undefined
        : getFreeTierUnlockedIds(result.fixtures, result.evaluationsById, visibleLimit ?? undefined);

      const pageSlice = unlockedTier
        ? result.fixtures
        : result.fixtures.slice((page - 1) * limit, page * limit);

      let bbSummaryIdx = (page - 1) * limit;
      const redactedBbFixturesRaw = pageSlice.map((f) => {
        if (!f.writtenExplanation) return f;
        const redacted = redactExplanationForTier(f.writtenExplanation, tier, bbSummaryIdx++, isAdmin);
        return { ...f, writtenExplanation: redacted };
      });
      const redactedEvalsRaw: typeof result.evaluationsById = {};
      const pageIds = new Set(redactedBbFixturesRaw.map((f) => f.id));
      for (const [k, ev] of Object.entries(result.evaluationsById)) {
        if (!unlockedTier && !pageIds.has(k)) continue;
        const matchedFix = redactedBbFixturesRaw.find((f) => f.id === k);
        redactedEvalsRaw[k] = ev.writtenExplanation
          ? {
              ...ev,
              writtenExplanation:
                matchedFix?.writtenExplanation ??
                redactExplanationForTier(ev.writtenExplanation, tier, 0, isAdmin),
            }
          : ev;
      }

      const cappedBb = applyFreeTierCapToFixtures(
        redactedBbFixturesRaw,
        redactedEvalsRaw,
        tier,
        allUnlockedIds,
        { isAdmin, totalGames: effectiveTotal, visibleLimit: visibleLimit ?? undefined }
      );
      const redactedBbFixtures = cappedBb.fixtures;
      const redactedEvals = cappedBb.evaluationsById;
      const totalLocked =
        unlockedTier
          ? 0
          : Math.max(0, effectiveTotal - (allUnlockedIds?.size ?? visibleLimit ?? 0));
      const totalPages = Math.max(1, Math.ceil(effectiveTotal / limit));

      return logAndReturn(
        {
          sport: 'basketball',
          tier,
          freeVisibleLimit: unlockedTier ? null : visibleLimit,
          freeTotalGames: unlockedTier ? null : effectiveTotal,
          lockedCount: unlockedTier ? 0 : Math.max(cappedBb.lockedCount, totalLocked),
          data: redactedBbFixtures,
          evaluations: redactedEvals,
          total: effectiveTotal,
          page,
          limit,
          totalPages,
          hasMore: page * limit < effectiveTotal,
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
        { totalCount: effectiveTotal }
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
    // For free users, fetch the full filtered list so ranking & visible count cover all games in the filter.
    const provider = getFootballDataProvider();
    const fetchPage = unlockedTier ? page : 1;
    const fetchLimit = unlockedTier ? limit : 200;
    const result = await provider.getLiveFixtures({
      competitionId,
      status,
      day,
      timeZone: tz,
      view,
      page: fetchPage,
      limit: fetchLimit,
    });

    const totalCount = Math.max(result.total ?? 0, result.fixtures.length);
    const visibleLimit = unlockedTier ? null : getFreeVisibleCount(totalCount);
    const allUnlockedIds = unlockedTier
      ? undefined
      : getFreeTierUnlockedIds(result.fixtures, undefined, visibleLimit ?? undefined);

    const pageSlice = unlockedTier
      ? result.fixtures
      : result.fixtures.slice((page - 1) * limit, page * limit);

    let fbSummaryIdx = (page - 1) * limit;
    const redactedFootballFixturesRaw = pageSlice.map((f) => {
      if (!f.writtenExplanation) return f;
      const redacted = redactExplanationForTier(f.writtenExplanation, tier, fbSummaryIdx++, isAdmin);
      return { ...f, writtenExplanation: redacted };
    });

    const cappedFb = applyFreeTierCapToFixtures(
      redactedFootballFixturesRaw,
      undefined,
      tier,
      allUnlockedIds,
      { isAdmin, totalGames: totalCount, visibleLimit: visibleLimit ?? undefined }
    );
    const redactedFootballFixtures = cappedFb.fixtures;
    const totalLocked =
      unlockedTier
        ? 0
        : Math.max(0, totalCount - (allUnlockedIds?.size ?? visibleLimit ?? 0));

    const totalPages = Math.max(1, Math.ceil(totalCount / limit));
    const hasMore = page * limit < totalCount;

    return logAndReturn(
      {
        sport: 'football',
        tier,
        freeVisibleLimit: unlockedTier ? null : visibleLimit,
        freeTotalGames: unlockedTier ? null : totalCount,
        lockedCount: unlockedTier ? 0 : Math.max(cappedFb.lockedCount, totalLocked),
        data: redactedFootballFixtures,
        total: totalCount,
        page,
        limit,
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
