// CALIBRALL: Live Basketball Sync Pipeline (NBA, NCAAB D1-vs-D1, EuroLeague)
// Executed ONLY inside /api/v1/sync cron / admin syncs — NEVER on visitor reads.
// Folds cleanly into existing sync route without adding new Vercel cron entries.

import { SyncMode, BASKETBALL_SYNC_ENABLED } from '@/lib/data/providerBudget';
import {
  recordProviderCall,
  upsertProviderSyncState,
} from '@/lib/data/providerCallLogger';
import {
  CURRENT_BASKETBALL_SEASON,
  seasonLabelToEuroLeagueCode,
} from './markets';
import { fetchEspnScoreboardDates } from './sources/espnScoreboardSource';
import { fetchEuroLeagueSeason } from './sources/euroleagueSource';
import { upsertBasketballData, StoredBbGame } from './store';
import { CanonicalBasketballTeam } from './canonicalTeams';
import {
  buildEvaluatedBasketballSlate,
  bustBasketballSlateCache,
} from './readService';
import { syncBasketballOdds, BasketballOddsSyncResult } from './oddsService';
import {
  recordPreTipoffBasketballPicks,
  settlePendingBasketballPicks,
} from './settlementService';
import { syncBasketballTeamLogosFromMap } from '@/lib/data/teamLogosService';

export interface BasketballLiveSyncResult {
  enabled: boolean;
  mode: SyncMode;
  status: 'ONLINE' | 'DISABLED' | 'ERROR';
  callsMade: number;
  nbaGamesUpserted: number;
  ncaabGamesUpserted: number;
  euroleagueGamesUpserted: number;
  totalGamesUpserted: number;
  unresolvedTeamsCount: number;
  oddsResult: BasketballOddsSyncResult | null;
  picksRecorded: number;
  picksSkippedExisting: number;
  settlementResult: {
    checked: number;
    settledWon: number;
    settledLost: number;
    settledPush: number;
    settledVoid: number;
    stillPending: number;
  } | null;
  latencyMs: number;
  error?: string;
}

function buildUtcDateOffsets(minOffset: number, maxOffset: number): string[] {
  const now = new Date();
  const baseMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const out: string[] = [];
  for (let d = minOffset; d <= maxOffset; d++) {
    out.push(new Date(baseMs + d * 86_400_000).toISOString().slice(0, 10));
  }
  return out;
}

export async function syncBasketballFixturesOnly(
  mode: SyncMode = 'full'
): Promise<{
  enabled: boolean;
  status: 'ONLINE' | 'DISABLED' | 'ERROR';
  callsMade: number;
  nbaGamesUpserted: number;
  ncaabGamesUpserted: number;
  euroleagueGamesUpserted: number;
  totalGamesUpserted: number;
  unresolvedTeamsCount: number;
  errors: string[];
}> {
  const attemptIso = new Date().toISOString();
  if (!BASKETBALL_SYNC_ENABLED) {
    return {
      enabled: false,
      status: 'DISABLED',
      callsMade: 0,
      nbaGamesUpserted: 0,
      ncaabGamesUpserted: 0,
      euroleagueGamesUpserted: 0,
      totalGamesUpserted: 0,
      unresolvedTeamsCount: 0,
      errors: [],
    };
  }

  let callsMade = 0;
  let nbaGamesUpserted = 0;
  let ncaabGamesUpserted = 0;
  let euroleagueGamesUpserted = 0;
  let totalUnresolved = 0;
  const errors: string[] = [];

  const espnDates =
    mode === 'live'
      ? buildUtcDateOffsets(-1, 1)
      : buildUtcDateOffsets(-2, 3);

  const allTeams: CanonicalBasketballTeam[] = [];
  const allGames: StoredBbGame[] = [];
  const allUnresolved: Array<{ sourceName: string; sourceProvider: string; count: number }> = [];
  const scoreboardLogoMap: Record<string, string> = {};

  try {
    const tNba = Date.now();
    const nbaRes = await fetchEspnScoreboardDates({
      league: 'NBA',
      season: CURRENT_BASKETBALL_SEASON,
      dates: espnDates,
      delayMs: 80,
      concurrency: 2,
    });
    callsMade += nbaRes.datesQueried;
    allTeams.push(...nbaRes.teams);
    allGames.push(...nbaRes.games);
    allUnresolved.push(...nbaRes.unresolvedTeams);
    Object.assign(scoreboardLogoMap, nbaRes.logoUrlsByTeamId);
    nbaGamesUpserted = nbaRes.games.length;

    await recordProviderCall({
      timestamp: new Date().toISOString(),
      provider: 'espn_nba',
      endpoint: `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard (${nbaRes.datesQueried} dates)`,
      method: 'GET',
      statusCode: 200,
      ok: true,
      latencyMs: Date.now() - tNba,
      leagueCode: 'NBA',
      syncMode: mode,
      quotaHeaders: {},
      quotaRemaining: null,
      responseBody: `Synced ${nbaRes.games.length} NBA games`,
    });

    await upsertProviderSyncState('provider:espn_nba', {
      sport: 'basketball',
      providerName: 'ESPN NBA Scoreboard',
      status: 'ONLINE',
      lastAttemptAt: attemptIso,
      lastSuccessAt: new Date().toISOString(),
      lastError: null,
      lastHttpStatus: 200,
      callsUsedLastRun: nbaRes.datesQueried,
    });
  } catch (err: any) {
    const msg = err?.message || 'ESPN NBA scoreboard failed';
    errors.push(`NBA: ${msg}`);
    await upsertProviderSyncState('provider:espn_nba', {
      sport: 'basketball',
      providerName: 'ESPN NBA Scoreboard',
      status: 'ERROR',
      lastAttemptAt: attemptIso,
      lastError: msg,
      callsUsedLastRun: espnDates.length,
    });
  }

  try {
    const tNcaab = Date.now();
    const ncaabRes = await fetchEspnScoreboardDates({
      league: 'NCAAB',
      season: CURRENT_BASKETBALL_SEASON,
      dates: espnDates,
      delayMs: 80,
      concurrency: 2,
    });
    callsMade += ncaabRes.datesQueried;
    allTeams.push(...ncaabRes.teams);
    allGames.push(...ncaabRes.games);
    allUnresolved.push(...ncaabRes.unresolvedTeams);
    Object.assign(scoreboardLogoMap, ncaabRes.logoUrlsByTeamId);
    ncaabGamesUpserted = ncaabRes.games.length;

    await recordProviderCall({
      timestamp: new Date().toISOString(),
      provider: 'espn_ncaab',
      endpoint: `https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/scoreboard (${ncaabRes.datesQueried} dates)`,
      method: 'GET',
      statusCode: 200,
      ok: true,
      latencyMs: Date.now() - tNcaab,
      leagueCode: 'NCAAB',
      syncMode: mode,
      quotaHeaders: {},
      quotaRemaining: null,
      responseBody: `Synced ${ncaabRes.games.length} NCAAB D1 games`,
    });
  } catch (err: any) {
    const msg = err?.message || 'ESPN NCAAB scoreboard failed';
    errors.push(`NCAAB: ${msg}`);
  }

  try {
    const tEl = Date.now();
    const elCode = seasonLabelToEuroLeagueCode(CURRENT_BASKETBALL_SEASON) || 'E2026';
    const elRes = await fetchEuroLeagueSeason(CURRENT_BASKETBALL_SEASON);
    callsMade += 1;
    allTeams.push(...elRes.teams);
    allGames.push(...elRes.games);
    allUnresolved.push(...elRes.unresolvedTeams);
    euroleagueGamesUpserted = elRes.games.length;

    await recordProviderCall({
      timestamp: new Date().toISOString(),
      provider: 'euroleague',
      endpoint: `https://api-live.euroleague.net/v2/competitions/E/seasons/${elCode}/games`,
      method: 'GET',
      statusCode: 200,
      ok: true,
      latencyMs: Date.now() - tEl,
      leagueCode: 'EUROLEAGUE',
      syncMode: mode,
      quotaHeaders: {},
      quotaRemaining: null,
      responseBody: `Synced ${elRes.games.length} EuroLeague games`,
    });
  } catch (err: any) {
    const msg = err?.message || 'EuroLeague v2 API failed';
    errors.push(`EuroLeague: ${msg}`);
  }

  let totalGamesUpserted = 0;
  if (allGames.length > 0) {
    const upRes = await upsertBasketballData(allTeams, allGames, allUnresolved, false);
    totalGamesUpserted = upRes.inserted;
    totalUnresolved = allUnresolved.length;
    if (upRes.errors.length > 0) {
      errors.push(...upRes.errors);
    }
    if (Object.keys(scoreboardLogoMap).length > 0) {
      await syncBasketballTeamLogosFromMap(scoreboardLogoMap, 'espn_scoreboard', {
        concurrency: 4,
        limit: 120,
      }).catch(() => {});
    }
  }

  await bustBasketballSlateCache();

  const ok = errors.length === 0 || totalGamesUpserted > 0;
  await upsertProviderSyncState('basketball', {
    sport: 'basketball',
    providerName: 'ESPN NBA/NCAAB + EuroLeague v2',
    status: ok ? 'ONLINE' : 'ERROR',
    lastAttemptAt: attemptIso,
    ...(ok
      ? { lastSuccessAt: new Date().toISOString(), lastError: errors.length > 0 ? errors.join('; ') : null, lastHttpStatus: 200 }
      : { lastError: errors.join('; '), lastHttpStatus: 500 }),
    callsUsedLastRun: callsMade,
    skippedLeagues: [],
  });

  return {
    enabled: true,
    status: ok ? 'ONLINE' : 'ERROR',
    callsMade,
    nbaGamesUpserted,
    ncaabGamesUpserted,
    euroleagueGamesUpserted,
    totalGamesUpserted,
    unresolvedTeamsCount: totalUnresolved,
    errors,
  };
}

export async function recomputeBasketballSlateAndPicks(
  mode: SyncMode = 'full'
): Promise<{
  oddsResult: BasketballOddsSyncResult | null;
  picksRecorded: number;
  picksSkippedExisting: number;
  errors: string[];
}> {
  if (!BASKETBALL_SYNC_ENABLED) {
    return { oddsResult: null, picksRecorded: 0, picksSkippedExisting: 0, errors: [] };
  }

  const errors: string[] = [];
  let oddsResult: BasketballOddsSyncResult | null = null;
  let picksRecorded = 0;
  let picksSkippedExisting = 0;

  try {
    let slate = await buildEvaluatedBasketballSlate(true);

    if (mode !== 'live') {
      const teamLookup = new Map<string, { id: string; name: string; aliases: string[] }>();
      for (const f of slate.fixtures) {
        teamLookup.set(f.homeTeam.id, { id: f.homeTeam.id, name: f.homeTeam.name, aliases: [] });
        teamLookup.set(f.awayTeam.id, { id: f.awayTeam.id, name: f.awayTeam.name, aliases: [] });
      }

      const upcomingGames = Object.values(slate.gamesById).filter((g) => g.status === 'SCHEDULED');
      const highTierIds = new Set<string>();
      for (const ev of Object.values(slate.evaluationsById)) {
        if ((ev.league === 'NBA' || ev.league === 'EUROLEAGUE') && ev.topPick?.tier === 'HIGH') {
          highTierIds.add(ev.gameId);
        }
      }

      // Apply the same 135-minute freshness guard used for football so 30m scheduled recomputes
      // never waste Odds API credits refreshing already-fresh basketball odds.
      const STALE_BB_ODDS_MINUTES = 135;
      const nowMs = Date.now();
      let newestBbOddsMs = 0;
      for (const qList of Object.values(slate.quotesByGameId || {})) {
        for (const q of qList || []) {
          const ms = q.observed_at ? Date.parse(q.observed_at) : NaN;
          if (Number.isFinite(ms) && ms > newestBbOddsMs) newestBbOddsMs = ms;
        }
      }
      const bbOddsFresh =
        newestBbOddsMs > 0 && (nowMs - newestBbOddsMs) / 60_000 < STALE_BB_ODDS_MINUTES;

      if (!bbOddsFresh) {
        oddsResult = await syncBasketballOdds({
          upcomingGames,
          teamLookup,
          highTierGameIds: highTierIds,
          syncMode: mode,
        });

        if (oddsResult.quotesUpserted > 0) {
          await bustBasketballSlateCache();
          slate = await buildEvaluatedBasketballSlate(true);
        }
      }
    }

    const gamesByIdMap = new Map<string, StoredBbGame>(Object.entries(slate.gamesById));
    const recRes = await recordPreTipoffBasketballPicks({
      evaluations: Object.values(slate.evaluationsById),
      gamesById: gamesByIdMap,
    });
    picksRecorded = recRes.recordedCount;
    picksSkippedExisting = recRes.skippedExisting;
    await bustBasketballSlateCache();
  } catch (err: any) {
    errors.push(`Pick/Odds pipeline: ${err?.message || err}`);
  }

  return { oddsResult, picksRecorded, picksSkippedExisting, errors };
}

export async function runBasketballSettlement(): Promise<{
  settlementResult: BasketballLiveSyncResult['settlementResult'];
  errors: string[];
}> {
  const errors: string[] = [];
  let settlementResult: BasketballLiveSyncResult['settlementResult'] = null;
  try {
    settlementResult = await settlePendingBasketballPicks();
  } catch (err: any) {
    errors.push(`Settlement: ${err?.message || err}`);
  }
  return { settlementResult, errors };
}

export async function syncBasketballLivePipeline(
  mode: SyncMode = 'full'
): Promise<BasketballLiveSyncResult> {
  const t0 = Date.now();
  const attemptIso = new Date().toISOString();

  if (!BASKETBALL_SYNC_ENABLED) {
    return {
      enabled: false,
      mode,
      status: 'DISABLED',
      callsMade: 0,
      nbaGamesUpserted: 0,
      ncaabGamesUpserted: 0,
      euroleagueGamesUpserted: 0,
      totalGamesUpserted: 0,
      unresolvedTeamsCount: 0,
      oddsResult: null,
      picksRecorded: 0,
      picksSkippedExisting: 0,
      settlementResult: null,
      latencyMs: Date.now() - t0,
    };
  }

  const fixRes = await syncBasketballFixturesOnly(mode);
  const recRes = await recomputeBasketballSlateAndPicks(mode);
  const setRes = await runBasketballSettlement();

  const errors = [...fixRes.errors, ...recRes.errors, ...setRes.errors];
  const ok = errors.length === 0 || fixRes.totalGamesUpserted > 0;
  const finishIso = new Date().toISOString();
  const totalCalls = fixRes.callsMade + (recRes.oddsResult?.callsMade || 0);

  await upsertProviderSyncState('basketball', {
    sport: 'basketball',
    providerName: 'ESPN NBA/NCAAB + EuroLeague v2 + Totals Engine',
    status: ok ? 'ONLINE' : 'ERROR',
    lastAttemptAt: attemptIso,
    ...(ok
      ? { lastSuccessAt: finishIso, lastError: errors.length > 0 ? errors.join('; ') : null, lastHttpStatus: 200 }
      : { lastError: errors.join('; '), lastHttpStatus: 500 }),
    callsUsedLastRun: totalCalls,
    skippedLeagues: [],
  });

  return {
    enabled: true,
    mode,
    status: ok ? 'ONLINE' : 'ERROR',
    callsMade: totalCalls,
    nbaGamesUpserted: fixRes.nbaGamesUpserted,
    ncaabGamesUpserted: fixRes.ncaabGamesUpserted,
    euroleagueGamesUpserted: fixRes.euroleagueGamesUpserted,
    totalGamesUpserted: fixRes.totalGamesUpserted,
    unresolvedTeamsCount: fixRes.unresolvedTeamsCount,
    oddsResult: recRes.oddsResult,
    picksRecorded: recRes.picksRecorded,
    picksSkippedExisting: recRes.picksSkippedExisting,
    settlementResult: setRes.settlementResult,
    latencyMs: Date.now() - t0,
    ...(errors.length > 0 ? { error: errors.join('; ') } : {}),
  };
}
