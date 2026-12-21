import { NextResponse } from 'next/server';
import { getEvaluatedFixture, getFootballDataProvider } from '@/lib/data/provider';
import {
  resolveTierFromSession,
  redactExplanationForTier,
  getFreeTierUnlockedIds,
  FREE_PREDICTIONS_PER_LEAGUE,
  UPGRADE_TO_SEE_ALL_LABEL,
} from '@/lib/auth/tierAccess';
import { requireApiUser } from '@/lib/supabase/serverAuth';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(
  request: Request,
  { params }: { params: { id: string } }
) {
  const auth = await requireApiUser(request);
  if (!auth.authorized) {
    return auth.errorResponse;
  }
  const tier = resolveTierFromSession(auth.session);
  const result = await getEvaluatedFixture(params.id);

  if (!result) {
    return NextResponse.json(
      { error: 'Fixture not found', code: 'FIXTURE_NOT_FOUND' },
      { status: 404 }
    );
  }

  let isLockedForFree = false;
  if (tier === 'free') {
    const provider = getFootballDataProvider();
    const leagueId = result.fixture.competition?.id || result.fixture.competitionId;
    const leagueResult = await provider.getLiveFixtures({
      competitionId: leagueId,
      limit: 100,
    });
    const unlockedIds = getFreeTierUnlockedIds(
      leagueResult.fixtures,
      undefined,
      FREE_PREDICTIONS_PER_LEAGUE
    );
    isLockedForFree = !unlockedIds.has(result.fixture.id);
  }

  if (isLockedForFree) {
    return NextResponse.json(
      {
        fixtureId: params.id,
        tier,
        predictionLocked: true,
        lockedLabel: UPGRADE_TO_SEE_ALL_LABEL,
        matchName: `${result.fixture.homeTeam.name} vs ${result.fixture.awayTeam.name}`,
        competition: result.fixture.competition.name,
        context: null,
        writtenExplanation: undefined,
        topRecommendation: null,
        noRecommendationReason: UPGRADE_TO_SEE_ALL_LABEL,
        allPredictions: [],
        timestamp: new Date().toISOString(),
      },
      {
        headers: {
          'Cache-Control': 'no-store, max-age=0',
        },
      }
    );
  }

  const redactedExplanation = redactExplanationForTier(result.writtenExplanation, tier, 0);
  const topRecommendation = result.topPick
    ? { ...result.topPick, writtenExplanation: redactedExplanation }
    : null;

  return NextResponse.json(
    {
      fixtureId: params.id,
      tier,
      predictionLocked: false,
      matchName: `${result.fixture.homeTeam.name} vs ${result.fixture.awayTeam.name}`,
      competition: result.fixture.competition.name,
      context: {
        homeXg: result.context.homeXg,
        awayXg: result.context.awayXg,
        totalXg: result.context.homeXg + result.context.awayXg,
        expectedCorners: result.context.expectedCornersHome + result.context.expectedCornersAway,
        expectedCards: result.context.expectedCards,
        uncertaintyScore: result.context.uncertaintyScore,
        dataCoverageScore: result.context.dataCoverageScore,
        sampleSize: result.context.sampleSizeMatches,
      },
      writtenExplanation: redactedExplanation,
      topRecommendation,
      noRecommendationReason: result.noRecommendationReason,
      allPredictions: tier === 'free' ? (result.topPick ? [result.topPick] : []) : result.predictions,
      timestamp: new Date().toISOString(),
    },
    {
      headers: {
        'Cache-Control': 'no-store, max-age=0',
      },
    }
  );
}
