import { NextRequest, NextResponse } from 'next/server';
import { getFootballDataProvider } from '@/lib/data/provider';
import { getFixtureLineupState } from '@/lib/data/lineupsService';
import { forwardPickLedger } from '@/lib/prediction/forwardPickLedger';
import { requireApiUser } from '@/lib/supabase/serverAuth';
import { serverCache } from '@/lib/cache/serverCache';

export const dynamic = 'force-dynamic';

export async function GET(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const auth = await requireApiUser(request);
    if (!auth.authorized) {
      return auth.errorResponse;
    }

    const fixtureId = params.id;
    if (!fixtureId) {
      return NextResponse.json({ error: 'Fixture ID is required' }, { status: 400 });
    }

    const cacheKey = `fixture_lineups:v1:${fixtureId}`;
    const cached = await serverCache.get<Record<string, any>>(cacheKey);
    if (cached) {
      return NextResponse.json(cached, {
        headers: { 'Cache-Control': 'private, max-age=120' },
      });
    }

    const provider = getFootballDataProvider();
    const fixture = await provider.getFixtureById(fixtureId);

    if (!fixture) {
      return NextResponse.json({ error: 'Fixture not found' }, { status: 404 });
    }

    const lineupState = getFixtureLineupState(fixture);
    const revisions = forwardPickLedger.getPickRevisions(fixture.id);

    const payload = {
      success: true,
      fixtureId: fixture.id,
      match: `${fixture.homeTeam.name} vs ${fixture.awayTeam.name}`,
      kickoffTime: fixture.kickoffTime,
      lineupState,
      revisions,
    };
    await serverCache.set(cacheKey, payload, 120);

    return NextResponse.json(payload, {
      headers: { 'Cache-Control': 'private, max-age=120' },
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Failed to retrieve fixture lineup state' },
      { status: 500 }
    );
  }
}
