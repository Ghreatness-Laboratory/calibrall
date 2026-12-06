import { NextRequest, NextResponse } from 'next/server';
import { getFootballDataProvider } from '@/lib/data/provider';
import { matchesStore } from '@/lib/data/matchesStore';
import { requireApiUser } from '@/lib/supabase/serverAuth';
import { serverCache } from '@/lib/cache/serverCache';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const auth = await requireApiUser(req);
  if (!auth.authorized) {
    return auth.errorResponse;
  }

  const cacheKey = `fixture_form:v1:${params.id}`;
  const cached = await serverCache.get<Record<string, any>>(cacheKey);
  if (cached) {
    return NextResponse.json(cached, {
      headers: { 'Cache-Control': 'private, max-age=120' },
    });
  }

  const provider = getFootballDataProvider();
  const fixture = await provider.getFixtureById(params.id);

  if (!fixture) {
    return NextResponse.json({ error: 'Fixture not found' }, { status: 404 });
  }

  try {
    const homeTeamKey = fixture.homeTeam.id || fixture.homeTeam.name;
    const awayTeamKey = fixture.awayTeam.id || fixture.awayTeam.name;
    const [homeForm, awayForm, h2h] = await Promise.all([
      matchesStore.getTeamHistoryAndForm(homeTeamKey, fixture.kickoffTime),
      matchesStore.getTeamHistoryAndForm(awayTeamKey, fixture.kickoffTime),
      matchesStore.getHeadToHeadMeetings(homeTeamKey, awayTeamKey),
    ]);

    const payload = {
      fixtureId: fixture.id,
      competition: fixture.competition.name,
      kickoff: fixture.kickoffTime,
      homeForm,
      awayForm,
      h2h,
      definition: 'History is defined as team form (last 5 & 10 matches with scores, goals for/against, home/away splits, rest days, time-decayed attack and defence strengths). H2H is retained as a secondary feature with low weight.',
      timestamp: new Date().toISOString(),
    };
    await serverCache.set(cacheKey, payload, 120);

    return NextResponse.json(payload, {
      headers: { 'Cache-Control': 'private, max-age=120' },
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: 'Failed to compute team form and history', details: error?.message || String(error) },
      { status: 500 }
    );
  }
}
