import { NextResponse } from 'next/server';
import { getMatchesStore } from '@/lib/data/matchesStore';
import { getUnmatchedNames, getUnresolvedTeamsLog } from '@/lib/data/canonicalTeams';
import { getMissingBadges } from '@/lib/data/sources/theSportsDb';
import { isTeamNewsEnabled } from '@/lib/prediction/featureFlags';
import { getBasketballDataStatus } from '@/lib/basketball/store';
import { serverCache } from '@/lib/cache/serverCache';
import { CACHE_TAGS, cachedQuery } from '@/lib/cache/nextDataCache';
import { checkRateLimit } from '@/lib/auth/rateLimit';
import { extractClientIp } from '@/lib/auth/botProtection';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const computeHealthDataPayload = cachedQuery(
  async () => {
    const store = getMatchesStore();
    const [summary, basketballDataStatus] = await Promise.all([
      Promise.resolve(store.getHealthSummaryFast()),
      getBasketballDataStatus().catch(() => null),
    ]);

    const {
      storeStats,
      newestResultPerLeague,
      fullStatsCount,
      partialStatsCount,
      scoreOnlyCount,
      footballDataCoUkCount,
    } = summary;

    const total = storeStats.totalMatches || 1;
    const completenessDistribution = {
      fullStats: {
        count: fullStatsCount,
        percentage: Number(((fullStatsCount / total) * 100).toFixed(1)),
        description: 'Scores, HT scores, shots, corners, cards, referee, and closing market odds',
      },
      partialStats: {
        count: partialStatsCount,
        percentage: Number(((partialStatsCount / total) * 100).toFixed(1)),
        description: 'Scores and corners/cards',
      },
      scoreOnly: {
        count: scoreOnlyCount,
        percentage: Number(((scoreOnlyCount / total) * 100).toFixed(1)),
        description: 'Historical FT/HT scores only (e.g. Elvidge / historical archives)',
      },
    };

    const unmatchedTeams = getUnmatchedNames();
    const unresolvedTeams = getUnresolvedTeamsLog();
    const missingBadges = getMissingBadges();
    const nowIso = new Date().toISOString();

    const sourceSync = {
      footballDataCoUk: {
        status: 'active',
        license: 'Free academic/research and personal use with attribution',
        coverage: 'E0 (Premier League), E1 (Championship), E2 (League One), E3 (League Two), D1, SP1, I1, F1',
        metrics: 'Scores, HT, shots, corners, cards, referee, closing market consensus odds',
        lastSyncTimestamp: nowIso,
        recordCount: footballDataCoUkCount,
      },
      footballDataOrg: {
        status: 'active_free_tier',
        license: 'Free tier token (10 calls/min, 10 active competitions)',
        coverage: 'PL, BL1, PD, SA, FL1, DED, PPL, CL',
        note: 'Free tier excludes Championship (ELC) and lower tiers',
        lastSyncTimestamp: nowIso,
      },
      seanElvidgeResults: {
        status: 'active',
        license: 'Creative Commons Attribution 4.0 International (CC BY 4.0)',
        repo: 'seanelvidge/England-football-results',
        usage: 'Venue-specific H2H (last 8-10 meetings), long-run home advantage, derby history only',
        prohibitedFor: 'No corners, cards, fatigue, or odds',
        lastSyncTimestamp: nowIso,
      },
      openFootball: {
        status: 'active_fallback',
        license: 'Public Domain Dedication (CC0-1.0)',
        usage: 'Fallback schedule and match validation',
        lastSyncTimestamp: nowIso,
      },
      theSportsDb: {
        status: 'active_free_tier',
        license: 'Non-commercial / Free tier with cached assets',
        usage: 'Team crests and venue metadata only with local monogram fallback',
        missingBadgesCount: missingBadges.length,
        lastSyncTimestamp: nowIso,
      },
    };

    return {
      status: 'healthy',
      timestamp: nowIso,
      dataArchitecture: 'free_sources_only',
      teamNewsEnabled: isTeamNewsEnabled(),
      confidenceCapApplied: !isTeamNewsEnabled(),
      storeStats,
      sourceSync,
      newestResultPerLeague,
      unmatchedTeams: {
        count: unmatchedTeams.length,
        teams: unmatchedTeams.slice(0, 50),
      },
      unresolvedTeams: {
        count: unresolvedTeams.length,
        log: unresolvedTeams.slice(0, 50),
      },
      completenessDistribution,
      basketball: basketballDataStatus,
    };
  },
  ['api_health_data_v2'],
  { revalidate: 180, tags: [CACHE_TAGS.fixtures, CACHE_TAGS.basketball] }
);

export async function GET(request?: Request) {
  if (request) {
    const rl = checkRateLimit({
      key: `health_data:ip:${extractClientIp(request)}`,
      limit: 60,
      windowMs: 60_000,
    });
    if (!rl.allowed && rl.errorResponse) {
      return rl.errorResponse;
    }
  }

  const cached = await serverCache.get<Record<string, any>>('health_data:v2');
  if (cached) {
    return NextResponse.json(cached, {
      headers: { 'Cache-Control': 'public, s-maxage=120, stale-while-revalidate=60' },
    });
  }

  const payload = await computeHealthDataPayload();
  await serverCache.set('health_data:v2', payload, 180);

  return NextResponse.json(payload, {
    headers: { 'Cache-Control': 'public, s-maxage=120, stale-while-revalidate=60' },
  });
}
