import { NextResponse } from 'next/server';
import { getFootballDataProvider } from '@/lib/data/provider';
import { getFixtureStatistics, buildFixtureContextFromStats } from '@/lib/data/fixtureStatistics';
import { evaluateFixtureMarkets } from '@/lib/prediction/marketSelection';
import { applyCanonicalTopPick } from '@/lib/prediction/canonicalHeadlinePick';
import {
  CURRENT_FOOTBALL_EXPLANATION_MODEL_VERSION,
  loadFootballPickModerationMap,
} from '@/lib/prediction/footballPickPersistence';
import {
  generateFootballExplanation,
  syncSlateExplanations,
} from '@/lib/prediction/explanationGenerator';
import { reconstructFootballEvalFromStoredBundle } from '@/lib/slips/candidateBuilder';
import { getBasketballFixturesAndEvaluations } from '@/lib/basketball/readService';
import {
  resolveTierFromSession,
  redactExplanationForTier,
  applyFreeTierCapToRecommendations,
} from '@/lib/auth/tierAccess';
import { requireApiUser } from '@/lib/supabase/serverAuth';
import { displayName } from '@/lib/utils/formatText';
import { isDisabledRecommendationMarket } from '@/lib/markets';
import { serverCache } from '@/lib/cache/serverCache';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const maxDuration = 60;

export async function GET(request: Request) {
  const auth = await requireApiUser(request);
  if (!auth.authorized) {
    return auth.errorResponse;
  }
  const tier = resolveTierFromSession(auth.session);
  const isAdmin = Boolean(auth.session.isAdmin);
  const { searchParams } = new URL(request.url);
  const sport = searchParams.get('sport')?.toLowerCase() || 'football';

  if (sport === 'basketball') {
    const league = searchParams.get('league') || searchParams.get('competition_id') || undefined;
    const day = searchParams.get('day') || undefined;
    const bbCacheKey = `predictions_today_bb_raw:v1:${league || 'ALL'}:${day || 'ALL'}`;
    let bbCached = await serverCache.get<{
      items: Array<any>;
      liveDataAvailable: boolean;
      lastUpdated: string;
    }>(bbCacheKey);

    if (!bbCached) {
      const bb = await getBasketballFixturesAndEvaluations({
        league,
        competitionId: league,
        status: 'SCHEDULED',
        day,
      });

      const items = bb.fixtures
        .map((f) => ({ fixture: f, evaluation: bb.evaluationsById[f.id] }))
        .filter((item) => item.evaluation && !item.evaluation.needsHistory && item.evaluation.topPick !== null)
        .map((item) => ({
          fixtureId: item.fixture.id,
          league: item.evaluation.league,
          match: `${displayName(item.fixture.homeTeam)} vs ${displayName(item.fixture.awayTeam)}`,
          competition: item.fixture.competition.name,
          kickoff: item.fixture.kickoffTime,
          topPick: item.evaluation.topPick,
          picks: item.evaluation.picks,
          rawWrittenExplanation:
            item.evaluation.writtenExplanation || item.fixture.writtenExplanation,
        }));

      bbCached = {
        items,
        liveDataAvailable: bb.liveDataAvailable,
        lastUpdated: bb.lastUpdated,
      };
      if (bb.liveDataAvailable) {
        await serverCache.set(bbCacheKey, bbCached, 120);
      }
    }

    const bbCapped = applyFreeTierCapToRecommendations(bbCached.items, tier, { isAdmin });
    const recommendations = bbCapped.items.map((item, idx) =>
      item.predictionLocked
        ? {
            fixtureId: item.fixtureId,
            league: item.league,
            match: item.match,
            competition: item.competition,
            kickoff: item.kickoff,
            predictionLocked: true,
            lockedLabel: item.lockedLabel,
          }
        : {
            fixtureId: item.fixtureId,
            league: item.league,
            match: item.match,
            competition: item.competition,
            kickoff: item.kickoff,
            topPick: item.topPick,
            picks: item.picks,
            predictionLocked: false,
            writtenExplanation: redactExplanationForTier(
              item.rawWrittenExplanation,
              tier,
              idx,
              isAdmin
            ),
          }
    );

    return NextResponse.json(
      {
        sport: 'basketball',
        tier,
        freeVisibleLimit: bbCapped.visibleLimit,
        freeTotalGames: bbCapped.totalGames,
        lockedCount: bbCapped.lockedCount,
        totalQualified: recommendations.length,
        recommendations,
        liveDataAvailable: bbCached.liveDataAvailable,
        lastUpdated: bbCached.lastUpdated,
        timestamp: new Date().toISOString(),
      },
      {
        headers: {
          'Cache-Control': 'private, no-store, max-age=0',
        },
      }
    );
  }

  const fbCacheKey = 'predictions_today_fb_raw:v1';
  let fbCached = await serverCache.get<{
    items: Array<any>;
    liveDataAvailable: boolean;
    lastUpdated: string;
    error?: string;
  }>(fbCacheKey);

  if (!fbCached) {
    const provider = getFootballDataProvider();
    const liveResult = await provider.getLiveFixtures();

    if (!liveResult.liveDataAvailable || liveResult.fixtures.length === 0) {
      return NextResponse.json(
        {
          tier,
          totalQualified: 0,
          recommendations: [],
          liveDataAvailable: false,
          lastUpdated: liveResult.lastUpdated,
          error: liveResult.error || `Live data unavailable. Last updated ${liveResult.lastUpdated}`,
          timestamp: new Date().toISOString(),
        },
        {
          headers: {
            'Cache-Control': 'private, no-store, max-age=0',
          },
        }
      );
    }

    const activeFixtures = liveResult.fixtures.filter((f) => f.status !== 'FINISHED');
    const moderationMap = await loadFootballPickModerationMap(activeFixtures.map((f) => f.id));

    const evaluated = activeFixtures
      .filter((fixture) => {
        const mod = moderationMap.get(fixture.id);
        return !mod?.isHidden && !mod?.voidedReason;
      })
      .map((fixture) => {
        const stats = fixture.serverStats || getFixtureStatistics(fixture);
        const context = buildFixtureContextFromStats(fixture, stats);
        let rawEval = fixture.writtenExplanation
          ? reconstructFootballEvalFromStoredBundle(fixture, context, {
              fixtureId: fixture.id,
              writtenExplanation: fixture.writtenExplanation,
              serverStats: fixture.serverStats,
              isHidden: false,
              voidedReason: null,
              modelVersion: CURRENT_FOOTBALL_EXPLANATION_MODEL_VERSION,
              recordedAt: fixture.writtenExplanation.recordedAt ?? null,
            })
          : null;
        if (!rawEval) {
          rawEval = evaluateFixtureMarkets(context);
        }
        const expl =
          fixture.writtenExplanation ||
          generateFootballExplanation({ fixture, evaluation: rawEval, context });
        const evalResult = applyCanonicalTopPick(rawEval, expl, fixture);
        return {
          fixtureId: fixture.id,
          fixture,
          context,
          topPick: evalResult.topPick,
          predictions: evalResult.predictions,
          noRecommendationReason: evalResult.noRecommendationReason,
          writtenExplanation: expl,
        };
      });

    const canonical = syncSlateExplanations(evaluated);
    const items = canonical
      .filter((item) => item.topPick !== null && !isDisabledRecommendationMarket(item.topPick))
      .map((item) => ({
        fixtureId: item.fixture.id,
        match: `${displayName(item.fixture.homeTeam)} vs ${displayName(item.fixture.awayTeam)}`,
        competition: item.fixture.competition.name,
        kickoff: item.fixture.kickoffTime,
        topPick: item.topPick,
        rawWrittenExplanation: item.writtenExplanation,
      }));

    fbCached = {
      items,
      liveDataAvailable: true,
      lastUpdated: liveResult.lastUpdated,
    };
    await serverCache.set(fbCacheKey, fbCached, 120);
  }

  const fbCapped = applyFreeTierCapToRecommendations(fbCached.items, tier, { isAdmin });
  const qualified = fbCapped.items.map((item, idx) =>
    item.predictionLocked
      ? {
          fixtureId: item.fixtureId,
          match: item.match,
          competition: item.competition,
          kickoff: item.kickoff,
          predictionLocked: true,
          lockedLabel: item.lockedLabel,
        }
      : {
          fixtureId: item.fixtureId,
          match: item.match,
          competition: item.competition,
          kickoff: item.kickoff,
          topPick: item.topPick,
          predictionLocked: false,
          writtenExplanation: redactExplanationForTier(
            item.rawWrittenExplanation,
            tier,
            idx,
            isAdmin
          ),
        }
  );

  return NextResponse.json(
    {
      tier,
      freeVisibleLimit: fbCapped.visibleLimit,
      freeTotalGames: fbCapped.totalGames,
      lockedCount: fbCapped.lockedCount,
      totalQualified: qualified.length,
      recommendations: qualified,
      liveDataAvailable: true,
      lastUpdated: fbCached.lastUpdated,
      timestamp: new Date().toISOString(),
    },
    {
      headers: {
        'Cache-Control': 'private, no-store, max-age=0',
      },
    }
  );
}
