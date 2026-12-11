import { NextResponse } from 'next/server';
import { getFootballDataProvider } from '@/lib/data/provider';
import { getStoredSportFreshness } from '@/lib/data/providerCallLogger';
import { BASKETBALL_SYNC_ENABLED } from '@/lib/data/providerBudget';
import { computeNBASeason } from '@/lib/basketball/teamCatalog';
import { isSupabaseConfigured, persistenceBackendInfo, supabase } from '@/lib/supabase/client';
import { serverCache } from '@/lib/cache/serverCache';
import { CACHE_TAGS, cachedQuery } from '@/lib/cache/nextDataCache';
import { checkRateLimit } from '@/lib/auth/rateLimit';
import { extractClientIp } from '@/lib/auth/botProtection';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const computeHealthFixturesPayload = cachedQuery(
  async () => {
    const persistence = persistenceBackendInfo();
    const footballProvider = getFootballDataProvider();

    const [nbaFreshness, footballFreshness, footballHealth, nbaLatestRes, footballLatestRes] =
      await Promise.all([
        getStoredSportFreshness('basketball'),
        getStoredSportFreshness('football'),
        footballProvider.getHealth(),
        isSupabaseConfigured && supabase
          ? supabase
              .from('bb_games')
              .select('kickoff_utc')
              .not('kickoff_utc', 'is', null)
              .order('kickoff_utc', { ascending: false })
              .limit(1)
          : Promise.resolve({ data: null, error: null }),
        isSupabaseConfigured && supabase
          ? supabase
              .from('fixtures')
              .select('kickoff_time')
              .neq('competition_id', 'comp_nba')
              .not('kickoff_time', 'is', null)
              .order('kickoff_time', { ascending: false })
              .limit(1)
          : Promise.resolve({ data: null, error: null }),
      ]);

    const newestNbaKickoff =
      !nbaLatestRes.error &&
      Array.isArray(nbaLatestRes.data) &&
      nbaLatestRes.data[0]?.kickoff_utc
        ? String(nbaLatestRes.data[0].kickoff_utc)
        : null;

    const newestFootballKickoff =
      !footballLatestRes.error &&
      Array.isArray(footballLatestRes.data) &&
      footballLatestRes.data[0]?.kickoff_time
        ? String(footballLatestRes.data[0].kickoff_time)
        : null;

    const isFootballHealthy =
      footballFreshness.fixtureCount > 0 && !footballFreshness.isStaleBeyondLimit;
    const isBasketballHealthy =
      !BASKETBALL_SYNC_ENABLED ||
      (nbaFreshness.fixtureCount > 0 && !nbaFreshness.isStaleBeyondLimit);

    const isBasketballDelayed = BASKETBALL_SYNC_ENABLED
      ? nbaFreshness.isStaleBeyondLimit
      : false;

    return {
      status:
        persistence.backend !== 'misconfigured' && isFootballHealthy && isBasketballHealthy
          ? 'HEALTHY'
          : 'DEGRADED',
      timestamp: new Date().toISOString(),
      persistence,
      sports: {
        basketball: {
          enabled: BASKETBALL_SYNC_ENABLED,
          lastSyncTime: nbaFreshness.newestUpdatedAt || null,
          lastSyncFormatted: nbaFreshness.lastUpdatedFormatted || 'never',
          newestKickoff: newestNbaKickoff,
          rowCount: nbaFreshness.fixtureCount,
          providerStatus: BASKETBALL_SYNC_ENABLED
            ? nbaFreshness.syncState?.status || 'ONLINE'
            : 'DISABLED',
          provider: BASKETBALL_SYNC_ENABLED
            ? nbaFreshness.syncState?.providerName || 'ESPN NBA Live Scoreboard'
            : 'Disabled until basketball module is built',
          season: computeNBASeason(),
          isDelayed: isBasketballDelayed,
          ageMinutes: nbaFreshness.ageMinutes,
        },
        football: {
          lastSyncTime: footballFreshness.newestUpdatedAt || footballHealth.lastSyncTimestamp,
          lastSyncFormatted: footballFreshness.lastUpdatedFormatted || 'never',
          newestKickoff: newestFootballKickoff,
          rowCount: footballFreshness.fixtureCount,
          providerStatus: footballFreshness.syncState?.status || footballHealth.status,
          provider: footballHealth.providerName,
          isDelayed: footballFreshness.isStaleBeyondLimit,
          ageMinutes: footballFreshness.ageMinutes,
          skippedLeaguesCount: (footballFreshness.syncState?.skippedLeagues || []).length,
        },
      },
    };
  },
  ['api_health_fixtures_v2'],
  { revalidate: 120, tags: [CACHE_TAGS.fixtures, CACHE_TAGS.basketball] }
);

export async function GET(request?: Request) {
  if (request) {
    const rl = checkRateLimit({
      key: `health_fixtures:ip:${extractClientIp(request)}`,
      limit: 60,
      windowMs: 60_000,
    });
    if (!rl.allowed && rl.errorResponse) {
      return rl.errorResponse;
    }
  }

  const cached = await serverCache.get<Record<string, any>>('health_fixtures:v2');
  if (cached) {
    return NextResponse.json(cached, {
      headers: { 'Cache-Control': 'public, s-maxage=120, stale-while-revalidate=60' },
    });
  }

  const payload = await computeHealthFixturesPayload();
  await serverCache.set('health_fixtures:v2', payload, 120);

  return NextResponse.json(payload, {
    headers: {
      'Cache-Control': 'public, s-maxage=120, stale-while-revalidate=60',
    },
  });
}
