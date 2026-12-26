import { NextResponse } from 'next/server';
import { getEvaluatedFixture, getFootballDataProvider } from '@/lib/data/provider';
import {
  resolveTierFromSession,
  isUnlockedTier,
  redactExplanationForTier,
  getFreeTierUnlockedIds,
  getFreeVisibleCount,
  FREE_LOCKED_LABEL,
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
  const isAdmin = Boolean(auth.session.isAdmin);
  const unlockedTier = isUnlockedTier(tier, isAdmin);
  const result = await getEvaluatedFixture(params.id);

  if (!result) {
    return NextResponse.json(
      { error: 'Fixture not found', code: 'FIXTURE_NOT_FOUND' },
      { status: 404 }
    );
  }

  let isLockedForFree = false;
  if (!unlockedTier) {
    const provider = getFootballDataProvider();
    const { searchParams } = new URL(request.url);
    const day = searchParams.get('day') || undefined;
    const tz = searchParams.get('tz') || undefined;
    const leagueId = searchParams.get('competition_id') || searchParams.get('league') || result.fixture.competition?.id || result.fixture.competitionId;
    const leagueResult = await provider.getLiveFixtures({
      competitionId: leagueId,
      day,
      timeZone: tz,
      limit: 200,
    });
    const visibleLimit = getFreeVisibleCount(Math.max(leagueResult.fixtures.length, leagueResult.total ?? 0));
    const unlockedIds = getFreeTierUnlockedIds(leagueResult.fixtures, undefined, visibleLimit);
    isLockedForFree = !unlockedIds.has(result.fixture.id);
  }

  if (isLockedForFree) {
    return NextResponse.json(
      {
        fixtureId: params.id,
        tier,
        predictionLocked: true,
        lockedLabel: FREE_LOCKED_LABEL,
        matchName: `${result.fixture.homeTeam.name} vs ${result.fixture.awayTeam.name}`,
        competition: result.fixture.competition.name,
        kickoffTime: result.fixture.kickoffTime,
        timestamp: new Date().toISOString(),
      },
      {
        headers: {
          'Cache-Control': 'private, no-store, max-age=0',
        },
      }
    );
  }

  const redactedExplanation = redactExplanationForTier(result.writtenExplanation, tier, 0, isAdmin);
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
      allPredictions: unlockedTier ? result.predictions : (result.topPick ? [result.topPick] : []),
      timestamp: new Date().toISOString(),
    },
    {
      headers: {
        'Cache-Control': 'private, no-store, max-age=0',
      },
    }
  );
}
