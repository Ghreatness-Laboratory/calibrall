// CALIBRALL: Basketball DB-Only Read, Projection & Slate Diversity Service
// Strictly ZERO external HTTP calls. Reads only from Supabase/SQLite bb_* tables + serverCache.
// Evaluates ONLY the 5 authorized basketball totals / 1st-half categories across NBA, NCAAB, and EuroLeague.

import { supabase, isSupabaseConfigured } from '@/lib/supabase/client';
import { fetchAllRows, chunkArray } from '@/lib/supabase/pagination';
import { serverCache } from '@/lib/cache/serverCache';
import {
  getProviderSyncState,
  formatUtcTimeStamp,
} from '@/lib/data/providerCallLogger';
import { FIXTURE_STALE_LIMIT_MINUTES } from '@/lib/data/providerBudget';
import {
  addDaysToIsoDate,
  formatDateInTimeZone,
  parseSelectedDatesParam,
  sanitizeTimeZone,
} from '@/lib/utils/dateWindow';
import {
  matchesBasketballFilters,
  normalizeBasketballLeagueToCompId,
} from './fixtureFilter';
import { cleanDisplayText } from '@/lib/utils/formatText';
import { Competition, Fixture, MatchStatus, Team, WrittenMatchAlternate, WrittenMatchExplanation } from '@/types';
import { generateBasketballExplanation } from '@/lib/prediction/explanationGenerator';
import { resolveBasketballMarketLabelAndScope } from '@/lib/prediction/marketCatalog';
import {
  BasketballLeague,
  BasketballMarketCategory,
  CURRENT_BASKETBALL_SEASON,
} from './markets';
import { StoredBbGame } from './store';
import {
  createLeagueState,
  GameProjection,
  LeagueBaselineState,
  projectBasketballGame,
  updateLeagueStateWithGame,
} from './model';
import { getCanonicalBasketballAbbr } from './canonicalTeams';
import {
  resolveBasketballTeamDisplayName,
  resolveBasketballTeamShortName,
  resolveBasketballTeamLogoUrl,
} from './teamDisplay';
import { getBasketballTeamLogoUrlMap } from '@/lib/data/teamLogosService';
import { evaluateBasketballSettlementOutcome } from './settlementService';
import { CALIBRATED_BASKETBALL_PARAMS } from './calibratedParams';
import {
  BbOddsQuote,
  BasketballGameEvaluation,
  evaluateBasketballGameMarkets,
  selectDiversifiedBasketballSlatePicks,
} from './picker';

export const BASKETBALL_COMPETITIONS: Record<BasketballLeague, Competition> = {
  NBA: {
    id: 'comp_nba',
    code: 'NBA',
    name: 'National Basketball Association',
    country: 'USA',
    sport: 'basketball',
    aliases: ['nba', 'usa basketball', 'pro basketball', 'us'],
    sortOrder: 10,
    emblemUrl: 'https://a.espncdn.com/i/teamlogos/leagues/500/nba.png',
    tier: 1,
    avgGoalsPerGame: 226.4,
    avgCornersPerGame: 0,
    avgCardsPerGame: 0,
    isActive: true,
    hasFreeFixturesSource: true,
    freeFixturesProvider: 'ESPN NBA Scoreboard',
  },
  NCAAB: {
    id: 'comp_ncaab',
    code: 'NCAAB',
    name: 'NCAA Men Division I',
    country: 'USA',
    sport: 'basketball',
    aliases: ['ncaab', 'ncaa', 'march madness', 'college basketball', 'ncaa men'],
    sortOrder: 20,
    emblemUrl: '',
    tier: 1,
    avgGoalsPerGame: 149.8,
    avgCornersPerGame: 0,
    avgCardsPerGame: 0,
    isActive: true,
    hasFreeFixturesSource: true,
    freeFixturesProvider: 'ESPN Men Basketball Scoreboard',
  },
  EUROLEAGUE: {
    id: 'comp_euroleague',
    code: 'EUROLEAGUE',
    name: 'EuroLeague',
    country: 'Europe',
    sport: 'basketball',
    aliases: ['euroleague', 'euro league', 'european basketball', 'el'],
    sortOrder: 30,
    emblemUrl: '',
    tier: 1,
    avgGoalsPerGame: 172.8,
    avgCornersPerGame: 0,
    avgCardsPerGame: 0,
    isActive: true,
    hasFreeFixturesSource: true,
    freeFixturesProvider: 'EuroLeague Official API v2',
  },
};

export interface BbTeamRow {
  id: string;
  league: BasketballLeague;
  name: string;
  aliases: string[];
  provider_ids?: Record<string, any>;
  logo_url?: string | null;
  logo_source?: string | null;
}

export interface EvaluatedBasketballSlate {
  builtAt: string;
  fixtures: Fixture[];
  evaluationsById: Record<string, BasketballGameEvaluation>;
  gamesById: Record<string, StoredBbGame>;
  quotesByGameId?: Record<string, BbOddsQuote[]>;
  leagueCounts: Record<BasketballLeague, { totalStored: number; windowCount: number }>;
}

const SLATE_CACHE_KEY = 'bb:slate:v1';
const SLATE_CACHE_TTL_SEC = 300; // 5 minutes, busted cleanly on sync

function parseTeamRow(row: any): BbTeamRow {
  let aliases: string[] = [];
  let providerIds: Record<string, any> = {};
  try {
    aliases = Array.isArray(row.aliases)
      ? row.aliases
      : typeof row.aliases === 'string'
      ? JSON.parse(row.aliases)
      : [];
  } catch {
    aliases = [];
  }
  try {
    providerIds =
      row.provider_ids && typeof row.provider_ids === 'object'
        ? row.provider_ids
        : typeof row.provider_ids === 'string'
        ? JSON.parse(row.provider_ids)
        : {};
  } catch {
    providerIds = {};
  }
  return {
    id: String(row.id),
    league: row.league as BasketballLeague,
    name: String(row.name || row.id),
    aliases: aliases.map(String),
    provider_ids: providerIds,
    logo_url: typeof row.logo_url === 'string' && row.logo_url.trim() ? row.logo_url.trim() : null,
    logo_source: typeof row.logo_source === 'string' && row.logo_source.trim() ? row.logo_source.trim() : null,
  };
}

function toUiTeam(
  team: BbTeamRow | undefined,
  fallbackId: string,
  competitionId: string,
  league: BasketballLeague,
  verifiedLogoMap?: Map<string, string>
): Team {
  const rawName = team?.name || fallbackId;
  const displayFull = resolveBasketballTeamDisplayName({ id: fallbackId, name: rawName });
  const displayShort = resolveBasketballTeamShortName({ id: fallbackId, name: rawName });
  const providerAbbr =
    typeof team?.provider_ids?.abbr === 'string' ? team.provider_ids.abbr : null;
  const dbLogoUrl = verifiedLogoMap?.get(fallbackId) || team?.logo_url || null;
  const crestUrl = resolveBasketballTeamLogoUrl(fallbackId, dbLogoUrl) || '';
  return {
    id: fallbackId,
    name: displayFull,
    shortName: displayShort,
    tla: getCanonicalBasketballAbbr(league, fallbackId, displayFull, providerAbbr),
    crestUrl,
    competitionId,
  };
}

function parseGameRow(row: any): StoredBbGame {
  let qScores = null;
  try {
    if (row.q_scores) {
      qScores = typeof row.q_scores === 'string' ? JSON.parse(row.q_scores) : row.q_scores;
    }
  } catch {
    qScores = null;
  }

  return {
    id: String(row.id),
    league: row.league as BasketballLeague,
    season: String(row.season),
    game_date: String(row.game_date).slice(0, 10),
    kickoff_utc: row.kickoff_utc || null,
    home_id: String(row.home_id),
    away_id: String(row.away_id),
    neutral: Boolean(row.neutral === 1 || row.neutral === true),
    status: (row.status || 'SCHEDULED') as StoredBbGame['status'],
    home_pts: row.home_pts !== null && row.home_pts !== undefined ? Number(row.home_pts) : null,
    away_pts: row.away_pts !== null && row.away_pts !== undefined ? Number(row.away_pts) : null,
    h1_home: row.h1_home !== null && row.h1_home !== undefined ? Number(row.h1_home) : null,
    h1_away: row.h1_away !== null && row.h1_away !== undefined ? Number(row.h1_away) : null,
    ot_periods: Number(row.ot_periods) || 0,
    q_scores: qScores,
    source: String(row.source || 'bb_games'),
    updated_at: row.updated_at || undefined,
  };
}

function createSeededLeagueState(league: BasketballLeague): LeagueBaselineState {
  const state = createLeagueState(league);
  const empirical = CALIBRATED_BASKETBALL_PARAMS.leagues?.[league]?.empiricalLeagueStats;
  if (empirical) {
    state.ewmaRegTeamMean = empirical.regTeamMean;
    state.ewmaHomeAdv = empirical.homeAdv;
    state.ewmaRegVarH = empirical.regVarH;
    state.ewmaRegVarA = empirical.regVarA;
    state.ewmaRegCovHA = empirical.regCovHA;
    state.ewmaH1Share = empirical.h1Share;
    state.ewmaH1CovHA = empirical.h1CovHA;
  }
  return state;
}

function parseStoredBasketballExplanation(
  row: any,
  homeName?: string,
  awayName?: string
): WrittenMatchExplanation | undefined {
  if (!row || !row.summary) return undefined;
  const fullSummary = cleanDisplayText(String(row.summary));
  if (!fullSummary) return undefined;
  const match = fullSummary.match(/^(.+?[.!?])(?:\s+|$)/);
  const oneLineSummary = match ? match[1].trim() : fullSummary;
  let reasoning: Record<string, any> = {};
  let alternates: WrittenMatchAlternate[] = [];
  try {
    reasoning = typeof row.reasoning_json === 'string' ? JSON.parse(row.reasoning_json) : row.reasoning_json || {};
  } catch {
    reasoning = {};
  }
  try {
    const parsedAlt = typeof row.alternates_json === 'string' ? JSON.parse(row.alternates_json) : row.alternates_json || [];
    if (Array.isArray(parsedAlt)) alternates = parsedAlt;
  } catch {
    alternates = [];
  }
  const storedTop = reasoning?.topPick;
  const code = storedTop?.marketCode || row.market_code || undefined;
  const rawSel = storedTop?.selection || row.selection || undefined;
  const cat = (row.market_category || (code?.startsWith('H1_ML_') ? 'h1_moneyline' : code?.startsWith('H1_SPREAD_') ? 'h1_spread' : code?.startsWith('ML_') ? 'moneyline' : code?.startsWith('SPREAD_') ? 'spread' : code?.includes('HOME_TOTAL') ? 'home_total' : code?.includes('AWAY_TOTAL') ? 'away_total' : code?.includes('H1_GAME') ? 'h1_game_total' : code?.includes('H1_TEAM') ? 'h1_team_total' : 'game_total')) as BasketballMarketCategory;
  const side =
    cat === 'home_total' || /HOME/i.test(String(code || ''))
      ? 'home'
      : cat === 'away_total' || /AWAY/i.test(String(code || ''))
      ? 'away'
      : 'game';
  let scopedSel = rawSel ? cleanDisplayText(String(rawSel)) : undefined;
  let scopedMarketScope = storedTop?.marketScope ? cleanDisplayText(String(storedTop.marketScope)) : undefined;

  if (code && rawSel && homeName && awayName) {
    const resolved = resolveBasketballMarketLabelAndScope({
      marketCode: code,
      marketCategory: cat,
      side,
      rawSelection: String(rawSel),
      line: Number(row.line ?? storedTop?.line ?? 0),
      homeTeam: cleanDisplayText(homeName),
      awayTeam: cleanDisplayText(awayName),
    });
    scopedSel = resolved.selection || scopedSel;
    scopedMarketScope = scopedMarketScope || resolved.marketScope;
  }

  const calProb =
    typeof storedTop?.probability === 'number'
      ? storedTop.probability
      : typeof row.model_probability === 'number'
      ? row.model_probability
      : undefined;
  const tier = (storedTop?.tier || row.confidence_tier || undefined) as WrittenMatchExplanation['activePickTier'];
  const meta = reasoning?._meta as
    | {
        driverTiles?: WrittenMatchExplanation['driverTiles'];
        marketBoard?: WrittenMatchExplanation['marketBoard'];
        headlineSelectionReason?: string;
        activePickMarketScope?: string;
      }
    | undefined;

  return {
    oneLineSummary,
    fullSummary,
    driverTiles: Array.isArray(meta?.driverTiles) ? meta!.driverTiles : undefined,
    marketBoard: Array.isArray(meta?.marketBoard) ? meta!.marketBoard : undefined,
    headlineSelectionReason: meta?.headlineSelectionReason,
    activePickMarketCode: code,
    activePickMarketScope: meta?.activePickMarketScope || scopedMarketScope,
    activePickSelection: scopedSel,
    activePickProbability: calProb,
    activePickTier: tier,
    confidenceTier: tier,
    calibratedProbability: calProb,
    reasoning,
    alternates,
    generatedAt: String(row.recorded_at || new Date().toISOString()),
  };
}

export function reconcileBasketballEvaluationWithStoredPick(
  ev: BasketballGameEvaluation,
  pickRow: any | undefined
): void {
  if (!pickRow || ev.needsHistory) return;
  const code = String(pickRow.market_code || '');
  if (!code) return;
  const line = Number(pickRow.line);
  const matched =
    ev.picks.find(
      (p) =>
        p.marketCode === code &&
        (!Number.isFinite(line) || Math.abs(p.line - line) < 0.01)
    ) || ev.picks.find((p) => p.marketCode === code);
  if (matched) {
    for (const p of ev.picks) {
      p.isTopPick = p === matched;
    }
    ev.topPick = matched;
    ev.abstentionReason = null;
  }
}

export function buildFixtureFromEvaluation(
  game: StoredBbGame,
  ev: BasketballGameEvaluation,
  homeTeam: BbTeamRow | undefined,
  awayTeam: BbTeamRow | undefined,
  quotes: BbOddsQuote[],
  storedExplanation?: WrittenMatchExplanation,
  options?: {
    verifiedLogoMap?: Map<string, string>;
    settlementRow?: any;
    storedTopRow?: any;
    noPickReason?: string | null;
  }
): Fixture {
  const comp = BASKETBALL_COMPETITIONS[game.league];
  const uiHome = toUiTeam(homeTeam, game.home_id, comp.id, game.league, options?.verifiedLogoMap);
  const uiAway = toUiTeam(awayTeam, game.away_id, comp.id, game.league, options?.verifiedLogoMap);
  const proj = ev.projection;
  const gameTotalQuote = quotes.find((q) => q.market_category === 'game_total');
  const gameTotalPick = ev.picks.find((p) => p.marketCategory === 'game_total');

  const kickoffTime = game.kickoff_utc || `${game.game_date}T19:00:00Z`;
  const hasHomeHistory = proj.homeGamesPlayed > 0 && proj.homeAvgScored !== null && proj.homeAvgAllowed !== null;
  const hasAwayHistory = proj.awayGamesPlayed > 0 && proj.awayAvgScored !== null && proj.awayAvgAllowed !== null;
  const showProj = !ev.needsHistory;
  const projectedMargin = showProj ? Math.round(Math.abs(proj.homeMean - proj.awayMean) * 10) / 10 : null;

  let pickOutcome: 'WON' | 'LOST' | 'PUSH' | 'VOID' | 'PENDING' | null = null;
  let pickOutcomeLabel: string | null = null;
  let storedPickSelection: string | null = null;
  let storedPickProbability: number | null = null;
  let storedPickTier: string | null = null;

  const storedTop = options?.storedTopRow;
  if (storedTop) {
    const resolvedStored = resolveBasketballMarketLabelAndScope({
      marketCode: String(storedTop.market_code || ''),
      marketCategory: String(storedTop.market_category || 'game_total') as BasketballMarketCategory,
      side: /HOME/i.test(String(storedTop.market_code || ''))
        ? 'home'
        : /AWAY/i.test(String(storedTop.market_code || ''))
        ? 'away'
        : 'game',
      rawSelection: String(storedTop.selection || ''),
      line: Number(storedTop.line ?? 0),
      homeTeam: uiHome.name,
      awayTeam: uiAway.name,
    });
    storedPickSelection = resolvedStored.selection || String(storedTop.selection || '');
    storedPickProbability =
      storedTop.model_probability !== null && storedTop.model_probability !== undefined
        ? Number(storedTop.model_probability)
        : null;
    storedPickTier = storedTop.confidence_tier ? String(storedTop.confidence_tier) : null;

    if (game.status === 'FINISHED' || game.status === 'POSTPONED' || game.status === 'CANCELED') {
      const settRow = options?.settlementRow;
      if (settRow && settRow.settlement_status && settRow.settlement_status !== 'PENDING') {
        pickOutcome = settRow.settlement_status;
        pickOutcomeLabel = settRow.actual_score ? String(settRow.actual_score) : null;
      } else {
        const grade = evaluateBasketballSettlementOutcome({
          marketCode: String(storedTop.market_code || ''),
          marketCategory: String(storedTop.market_category || 'game_total'),
          line: Number(storedTop.line ?? 0),
          calibratedProbability: Number(storedTop.model_probability ?? 0.5),
          game,
        });
        pickOutcome = grade.settlementStatus;
        pickOutcomeLabel = grade.actualScore;
      }
    }
  } else if (ev.topPick && (game.status === 'FINISHED' || game.status === 'POSTPONED' || game.status === 'CANCELED')) {
    const grade = evaluateBasketballSettlementOutcome({
      marketCode: ev.topPick.marketCode,
      marketCategory: ev.topPick.marketCategory,
      line: ev.topPick.line,
      calibratedProbability: ev.topPick.calibratedProbability,
      game,
    });
    pickOutcome = grade.settlementStatus;
    pickOutcomeLabel = grade.actualScore;
    storedPickSelection = ev.topPick.selection;
    storedPickProbability = ev.topPick.calibratedProbability;
    storedPickTier = ev.topPick.tier;
  }

  const fixture: Fixture = {
    id: game.id,
    providerId: game.id,
    providerName: comp.freeFixturesProvider || game.source,
    fetchTime: game.updated_at || kickoffTime,
    source: game.source,
    competitionId: comp.id,
    competition: {
      ...comp,
      name: cleanDisplayText(comp.name),
    },
    seasonYear: game.season,
    sport: 'basketball',
    homeTeam: uiHome,
    awayTeam: uiAway,
    kickoffTime,
    matchday: 1,
    status: game.status as MatchStatus,
    homeScore: game.home_pts,
    awayScore: game.away_pts,
    homeHalfTimeScore: game.h1_home,
    awayHalfTimeScore: game.h1_away,
    venue: game.neutral ? 'Neutral Court' : `${uiHome.shortName} Home Court`,
    dataFreshness: game.updated_at || new Date().toISOString(),
    insufficientData: ev.needsHistory,
    hasRealTeamStrength: !ev.needsHistory,
    noRecommendationReason: options?.noPickReason || ev.abstentionReason || undefined,
    missingDataFlags: {
      halves: proj.needsH1History,
    },
    basketballStats: {
      league: game.league,
      neutral: game.neutral,
      needsHistory: ev.needsHistory,
      needsH1History: proj.needsH1History,
      isEarlySeason: proj.isEarlySeason,
      earlySeasonLabel: proj.earlySeasonLabel,
      intervalWidth90: proj.intervalWidth90,
      abstentionReason: ev.abstentionReason,
      homeGamesPlayed: proj.homeGamesPlayed,
      awayGamesPlayed: proj.awayGamesPlayed,
      homeCurrentSeasonGames: proj.homeCurrentSeasonGames,
      awayCurrentSeasonGames: proj.awayCurrentSeasonGames,
      homeMissingGames: proj.homeMissingGames,
      awayMissingGames: proj.awayMissingGames,
      minGamesRequired: proj.minGamesRequired,
      homeOffEff:
        hasHomeHistory && proj.homeAvgScored !== null
          ? Math.round((proj.homeAvgScored / Math.max(40, proj.leagueRegTeamMean)) * 1000) / 1000
          : null,
      homeDefEff:
        hasHomeHistory && proj.homeAvgAllowed !== null
          ? Math.round((proj.homeAvgAllowed / Math.max(40, proj.leagueRegTeamMean)) * 1000) / 1000
          : null,
      homePoss: hasHomeHistory ? Math.round((proj.leagueRegTeamMean + proj.homePaceDelta) * 10) / 10 : null,
      awayOffEff:
        hasAwayHistory && proj.awayAvgScored !== null
          ? Math.round((proj.awayAvgScored / Math.max(40, proj.leagueRegTeamMean)) * 1000) / 1000
          : null,
      awayDefEff:
        hasAwayHistory && proj.awayAvgAllowed !== null
          ? Math.round((proj.awayAvgAllowed / Math.max(40, proj.leagueRegTeamMean)) * 1000) / 1000
          : null,
      awayPoss: hasAwayHistory ? Math.round((proj.leagueRegTeamMean + proj.awayPaceDelta) * 10) / 10 : null,
      homeOff: hasHomeHistory ? proj.homeAvgScored : null,
      awayOff: hasAwayHistory ? proj.awayAvgScored : null,
      homeDef: hasHomeHistory ? proj.homeAvgAllowed : null,
      awayDef: hasAwayHistory ? proj.awayAvgAllowed : null,
      homeProjected: showProj ? Math.round(proj.homeMean * 10) / 10 : null,
      awayProjected: showProj ? Math.round(proj.awayMean * 10) / 10 : null,
      projectedTotal: showProj ? Math.round(proj.gameTotalMean * 10) / 10 : null,
      projectedMargin,
      projectedWinner: showProj ? (proj.homeMean >= proj.awayMean ? uiHome.name : uiAway.name) : null,
      projectedTotalStd: showProj ? Math.round(proj.gameTotalStd * 10) / 10 : null,
      h1HomeProjected: showProj && !proj.needsH1History ? Math.round(proj.h1HomeMean * 10) / 10 : null,
      h1AwayProjected: showProj && !proj.needsH1History ? Math.round(proj.h1AwayMean * 10) / 10 : null,
      h1ProjectedTotal: showProj && !proj.needsH1History ? Math.round(proj.h1TotalMean * 10) / 10 : null,
      h1ProjectedTotalStd: showProj && !proj.needsH1History ? Math.round(proj.h1TotalStd * 10) / 10 : null,
      homeRestDays: proj.homeRestDays,
      awayRestDays: proj.awayRestDays,
      homeIsB2B: proj.homeIsB2B,
      awayIsB2B: proj.awayIsB2B,
      sportsbookTotal: gameTotalQuote ? Number(gameTotalQuote.line) : undefined,
      sportsbookTotalBookmaker: gameTotalQuote?.bookmaker,
      totalLean: gameTotalPick
        ? gameTotalPick.marketCode.endsWith('_OVER')
          ? 'OVER'
          : 'UNDER'
        : undefined,
      pickOutcome,
      pickOutcomeLabel,
      noPickReason: options?.noPickReason ?? null,
      storedPickSelection,
      storedPickProbability,
      storedPickTier,
    },
  };

  const writtenExplanation =
    storedExplanation || generateBasketballExplanation({ fixture, evaluation: ev });
  fixture.writtenExplanation = writtenExplanation;
  ev.writtenExplanation = writtenExplanation;
  return fixture;
}

/**
 * Loads prior + current season games from DB, warms per-league chronological models,
 * evaluates upcoming + recent window games, applies 40% slate diversity per day, and caches.
 */
export async function buildEvaluatedBasketballSlate(forceRefresh = false): Promise<EvaluatedBasketballSlate> {
  if (!forceRefresh) {
    const cached = await serverCache.get<EvaluatedBasketballSlate>(SLATE_CACHE_KEY);
    if (cached && Array.isArray(cached.fixtures)) {
      return cached;
    }
  }

  const emptyCounts: Record<BasketballLeague, { totalStored: number; windowCount: number }> = {
    NBA: { totalStored: 0, windowCount: 0 },
    NCAAB: { totalStored: 0, windowCount: 0 },
    EUROLEAGUE: { totalStored: 0, windowCount: 0 },
  };

  if (!isSupabaseConfigured || !supabase) {
    return {
      builtAt: new Date().toISOString(),
      fixtures: [],
      evaluationsById: {},
      gamesById: {},
      quotesByGameId: {},
      leagueCounts: emptyCounts,
    };
  }

  const now = new Date();
  const todayIso = now.toISOString().slice(0, 10);
  const windowStartIso = new Date(now.getTime() - 10 * 86_400_000).toISOString().slice(0, 10);
  const windowEndIso = new Date(now.getTime() + 14 * 86_400_000).toISOString().slice(0, 10);

  // Warmup starts 2 full prior seasons back (e.g. Sept 2024 for 2026-27) for regressed carryover ratings
  const warmupStartIso = new Date(Date.UTC(now.getUTCFullYear() - 2, 8, 1)).toISOString().slice(0, 10);

  const [{ data: teamRows }, { data: rawGames }, verifiedLogoMap] = await Promise.all([
    fetchAllRows<any>((from, to) =>
      supabase
        .from('bb_teams')
        .select('id, league, name, aliases, provider_ids, logo_url, logo_source')
        .order('id', { ascending: true })
        .range(from, to)
    ),
    fetchAllRows<any>((from, to) =>
      supabase
        .from('bb_games')
        .select('*')
        .gte('game_date', warmupStartIso)
        .lte('game_date', windowEndIso)
        .order('game_date', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to)
    ),
    getBasketballTeamLogoUrlMap(),
  ]);

  const teamMap = new Map<string, BbTeamRow>();
  for (const r of teamRows || []) {
    const t = parseTeamRow(r);
    teamMap.set(t.id, t);
  }

  const allGames = (rawGames || []).map(parseGameRow);
  const states: Record<BasketballLeague, LeagueBaselineState> = {
    NBA: createSeededLeagueState('NBA'),
    NCAAB: createSeededLeagueState('NCAAB'),
    EUROLEAGUE: createSeededLeagueState('EUROLEAGUE'),
  };

  // Identify display window games
  let windowGames = allGames.filter(
    (g) =>
      (g.game_date >= windowStartIso && g.game_date <= windowEndIso) ||
      g.status === 'IN_PLAY' ||
      g.status === 'PAUSED'
  );

  // If offseason / quiet period leaves very few games in [-10d..+14d], include last 60 finished games
  if (windowGames.length < 6 && allGames.length > 0) {
    const recentFinished = allGames.filter((g) => g.status === 'FINISHED').slice(-60);
    const idSet = new Set(windowGames.map((g) => g.id));
    for (const rf of recentFinished) {
      if (!idSet.has(rf.id)) windowGames.push(rf);
    }
  }

  const windowIdSet = new Set(windowGames.map((g) => g.id));

  // Fetch stored bookmaker odds snapshots for display window games
  const oddsByGameId = new Map<string, BbOddsQuote[]>();
  const windowIds = Array.from(windowIdSet);
  for (const idChunk of chunkArray(windowIds, 200)) {
    const { data: oddsRows } = await supabase
      .from('bb_odds_snapshots')
      .select('*')
      .in('game_id', idChunk);
    for (const r of oddsRows || []) {
      const q: BbOddsQuote = {
        id: String(r.id),
        game_id: String(r.game_id),
        league: r.league as BasketballLeague,
        market_category: r.market_category,
        side: r.side || 'game',
        line: Number(r.line),
        over_odds: r.over_odds !== null && r.over_odds !== undefined ? Number(r.over_odds) : null,
        under_odds: r.under_odds !== null && r.under_odds !== undefined ? Number(r.under_odds) : null,
        bookmaker: String(r.bookmaker || 'Bookmaker'),
        observed_at: String(r.observed_at || ''),
      };
      const arr = oddsByGameId.get(q.game_id) || [];
      arr.push(q);
      oddsByGameId.set(q.game_id, arr);
    }
  }

  // Replay chronologically: project BEFORE updating state on FINISHED games (zero data leakage)
  const evalMap = new Map<string, BasketballGameEvaluation>();
  const gamesById: Record<string, StoredBbGame> = {};

  for (const g of allGames) {
    const state = states[g.league];
    if (!state) continue;

    if (windowIdSet.has(g.id)) {
      const proj = projectBasketballGame(state, g);
      const homeName = teamMap.get(g.home_id)?.name || g.home_id;
      const awayName = teamMap.get(g.away_id)?.name || g.away_id;
      const ev = evaluateBasketballGameMarkets({
        gameId: g.id,
        league: g.league,
        season: g.season,
        kickoffUtc: g.kickoff_utc,
        homeName,
        awayName,
        projection: proj,
        oddsSnapshots: oddsByGameId.get(g.id) || [],
      });
      evalMap.set(g.id, ev);
      gamesById[g.id] = g;
      if (g.status === 'FINISHED') {
        updateLeagueStateWithGame(state, g, proj);
      }
    } else if (g.status === 'FINISHED') {
      updateLeagueStateWithGame(state, g);
    }
  }

  // Apply 40% slate category diversity per date on SCHEDULED games
  const scheduledByDate = new Map<string, BasketballGameEvaluation[]>();
  for (const g of windowGames) {
    if (g.status !== 'SCHEDULED') continue;
    const ev = evalMap.get(g.id);
    if (!ev) continue;
    const arr = scheduledByDate.get(g.game_date) || [];
    arr.push(ev);
    scheduledByDate.set(g.game_date, arr);
  }
  for (const [, dayEvals] of scheduledByDate.entries()) {
    const diversified = selectDiversifiedBasketballSlatePicks(dayEvals, 0.40);
    for (const d of diversified) {
      evalMap.set(d.gameId, d);
    }
  }

  const storedExplByGameId = new Map<string, WrittenMatchExplanation>();
  const storedTopRowByGameId = new Map<string, any>();
  const settlementByPickId = new Map<string, any>();
  const hiddenOrVoidedGameIds = new Set<string>();
  for (const idChunk of chunkArray(windowIds, 200)) {
    const [{ data: pickRows }, { data: settRows }] = await Promise.all([
      supabase
        .from('bb_picks')
        .select('id, game_id, market_code, market_category, line, selection, model_probability, confidence_tier, summary, reasoning_json, alternates_json, recorded_at, is_top_pick, is_hidden, voided_reason, qualification_status')
        .in('game_id', idChunk),
      supabase
        .from('bb_settlements')
        .select('pick_id, game_id, settlement_status, actual_score')
        .in('game_id', idChunk),
    ]);
    for (const sr of settRows || []) {
      if (sr?.pick_id) settlementByPickId.set(String(sr.pick_id), sr);
    }
    for (const pr of pickRows || []) {
      const gid = String(pr.game_id || '');
      if (!gid) continue;
      const isModeratedOut =
        pr.is_hidden === 1 ||
        pr.is_hidden === true ||
        pr.qualification_status === 'VOID' ||
        Boolean(pr.voided_reason);
      if (isModeratedOut) {
        if (pr.is_top_pick === 1 || pr.is_top_pick === true || pr.qualification_status === 'VOID') {
          hiddenOrVoidedGameIds.add(gid);
        }
        continue;
      }
      const g = gamesById[gid];
      const homeName = g ? (teamMap.get(g.home_id)?.name || g.home_id) : undefined;
      const awayName = g ? (teamMap.get(g.away_id)?.name || g.away_id) : undefined;
      if (pr.is_top_pick === 1 || pr.is_top_pick === true) {
        storedTopRowByGameId.set(gid, pr);
      }
      const parsed = parseStoredBasketballExplanation(pr, homeName, awayName);
      if (parsed && (!storedExplByGameId.has(gid) || pr.is_top_pick === 1 || pr.is_top_pick === true)) {
        storedExplByGameId.set(gid, parsed);
      }
    }
  }

  const fixtures: Fixture[] = [];
  const evaluationsById: Record<string, BasketballGameEvaluation> = {};

  for (const g of windowGames) {
    const ev = evalMap.get(g.id);
    if (!ev) continue;
    const storedTop = storedTopRowByGameId.get(g.id);
    const isFinalizedGame = g.status === 'FINISHED' || g.status === 'POSTPONED' || g.status === 'CANCELED';
    let noPickReason: string | null = null;

    if (hiddenOrVoidedGameIds.has(g.id)) {
      ev.topPick = null;
      for (const p of ev.picks) p.isTopPick = false;
      ev.abstentionReason = 'Pick hidden or voided by system administration.';
      noPickReason = 'Pick hidden or voided by system administration';
    } else if (storedTop) {
      reconcileBasketballEvaluationWithStoredPick(ev, storedTop);
    } else if (isFinalizedGame) {
      noPickReason = ev.needsHistory
        ? ev.abstentionReason || 'Needs history'
        : !ev.topPick
        ? 'No market cleared confidence thresholds'
        : 'No pre-tipoff pick was recorded';
      ev.topPick = null;
      for (const p of ev.picks) p.isTopPick = false;
    }

    evaluationsById[g.id] = ev;
    emptyCounts[g.league].windowCount++;
    fixtures.push(
      buildFixtureFromEvaluation(
        g,
        ev,
        teamMap.get(g.home_id),
        teamMap.get(g.away_id),
        oddsByGameId.get(g.id) || [],
        storedExplByGameId.get(g.id),
        {
          verifiedLogoMap,
          storedTopRow: storedTop,
          settlementRow: storedTop?.id ? settlementByPickId.get(String(storedTop.id)) : undefined,
          noPickReason,
        }
      )
    );
  }

  // Sort: live/today upcoming first, then upcoming ascending, then finished descending
  fixtures.sort((a, b) => {
    const aLive = a.status === 'IN_PLAY' || a.status === 'PAUSED' ? 0 : 1;
    const bLive = b.status === 'IN_PLAY' || b.status === 'PAUSED' ? 0 : 1;
    if (aLive !== bLive) return aLive - bLive;

    const aFin = a.status === 'FINISHED' ? 1 : 0;
    const bFin = b.status === 'FINISHED' ? 1 : 0;
    if (aFin !== bFin) return aFin - bFin;

    const aMs = new Date(a.kickoffTime).getTime();
    const bMs = new Date(b.kickoffTime).getTime();
    return aFin === 1 ? bMs - aMs : aMs - bMs;
  });

  // Also fetch overall stored league totals via RPC for accurate competition counts
  try {
    const { data: rpcData } = await supabase.rpc('get_bb_data_status_aggregates');
    if (rpcData && Array.isArray(rpcData.leagueSummary)) {
      for (const r of rpcData.leagueSummary) {
        const lg = r.league as BasketballLeague;
        if (emptyCounts[lg]) {
          emptyCounts[lg].totalStored = Number(r.count) || 0;
        }
      }
    }
  } catch {
    // Non-fatal
  }

  const result: EvaluatedBasketballSlate = {
    builtAt: now.toISOString(),
    fixtures,
    evaluationsById,
    gamesById,
    quotesByGameId: Object.fromEntries(oddsByGameId.entries()),
    leagueCounts: emptyCounts,
  };

  if (fixtures.length > 0 && todayIso) {
    await serverCache.set(SLATE_CACHE_KEY, result, SLATE_CACHE_TTL_SEC);
  }

  return result;
}

export async function bustBasketballSlateCache(): Promise<void> {
  await Promise.all([
    serverCache.bust(SLATE_CACHE_KEY),
    serverCache.bust('bb:fixtures:'),
  ]);
}

function normalizeLeagueFilterList(raw?: string): BasketballLeague[] | null {
  if (!raw || raw.trim().toUpperCase() === 'ALL') return null;
  const tokens = raw
    .split(',')
    .map((t) => t.trim().toUpperCase())
    .filter(Boolean);
  if (tokens.length === 0 || tokens.includes('ALL')) return null;

  const selected: BasketballLeague[] = [];
  for (const u of tokens) {
    if (u === 'NBA' || u === 'COMP_NBA') selected.push('NBA');
    else if (u === 'NCAAB' || u === 'COMP_NCAAB') selected.push('NCAAB');
    else if (u === 'EUROLEAGUE' || u === 'COMP_EUROLEAGUE') selected.push('EUROLEAGUE');
    else return []; // Strictly reject invalid/non-basketball competition filter instead of falling back
  }
  return Array.from(new Set(selected));
}

function safeJsonParse<T = any>(raw: unknown, fallback: T): T {
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return fallback;
    try {
      return JSON.parse(trimmed) as T;
    } catch {
      return fallback;
    }
  }
  if (typeof raw === 'object') return raw as T;
  return fallback;
}

async function computeRealProjectionsForGames(
  targetGames: StoredBbGame[]
): Promise<Map<string, GameProjection>> {
  const projMap = new Map<string, GameProjection>();
  if (!isSupabaseConfigured || !supabase || targetGames.length === 0) {
    return projMap;
  }

  const leagues = Array.from(new Set(targetGames.map((g) => g.league)));
  let maxDate = targetGames[0].game_date;
  for (const g of targetGames) {
    if (g.game_date > maxDate) maxDate = g.game_date;
  }
  const maxDateObj = new Date(`${maxDate}T00:00:00Z`);
  const warmupStartIso = Number.isNaN(maxDateObj.getTime())
    ? new Date(Date.UTC(new Date().getUTCFullYear() - 2, 8, 1)).toISOString().slice(0, 10)
    : new Date(Date.UTC(maxDateObj.getUTCFullYear() - 2, 8, 1)).toISOString().slice(0, 10);

  const { data: rawWarmup } = await fetchAllRows<any>((from, to) => {
    let q = supabase!
      .from('bb_games')
      .select('id, league, season, game_date, kickoff_utc, home_id, away_id, neutral, status, home_pts, away_pts, h1_home, h1_away, ot_periods, q_scores')
      .eq('status', 'FINISHED')
      .gte('game_date', warmupStartIso)
      .lte('game_date', maxDate)
      .order('game_date', { ascending: true })
      .order('kickoff_utc', { ascending: true })
      .order('id', { ascending: true })
      .range(from, to);
    if (leagues.length === 1) q = q.eq('league', leagues[0]);
    else q = q.in('league', leagues);
    return q;
  });

  const states = new Map<BasketballLeague, LeagueBaselineState>();
  for (const lg of leagues) {
    states.set(lg, createSeededLeagueState(lg));
  }

  const targetIds = new Set(targetGames.map((g) => g.id));
  const finishedWarmup = (rawWarmup || []).map(parseGameRow);
  for (const wg of finishedWarmup) {
    const state = states.get(wg.league);
    if (!state) continue;
    if (targetIds.has(wg.id)) {
      const preProj = projectBasketballGame(state, wg);
      projMap.set(wg.id, preProj);
      updateLeagueStateWithGame(state, wg, preProj);
    } else {
      updateLeagueStateWithGame(state, wg);
    }
  }

  for (const tg of targetGames) {
    if (!projMap.has(tg.id)) {
      const state = states.get(tg.league) || createSeededLeagueState(tg.league);
      projMap.set(tg.id, projectBasketballGame(state, tg));
    }
  }

  return projMap;
}

function buildStoredBasketballEvaluation(params: {
  game: StoredBbGame;
  homeTeam: BbTeamRow | undefined;
  awayTeam: BbTeamRow | undefined;
  pickRows: any[];
  quotes: BbOddsQuote[];
  projection: GameProjection;
  settlementRows?: any[];
  verifiedLogoMap?: Map<string, string>;
}): {
  fixture: Fixture;
  evaluation: BasketballGameEvaluation;
} {
  const { game, homeTeam, awayTeam, pickRows, quotes, projection, settlementRows = [], verifiedLogoMap } = params;
  const comp = BASKETBALL_COMPETITIONS[game.league];
  const uiHome = toUiTeam(homeTeam, game.home_id, comp.id, game.league, verifiedLogoMap);
  const uiAway = toUiTeam(awayTeam, game.away_id, comp.id, game.league, verifiedLogoMap);

  const activePickRows = pickRows.filter(
    (pr) => !(pr.is_hidden === 1 || pr.is_hidden === true || pr.qualification_status === 'VOID' || Boolean(pr.voided_reason))
  );
  const voidedRow = pickRows.find(
    (pr) =>
      (pr.is_top_pick === 1 || pr.is_top_pick === true || pr.qualification_status === 'VOID') &&
      (pr.is_hidden === 1 || pr.is_hidden === true || pr.qualification_status === 'VOID' || Boolean(pr.voided_reason))
  );
  const hasModeratedVoid = Boolean(voidedRow);

  const topRow =
    activePickRows.find((pr) => pr.is_top_pick === 1 || pr.is_top_pick === true) ||
    activePickRows[0] ||
    null;

  const isFinalizedGame = game.status === 'FINISHED' || game.status === 'POSTPONED' || game.status === 'CANCELED';

  // Case 1: Precomputed stored picks exist in bb_picks
  if (activePickRows.length > 0 && topRow && !hasModeratedVoid) {
    const candidates: BasketballGameEvaluation['picks'] = [];
    for (const pr of activePickRows) {
      const code = String(pr.market_code || '');
      const cat = String(pr.market_category || 'game_total') as BasketballMarketCategory;
      const prEv = safeJsonParse<Record<string, any>>(pr.evidence_json, {});
      const side: 'game' | 'home' | 'away' =
        prEv?.side === 'home' || prEv?.side === 'away' || prEv?.side === 'game'
          ? prEv.side
          : cat === 'home_total' || /HOME/i.test(code)
          ? 'home'
          : cat === 'away_total' || /AWAY/i.test(code)
          ? 'away'
          : 'game';
      const resolved = resolveBasketballMarketLabelAndScope({
        marketCode: code,
        marketCategory: cat,
        side,
        rawSelection: String(pr.selection || ''),
        line: Number(pr.line ?? 0),
        homeTeam: uiHome.name,
        awayTeam: uiAway.name,
      });
      const calProbNum = Number(pr.model_probability ?? 0.5);
      const projStdNum = Number(pr.projected_std ?? projection.gameTotalStd);
      const passedGate = Boolean(prEv?.passedBaselineGate ?? true);
      const tier = String(pr.confidence_tier || 'MODERATE') as any;
      candidates.push({
        gameId: game.id,
        league: game.league,
        season: game.season,
        kickoffUtc: game.kickoff_utc,
        marketCode: code as any,
        marketCategory: cat,
        marketScope: resolved.marketScope,
        side,
        selection: resolved.selection || String(pr.selection || ''),
        line: Number(pr.line ?? 0),
        projectedMean: Number(pr.projected_mean ?? projection.gameTotalMean),
        projectedStd: projStdNum,
        intervalPts:
          typeof prEv?.intervalPts === 'number'
            ? prEv.intervalPts
            : Math.round(1.6449 * projStdNum * 10) / 10,
        probIntervalPct:
          typeof prEv?.probIntervalPct === 'number' ? prEv.probIntervalPct : 4.5,
        rawProbability: Number(pr.raw_probability ?? calProbNum),
        calibratedProbability: calProbNum,
        calibratorType: typeof prEv?.calibratorType === 'string' ? prEv.calibratorType : undefined,
        calibratorVersion: typeof prEv?.calibratorVersion === 'string' ? prEv.calibratorVersion : undefined,
        fairOdds:
          typeof prEv?.fairOdds === 'number'
            ? prEv.fairOdds
            : Math.round((1 / Math.max(0.01, Math.min(0.99, calProbNum))) * 100) / 100,
        marketOdds: pr.market_odds !== null && pr.market_odds !== undefined ? Number(pr.market_odds) : null,
        impliedProbability: pr.implied_probability !== null && pr.implied_probability !== undefined ? Number(pr.implied_probability) : null,
        expectedValue: pr.expected_value !== null && pr.expected_value !== undefined ? Number(pr.expected_value) : null,
        isModelLine: Boolean(pr.is_model_line === 1 || pr.is_model_line === true || pr.market_odds === null),
        priceSource: String(pr.price_source || 'Fair odds (no live price)'),
        tier,
        modelConfidence: String(pr.model_confidence || 'MODERATE') as any,
        qualificationStatus: String(pr.qualification_status || 'QUALIFIED_PROBABILITY') as any,
        passedBaselineGate: passedGate,
        isExperimental: !passedGate,
        isTopPick: Boolean(pr === topRow),
        evidenceLine: String(prEv?.evidenceLine || pr.summary || ''),
        abstainReason: null,
      });
    }

    const topCandidate = candidates.find((c) => c.isTopPick) || candidates[0] || null;
    const storedExpl = parseStoredBasketballExplanation(topRow, uiHome.name, uiAway.name);
    const matchingSettlement =
      settlementRows.find((s) => String(s.pick_id) === String(topRow.id)) || settlementRows[0];

    const evaluation: BasketballGameEvaluation = {
      gameId: game.id,
      league: game.league,
      projection,
      needsHistory: projection.needsHistory,
      isEarlySeason: projection.isEarlySeason,
      earlySeasonLabel: projection.earlySeasonLabel,
      abstentionReason: projection.needsHistory ? projection.abstentionReason : null,
      topPick: topCandidate,
      picks: candidates,
      writtenExplanation: storedExpl,
    };

    const fixture = buildFixtureFromEvaluation(
      game,
      evaluation,
      homeTeam,
      awayTeam,
      quotes,
      storedExpl,
      {
        verifiedLogoMap,
        storedTopRow: topRow,
        settlementRow: matchingSettlement,
      }
    );
    return { fixture, evaluation };
  }

  // Case 2: No active stored pick in bb_picks (or moderated void) — evaluate strictly from REAL prior game projection
  const evaluated = evaluateBasketballGameMarkets({
    gameId: game.id,
    league: game.league,
    season: game.season,
    kickoffUtc: game.kickoff_utc,
    homeName: uiHome.name,
    awayName: uiAway.name,
    projection,
    oddsSnapshots: quotes,
  });

  let noPickReason: string | null = null;
  if (hasModeratedVoid) {
    evaluated.topPick = null;
    evaluated.picks = [];
    evaluated.abstentionReason =
      voidedRow?.voided_reason
        ? String(voidedRow.voided_reason)
        : 'Pick hidden or voided by system administration.';
    noPickReason = evaluated.abstentionReason;
  } else if (isFinalizedGame) {
    if (game.status === 'POSTPONED' || game.status === 'CANCELED') {
      noPickReason = `Game ${game.status.toLowerCase()}`;
    } else if (projection.needsHistory) {
      noPickReason = projection.abstentionReason || 'Needs history';
    } else if (!evaluated.topPick || evaluated.picks.length === 0) {
      noPickReason = 'No market cleared pre-tipoff confidence thresholds';
    } else {
      noPickReason = 'No pre-tipoff pick was recorded';
    }
    evaluated.topPick = null;
    evaluated.picks = [];
  } else if (projection.needsHistory) {
    noPickReason = projection.abstentionReason || 'Needs history';
  }

  const fixture = buildFixtureFromEvaluation(
    game,
    evaluated,
    homeTeam,
    awayTeam,
    quotes,
    undefined,
    {
      verifiedLogoMap,
      noPickReason,
    }
  );
  return { fixture, evaluation: evaluated };
}

function resolveBasketballGameDateRange(
  day?: string,
  timeZone?: string,
  now: Date = new Date()
): {
  mode: 'exact' | 'weekend' | 'window';
  startDate: string;
  endDate: string;
  paddedStartDate: string;
  paddedEndDate: string;
  todayIso: string;
  tomorrowIso: string;
  timeZone: string;
} {
  const tz = sanitizeTimeZone(timeZone);
  const todayIso = formatDateInTimeZone(now, tz);
  const tomorrowIso = addDaysToIsoDate(todayIso, 1);
  const windowStartIso = addDaysToIsoDate(todayIso, -10);
  const windowEndIso = addDaysToIsoDate(todayIso, 14);

  const build = (mode: 'exact' | 'weekend' | 'window', startDate: string, endDate: string) => ({
    mode,
    startDate,
    endDate,
    // Pad SQL game_date bounds by ±2 days so timezone shifts between kickoff_utc and game_date are never dropped before matchesBasketballFilters runs
    paddedStartDate: addDaysToIsoDate(startDate, -2),
    paddedEndDate: addDaysToIsoDate(endDate, 2),
    todayIso,
    tomorrowIso,
    timeZone: tz,
  });

  if (!day || day.trim().toUpperCase() === 'ALL') {
    return build('window', windowStartIso, windowEndIso);
  }
  const lower = day.trim().toLowerCase();
  if (lower === 'today') {
    return build('exact', todayIso, todayIso);
  }
  if (lower === 'tomorrow') {
    return build('exact', tomorrowIso, tomorrowIso);
  }
  const parsedDates = parseSelectedDatesParam(lower, tz, now);
  if (parsedDates.length > 0) {
    return build(
      parsedDates.length === 1 ? 'exact' : 'window',
      parsedDates[0],
      parsedDates[parsedDates.length - 1]
    );
  }
  if (lower === 'weekend') {
    return build('weekend', windowStartIso, windowEndIso);
  }
  return build('window', windowStartIso, windowEndIso);
}

function buildBbGameSearchTerms(
  league: string,
  homeId: string,
  awayId: string
): string[] {
  const homeName = resolveBasketballTeamDisplayName(homeId);
  const awayName = resolveBasketballTeamDisplayName(awayId);
  const lgKey = String(league || '').trim().toUpperCase() as BasketballLeague;
  const compName = BASKETBALL_COMPETITIONS[lgKey]?.name || lgKey;
  return [homeName, awayName, homeId, awayId, lgKey, compName];
}

export async function getBasketballFixturesAndEvaluations(options?: {
  league?: string;
  competitionId?: string;
  status?: string;
  day?: string;
  view?: 'main' | 'results';
  page?: number;
  limit?: number;
  timeZone?: string;
  searchQuery?: string;
}): Promise<{
  fixtures: Fixture[];
  evaluationsById: Record<string, BasketballGameEvaluation>;
  gamesById: Record<string, StoredBbGame>;
  lastUpdated: string;
  lastSyncTimestamp: string | null;
  liveDataAvailable: boolean;
  isDelayed: boolean;
  staleLimitMinutes: number;
  error?: string;
  failedProvider?: string;
  season: string;
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  hasMore: boolean;
  nextGameDate?: string | null;
}> {
  const leagueFilterList = normalizeLeagueFilterList(options?.competitionId || options?.league);
  const safePage = Math.max(1, Math.floor(Number(options?.page) || 1));
  const hasLimit = typeof options?.limit === 'number' && Number.isFinite(options.limit) && options.limit > 0;
  const safeLimit = hasLimit ? Math.min(200, Math.max(1, Math.floor(options!.limit!))) : 0;

  const normLeagues = leagueFilterList === null ? 'ALL' : leagueFilterList.length === 0 ? 'NONE' : [...leagueFilterList].sort().join(',');
  const normStatus = options?.status && options.status !== 'ALL' ? options.status.trim().toUpperCase() : 'ALL';
  const normDay = options?.day && options.day !== 'ALL' ? options.day.trim().toLowerCase() : 'ALL';
  const normView = options?.view === 'main' || options?.view === 'results' ? options.view : 'all';
  const tz = sanitizeTimeZone(options?.timeZone);
  const normSearch = String(options?.searchQuery || '').trim().toLowerCase();
  const cacheKey = `bb:fixtures:${normLeagues}:${normStatus}:${normDay}:${normView}:${tz}:${normSearch}:p${safePage}:l${safeLimit}`;

  const cachedOut = await serverCache.get<any>(cacheKey);
  if (cachedOut) {
    return cachedOut;
  }

  const now = new Date();
  const syncState = await getProviderSyncState('basketball');
  const dateRange = resolveBasketballGameDateRange(normDay === 'ALL' ? undefined : normDay, tz, now);

  const lookupNextGameDate = async (): Promise<string | null> => {
    if (!isSupabaseConfigured || !supabase) return null;
    try {
      const afterDate =
        dateRange.mode === 'exact' && dateRange.endDate >= dateRange.todayIso
          ? dateRange.endDate
          : dateRange.todayIso;

      const findNextForLeagues = async (leagues: string[] | null): Promise<string | null> => {
        const queryBatch = async (strictlyAfter: boolean): Promise<string | null> => {
          let nq = supabase!
            .from('bb_games')
            .select('game_date, kickoff_utc')
            .in('status', ['SCHEDULED', 'TIMED', 'IN_PLAY', 'PAUSED'])
            .order('game_date', { ascending: true })
            .order('kickoff_utc', { ascending: true })
            .range(0, strictlyAfter ? 49 : 299);
          nq = strictlyAfter ? nq.gt('game_date', afterDate) : nq.gte('game_date', afterDate);
          if (leagues && leagues.length > 0) {
            if (leagues.length === 1) nq = nq.eq('league', leagues[0]);
            else nq = nq.in('league', leagues);
          }
          const { data: nextRows } = (await nq) as {
            data: Array<{ game_date?: string; kickoff_utc?: string }> | null;
          };
          const candidates: string[] = [];
          for (const row of nextRows || []) {
            const kickoffRaw = row.kickoff_utc
              ? String(row.kickoff_utc)
              : row.game_date
              ? `${String(row.game_date).slice(0, 10)}T19:00:00Z`
              : '';
            const ts = Date.parse(kickoffRaw);
            if (!Number.isFinite(ts)) continue;
            const localDate = formatDateInTimeZone(new Date(ts), tz);
            if (localDate > afterDate) {
              candidates.push(localDate);
            }
          }
          if (candidates.length > 0) {
            candidates.sort();
            return candidates[0];
          }
          return null;
        };

        // First scan game_date >= afterDate to catch timezone-rollover games, then fall back to strictly > afterDate
        return (await queryBatch(false)) || (await queryBatch(true));
      };

      const directNext = await findNextForLeagues(leagueFilterList);
      if (directNext) return directNext;

      // If a specific league had no upcoming games, fall back to any league's next scheduled game
      if (leagueFilterList && leagueFilterList.length > 0) {
        return await findNextForLeagues(null);
      }
    } catch {
      // non-fatal
    }
    return null;
  };

  const emptyResponse = async (msg?: string) => {
    const newestTs = syncState?.lastSuccessAt || new Date().toISOString();
    const nextGameDate = await lookupNextGameDate();
    return {
      fixtures: [],
      evaluationsById: {},
      gamesById: {},
      lastUpdated: formatUtcTimeStamp(syncState?.lastSuccessAt || newestTs),
      lastSyncTimestamp: syncState?.lastSuccessAt || null,
      liveDataAvailable: false,
      isDelayed: true,
      staleLimitMinutes: FIXTURE_STALE_LIMIT_MINUTES,
      error: msg,
      failedProvider: syncState?.status === 'ERROR' ? syncState.providerName : undefined,
      season: CURRENT_BASKETBALL_SEASON,
      total: 0,
      page: safePage,
      limit: safeLimit || 50,
      totalPages: 1,
      hasMore: false,
      nextGameDate,
    };
  };

  if (!isSupabaseConfigured || !supabase || (leagueFilterList !== null && leagueFilterList.length === 0)) {
    return emptyResponse(leagueFilterList !== null && leagueFilterList.length === 0 ? undefined : 'Database unconfigured');
  }

  const cutoff24hIso = new Date(now.getTime() - 86_400_000).toISOString();
  const competitionIdsForFilter =
    leagueFilterList && leagueFilterList.length > 0
      ? leagueFilterList.map((lg) => normalizeBasketballLeagueToCompId(lg))
      : null;

  const sortAsc = normView !== 'results';
  const { data: fetchedRows, error } = await fetchAllRows<any>((from, to) => {
    let q = supabase!
      .from('bb_games')
      .select('*')
      .order('game_date', { ascending: sortAsc })
      .order('kickoff_utc', { ascending: sortAsc })
      .order('id', { ascending: sortAsc })
      .range(from, to);

    if (leagueFilterList && leagueFilterList.length > 0) {
      if (leagueFilterList.length === 1) q = q.eq('league', leagueFilterList[0]);
      else q = q.in('league', leagueFilterList);
    }
    if (normView !== 'results') {
      q = q.gte('game_date', dateRange.paddedStartDate).lte('game_date', dateRange.paddedEndDate);
    } else {
      q = q.lt('kickoff_utc', cutoff24hIso);
    }
    return q;
  });

  const filteredRows =
    !error && Array.isArray(fetchedRows)
      ? fetchedRows.filter((r: any) => {
          const compId = normalizeBasketballLeagueToCompId(r.league);
          if (!compId) return false;
          const kickoff = r.kickoff_utc
            ? String(r.kickoff_utc)
            : r.game_date
            ? `${String(r.game_date).slice(0, 10)}T19:00:00Z`
            : null;
          return matchesBasketballFilters(
            {
              id: String(r.id),
              competitionId: compId,
              kickoffTime: kickoff,
              status: r.status,
              searchTerms: normSearch
                ? buildBbGameSearchTerms(r.league, r.home_id, r.away_id)
                : undefined,
            },
            {
              competitionIds: competitionIdsForFilter,
              day: normDay === 'ALL' ? 'ALL' : normDay,
              status: normStatus,
              view: normView,
              searchQuery: normSearch,
              timeZone: tz,
              now,
            }
          );
        })
      : [];

  // Sort consistently before pagination: live -> upcoming (asc) -> finished (desc)
  filteredRows.sort((a: any, b: any) => {
    const aStatus = String(a.status || 'SCHEDULED').toUpperCase();
    const bStatus = String(b.status || 'SCHEDULED').toUpperCase();
    const aLive = aStatus === 'IN_PLAY' || aStatus === 'PAUSED' ? 0 : 1;
    const bLive = bStatus === 'IN_PLAY' || bStatus === 'PAUSED' ? 0 : 1;
    if (aLive !== bLive) return aLive - bLive;

    const aFin = aStatus === 'FINISHED' ? 1 : 0;
    const bFin = bStatus === 'FINISHED' ? 1 : 0;
    if (aFin !== bFin) return aFin - bFin;

    const aMs = Date.parse(a.kickoff_utc || `${String(a.game_date).slice(0, 10)}T19:00:00Z`) || 0;
    const bMs = Date.parse(b.kickoff_utc || `${String(b.game_date).slice(0, 10)}T19:00:00Z`) || 0;
    return aFin === 1 ? bMs - aMs : aMs - bMs;
  });

  let totalCount = filteredRows.length;
  let rawGames: any[] = hasLimit
    ? filteredRows.slice((safePage - 1) * safeLimit, safePage * safeLimit)
    : filteredRows.slice(0, 150);

  // Offseason / quiet window fallback when ALL day filter yields 0 games in [-10d..+14d]
  if (rawGames.length === 0 && totalCount === 0 && normDay === 'ALL' && normView !== 'main') {
    const fallbackCap = hasLimit ? safeLimit : 60;
    const offset = hasLimit ? (safePage - 1) * safeLimit : 0;
    let fq = supabase
      .from('bb_games')
      .select('*', { count: 'exact' })
      .eq('status', 'FINISHED')
      .order('game_date', { ascending: false })
      .order('id', { ascending: false })
      .range(offset, offset + fallbackCap - 1);
    if (normView === 'results') {
      fq = fq.lt('kickoff_utc', cutoff24hIso);
    }
    if (leagueFilterList && leagueFilterList.length > 0) {
      fq = leagueFilterList.length === 1 ? fq.eq('league', leagueFilterList[0]) : fq.in('league', leagueFilterList);
    }
    const { data: fData, count: fCount } = (await fq) as { data: any[] | null; count: number | null };
    if (Array.isArray(fData) && fData.length > 0) {
      rawGames = fData;
      totalCount = typeof fCount === 'number' ? Math.min(fCount, 60) : fData.length;
    }
  }

  const pageGames: StoredBbGame[] = rawGames.map(parseGameRow);
  const teamIds = Array.from(new Set(pageGames.flatMap((g) => [g.home_id, g.away_id]).filter(Boolean)));
  const gameIds = pageGames.map((g) => g.id).filter(Boolean);

  const teamMap = new Map<string, BbTeamRow>();
  const picksByGameId = new Map<string, any[]>();
  const oddsByGameId = new Map<string, BbOddsQuote[]>();
  const settlementsByGameId = new Map<string, any[]>();
  let projectionsMap = new Map<string, GameProjection>();
  let verifiedLogoMap = new Map<string, string>();

  if (gameIds.length > 0) {
    const teamQueries = chunkArray(teamIds, 200).map((chunk) =>
      supabase!
        .from('bb_teams')
        .select('id, league, name, aliases, provider_ids, logo_url, logo_source')
        .in('id', chunk)
    );
    const pickQueries = chunkArray(gameIds, 200).map((chunk) =>
      supabase!
        .from('bb_picks')
        .select(
          'id, game_id, league, season, market_code, market_category, line, selection, projected_mean, projected_std, raw_probability, model_probability, market_odds, implied_probability, expected_value, model_confidence, confidence_tier, qualification_status, is_top_pick, is_model_line, price_source, evidence_json, summary, reasoning_json, alternates_json, recorded_at, is_hidden, voided_reason'
        )
        .in('game_id', chunk)
    );
    const oddsQueries = chunkArray(gameIds, 200).map((chunk) =>
      supabase!.from('bb_odds_snapshots').select('*').in('game_id', chunk)
    );
    const settlementQueries = chunkArray(gameIds, 200).map((chunk) =>
      supabase!.from('bb_settlements').select('pick_id, game_id, settlement_status, actual_score').in('game_id', chunk)
    );

    const [teamResults, pickResults, oddsResults, settlementResults, computedProjMap, logoMap] =
      await Promise.all([
        Promise.all(teamQueries),
        Promise.all(pickQueries),
        Promise.all(oddsQueries),
        Promise.all(settlementQueries),
        computeRealProjectionsForGames(pageGames),
        getBasketballTeamLogoUrlMap(),
      ]);

    projectionsMap = computedProjMap;
    verifiedLogoMap = logoMap;

    for (const res of teamResults) {
      for (const r of res.data || []) {
        const t = parseTeamRow(r);
        teamMap.set(t.id, t);
      }
    }
    for (const res of pickResults) {
      for (const pr of res.data || []) {
        const gid = String(pr.game_id || '');
        if (!gid) continue;
        const arr = picksByGameId.get(gid) || [];
        arr.push(pr);
        picksByGameId.set(gid, arr);
      }
    }
    for (const res of settlementResults) {
      for (const sr of res.data || []) {
        const gid = String(sr.game_id || '');
        if (!gid) continue;
        const arr = settlementsByGameId.get(gid) || [];
        arr.push(sr);
        settlementsByGameId.set(gid, arr);
      }
    }
    for (const res of oddsResults) {
      for (const r of res.data || []) {
        const gid = String(r.game_id || '');
        if (!gid) continue;
        const q: BbOddsQuote = {
          id: String(r.id),
          game_id: gid,
          league: r.league as BasketballLeague,
          market_category: r.market_category,
          side: r.side || 'game',
          line: Number(r.line),
          over_odds: r.over_odds !== null && r.over_odds !== undefined ? Number(r.over_odds) : null,
          under_odds: r.under_odds !== null && r.under_odds !== undefined ? Number(r.under_odds) : null,
          bookmaker: String(r.bookmaker || 'Bookmaker'),
          observed_at: String(r.observed_at || ''),
        };
        const arr = oddsByGameId.get(gid) || [];
        arr.push(q);
        oddsByGameId.set(gid, arr);
      }
    }
  }

  const fixtures: Fixture[] = [];
  const evaluationsById: Record<string, BasketballGameEvaluation> = {};
  const gamesById: Record<string, StoredBbGame> = {};

  for (const g of pageGames) {
    const realProj =
      projectionsMap.get(g.id) || projectBasketballGame(createSeededLeagueState(g.league), g);
    const built = buildStoredBasketballEvaluation({
      game: g,
      homeTeam: teamMap.get(g.home_id),
      awayTeam: teamMap.get(g.away_id),
      pickRows: picksByGameId.get(g.id) || [],
      quotes: oddsByGameId.get(g.id) || [],
      projection: realProj,
      settlementRows: settlementsByGameId.get(g.id) || [],
      verifiedLogoMap,
    });
    fixtures.push(built.fixture);
    evaluationsById[g.id] = built.evaluation;
    gamesById[g.id] = g;
  }

  fixtures.sort((a, b) => {
    const aLive = a.status === 'IN_PLAY' || a.status === 'PAUSED' ? 0 : 1;
    const bLive = b.status === 'IN_PLAY' || b.status === 'PAUSED' ? 0 : 1;
    if (aLive !== bLive) return aLive - bLive;

    const aFin = a.status === 'FINISHED' ? 1 : 0;
    const bFin = b.status === 'FINISHED' ? 1 : 0;
    if (aFin !== bFin) return aFin - bFin;

    const aMs = new Date(a.kickoffTime).getTime();
    const bMs = new Date(b.kickoffTime).getTime();
    return aFin === 1 ? bMs - aMs : aMs - bMs;
  });

  const newestTs = syncState?.lastSuccessAt || fixtures[0]?.dataFreshness || null;
  const ageMinutes = newestTs ? Math.max(0, Math.round((Date.now() - Date.parse(newestTs)) / 60000)) : null;
  const hasAnyStored = totalCount > 0 || fixtures.length > 0;
  const isDelayed =
    !hasAnyStored ||
    (syncState?.lastSuccessAt !== null && ageMinutes !== null && ageMinutes > FIXTURE_STALE_LIMIT_MINUTES);

  const nextGameDate = !hasAnyStored ? await lookupNextGameDate() : null;
  const effLimit = safeLimit > 0 ? safeLimit : Math.max(1, totalCount);
  const out = {
    fixtures,
    evaluationsById,
    gamesById,
    lastUpdated: formatUtcTimeStamp(newestTs),
    lastSyncTimestamp: syncState?.lastSuccessAt || newestTs,
    liveDataAvailable: hasAnyStored,
    isDelayed,
    staleLimitMinutes: FIXTURE_STALE_LIMIT_MINUTES,
    error:
      isDelayed && (syncState?.status === 'ERROR' || !hasAnyStored)
        ? `Basketball data unavailable or stale beyond ${FIXTURE_STALE_LIMIT_MINUTES}m. Last updated ${formatUtcTimeStamp(newestTs)}.`
        : undefined,
    failedProvider: isDelayed && syncState?.status === 'ERROR' ? syncState.providerName : undefined,
    season: CURRENT_BASKETBALL_SEASON,
    total: totalCount,
    page: safePage,
    limit: safeLimit > 0 ? safeLimit : effLimit,
    totalPages: Math.max(1, Math.ceil(totalCount / effLimit)),
    hasMore: safeLimit > 0 ? safePage * safeLimit < totalCount : false,
    nextGameDate,
  };

  if (hasAnyStored && !out.error) {
    await serverCache.set(cacheKey, out, 120);
  }
  return out;
}

export async function getBasketballFixtureByIdFromDb(gameId: string): Promise<{
  fixture: Fixture;
  evaluation: BasketballGameEvaluation;
  game: StoredBbGame;
} | null> {
  if (!isSupabaseConfigured || !supabase) return null;

  const { data: rows } = await supabase.from('bb_games').select('*').eq('id', gameId).limit(1);
  if (!Array.isArray(rows) || rows.length === 0) return null;
  const game = parseGameRow(rows[0]);

  const [{ data: teamRows }, { data: oddsRows }, { data: pickRows }, { data: settlementRows }, projectionsMap, verifiedLogoMap] =
    await Promise.all([
      supabase
        .from('bb_teams')
        .select('id, league, name, aliases, provider_ids, logo_url, logo_source')
        .in('id', [game.home_id, game.away_id]),
      supabase.from('bb_odds_snapshots').select('*').eq('game_id', game.id),
      supabase
        .from('bb_picks')
        .select('id, game_id, league, season, market_code, market_category, line, selection, projected_mean, projected_std, raw_probability, model_probability, market_odds, implied_probability, expected_value, model_confidence, confidence_tier, qualification_status, is_top_pick, is_model_line, price_source, evidence_json, summary, reasoning_json, alternates_json, recorded_at, is_hidden, voided_reason')
        .eq('game_id', game.id),
      supabase
        .from('bb_settlements')
        .select('pick_id, game_id, settlement_status, actual_score')
        .eq('game_id', game.id),
      computeRealProjectionsForGames([game]),
      getBasketballTeamLogoUrlMap(),
    ]);

  const teamMap = new Map<string, BbTeamRow>();
  for (const r of teamRows || []) {
    const t = parseTeamRow(r);
    teamMap.set(t.id, t);
  }

  const quotes: BbOddsQuote[] = (oddsRows || []).map((r: any) => ({
    id: String(r.id),
    game_id: String(r.game_id),
    league: r.league as BasketballLeague,
    market_category: r.market_category,
    side: r.side || 'game',
    line: Number(r.line),
    over_odds: r.over_odds !== null && r.over_odds !== undefined ? Number(r.over_odds) : null,
    under_odds: r.under_odds !== null && r.under_odds !== undefined ? Number(r.under_odds) : null,
    bookmaker: String(r.bookmaker || 'Bookmaker'),
    observed_at: String(r.observed_at || ''),
  }));

  const realProj =
    projectionsMap.get(game.id) || projectBasketballGame(createSeededLeagueState(game.league), game);
  const built = buildStoredBasketballEvaluation({
    game,
    homeTeam: teamMap.get(game.home_id),
    awayTeam: teamMap.get(game.away_id),
    pickRows: pickRows || [],
    quotes,
    projection: realProj,
    settlementRows: settlementRows || [],
    verifiedLogoMap,
  });

  return {
    fixture: built.fixture,
    evaluation: built.evaluation,
    game,
  };
}

export async function getBasketballCompetitionsSummary(
  day?: string,
  options?: {
    includeEmpty?: boolean;
    status?: string;
    view?: 'main' | 'results' | 'all';
    timeZone?: string;
    searchQuery?: string;
    selectedCompetitionIds?: string[];
  }
) {
  const { getCanonicalCompetition, loadCanonicalCompetitionCatalog } = await import('@/lib/data/canonicalCompetitions');
  const canonicalCatalog = await loadCanonicalCompetitionCatalog('basketball');
  const unmappedFixtures: Array<{
    id: string;
    providerId: string | null;
    homeTeamName: string;
    awayTeamName: string;
    rawCompetitionId: string | null;
    rawCompetitionCode: string | null;
    source: string;
    kickoffTime: string | null;
    reason: string;
  }> = [];

  const windowCountByLeague: Record<BasketballLeague, number> = {
    NBA: 0,
    NCAAB: 0,
    EUROLEAGUE: 0,
  };
  const totalStoredByLeague: Record<BasketballLeague, number> = {
    NBA: 0,
    NCAAB: 0,
    EUROLEAGUE: 0,
  };
  const countsByDate: Record<string, number> = {};

  const now = new Date();
  const tz = sanitizeTimeZone(options?.timeZone);
  const normDay = day && day.trim().toUpperCase() !== 'ALL' ? day.trim().toLowerCase() : 'ALL';
  const normStatus = options?.status && options.status !== 'ALL' ? options.status.trim().toUpperCase() : 'ALL';
  const normView: 'main' | 'results' | 'all' =
    options?.view === 'main' || options?.view === 'results' ? options.view : 'all';
  const normSearch = String(options?.searchQuery || '').trim().toLowerCase();
  const selectedCompSet =
    Array.isArray(options?.selectedCompetitionIds) && options!.selectedCompetitionIds.length > 0
      ? new Set(options!.selectedCompetitionIds.map((c) => normalizeBasketballLeagueToCompId(c)))
      : null;
  const dateRange = resolveBasketballGameDateRange(normDay === 'ALL' ? undefined : normDay, tz, now);
  // Always widen the bb_games read slightly to populate countsByDate for date chips & calendar dots
  const wideStart = dateRange.paddedStartDate < addDaysToIsoDate(dateRange.todayIso, -10)
    ? dateRange.paddedStartDate
    : addDaysToIsoDate(dateRange.todayIso, -10);
  const wideEnd = dateRange.paddedEndDate > addDaysToIsoDate(dateRange.todayIso, 14)
    ? dateRange.paddedEndDate
    : addDaysToIsoDate(dateRange.todayIso, 14);
  const cutoff24hIso = new Date(now.getTime() - 86_400_000).toISOString();

  if (isSupabaseConfigured && supabase) {
    try {
      const [{ data: rawBb }, rpcRes] = await Promise.all([
        fetchAllRows<any>((from, to) => {
          let q = supabase!
            .from('bb_games')
            .select('id, league, game_date, kickoff_utc, status, home_id, away_id, source')
            .order('id', { ascending: true })
            .range(from, to);
          if (normView !== 'results') {
            q = q.gte('game_date', wideStart).lte('game_date', wideEnd);
          } else {
            q = q.lt('kickoff_utc', cutoff24hIso);
          }
          return q;
        }),
        Promise.resolve(supabase.rpc('get_bb_data_status_aggregates')).catch(() => ({ data: null })),
      ]);

      const rpcData = (rpcRes as any)?.data;
      if (rpcData && Array.isArray(rpcData.leagueSummary)) {
        for (const r of rpcData.leagueSummary) {
          const lg = r.league as BasketballLeague;
          if (lg in totalStoredByLeague) {
            totalStoredByLeague[lg] = Number(r.count) || 0;
          }
        }
      }

      for (const r of rawBb || []) {
        const rawLeague = String(r.league || '').trim();
        const mapped = getCanonicalCompetition(rawLeague);
        if (!mapped || (mapped.sport || 'football') !== 'basketball') {
          unmappedFixtures.push({
            id: String(r.id || 'unknown'),
            providerId: r.id ? String(r.id) : null,
            homeTeamName: String(r.home_id || 'Unknown Home'),
            awayTeamName: String(r.away_id || 'Unknown Away'),
            rawCompetitionId: null,
            rawCompetitionCode: rawLeague || null,
            source: String(r.source || 'db:bb_games'),
            kickoffTime: r.kickoff_utc ? String(r.kickoff_utc) : r.game_date ? `${String(r.game_date).slice(0, 10)}T19:00:00Z` : null,
            reason: rawLeague ? `Unmapped basketball league "${rawLeague}"` : 'Missing basketball league',
          });
          continue;
        }
        const lg = mapped.code as BasketballLeague;
        if (!(lg in windowCountByLeague)) continue;
        const compId = normalizeBasketballLeagueToCompId(lg);
        const kickoff = r.kickoff_utc
          ? String(r.kickoff_utc)
          : r.game_date
          ? `${String(r.game_date).slice(0, 10)}T19:00:00Z`
          : null;
        const item = {
          id: String(r.id),
          competitionId: compId,
          kickoffTime: kickoff,
          status: r.status,
          searchTerms: normSearch
            ? buildBbGameSearchTerms(lg, r.home_id, r.away_id)
            : undefined,
        };

        // Record countsByDate across ALL dates (ignoring day & view cutoff so calendar dots work on past & future dates)
        if (
          kickoff &&
          matchesBasketballFilters(item, {
            competitionIds: selectedCompSet ? Array.from(selectedCompSet) : null,
            day: 'ALL',
            status: normStatus,
            view: 'all',
            searchQuery: normSearch,
            timeZone: tz,
            now,
          })
        ) {
          const dt = new Date(kickoff);
          if (!Number.isNaN(dt.getTime())) {
            const isoDate = formatDateInTimeZone(dt, tz);
            countsByDate[isoDate] = (countsByDate[isoDate] || 0) + 1;
          }
        }

        if (
          !matchesBasketballFilters(item, {
            competitionIds: null,
            day: normDay === 'ALL' ? 'ALL' : normDay,
            status: normStatus,
            view: normView,
            searchQuery: normSearch,
            timeZone: tz,
            now,
          })
        ) {
          continue;
        }
        windowCountByLeague[lg]++;
      }
    } catch {
      // Non-fatal
    }
  }

  const allList = (['NBA', 'NCAAB', 'EUROLEAGUE'] as BasketballLeague[])
    .map((league) => {
      const baseComp = BASKETBALL_COMPETITIONS[league];
      const canonical = canonicalCatalog.get(baseComp.id) || baseComp;
      const windowCount = windowCountByLeague[league] || 0;
      return {
        ...canonical,
        sport: 'basketball' as const,
        aliases: Array.from(new Set([...(baseComp.aliases || []), ...(canonical.aliases || [])])),
        sortOrder: canonical.sortOrder ?? baseComp.sortOrder ?? 100,
        name: cleanDisplayText(canonical.name),
        fixtureCount: windowCount,
        storedMatchCount: totalStoredByLeague[league] || windowCount,
        hasFreeFixturesSource: true,
        freeFixturesProvider: baseComp.freeFixturesProvider || 'Free Public API',
      };
    })
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));

  const totalFixtures = allList.reduce((s, c) => s + c.fixtureCount, 0);
  const includeEmpty = options?.includeEmpty !== false;
  const list = includeEmpty ? allList : allList.filter((c) => c.fixtureCount > 0);

  const byCountry = new Map<string, typeof list>();
  for (const c of list) {
    const arr = byCountry.get(c.country) || [];
    arr.push(c);
    byCountry.set(c.country, arr);
  }
  const groupedByCountry = Array.from(byCountry.entries()).map(([country, competitions]) => ({
    country,
    competitions,
  }));

  return {
    competitions: list,
    groupedByCountry,
    total: list.length,
    totalFixtures,
    countsByDate,
    unmappedFixtures,
  };
}
