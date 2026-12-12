import { NextResponse } from 'next/server';
import { getFootballDataProvider } from '@/lib/data/provider';
import { logCompetitionIntegrityError } from '@/lib/data/canonicalCompetitions';
import { parseCompetitionFilterIds } from '@/lib/data/fixturesDatabase';
import {
  getFixtureStatistics,
  buildFixtureContextFromStats,
} from '@/lib/data/fixtureStatistics';
import { matchesStore } from '@/lib/data/matchesStore';
import { evaluateFixtureMarkets } from '@/lib/prediction/marketSelection';
import { applyCanonicalTopPick } from '@/lib/prediction/canonicalHeadlinePick';
import { generateFootballExplanation } from '@/lib/prediction/explanationGenerator';
import { extractMatchStats, settleMarketPrediction } from '@/lib/prediction/settlementEngine';
import { getFixtureLineupState } from '@/lib/data/lineupsService';
import { forwardPickLedger } from '@/lib/prediction/forwardPickLedger';
import type { ClientFootballEvaluationPayload } from '@/lib/prediction/clientFallbackEval';
import { serverCache } from '@/lib/cache/serverCache';
import {
  getBasketballFixturesAndEvaluations,
  getBasketballFixtureByIdFromDb,
} from '@/lib/basketball/readService';
import { resolveTierFromSession, redactExplanationForTier, type EffectiveUserTier } from '@/lib/auth/tierAccess';
import { requireApiUser } from '@/lib/supabase/serverAuth';
import { logApiResponseTime } from '@/lib/data/apiResponseLogger';
import { cleanDisplayText } from '@/lib/utils/formatText';
import { Fixture, MarketPrediction, Sport, WrittenMatchExplanation } from '@/types';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const maxDuration = 15;

interface CachedServerFootballEval {
  payload: ClientFootballEvaluationPayload;
  computedStats?: Fixture['serverStats'];
}

function redactFootballEvalPayload(
  base: ClientFootballEvaluationPayload,
  existingFixtureExplanation: WrittenMatchExplanation | undefined,
  tier: EffectiveUserTier,
  summaryIdx: number
): ClientFootballEvaluationPayload {
  const sourceExpl = base.writtenExplanation ?? existingFixtureExplanation;
  const redactedExpl = sourceExpl
    ? redactExplanationForTier(sourceExpl, tier, summaryIdx)
    : undefined;

  const redactPred = (p: MarketPrediction): MarketPrediction =>
    p.writtenExplanation
      ? {
          ...p,
          writtenExplanation: redactExplanationForTier(p.writtenExplanation, tier, summaryIdx),
        }
      : p;

  return {
    ...base,
    topPick: base.topPick
      ? {
          ...redactPred(base.topPick),
          ...(redactedExpl ? { writtenExplanation: redactedExpl } : {}),
        }
      : null,
    predictions: base.predictions.map(redactPred),
    rankedOptions: base.rankedOptions ? base.rankedOptions.map(redactPred) : undefined,
    writtenExplanation: redactedExpl,
  };
}

async function buildServerFootballEvals(params: {
  fixtures: Fixture[];
  tier: EffectiveUserTier;
  startSummaryIdx: number;
  detailed: boolean;
}): Promise<{
  footballEvaluations: Record<string, ClientFootballEvaluationPayload>;
  hydratedFixtures: Fixture[];
}> {
  const { fixtures, tier, startSummaryIdx, detailed } = params;
  const footballList = fixtures.filter((f) => f.sport !== 'basketball');
  if (footballList.length === 0) {
    return { footballEvaluations: {}, hydratedFixtures: fixtures };
  }

  const modeTag = detailed ? 'full' : 'list';
  const cacheKeys = footballList.map(
    (f) => `api_eval_fb:v2:${f.id}:${f.dataFreshness || f.lastCheckedAt || ''}:${modeTag}`
  );
  const cachedEntries = await Promise.all(
    cacheKeys.map((k) => serverCache.get<CachedServerFootballEval>(k))
  );

  const missedFixtures: Fixture[] = [];
  footballList.forEach((f, idx) => {
    if (!cachedEntries[idx]) {
      missedFixtures.push(f);
    }
  });

  const needPreload = missedFixtures.filter(
    (f) => !f.serverStats && !f.insufficientData
  );
  if (needPreload.length > 0) {
    try {
      await matchesStore.preloadForFixtures(needPreload);
    } catch {
      // Non-fatal: getFixtureStatistics handles missing team history gracefully
    }
  }

  const resolvedById = new Map<string, CachedServerFootballEval>();

  await Promise.all(
    footballList.map(async (fixture, idx) => {
      const hit = cachedEntries[idx];
      if (hit) {
        resolvedById.set(fixture.id, hit);
        return;
      }

      const stats = getFixtureStatistics(fixture);
      const context = buildFixtureContextFromStats(fixture, stats);
      const evalResult = applyCanonicalTopPick(
        evaluateFixtureMarkets(context),
        fixture.writtenExplanation,
        fixture
      );

      let settledPredictions = evalResult.predictions;
      let settledTopPick = evalResult.topPick;
      if (detailed && fixture.status === 'FINISHED') {
        const matchStats = extractMatchStats(fixture);
        settledPredictions = evalResult.predictions.map((p) => {
          const settled = settleMarketPrediction(p, matchStats);
          return {
            ...p,
            settlementStatus: settled.settlementStatus,
            actualStatValue: settled.actualStatValue,
            lineComparisonText: settled.lineComparisonText,
          };
        });
        if (settledTopPick) {
          settledTopPick =
            settledPredictions.find((p) => p.marketCode === settledTopPick!.marketCode) ||
            settledTopPick;
        }
      }

      const existingExpl = fixture.writtenExplanation;
      const isSignalConflict = Boolean(
        settledTopPick?.headlineSelectionReason?.startsWith('Signals disagree:')
      );
      const syncedH2HPanel = existingExpl?.h2hPanel
        ? {
            ...existingExpl.h2hPanel,
            ...(isSignalConflict
              ? {
                  conflictDetected: true,
                  conflictRiskLine: cleanDisplayText(settledTopPick!.headlineSelectionReason!),
                }
              : {}),
          }
        : undefined;

      const generatedExpl = generateFootballExplanation({
        fixture,
        evaluation: {
          topPick: settledTopPick,
          predictions: settledPredictions,
          noRecommendationReason: evalResult.noRecommendationReason || stats.noRecommendationReason,
          ...(syncedH2HPanel ? { h2hPanel: syncedH2HPanel } : {}),
        },
        context,
        headlineSelectionReason: settledTopPick?.headlineSelectionReason,
      });

      const payload: ClientFootballEvaluationPayload = {
        topPick: settledTopPick,
        predictions: settledPredictions,
        noRecommendationReason: evalResult.noRecommendationReason || stats.noRecommendationReason,
        writtenExplanation: generatedExpl,
        ...(detailed
          ? {
              contextEvaluation: evalResult.contextEvaluation,
              rankedOptions: evalResult.rankedOptions,
              lineupState: getFixtureLineupState(fixture),
              pickRevisions: forwardPickLedger.getPickRevisions(fixture.id),
            }
          : {}),
      };

      const entry: CachedServerFootballEval = {
        payload,
        ...(!fixture.serverStats ? { computedStats: stats as Fixture['serverStats'] } : {}),
      };
      resolvedById.set(fixture.id, entry);
      await serverCache.set(cacheKeys[idx], entry, 120);
    })
  );

  const footballEvaluations: Record<string, ClientFootballEvaluationPayload> = {};
  let summaryIdx = startSummaryIdx;

  const hydratedFixtures = fixtures.map((f) => {
    if (f.sport === 'basketball') {
      if (!f.writtenExplanation) return f;
      return {
        ...f,
        writtenExplanation: redactExplanationForTier(f.writtenExplanation, tier, summaryIdx++),
      };
    }

    const entry = resolvedById.get(f.id);
    if (!entry) {
      if (!f.writtenExplanation) return f;
      return {
        ...f,
        writtenExplanation: redactExplanationForTier(f.writtenExplanation, tier, summaryIdx++),
      };
    }

    const idxForThis = summaryIdx++;
    const redactedPayload = redactFootballEvalPayload(
      entry.payload,
      f.writtenExplanation,
      tier,
      idxForThis
    );
    footballEvaluations[f.id] = redactedPayload;

    return {
      ...f,
      ...(entry.computedStats && !f.serverStats ? { serverStats: entry.computedStats } : {}),
      ...(redactedPayload.writtenExplanation
        ? { writtenExplanation: redactedPayload.writtenExplanation }
        : f.writtenExplanation
        ? { writtenExplanation: redactExplanationForTier(f.writtenExplanation, tier, idxForThis) }
        : {}),
    };
  });

  return { footballEvaluations, hydratedFixtures };
}

export async function GET(request: Request) {
  const t0 = Date.now();
  const { searchParams } = new URL(request.url);
  const rawSport = (searchParams.get('sport') || 'football').toLowerCase();
  const sport: Sport | 'all' =
    rawSport === 'basketball' ? 'basketball' : rawSport === 'all' ? 'all' : 'football';
  const rawCompetitionId = searchParams.get('competition_id') || searchParams.get('league') || undefined;
  const day = searchParams.get('day') || undefined;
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
        const list = single ? [single.fixture] : [];
        const redactedList = list.map((f) =>
          f.writtenExplanation
            ? { ...f, writtenExplanation: redactExplanationForTier(f.writtenExplanation, tier, 0) }
            : f
        );
        const evaluationsById: Record<string, any> = {};
        if (single) {
          evaluationsById[fixtureId] = single.evaluation.writtenExplanation
            ? {
                ...single.evaluation,
                writtenExplanation:
                  redactedList[0]?.writtenExplanation ??
                  redactExplanationForTier(single.evaluation.writtenExplanation, tier, 0),
              }
            : single.evaluation;
        }
        return logAndReturn(
          {
            sport: 'basketball',
            tier,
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

      const list = single ? [single] : [];
      const { footballEvaluations, hydratedFixtures } = await buildServerFootballEvals({
        fixtures: list,
        tier,
        startSummaryIdx: 0,
        detailed: true,
      });

      const evaluationsById: Record<string, any> = {};
      if (bbSingle) {
        evaluationsById[fixtureId] = bbSingle.evaluation.writtenExplanation
          ? {
              ...bbSingle.evaluation,
              writtenExplanation:
                hydratedFixtures[0]?.writtenExplanation ??
                redactExplanationForTier(bbSingle.evaluation.writtenExplanation, tier, 0),
            }
          : bbSingle.evaluation;
      }

      return logAndReturn(
        {
          sport,
          tier,
          data: hydratedFixtures,
          footballEvaluations,
          ...(sport === 'all' ? { evaluations: evaluationsById } : {}),
          total: hydratedFixtures.length,
          page: 1,
          limit: 1,
          totalPages: 1,
          hasMore: false,
          liveDataAvailable: hydratedFixtures.length > 0,
          lastUpdated: hydratedFixtures[0]?.dataFreshness?.slice(11, 16)
            ? `${hydratedFixtures[0].dataFreshness.slice(11, 16)} UTC`
            : 'never',
          filters: { sport, competition_id: rawCompetitionId || 'ALL', day: day || 'ALL', status: status || 'ALL' },
          timestamp: new Date().toISOString(),
        },
        200,
        hydratedFixtures.length,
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
            footballEvaluations: {},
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

      const pagedCombined = combined.slice((page - 1) * limit, page * limit);
      const totalCount =
        (fbResult?.total ?? fbResult?.fixtures.length ?? 0) +
        (bbResult?.total ?? bbResult?.fixtures.length ?? 0);
      const totalPages = Math.max(1, Math.ceil(totalCount / limit));

      const { footballEvaluations, hydratedFixtures: redactedAll } = await buildServerFootballEvals({
        fixtures: pagedCombined,
        tier,
        startSummaryIdx: (page - 1) * limit,
        detailed: false,
      });

      const evaluationsById: Record<string, any> = {};
      if (bbResult?.evaluationsById) {
        const redactedById = new Map(redactedAll.map((f) => [f.id, f]));
        for (const [k, rawEv] of Object.entries(bbResult.evaluationsById)) {
          const matched = redactedById.get(k);
          if (!matched) continue;
          const ev = rawEv as any;
          evaluationsById[k] = ev?.writtenExplanation
            ? { ...ev, writtenExplanation: matched.writtenExplanation ?? redactExplanationForTier(ev.writtenExplanation, tier, 0) }
            : ev;
        }
      }

      return logAndReturn(
        {
          sport: 'all',
          tier,
          data: redactedAll,
          evaluations: evaluationsById,
          footballEvaluations,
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
        page,
        limit,
      });

      let bbSummaryIdx = (page - 1) * limit;
      const redactedBbFixtures = result.fixtures.map((f) => {
        if (!f.writtenExplanation) return f;
        const redacted = redactExplanationForTier(f.writtenExplanation, tier, bbSummaryIdx++);
        return { ...f, writtenExplanation: redacted };
      });
      const redactedBbById = new Map(redactedBbFixtures.map((f) => [f.id, f]));
      const redactedEvals: typeof result.evaluationsById = {};
      for (const [k, ev] of Object.entries(result.evaluationsById)) {
        const matchedFix = redactedBbById.get(k);
        redactedEvals[k] = ev.writtenExplanation
          ? { ...ev, writtenExplanation: matchedFix?.writtenExplanation ?? redactExplanationForTier(ev.writtenExplanation, tier, 0) }
          : ev;
      }

      return logAndReturn(
        {
          sport: 'basketball',
          tier,
          data: redactedBbFixtures,
          evaluations: redactedEvals,
          total: result.total,
          page: result.page,
          limit: result.limit,
          totalPages: result.totalPages,
          hasMore: result.hasMore,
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
          footballEvaluations: {},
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
    const result = await provider.getLiveFixtures({ competitionId, status, day, view, page, limit });

    const { footballEvaluations, hydratedFixtures: redactedFootballFixtures } =
      await buildServerFootballEvals({
        fixtures: result.fixtures,
        tier,
        startSummaryIdx: (page - 1) * limit,
        detailed: false,
      });

    const totalCount = result.total ?? redactedFootballFixtures.length;
    const totalPages = result.totalPages ?? Math.max(1, Math.ceil(totalCount / limit));
    const hasMore = result.hasMore ?? page * limit < totalCount;

    return logAndReturn(
      {
        sport: 'football',
        tier,
        data: redactedFootballFixtures,
        footballEvaluations,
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
