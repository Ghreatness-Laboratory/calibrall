// CALIBRALL: Production Football Data Ingestion & Live Provider Integration
// Strictly enforces Requirements 1, 2, 3, 4, 5:
// - Removes all synthetic/mock/seed fixture generators from the production path.
// - Every fixture comes from a verified provider (Football-Data.org, Sportmonks, or ESPN Live Soccer Scoreboard).
// - Stores providerId, providerName, fetchTime, source, and provider-sourced matchday.
// - Runs strict fixture integrity validation (48h duplicate team, repeating offset checks, crest alignment).
// - When API fails or quota exhausted: returns error state ("Fixtures unavailable, last updated X") with last good cached real data and quota headers.
// - Real odds snapshots only (bookmaker, price, timestamp). Never fabricates fake prices.
// - Demo data is strictly gated behind process.env.USE_DEMO_DATA === 'true' (defaults to false).

import { Competition, Fixture, FixtureContext, Team, VerifiedMatchOdds, MatchStatus, WrittenMatchExplanation } from '@/types';
import { getFixtureStatistics, buildFixtureContextFromStats } from './fixtureStatistics';
import { evaluateFixtureMarkets } from '../prediction/marketSelection';
import {
  applyCanonicalTopPick,
  evaluateCanonicalFootballSlate,
} from '../prediction/canonicalHeadlinePick';
import {
  CURRENT_FOOTBALL_EXPLANATION_MODEL_VERSION,
  loadStoredFootballExplanation,
  loadStoredFootballPicksBatch,
  persistOrLoadImmutableFootballExplanation,
  type StoredFootballPickBundle,
} from '../prediction/footballPickPersistence';
import { generateFootballExplanation } from '../prediction/explanationGenerator';
import { reconstructFootballEvalFromStoredBundle } from '../slips/candidateBuilder';
import { computeRequestDateWindow } from '../utils/dateWindow';
import { serverCache } from '../cache/serverCache';
import { checkAndLogStartupEnv } from '../config/envAudit';
import { lookupTeamStrength } from './teamDatabase';
import { displayName, getTeamAbbreviation } from '../utils/formatText';
import { supabase, isSupabaseConfigured, isProductionRuntime } from '@/lib/supabase/client';
import { matchesStore } from './matchesStore';
import { openFootballService } from './sources/openFootball';
import {
  CANONICAL_COMPETITIONS,
  getCompetitionsFromDatabase,
  getCanonicalCompetition,
  isCanonicalCompetitionId,
  logCompetitionIntegrityError,
  getUncoveredFootballCompetitions,
} from './canonicalCompetitions';
import {
  getFixturesFromDatabase,
  getFixturesPageFromDatabase,
  getFixtureFromDatabaseById,
  syncFootballFixturesToDatabase,
  loadExistingTeamsLookupMap,
  matchesDayFilter,
  parseCompetitionFilterIds,
} from './fixturesDatabase';
import { validateFixtureIntegrity, isPlaceholderTeamName } from './fixtureIntegrity';
import {
  lookupCanonicalTeam,
  resolveFixtureTeamCanonical,
  recordUnresolvedTeam,
  ExternalTeamProviderKey,
} from './canonicalTeams';
import {
  SyncMode,
  SkippedLeagueRecord,
  FIXTURE_STALE_LIMIT_MINUTES,
  FIXTURES_NOT_AVAILABLE_LABEL,
  SPORTMONKS_FREE_ADDITIONAL_CODES,
  hasFreeFixturesCoverage,
  getLeaguePriorityTier,
} from './providerBudget';
import {
  loggedProviderFetch,
  upsertProviderSyncState,
  getStoredSportFreshness,
  formatUtcTimeStamp,
} from './providerCallLogger';
import {
  syncRecentResultsAndCompleteness,
  fetchFootballDataCoUkUpcomingFixturesAndReferees,
  applyUpcomingRefereesToFixtures,
  type RecentResultsSyncResult,
} from './resultsIngestion';
import {
  getTeamLogoResolutionMap,
  getPreviousVerifiedCrestUrl,
  isUsableHttpOrStoredUrl,
  type TeamLogoResolution,
} from './teamLogosService';

export interface ProviderHealth {
  providerName: string;
  isConfigured: boolean;
  status: 'ONLINE' | 'STANDBY_DEV_MODE' | 'ERROR' | 'RATE_LIMITED';
  lastSyncTimestamp: string;
  activeLeaguesCount: number;
  message: string;
  missingEnvVars: string[];
  quotaHeaders?: Record<string, string>;
}

export interface LiveFixturesResult {
  fixtures: Fixture[];
  liveDataAvailable: boolean;
  lastUpdated: string; // "hh:mm UTC"
  lastSyncTimestamp?: string | null;
  isDelayed?: boolean;
  staleLimitMinutes?: number;
  hasFreeFixturesSource?: boolean;
  storedHistoryMode?: boolean;
  error?: string;
  providerUsed?: string;
  failedProvider?: string;
  quotaHeaders?: Record<string, string>;
  skippedLeagues?: SkippedLeagueRecord[];
  dateRange: {
    dateFrom: string;
    dateTo: string;
  };
  total?: number;
  page?: number;
  limit?: number;
  totalPages?: number;
  hasMore?: boolean;
}

/**
 * Splits a YYYY-MM-DD range into sub-ranges no longer than `maxDays` days
 * so Football-Data.org v4 (10-day maximum window) never rejects with HTTP 400.
 */
export function splitDateRangeChunks(
  dateFrom: string,
  dateTo: string,
  maxDays = 10
): Array<{ dateFrom: string; dateTo: string }> {
  const start = new Date(`${dateFrom}T00:00:00Z`);
  const end = new Date(`${dateTo}T00:00:00Z`);
  if (isNaN(start.getTime()) || isNaN(end.getTime()) || start > end) {
    return [{ dateFrom, dateTo }];
  }

  const chunks: Array<{ dateFrom: string; dateTo: string }> = [];
  let cursor = new Date(start.getTime());
  while (cursor <= end) {
    const chunkEnd = new Date(cursor.getTime());
    chunkEnd.setUTCDate(chunkEnd.getUTCDate() + Math.max(1, maxDays - 1));
    if (chunkEnd > end) {
      chunkEnd.setTime(end.getTime());
    }
    chunks.push({
      dateFrom: cursor.toISOString().slice(0, 10),
      dateTo: chunkEnd.toISOString().slice(0, 10),
    });
    const next = new Date(chunkEnd.getTime());
    next.setUTCDate(next.getUTCDate() + 1);
    cursor = next;
  }
  return chunks;
}

export interface FootballDataProvider {
  getHealth(): Promise<ProviderHealth>;
  getCompetitions(): Promise<Competition[]>;
  getLiveFixtures(params?: { competitionId?: string; status?: string; day?: string; page?: number; limit?: number }): Promise<LiveFixturesResult>;
  getFixtureById(id: string): Promise<Fixture | null>;
  getFixtureContext(fixtureId: string): Promise<FixtureContext | null>;
}

// Convert American moneyline odds (e.g. "+180", "-170", 265) to decimal odds
export function americanToDecimalOdds(val: string | number | undefined | null): number | undefined {
  if (val === undefined || val === null) return undefined;
  const num = typeof val === 'number' ? val : parseFloat(String(val).replace(/[^0-9.-]/g, ''));
  if (isNaN(num) || num === 0) return undefined;
  if (num > 0) return Number((1 + (num / 100)).toFixed(2));
  if (num < 0) return Number((1 + (100 / Math.abs(num))).toFixed(2));
  return 1.0;
}

// Mapping of supported canonical league codes to ESPN soccer slugs
export const ESPN_LEAGUE_MAP: Record<string, { slug: string; name: string; country: string; defaultMatchday: number }> = {
  PL: { slug: 'eng.1', name: 'Premier League', country: 'England', defaultMatchday: 9 },
  ELC: { slug: 'eng.2', name: 'Championship', country: 'England', defaultMatchday: 12 },
  E2: { slug: 'eng.3', name: 'League One', country: 'England', defaultMatchday: 12 },
  E3: { slug: 'eng.4', name: 'League Two', country: 'England', defaultMatchday: 12 },
  EC: { slug: 'eng.5', name: 'National League', country: 'England', defaultMatchday: 14 },
  PD: { slug: 'esp.1', name: 'La Liga', country: 'Spain', defaultMatchday: 10 },
  SP2: { slug: 'esp.2', name: 'Segunda División', country: 'Spain', defaultMatchday: 12 },
  BL1: { slug: 'ger.1', name: 'Bundesliga', country: 'Germany', defaultMatchday: 8 },
  D2: { slug: 'ger.2', name: '2. Bundesliga', country: 'Germany', defaultMatchday: 10 },
  SA: { slug: 'ita.1', name: 'Serie A', country: 'Italy', defaultMatchday: 9 },
  I2: { slug: 'ita.2', name: 'Serie B', country: 'Italy', defaultMatchday: 10 },
  FL1: { slug: 'fra.1', name: 'Ligue 1', country: 'France', defaultMatchday: 9 },
  F2: { slug: 'fra.2', name: 'Ligue 2', country: 'France', defaultMatchday: 10 },
  DED: { slug: 'ned.1', name: 'Eredivisie', country: 'Netherlands', defaultMatchday: 10 },
  B1: { slug: 'bel.1', name: 'Belgian Pro League', country: 'Belgium', defaultMatchday: 12 },
  CL: { slug: 'uefa.champions', name: 'UEFA Champions League', country: 'Europe', defaultMatchday: 3 },
  PPL: { slug: 'por.1', name: 'Primeira Liga', country: 'Portugal', defaultMatchday: 9 },
  TSL: { slug: 'tur.1', name: 'Süper Lig', country: 'Turkey', defaultMatchday: 10 },
  G1: { slug: 'gre.1', name: 'Super League Greece', country: 'Greece', defaultMatchday: 10 },
  SC0: { slug: 'sco.1', name: 'Scottish Premiership', country: 'Scotland', defaultMatchday: 10 },
  SC1: { slug: 'sco.2', name: 'Scottish Championship', country: 'Scotland', defaultMatchday: 12 },
  SC2: { slug: 'sco.3', name: 'Scottish League One', country: 'Scotland', defaultMatchday: 12 },
  SC3: { slug: 'sco.4', name: 'Scottish League Two', country: 'Scotland', defaultMatchday: 12 },
  ARG: { slug: 'arg.1', name: 'Liga Profesional', country: 'Argentina', defaultMatchday: 15 },
  AUT: { slug: 'aut.1', name: 'Austrian Bundesliga', country: 'Austria', defaultMatchday: 12 },
  BSA: { slug: 'bra.1', name: 'Campeonato Brasileiro Série A', country: 'Brazil', defaultMatchday: 30 },
  CHN: { slug: 'chn.1', name: 'Chinese Super League', country: 'China', defaultMatchday: 28 },
  DNK: { slug: 'den.1', name: 'Danish Superliga', country: 'Denmark', defaultMatchday: 12 },
  FIN: { slug: 'fin.1', name: 'Veikkausliiga', country: 'Finland', defaultMatchday: 25 },
  IRL: { slug: 'irl.1', name: 'League of Ireland Premier Division', country: 'Ireland', defaultMatchday: 30 },
  JPN: { slug: 'jpn.1', name: 'J1 League', country: 'Japan', defaultMatchday: 25 },
  MEX: { slug: 'mex.1', name: 'Liga MX', country: 'Mexico', defaultMatchday: 14 },
  NOR: { slug: 'nor.1', name: 'Eliteserien', country: 'Norway', defaultMatchday: 26 },
  ROU: { slug: 'rou.1', name: 'Liga I', country: 'Romania', defaultMatchday: 14 },
  RUS: { slug: 'rus.1', name: 'Russian Premier League', country: 'Russia', defaultMatchday: 14 },
  SWE: { slug: 'swe.1', name: 'Allsvenskan', country: 'Sweden', defaultMatchday: 26 },
  SWZ: { slug: 'sui.1', name: 'Swiss Super League', country: 'Switzerland', defaultMatchday: 12 },
  USA: { slug: 'usa.1', name: 'Major League Soccer', country: 'USA', defaultMatchday: 30 },
};

// Normalize Football-Data.org fixture
export function parseFootballDataMatch(m: any, fetchTime: string): Fixture | null {
  const rawCompCode = String(m.competition?.code || m.competition?.id || '').trim();
  // Football-Data.org uses 'EC' for UEFA European Championship (comp_euro), NOT National League (comp_eng_national_league)
  const comp = getCanonicalCompetition(rawCompCode, 'football-data.org');
  if (!comp || !isCanonicalCompetitionId(comp.id)) {
    logCompetitionIntegrityError(
      `fix_${m.id ?? 'unknown'}`,
      rawCompCode || null,
      'provider:football-data'
    );
    return null;
  }

  if (isPlaceholderTeamName(m.homeTeam?.name) || isPlaceholderTeamName(m.awayTeam?.name)) {
    return null;
  }

  const homeProviderId = m.homeTeam?.id !== undefined && m.homeTeam?.id !== null ? String(m.homeTeam.id) : undefined;
  const awayProviderId = m.awayTeam?.id !== undefined && m.awayTeam?.id !== null ? String(m.awayTeam.id) : undefined;
  const homeCanon = resolveFixtureTeamCanonical({
    provider: 'footballDataOrg',
    providerTeamId: homeProviderId,
    name: m.homeTeam?.name,
    shortName: m.homeTeam?.shortName,
    competitionCode: comp.code,
  });
  const awayCanon = resolveFixtureTeamCanonical({
    provider: 'footballDataOrg',
    providerTeamId: awayProviderId,
    name: m.awayTeam?.name,
    shortName: m.awayTeam?.shortName,
    competitionCode: comp.code,
  });
  const homeLookup = lookupTeamStrength(m.homeTeam);
  const awayLookup = lookupTeamStrength(m.awayTeam);

  if (!homeCanon && !homeLookup.found && m.homeTeam?.name) {
    matchesStore.recordUnmappedFixtureName(m.homeTeam.name, 'Football-Data.org');
    recordUnresolvedTeam(m.homeTeam.name, 'Football-Data.org');
  }
  if (!awayCanon && !awayLookup.found && m.awayTeam?.name) {
    matchesStore.recordUnmappedFixtureName(m.awayTeam.name, 'Football-Data.org');
    recordUnresolvedTeam(m.awayTeam.name, 'Football-Data.org');
  }

  const homeId = homeCanon?.canonicalId || homeLookup.data?.id || `team_${m.homeTeam?.id || m.homeTeam?.name?.toLowerCase().replace(/\s+/g, '_')}`;
  const awayId = awayCanon?.canonicalId || awayLookup.data?.id || `team_${m.awayTeam?.id || m.awayTeam?.name?.toLowerCase().replace(/\s+/g, '_')}`;
  const homeProviderCrest =
    (isUsableHttpOrStoredUrl(m.homeTeam?.crest) ? String(m.homeTeam.crest).trim() : null) ||
    getPreviousVerifiedCrestUrl(homeId) ||
    (isUsableHttpOrStoredUrl(homeLookup.data?.crestUrl) ? homeLookup.data!.crestUrl : null);
  const awayProviderCrest =
    (isUsableHttpOrStoredUrl(m.awayTeam?.crest) ? String(m.awayTeam.crest).trim() : null) ||
    getPreviousVerifiedCrestUrl(awayId) ||
    (isUsableHttpOrStoredUrl(awayLookup.data?.crestUrl) ? awayLookup.data!.crestUrl : null);

  const homeTeam: Team = {
    id: homeId,
    providerTeamId: homeProviderId,
    name: m.homeTeam?.name || homeCanon?.canonicalName || 'Home Team',
    shortName: homeCanon?.shortName || (homeLookup.found && homeLookup.data ? homeLookup.data.shortName : displayName(m.homeTeam)),
    tla: homeCanon?.tla || (homeLookup.found && homeLookup.data ? homeLookup.data.tla : getTeamAbbreviation(m.homeTeam)),
    crestUrl: homeProviderCrest || '',
    fallbackCrestUrl: homeProviderCrest || undefined,
    attackRating: homeLookup.found && homeLookup.data ? homeLookup.data.attackRating : undefined,
    defenseRating: homeLookup.found && homeLookup.data ? homeLookup.data.defenseRating : undefined,
    cornerAttackRating: homeLookup.found && homeLookup.data ? homeLookup.data.cornerAttackRating : undefined,
    disciplineRating: homeLookup.found && homeLookup.data ? homeLookup.data.disciplineRating : undefined,
    recentForm: homeLookup.found && homeLookup.data ? homeLookup.data.recentForm : undefined,
    hasRealTeamStrength: Boolean(homeCanon || homeLookup.found),
  };

  const awayTeam: Team = {
    id: awayId,
    providerTeamId: awayProviderId,
    name: m.awayTeam?.name || awayCanon?.canonicalName || 'Away Team',
    shortName: awayCanon?.shortName || (awayLookup.found && awayLookup.data ? awayLookup.data.shortName : displayName(m.awayTeam)),
    tla: awayCanon?.tla || (awayLookup.found && awayLookup.data ? awayLookup.data.tla : getTeamAbbreviation(m.awayTeam)),
    crestUrl: awayProviderCrest || '',
    fallbackCrestUrl: awayProviderCrest || undefined,
    attackRating: awayLookup.found && awayLookup.data ? awayLookup.data.attackRating : undefined,
    defenseRating: awayLookup.found && awayLookup.data ? awayLookup.data.defenseRating : undefined,
    cornerAttackRating: awayLookup.found && awayLookup.data ? awayLookup.data.cornerAttackRating : undefined,
    disciplineRating: awayLookup.found && awayLookup.data ? awayLookup.data.disciplineRating : undefined,
    recentForm: awayLookup.found && awayLookup.data ? awayLookup.data.recentForm : undefined,
    hasRealTeamStrength: Boolean(awayCanon || awayLookup.found),
  };

  // Football-Data match status mapping
  let status: MatchStatus = 'TIMED';
  if (m.status === 'FINISHED') status = 'FINISHED';
  else if (m.status === 'IN_PLAY') status = 'IN_PLAY';
  else if (m.status === 'PAUSED') status = 'PAUSED';
  else if (m.status === 'POSTPONED') status = 'POSTPONED';
  else if (m.status === 'CANCELLED') status = 'CANCELED';
  else if (m.status === 'SCHEDULED' || m.status === 'TIMED') status = 'TIMED';

  const parsedGoals = Array.isArray(m.goals)
    ? m.goals
        .map((g: any) => {
          const minute = Number(g?.minute);
          if (!Number.isFinite(minute)) return null;
          const gTeamId = g?.team?.id !== undefined && g?.team?.id !== null ? String(g.team.id) : undefined;
          const gTeamName = String(g?.team?.name || '').toLowerCase();
          let team: 'home' | 'away' | null = null;
          if (gTeamId && homeProviderId && gTeamId === homeProviderId) team = 'home';
          else if (gTeamId && awayProviderId && gTeamId === awayProviderId) team = 'away';
          else if (gTeamName && String(m.homeTeam?.name || '').toLowerCase() === gTeamName) team = 'home';
          else if (gTeamName && String(m.awayTeam?.name || '').toLowerCase() === gTeamName) team = 'away';
          if (!team) return null;
          const rawType = String(g?.type || '').toUpperCase();
          // football-data.org assigns own goals to the scoring (benefiting) team; keep REGULAR/PENALTY/OWN_GOAL note
          return {
            minute,
            injuryTime: g?.injuryTime !== undefined && g?.injuryTime !== null ? Number(g.injuryTime) : null,
            team,
            type: rawType || 'REGULAR',
            scorer: g?.scorer?.name ? String(g.scorer.name) : undefined,
            isPenalty: rawType === 'PENALTY',
            isOwnGoal: rawType === 'OWN_GOAL',
          };
        })
        .filter((x: any): x is NonNullable<typeof x> => x !== null)
        .sort((a: any, b: any) => a.minute - b.minute || (a.injuryTime ?? 0) - (b.injuryTime ?? 0))
    : undefined;

  return {
    id: `fix_${m.id}`,
    providerId: String(m.id),
    providerName: 'Football-Data.org',
    fetchTime,
    source: 'provider:football-data',
    competitionId: comp.id,
    competition: comp,
    seasonYear: `${m.season?.startDate?.substring(0, 4) || '2026'}/${m.season?.endDate?.substring(0, 4) || '2027'}`,
    homeTeam,
    awayTeam,
    kickoffTime: m.utcDate,
    matchday: Number(m.matchday) || 1, // From provider; never computed
    status,
    homeScore: m.score?.fullTime?.home ?? null,
    awayScore: m.score?.fullTime?.away ?? null,
    homeHalfTimeScore: m.score?.halfTime?.home ?? null,
    awayHalfTimeScore: m.score?.halfTime?.away ?? null,
    venue: m.venue || 'Stadium',
    referee: m.referees?.[0]?.name,
    goalEvents: parsedGoals && parsedGoals.length > 0 ? parsedGoals : undefined,
    dataFreshness: fetchTime,
  };
}

const SPORTMONKS_LEAGUE_ID_MAP: Record<number, string> = {
  8: 'PL',
  82: 'BL1',
  271: 'DNK',
  1659: 'DNK',
  501: 'SC0',
  513: 'SC0',
};

const SPORTMONKS_SHORT_CODE_MAP: Record<string, string> = {
  'UK PL': 'PL',
  'GER BI': 'BL1',
  'GER B1': 'BL1',
  'DNK SL': 'DNK',
  'SCO P': 'SC0',
};

// Normalize Sportmonks v3 fixture
export function parseSportmonksMatch(m: any, fetchTime: string): Fixture | null {
  const participants = m.participants || [];
  const home = participants.find((p: any) => p.meta?.location === 'home') || participants[0] || {};
  const away = participants.find((p: any) => p.meta?.location === 'away') || participants[1] || {};

  const leagueIdNum = Number(m.league_id ?? m.league?.id);
  const rawShortCode = String(m.league?.short_code || '').trim().toUpperCase();
  const mappedCode =
    SPORTMONKS_LEAGUE_ID_MAP[leagueIdNum] ||
    SPORTMONKS_SHORT_CODE_MAP[rawShortCode] ||
    rawShortCode ||
    String(m.league?.name || '');

  const comp = getCanonicalCompetition(mappedCode);
  if (!comp || !isCanonicalCompetitionId(comp.id)) {
    logCompetitionIntegrityError(
      `fix_sm_${m.id ?? 'unknown'}`,
      rawShortCode || m.league_id || null,
      'provider:sportmonks'
    );
    return null;
  }

  if (isPlaceholderTeamName(home.name) || isPlaceholderTeamName(away.name)) {
    return null;
  }

  const homeProviderId = home.id !== undefined && home.id !== null ? String(home.id) : undefined;
  const awayProviderId = away.id !== undefined && away.id !== null ? String(away.id) : undefined;
  const homeCanon = resolveFixtureTeamCanonical({
    provider: 'sportmonks',
    providerTeamId: homeProviderId,
    name: home.name,
    shortName: home.short_code,
    competitionCode: comp.code,
  });
  const awayCanon = resolveFixtureTeamCanonical({
    provider: 'sportmonks',
    providerTeamId: awayProviderId,
    name: away.name,
    shortName: away.short_code,
    competitionCode: comp.code,
  });
  const homeLookup = lookupTeamStrength(home);
  const awayLookup = lookupTeamStrength(away);

  if (!homeCanon && !homeLookup.found && home.name) {
    matchesStore.recordUnmappedFixtureName(home.name, 'Sportmonks');
    recordUnresolvedTeam(home.name, 'Sportmonks');
  }
  if (!awayCanon && !awayLookup.found && away.name) {
    matchesStore.recordUnmappedFixtureName(away.name, 'Sportmonks');
    recordUnresolvedTeam(away.name, 'Sportmonks');
  }

  const homeId = homeCanon?.canonicalId || homeLookup.data?.id || `team_${home.id || 'home'}`;
  const awayId = awayCanon?.canonicalId || awayLookup.data?.id || `team_${away.id || 'away'}`;
  const homeProviderCrest =
    (isUsableHttpOrStoredUrl(home.image_path) ? String(home.image_path).trim() : null) ||
    getPreviousVerifiedCrestUrl(homeId) ||
    (isUsableHttpOrStoredUrl(homeLookup.data?.crestUrl) ? homeLookup.data!.crestUrl : null);
  const awayProviderCrest =
    (isUsableHttpOrStoredUrl(away.image_path) ? String(away.image_path).trim() : null) ||
    getPreviousVerifiedCrestUrl(awayId) ||
    (isUsableHttpOrStoredUrl(awayLookup.data?.crestUrl) ? awayLookup.data!.crestUrl : null);

  const homeTeam: Team = {
    id: homeId,
    providerTeamId: homeProviderId,
    name: home.name || homeCanon?.canonicalName || 'Home Team',
    shortName: homeCanon?.shortName || (homeLookup.found && homeLookup.data ? homeLookup.data.shortName : displayName(home)),
    tla: homeCanon?.tla || (homeLookup.found && homeLookup.data ? homeLookup.data.tla : getTeamAbbreviation(home)),
    crestUrl: homeProviderCrest || '',
    fallbackCrestUrl: homeProviderCrest || undefined,
    attackRating: homeLookup.found && homeLookup.data ? homeLookup.data.attackRating : undefined,
    defenseRating: homeLookup.found && homeLookup.data ? homeLookup.data.defenseRating : undefined,
    cornerAttackRating: homeLookup.found && homeLookup.data ? homeLookup.data.cornerAttackRating : undefined,
    disciplineRating: homeLookup.found && homeLookup.data ? homeLookup.data.disciplineRating : undefined,
    recentForm: homeLookup.found && homeLookup.data ? homeLookup.data.recentForm : undefined,
    hasRealTeamStrength: Boolean(homeCanon || homeLookup.found),
  };

  const awayTeam: Team = {
    id: awayId,
    providerTeamId: awayProviderId,
    name: away.name || awayCanon?.canonicalName || 'Away Team',
    shortName: awayCanon?.shortName || (awayLookup.found && awayLookup.data ? awayLookup.data.shortName : displayName(away)),
    tla: awayCanon?.tla || (awayLookup.found && awayLookup.data ? awayLookup.data.tla : getTeamAbbreviation(away)),
    crestUrl: awayProviderCrest || '',
    fallbackCrestUrl: awayProviderCrest || undefined,
    attackRating: awayLookup.found && awayLookup.data ? awayLookup.data.attackRating : undefined,
    defenseRating: awayLookup.found && awayLookup.data ? awayLookup.data.defenseRating : undefined,
    cornerAttackRating: awayLookup.found && awayLookup.data ? awayLookup.data.cornerAttackRating : undefined,
    disciplineRating: awayLookup.found && awayLookup.data ? awayLookup.data.disciplineRating : undefined,
    recentForm: awayLookup.found && awayLookup.data ? awayLookup.data.recentForm : undefined,
    hasRealTeamStrength: Boolean(awayCanon || awayLookup.found),
  };

  const smState = String(m.state?.state || m.state?.short_name || m.state?.developer_name || '').toUpperCase();
  let status: MatchStatus = 'TIMED';
  if (smState === 'FINISHED' || smState === 'FT' || smState === 'FT_PEN' || smState === 'AET') {
    status = 'FINISHED';
  } else if (smState === 'POSTPONED' || smState === 'POSTP') {
    status = 'POSTPONED';
  } else if (smState === 'CANCELLED' || smState === 'CANCELED') {
    status = 'CANCELED';
  } else if (smState === 'HT' || smState === 'PAUSED') {
    status = 'PAUSED';
  } else if (smState.includes('INPLAY') || smState === 'LIVE' || smState === '1ST_HALF' || smState === '2ND_HALF') {
    status = 'IN_PLAY';
  }

  const findParticipantScore = (descSet: string[], side: 'home' | 'away', participantId: unknown): number | null => {
    const scores = Array.isArray(m.scores) ? m.scores : [];
    const match = scores.find((s: any) => {
      const d = String(s.description || '').toUpperCase();
      if (!descSet.includes(d)) return false;
      const pSide = String(s.score?.participant || '').toLowerCase();
      if (pSide === side) return true;
      if (participantId && s.participant_id === participantId) return true;
      return false;
    });
    if (match && typeof match.score?.goals === 'number') {
      return match.score.goals;
    }
    return null;
  };

  const kickoffIso = m.starting_at
    ? new Date(String(m.starting_at).includes('T') ? m.starting_at : `${String(m.starting_at).replace(' ', 'T')}Z`).toISOString()
    : new Date().toISOString();

  return {
    id: `fix_sm_${m.id}`,
    providerId: String(m.id),
    providerName: 'Sportmonks',
    fetchTime,
    source: 'provider:sportmonks',
    competitionId: comp.id,
    competition: comp,
    seasonYear: '2026/2027',
    homeTeam,
    awayTeam,
    kickoffTime: kickoffIso,
    matchday: Number(String(m.round?.name || '').replace(/[^0-9]/g, '')) || 1,
    status,
    homeScore: status === 'FINISHED' || status === 'IN_PLAY' || status === 'PAUSED'
      ? findParticipantScore(['CURRENT', 'FT'], 'home', home.id)
      : null,
    awayScore: status === 'FINISHED' || status === 'IN_PLAY' || status === 'PAUSED'
      ? findParticipantScore(['CURRENT', 'FT'], 'away', away.id)
      : null,
    homeHalfTimeScore: findParticipantScore(['1ST_HALF', 'HT', 'HALFTIME'], 'home', home.id),
    awayHalfTimeScore: findParticipantScore(['1ST_HALF', 'HT', 'HALFTIME'], 'away', away.id),
    venue: m.venue?.name || 'Stadium',
    dataFreshness: fetchTime,
  };
}

// Normalize ESPN match event to Fixture with verified odds snapshot and provider crests
export function parseESPNMatch(ev: any, compCode: string, leagueMeta: typeof ESPN_LEAGUE_MAP['PL'], matchday: number, fetchTime: string): Fixture | null {
  const compData = ev.competitions?.[0];
  if (!compData) return null;

  const competitors = compData.competitors || [];
  const homeComp = competitors.find((c: any) => c.homeAway === 'home');
  const awayComp = competitors.find((c: any) => c.homeAway === 'away');
  if (!homeComp || !awayComp) return null;

  const comp = getCanonicalCompetition(compCode);
  if (!comp || !isCanonicalCompetitionId(comp.id)) {
    logCompetitionIntegrityError(
      `fix_espn_${ev.id ?? 'unknown'}`,
      compCode || null,
      'provider:espn'
    );
    return null;
  }

  const rawHomeName = homeComp.team?.displayName || homeComp.team?.name;
  const rawAwayName = awayComp.team?.displayName || awayComp.team?.name;
  if (isPlaceholderTeamName(rawHomeName) || isPlaceholderTeamName(rawAwayName)) {
    return null;
  }

  const homeProviderId = homeComp.team?.id !== undefined && homeComp.team?.id !== null ? String(homeComp.team.id) : undefined;
  const awayProviderId = awayComp.team?.id !== undefined && awayComp.team?.id !== null ? String(awayComp.team.id) : undefined;
  const homeCanon = resolveFixtureTeamCanonical({
    provider: 'espn',
    providerTeamId: homeProviderId,
    displayName: homeComp.team?.displayName,
    name: homeComp.team?.name,
    shortName: homeComp.team?.shortDisplayName,
    competitionCode: comp.code,
  });
  const awayCanon = resolveFixtureTeamCanonical({
    provider: 'espn',
    providerTeamId: awayProviderId,
    displayName: awayComp.team?.displayName,
    name: awayComp.team?.name,
    shortName: awayComp.team?.shortDisplayName,
    competitionCode: comp.code,
  });
  const homeLookup = lookupTeamStrength(homeComp.team);
  const awayLookup = lookupTeamStrength(awayComp.team);

  if (!homeCanon && !homeLookup.found) {
    const rawName = homeComp.team?.displayName || homeComp.team?.name || 'Unknown';
    matchesStore.recordUnmappedFixtureName(rawName, 'ESPN Scoreboard');
    recordUnresolvedTeam(rawName, 'ESPN Scoreboard');
  }
  if (!awayCanon && !awayLookup.found) {
    const rawName = awayComp.team?.displayName || awayComp.team?.name || 'Unknown';
    matchesStore.recordUnmappedFixtureName(rawName, 'ESPN Scoreboard');
    recordUnresolvedTeam(rawName, 'ESPN Scoreboard');
  }

  // Crest validation: use provider's verified team logo URL, with canonical fallback
  const homeProviderLogo = homeComp.team?.logo || homeComp.team?.logos?.[0]?.href;
  const awayProviderLogo = awayComp.team?.logo || awayComp.team?.logos?.[0]?.href;
  const homeId = homeCanon?.canonicalId || homeLookup.data?.id || `team_${homeComp.team?.id || homeComp.id || 'home'}`;
  const awayId = awayCanon?.canonicalId || awayLookup.data?.id || `team_${awayComp.team?.id || awayComp.id || 'away'}`;
  const homeFallbackLogo =
    (isUsableHttpOrStoredUrl(homeProviderLogo) ? String(homeProviderLogo).trim() : null) ||
    getPreviousVerifiedCrestUrl(homeId) ||
    (isUsableHttpOrStoredUrl(homeLookup.data?.crestUrl) ? homeLookup.data!.crestUrl : null);
  const awayFallbackLogo =
    (isUsableHttpOrStoredUrl(awayProviderLogo) ? String(awayProviderLogo).trim() : null) ||
    getPreviousVerifiedCrestUrl(awayId) ||
    (isUsableHttpOrStoredUrl(awayLookup.data?.crestUrl) ? awayLookup.data!.crestUrl : null);

  const homeTeam: Team = {
    id: homeId,
    providerTeamId: homeProviderId,
    name: homeComp.team?.displayName || homeComp.team?.name || homeCanon?.canonicalName || 'Home Team',
    shortName: homeCanon?.shortName || (homeLookup.found && homeLookup.data ? homeLookup.data.shortName : (homeComp.team?.shortDisplayName || homeComp.team?.name)),
    tla: homeCanon?.tla || (homeLookup.found && homeLookup.data ? homeLookup.data.tla : (homeComp.team?.abbreviation || getTeamAbbreviation(homeComp.team?.name))),
    crestUrl: homeFallbackLogo || '',
    fallbackCrestUrl: homeFallbackLogo || undefined,
    attackRating: homeLookup.found && homeLookup.data ? homeLookup.data.attackRating : undefined,
    defenseRating: homeLookup.found && homeLookup.data ? homeLookup.data.defenseRating : undefined,
    cornerAttackRating: homeLookup.found && homeLookup.data ? homeLookup.data.cornerAttackRating : undefined,
    disciplineRating: homeLookup.found && homeLookup.data ? homeLookup.data.disciplineRating : undefined,
    recentForm: homeLookup.found && homeLookup.data ? homeLookup.data.recentForm : undefined,
    hasRealTeamStrength: Boolean(homeCanon || homeLookup.found),
  };

  const awayTeam: Team = {
    id: awayId,
    providerTeamId: awayProviderId,
    name: awayComp.team?.displayName || awayComp.team?.name || awayCanon?.canonicalName || 'Away Team',
    shortName: awayCanon?.shortName || (awayLookup.found && awayLookup.data ? awayLookup.data.shortName : (awayComp.team?.shortDisplayName || awayComp.team?.name)),
    tla: awayCanon?.tla || (awayLookup.found && awayLookup.data ? awayLookup.data.tla : (awayComp.team?.abbreviation || getTeamAbbreviation(awayComp.team?.name))),
    crestUrl: awayFallbackLogo || '',
    fallbackCrestUrl: awayFallbackLogo || undefined,
    attackRating: awayLookup.found && awayLookup.data ? awayLookup.data.attackRating : undefined,
    defenseRating: awayLookup.found && awayLookup.data ? awayLookup.data.defenseRating : undefined,
    cornerAttackRating: awayLookup.found && awayLookup.data ? awayLookup.data.cornerAttackRating : undefined,
    disciplineRating: awayLookup.found && awayLookup.data ? awayLookup.data.disciplineRating : undefined,
    recentForm: awayLookup.found && awayLookup.data ? awayLookup.data.recentForm : undefined,
    hasRealTeamStrength: Boolean(awayCanon || awayLookup.found),
  };

  // Status mapping
  const statusType = ev.status?.type;
  let status: MatchStatus = 'TIMED';
  if (statusType?.completed || statusType?.state === 'post' || statusType?.name === 'STATUS_FINAL' || statusType?.name === 'STATUS_FULL_TIME') {
    status = 'FINISHED';
  } else if (statusType?.state === 'in' || statusType?.name === 'STATUS_IN_PROGRESS') {
    status = 'IN_PLAY';
  } else if (statusType?.name === 'STATUS_HALFTIME') {
    status = 'PAUSED';
  } else if (statusType?.name === 'STATUS_POSTPONED') {
    status = 'POSTPONED';
  } else if (statusType?.name === 'STATUS_CANCELED') {
    status = 'CANCELED';
  }

  // Scores
  const homeScoreRaw = parseInt(homeComp.score, 10);
  const awayScoreRaw = parseInt(awayComp.score, 10);
  const homeScore = !isNaN(homeScoreRaw) && (status === 'FINISHED' || status === 'IN_PLAY') ? homeScoreRaw : null;
  const awayScore = !isNaN(awayScoreRaw) && (status === 'FINISHED' || status === 'IN_PLAY') ? awayScoreRaw : null;

  // Real Bookmaker Odds Snapshot: ONLY from verified provider odds, NEVER fabricated!
  let verifiedOdds: VerifiedMatchOdds | undefined = undefined;
  const oddsObj = compData.odds?.[0];
  if (oddsObj) {
    const homeWinOdds = americanToDecimalOdds(oddsObj.moneyline?.home?.close?.odds ?? oddsObj.moneyline?.home?.open?.odds);
    const awayWinOdds = americanToDecimalOdds(oddsObj.moneyline?.away?.close?.odds ?? oddsObj.moneyline?.away?.open?.odds);
    const drawOdds = americanToDecimalOdds(oddsObj.drawOdds?.moneyLine ?? oddsObj.moneyline?.draw?.close?.odds);

    // Over / Under Total Goals
    let over25Goals: number | undefined = undefined;
    let under25Goals: number | undefined = undefined;
    const totalLine = parseFloat(String(oddsObj.overUnder ?? oddsObj.total?.displayName));
    if (totalLine === 2.5) {
      over25Goals = americanToDecimalOdds(oddsObj.total?.over?.close?.odds ?? oddsObj.total?.over?.open?.odds);
      under25Goals = americanToDecimalOdds(oddsObj.total?.under?.close?.odds ?? oddsObj.total?.under?.open?.odds);
    } else if (oddsObj.total?.over?.open?.line === 'o2.5') {
      over25Goals = americanToDecimalOdds(oddsObj.total?.over?.open?.odds);
      under25Goals = americanToDecimalOdds(oddsObj.total?.under?.open?.odds);
    }

    if (homeWinOdds || awayWinOdds || drawOdds || over25Goals || under25Goals) {
      verifiedOdds = {
        homeWin: homeWinOdds,
        draw: drawOdds,
        awayWin: awayWinOdds,
        over25Goals,
        under25Goals,
        // Corners and cards remain undefined unless provided by a verified provider snapshot
        bttsYes: undefined,
        bttsNo: undefined,
        over95Corners: undefined,
        under95Corners: undefined,
        over45Cards: undefined,
        under45Cards: undefined,
      };
    }
  }

  const rawClock = ev.status?.displayClock || ev.status?.clock;
  const parsedMinute = rawClock ? parseInt(String(rawClock).replace(/[^0-9]/g, ''), 10) : undefined;
  const statusDetail = ev.status?.type?.shortDetail || ev.status?.type?.description;

  return {
    id: `fix_espn_${ev.id}`,
    providerId: String(ev.id),
    providerName: 'ESPN Live Scoreboard',
    fetchTime,
    source: 'provider:espn',
    competitionId: comp.id,
    competition: comp,
    seasonYear: `${ev.season?.year || '2026'}/${(ev.season?.year || 2026) + 1}`,
    homeTeam,
    awayTeam,
    kickoffTime: ev.date,
    matchday, // Sourced from provider; never hardcoded
    status,
    minute: !isNaN(parsedMinute as number) ? parsedMinute : undefined,
    statusDetail,
    homeScore,
    awayScore,
    venue: compData.venue?.fullName || 'European Stadium',
    dataFreshness: fetchTime,
    verifiedOdds,
  };
}

export function mapDbMatchToFixture(m: any, fetchTime: string): Fixture | null {
  const rawCompKey = m.competition_id || m.competition_code || '';
  const comp = getCanonicalCompetition(String(rawCompKey));
  if (!comp || !isCanonicalCompetitionId(comp.id)) {
    logCompetitionIntegrityError(
      String(m.id || m.provider_id || 'unknown'),
      rawCompKey || null,
      'db:matches'
    );
    return null;
  }

  const inferredProvider: ExternalTeamProviderKey =
    m.source === 'provider:sportmonks' || String(m.provider_id || '').startsWith('sm:')
      ? 'sportmonks'
      : m.source === 'provider:football-data' || String(m.provider_id || '').startsWith('fdorg:')
      ? 'footballDataOrg'
      : 'footballDataCoUk';

  const homeCanon = resolveFixtureTeamCanonical({
    provider: inferredProvider,
    canonicalOrLegacyTeamId: m.home_team_id,
    name: m.home_team_name,
    competitionCode: comp.code,
  });
  const awayCanon = resolveFixtureTeamCanonical({
    provider: inferredProvider,
    canonicalOrLegacyTeamId: m.away_team_id,
    name: m.away_team_name,
    competitionCode: comp.code,
  });
  const homeLookup = lookupTeamStrength(homeCanon?.canonicalId || m.home_team_id) || lookupTeamStrength(m.home_team_name);
  const awayLookup = lookupTeamStrength(awayCanon?.canonicalId || m.away_team_id) || lookupTeamStrength(m.away_team_name);

  const homeId = homeCanon?.canonicalId || m.home_team_id;
  const awayId = awayCanon?.canonicalId || m.away_team_id;
  const homeFallbackLogo =
    getPreviousVerifiedCrestUrl(homeId) ||
    (isUsableHttpOrStoredUrl(homeLookup?.data?.crestUrl) ? homeLookup!.data!.crestUrl : null);
  const awayFallbackLogo =
    getPreviousVerifiedCrestUrl(awayId) ||
    (isUsableHttpOrStoredUrl(awayLookup?.data?.crestUrl) ? awayLookup!.data!.crestUrl : null);

  const homeTeam: Team = {
    id: homeId,
    name: m.home_team_name,
    shortName: homeCanon?.shortName || homeLookup?.data?.shortName || displayName(m.home_team_name),
    tla: homeCanon?.tla || homeLookup?.data?.tla || m.home_team_name.slice(0, 3).toUpperCase(),
    crestUrl: homeFallbackLogo || '',
    fallbackCrestUrl: homeFallbackLogo || undefined,
    attackRating: homeLookup?.data?.attackRating,
    defenseRating: homeLookup?.data?.defenseRating,
    cornerAttackRating: homeLookup?.data?.cornerAttackRating,
    disciplineRating: homeLookup?.data?.disciplineRating,
    recentForm: homeLookup?.data?.recentForm,
    hasRealTeamStrength: Boolean(homeCanon || homeLookup?.found),
  };

  const awayTeam: Team = {
    id: awayId,
    name: m.away_team_name,
    shortName: awayCanon?.shortName || awayLookup?.data?.shortName || displayName(m.away_team_name),
    tla: awayCanon?.tla || awayLookup?.data?.tla || m.away_team_name.slice(0, 3).toUpperCase(),
    crestUrl: awayFallbackLogo || '',
    fallbackCrestUrl: awayFallbackLogo || undefined,
    attackRating: awayLookup?.data?.attackRating,
    defenseRating: awayLookup?.data?.defenseRating,
    cornerAttackRating: awayLookup?.data?.cornerAttackRating,
    disciplineRating: awayLookup?.data?.disciplineRating,
    recentForm: awayLookup?.data?.recentForm,
    hasRealTeamStrength: Boolean(awayCanon || awayLookup?.found),
  };

  return {
    id: m.id || `fix_${m.provider_id}`,
    providerId: m.provider_id,
    providerName: 'Supabase PostgreSQL',
    fetchTime,
    source: m.source || 'supabase:matches',
    competitionId: comp.id,
    competition: comp,
    seasonYear: m.season || '2024/2025',
    homeTeam,
    awayTeam,
    kickoffTime: m.kickoff_time,
    matchday: m.matchday || 1,
    status: (m.status as MatchStatus) || 'FINISHED',
    homeScore: m.home_score,
    awayScore: m.away_score,
    homeHalfTimeScore: m.home_half_time_score,
    awayHalfTimeScore: m.away_half_time_score,
    homeCorners: m.home_corners,
    awayCorners: m.away_corners,
    homeFirstHalfCorners: m.home_first_half_corners,
    awayFirstHalfCorners: m.away_first_half_corners,
    homeYellowCards: m.home_yellow_cards,
    awayYellowCards: m.away_yellow_cards,
    homeRedCards: m.home_red_cards,
    awayRedCards: m.away_red_cards,
    homeShots: m.home_shots,
    awayShots: m.away_shots,
    homeShotsOnTarget: m.home_shots_on_target,
    awayShotsOnTarget: m.away_shots_on_target,
    referee: m.referee || undefined,
    dataFreshness: m.updated_at || fetchTime,
  };
}

export class LiveFootballDataProvider implements FootballDataProvider {
  private lastGoodCachedFixtures: Fixture[] = [];
  private lastGoodSyncTime: string = '';
  private lastSyncEpochMs: number = 0;
  private lastProviderUsed: string = 'Football-Data.org v4 + Sportmonks v3';
  private lastFailedProvider?: string;
  private lastQuotaHeaders?: Record<string, string>;
  private activeSyncPromise: Promise<{
    ok: boolean;
    count: number;
    rowsWrittenToFixtures: number;
    rejectedFixtures: number;
    providerUsed: string;
    recentResultsSync?: RecentResultsSyncResult;
  }> | null = null;
  private liveMetaById = new Map<string, {
    verifiedOdds?: VerifiedMatchOdds;
    matchday?: number;
    minute?: number;
    statusDetail?: string;
    providerName?: string;
  }>();
  private inFlightLiveFixtures = new Map<string, Promise<LiveFixturesResult>>();

  async getHealth(): Promise<ProviderHealth> {
    checkAndLogStartupEnv();

    const missing: string[] = [];
    const providers: string[] = [];

    if (process.env.FOOTBALL_DATA_API_KEY?.trim()) {
      providers.push('Football-Data.org v4 (Free)');
    } else {
      missing.push('FOOTBALL_DATA_API_KEY');
    }

    const sportmonksKey = process.env.SPORTMONKS_API_TOKEN?.trim() || process.env.SPORTSMONK_API_KEY?.trim() || process.env.SPORTMONKS_API_KEY?.trim();
    if (sportmonksKey) {
      providers.push('Sportmonks v3 (Free)');
    } else {
      missing.push('SPORTMONKS_API_TOKEN');
    }

    const footballCompCount = Object.keys(CANONICAL_COMPETITIONS).filter(id => id !== 'comp_nba').length;
    const freshness = await getStoredSportFreshness('football');

    return {
      providerName: providers.join(' + ') || 'Unconfigured',
      isConfigured: providers.length > 0,
      status: freshness.isStaleBeyondLimit && freshness.syncState?.status === 'ERROR' ? 'ERROR' : 'ONLINE',
      lastSyncTimestamp: freshness.newestUpdatedAt || this.lastGoodSyncTime || new Date().toISOString(),
      activeLeaguesCount: footballCompCount,
      message: `Scheduled twice-daily cron pipelines active (Vercel Hobby 06:00 UTC + GitHub Actions 18:00 UTC): ${providers.join(', ')}. App reads from Supabase Postgres / DB only.`,
      missingEnvVars: missing,
      quotaHeaders: freshness.syncState?.quotaHeaders || this.lastQuotaHeaders,
    };
  }

  async getCompetitions(): Promise<Competition[]> {
    // DB-only read path: never triggers external provider calls per visitor
    const res = await getCompetitionsFromDatabase('football');
    return res.competitions;
  }

  public buildBaseEnrichedFixture(fixture: Fixture): Fixture {
    const liveMeta = this.liveMetaById.get(fixture.id);
    const compCode = fixture.competition?.code;
    const homeStats = matchesStore.getTeamStatsSync(fixture.homeTeam, fixture.kickoffTime, compCode);
    const awayStats = matchesStore.getTeamStatsSync(fixture.awayTeam, fixture.kickoffTime, compCode);

    const canonicalHomeName = displayName(fixture.homeTeam) || fixture.homeTeam.shortName || fixture.homeTeam.name;
    const canonicalAwayName = displayName(fixture.awayTeam) || fixture.awayTeam.shortName || fixture.awayTeam.name;

    const enrichedHome: Team = {
      ...fixture.homeTeam,
      id: homeStats.teamId || fixture.homeTeam.id,
      name: canonicalHomeName,
      shortName: canonicalHomeName,
      storedMatchCount: homeStats.storedMatchCount,
      lastMatchDate: homeStats.lastMatchDate,
      daysSinceLastMatch: homeStats.daysSinceLastMatch,
      matchesInLast120Days: homeStats.matchesInLast120Days,
      isPromoted: homeStats.isPromoted,
      attackRating: homeStats.storedMatchCount > 0 ? homeStats.attackRating : undefined,
      defenseRating: homeStats.storedMatchCount > 0 ? homeStats.defenseRating : undefined,
      cornerAttackRating: homeStats.storedMatchCount > 0 ? homeStats.cornerAttackRating : undefined,
      disciplineRating: homeStats.storedMatchCount > 0 ? homeStats.disciplineRating : undefined,
      recentForm: homeStats.recentForm,
      hasRealTeamStrength: homeStats.storedMatchCount > 0,
    };

    const enrichedAway: Team = {
      ...fixture.awayTeam,
      id: awayStats.teamId || fixture.awayTeam.id,
      name: canonicalAwayName,
      shortName: canonicalAwayName,
      storedMatchCount: awayStats.storedMatchCount,
      lastMatchDate: awayStats.lastMatchDate,
      daysSinceLastMatch: awayStats.daysSinceLastMatch,
      matchesInLast120Days: awayStats.matchesInLast120Days,
      isPromoted: awayStats.isPromoted,
      attackRating: awayStats.storedMatchCount > 0 ? awayStats.attackRating : undefined,
      defenseRating: awayStats.storedMatchCount > 0 ? awayStats.defenseRating : undefined,
      cornerAttackRating: awayStats.storedMatchCount > 0 ? awayStats.cornerAttackRating : undefined,
      disciplineRating: awayStats.storedMatchCount > 0 ? awayStats.disciplineRating : undefined,
      recentForm: awayStats.recentForm,
      hasRealTeamStrength: awayStats.storedMatchCount > 0,
    };

    const mergedOdds = matchesStore.getVerifiedOddsSync(
      fixture.id,
      fixture.verifiedOdds || liveMeta?.verifiedOdds
    );

    const updatedFixture: Fixture = {
      ...fixture,
      providerName: liveMeta?.providerName || fixture.providerName,
      matchday: liveMeta?.matchday ?? fixture.matchday,
      minute: liveMeta?.minute ?? fixture.minute,
      statusDetail: liveMeta?.statusDetail ?? fixture.statusDetail,
      verifiedOdds: mergedOdds,
      homeTeam: enrichedHome,
      awayTeam: enrichedAway,
    };

    const stats = getFixtureStatistics({ ...updatedFixture, serverStats: undefined });
    updatedFixture.serverStats = stats;
    updatedFixture.insufficientData = Boolean(stats.insufficientData);
    updatedFixture.hasRealTeamStrength = Boolean(stats.hasRealTeamStrength);
    updatedFixture.noRecommendationReason = stats.noRecommendationReason;
    updatedFixture.isDerby = stats.isDerby;
    updatedFixture.derbyName = stats.derbyName;
    if (stats.leagueCapabilities) {
      updatedFixture.missingDataFlags = {
        corners: !stats.leagueCapabilities.hasCorners,
        cards: !stats.leagueCapabilities.hasCards,
        halves: !stats.leagueCapabilities.hasHalfTimeGoals,
      };
    }

    return updatedFixture;
  }

  public attachStoredFootballPickToFixture(
    fixture: Fixture,
    bundle?: StoredFootballPickBundle
  ): Fixture {
    const updatedFixture: Fixture = { ...fixture };
    if (bundle) {
      if (bundle.serverStats) {
        updatedFixture.serverStats = bundle.serverStats;
        updatedFixture.insufficientData = Boolean(bundle.serverStats.insufficientData);
        updatedFixture.hasRealTeamStrength = Boolean(bundle.serverStats.hasRealTeamStrength);
        updatedFixture.isDerby = bundle.serverStats.isDerby;
        updatedFixture.derbyName = bundle.serverStats.derbyName;
        updatedFixture.noRecommendationReason =
          bundle.noRecommendationReason || bundle.serverStats.noRecommendationReason;
        if (bundle.serverStats.leagueCapabilities) {
          updatedFixture.missingDataFlags = {
            corners: !bundle.serverStats.leagueCapabilities.hasCorners,
            cards: !bundle.serverStats.leagueCapabilities.hasCards,
            halves: !bundle.serverStats.leagueCapabilities.hasHalfTimeGoals,
          };
        }
      } else if (bundle.noRecommendationReason) {
        updatedFixture.noRecommendationReason = bundle.noRecommendationReason;
      }

      if (bundle.isHidden || bundle.voidedReason) {
        updatedFixture.noRecommendationReason =
          bundle.voidedReason || 'Pick hidden or voided by system administration.';
        updatedFixture.writtenExplanation = undefined;
      } else if (bundle.writtenExplanation) {
        updatedFixture.writtenExplanation = bundle.writtenExplanation;
        if (!bundle.serverStats) {
          const isThin = bundle.writtenExplanation.reasoning?.status === 'thin_history';
          updatedFixture.insufficientData = isThin;
          updatedFixture.hasRealTeamStrength = !isThin;
        }
      }
      return updatedFixture;
    }

    updatedFixture.insufficientData = true;
    updatedFixture.noRecommendationReason =
      updatedFixture.noRecommendationReason || 'Awaiting scheduled pick recomputation';
    return updatedFixture;
  }

  private enrichFixtureWithDbStats(fixture: Fixture): Fixture {
    const updatedFixture = this.buildBaseEnrichedFixture(fixture);
    const stats = updatedFixture.serverStats || getFixtureStatistics(updatedFixture);

    try {
      const canonicalExpl = this.canonicalSlateCache?.explanations.get(updatedFixture.id);
      if (canonicalExpl) {
        updatedFixture.writtenExplanation = canonicalExpl;
      } else {
        const isUpcoming = updatedFixture.status === 'TIMED' || updatedFixture.status === 'SCHEDULED';
        const kickoffMs = Date.parse(updatedFixture.kickoffTime);
        const isPreKickoff = isUpcoming && Number.isFinite(kickoffMs) && kickoffMs > Date.now();
        const storedExpl = loadStoredFootballExplanation(updatedFixture.id, {
          requireCurrentVersion: isPreKickoff,
        });
        const storedHomeSamples = Number(storedExpl?.reasoning?.homeSampleMatches ?? stats.homeSampleMatches ?? 0);
        const storedAwaySamples = Number(storedExpl?.reasoning?.awaySampleMatches ?? stats.awaySampleMatches ?? 0);
        const isStaleThinHistory =
          isPreKickoff &&
          storedExpl?.reasoning?.status === 'thin_history' &&
          (!stats.insufficientData || (storedHomeSamples >= 10 && storedAwaySamples >= 10));
        if (storedExpl && !isStaleThinHistory) {
          updatedFixture.writtenExplanation = storedExpl;
        } else {
          const ctx = buildFixtureContextFromStats(updatedFixture, stats);
          const evaluated = evaluateFixtureMarkets(ctx);
          updatedFixture.writtenExplanation = persistOrLoadImmutableFootballExplanation(
            updatedFixture,
            evaluated,
            ctx
          );
        }
      }
    } catch {
      // Non-fatal explanation attachment failure
    }

    return updatedFixture;
  }

  private canonicalSlateCache: {
    expiresAt: number;
    explanations: Map<string, WrittenMatchExplanation>;
  } | null = null;
  private inFlightCanonicalSlate: Promise<Map<string, WrittenMatchExplanation>> | null = null;

  public bustCanonicalSlateCache(): void {
    this.canonicalSlateCache = null;
    void serverCache.bust('eval_fixture:');
    void serverCache.bust('fixture_factors:');
    void serverCache.bust('predictions_today_');
  }

  /**
   * Single Source of Truth for football headline picks:
   * Always evaluates the full unfiltered DB football slate deterministically once,
   * reconciles with immutable/current-version `football_picks` rows, and persists any
   * missing pre-kickoff rows so every list, filter, detail, saved, and slip surface agrees.
   */
  public async ensureCanonicalFootballSlate(
    forceRefresh = false
  ): Promise<Map<string, WrittenMatchExplanation>> {
    if (!forceRefresh && this.canonicalSlateCache && Date.now() < this.canonicalSlateCache.expiresAt) {
      return this.canonicalSlateCache.explanations;
    }
    if (!forceRefresh && this.inFlightCanonicalSlate) {
      return this.inFlightCanonicalSlate;
    }

    const work = (async () => {
      const out = new Map<string, WrittenMatchExplanation>();
      let allDbFixtures: Fixture[] = [];
      if (isSupabaseConfigured && supabase) {
        try {
          allDbFixtures = await getFixturesFromDatabase({ sport: 'football' });
        } catch {
          allDbFixtures = [];
        }
      }
      if (allDbFixtures.length === 0 && this.lastGoodCachedFixtures.length > 0) {
        allDbFixtures = this.lastGoodCachedFixtures.filter((f) => f.sport !== 'basketball');
      }
      if (allDbFixtures.length === 0) {
        this.canonicalSlateCache = { expiresAt: Date.now() + 30_000, explanations: out };
        return out;
      }

      await matchesStore.preloadForFixtures(allDbFixtures);
      const storedBatch = await loadStoredFootballPicksBatch(allDbFixtures.map((f) => f.id));

      const inputs = allDbFixtures.map((raw) => {
        const fixture = this.buildBaseEnrichedFixture(raw);
        const stats = fixture.serverStats || getFixtureStatistics(fixture);
        const context = buildFixtureContextFromStats(fixture, stats);

        const isUpcoming = fixture.status === 'TIMED' || fixture.status === 'SCHEDULED';
        const kickoffMs = Date.parse(fixture.kickoffTime);
        const isPreKickoff = isUpcoming && Number.isFinite(kickoffMs) && kickoffMs > Date.now();
        const storedBundle = storedBatch.get(fixture.id);
        const stored =
          storedBundle?.writtenExplanation &&
          (!isPreKickoff ||
            storedBundle.modelVersion === CURRENT_FOOTBALL_EXPLANATION_MODEL_VERSION)
            ? storedBundle.writtenExplanation
            : loadStoredFootballExplanation(fixture.id, {
                requireCurrentVersion: isPreKickoff,
              });
        const storedHomeSamples = Number(stored?.reasoning?.homeSampleMatches ?? stats.homeSampleMatches ?? 0);
        const storedAwaySamples = Number(stored?.reasoning?.awaySampleMatches ?? stats.awaySampleMatches ?? 0);
        const isStaleThin =
          isPreKickoff &&
          stored?.reasoning?.status === 'thin_history' &&
          (!stats.insufficientData || (storedHomeSamples >= 10 && storedAwaySamples >= 10));

        return {
          fixture,
          context,
          lockedWrittenExplanation: stored && !isStaleThin ? stored : null,
        };
      });

      const canonicalSlate = evaluateCanonicalFootballSlate(inputs, 0.30);
      for (const item of canonicalSlate) {
        try {
          const expl = persistOrLoadImmutableFootballExplanation(
            item.fixture,
            item.evaluation,
            item.context
          );
          out.set(item.fixtureId, expl);
        } catch {
          // Non-fatal
        }
      }

      this.canonicalSlateCache = {
        expiresAt: Date.now() + 60_000,
        explanations: out,
      };
      return out;
    })();

    this.inFlightCanonicalSlate = work;
    try {
      return await work;
    } finally {
      this.inFlightCanonicalSlate = null;
    }
  }

  private applyLiveFilters(
    fixtures: Fixture[],
    params?: { competitionId?: string; status?: string; day?: string; timeZone?: string; view?: 'main' | 'results' }
  ): Fixture[] {
    let filtered = fixtures;
    // Rule 3: Filter by canonical competition_id(s) ONLY
    const filterIds = parseCompetitionFilterIds(params?.competitionId);
    if (filterIds !== null) {
      if (filterIds.length === 0) {
        return [];
      }
      const allowed = new Set(filterIds);
      filtered = filtered.filter((f) => allowed.has((f.competitionId || '').toLowerCase()));
    }
    if (params?.status && params.status !== 'ALL') {
      filtered = filtered.filter(f => f.status === params.status);
    }
    if (params?.day && params.day !== 'ALL') {
      filtered = filtered.filter(f => matchesDayFilter(f.kickoffTime, params.day!, new Date(), params.timeZone));
    }
    if (params?.view === 'main' || params?.view === 'results') {
      const cutoffMs = Date.now() - 86_400_000;
      filtered = filtered.filter((f) => {
        const koMs = new Date(f.kickoffTime).getTime();
        if (!Number.isFinite(koMs)) return params.view === 'main';
        return params.view === 'main' ? koMs >= cutoffMs : koMs < cutoffMs;
      });
      if (params.view === 'results') {
        filtered = [...filtered].sort(
          (a, b) => new Date(b.kickoffTime).getTime() - new Date(a.kickoffTime).getTime()
        );
      }
    }
    return filtered;
  }

  /**
   * Synchronizes real verified football fixtures from providers into Supabase/DB.
   * Invoked ONLY by scheduled cron (/api/v1/sync) or explicit admin sync — NEVER by visitor reads.
   *
   * Supports two-speed polling + priority-tier quota budgeting:
   * - mode='live': Polls live (IN_PLAY/PAUSED) & near-kickoff (<=6h) leagues + yesterday/today (-1..+1d)
   * - mode='schedule': Polls far-future schedule (+1..+14d) less often (every 6h), prioritising Tier 1 -> Tier 2 -> Tier 3
   * - mode='full': Polls full -1..+14d window with priority-tier budget protection
   */
  async ensureSynced(
    forceOrOptions: boolean | { force?: boolean; mode?: SyncMode; maxCalls?: number; skipRecentResults?: boolean } = false
  ): Promise<{
    ok: boolean;
    count: number;
    rowsWrittenToFixtures: number;
    rejectedFixtures: number;
    providerUsed: string;
    callsMade: number;
    skippedLeagues: SkippedLeagueRecord[];
    mode: SyncMode;
    recentResultsSync?: RecentResultsSyncResult;
  }> {
    const opts = typeof forceOrOptions === 'boolean' ? { force: forceOrOptions } : forceOrOptions;
    const force = Boolean(opts.force);
    const mode: SyncMode = opts.mode || 'full';
    const skipRecentResults = Boolean(opts.skipRecentResults);

    const { dateFrom, dateTo, datesList } = computeRequestDateWindow(14);
    const syncCacheKey = serverCache.getFixtureCacheKey(`SYNC_${mode.toUpperCase()}`, dateFrom, dateTo, 'football');

    if (!force) {
      const cachedFlag = await serverCache.get<{ count: number; rowsWrittenToFixtures?: number; providerUsed: string }>(syncCacheKey);
      if (cachedFlag && Date.now() - this.lastSyncEpochMs < 120_000) {
        return {
          ok: true,
          count: cachedFlag.count,
          rowsWrittenToFixtures: cachedFlag.rowsWrittenToFixtures ?? cachedFlag.count,
          rejectedFixtures: 0,
          providerUsed: cachedFlag.providerUsed,
          callsMade: 0,
          skippedLeagues: [],
          mode,
        };
      }
    }

    if (this.activeSyncPromise) {
      const res = await this.activeSyncPromise;
      return {
        ...res,
        callsMade: 0,
        skippedLeagues: [],
        mode,
      };
    }

    let totalCallsMade = 0;
    const skippedLeagues: SkippedLeagueRecord[] = [];
    const attemptIso = new Date().toISOString();

    this.activeSyncPromise = (async () => {
      const fetchTime = attemptIso;
      let ingestedFixtures: Fixture[] = [];
      let providerNameUsed = '';
      let lastFailureMsg: string | null = null;
      let lastFailureStatus: number | null = null;
      let lastFailureBody: string | null = null;

      // Determine window for Football-Data.org & Sportmonks based on polling mode
      const todayYmd = new Date().toISOString().slice(0, 10);
      const tomorrowDt = new Date();
      tomorrowDt.setUTCDate(tomorrowDt.getUTCDate() + 1);
      const tomorrowYmd = tomorrowDt.toISOString().slice(0, 10);
      const plus2Dt = new Date();
      plus2Dt.setUTCDate(plus2Dt.getUTCDate() + 2);
      const plus2Ymd = plus2Dt.toISOString().slice(0, 10);

      const apiDateFrom = mode === 'schedule' ? plus2Ymd : dateFrom;
      const apiDateTo = mode === 'live' ? tomorrowYmd : dateTo;
      let fdFailed = false;
      const resultsSyncBudgetDeadline = Date.now() + 44_000;

      // 1. Primary Free-Tier Provider: Football-Data.org v4 (chunked into <=10-day spans to avoid HTTP 400!)
      const footballDataKey = process.env.FOOTBALL_DATA_API_KEY?.trim();
      let fdParsedAll: Fixture[] = [];
      if (footballDataKey && mode !== 'results') {
        const chunks = splitDateRangeChunks(apiDateFrom, apiDateTo, 10);
        let fdQuotaHeaders: Record<string, string> = {};
        let fdQuotaRemaining: string | null = null;
        let fdLastHttpStatus: number | null = 200;
        let fdCalls = 0;

        for (const chunk of chunks) {
          const url = `https://api.football-data.org/v4/matches?dateFrom=${chunk.dateFrom}&dateTo=${chunk.dateTo}`;
          fdCalls++;
          totalCallsMade++;
          const res = await loggedProviderFetch('football-data', url, {
            headers: {
              'X-Auth-Token': footballDataKey,
              'X-Unfold-Goals': 'true',
            },
            syncMode: mode,
            timeoutMs: 10000,
            deadlineMs: resultsSyncBudgetDeadline,
          });
          fdQuotaHeaders = res.quotaHeaders;
          fdQuotaRemaining = res.quotaRemaining;
          fdLastHttpStatus = res.status;

          if (res.ok && res.json) {
            const rawMatches = res.json.matches || [];
            const parsed = rawMatches
              .map((m: any) => parseFootballDataMatch(m, fetchTime))
              .filter((f: Fixture | null): f is Fixture => f !== null);
            fdParsedAll.push(...parsed);
          } else {
            fdFailed = true;
            this.lastFailedProvider = 'Football-Data.org';
            this.lastQuotaHeaders = res.quotaHeaders;
            lastFailureMsg = res.error || `HTTP ${res.status}`;
            lastFailureStatus = res.status;
            lastFailureBody = res.bodyText.slice(0, 400);
          }

          const remNum = fdQuotaRemaining ? parseInt(fdQuotaRemaining, 10) : NaN;
          if (!isNaN(remNum) && remNum <= 1) {
            break;
          }
        }

        await upsertProviderSyncState('provider:football-data', {
          sport: 'football',
          providerName: 'Football-Data.org v4',
          status: fdFailed && fdParsedAll.length === 0 ? 'ERROR' : 'ONLINE',
          lastAttemptAt: attemptIso,
          ...(fdParsedAll.length > 0 || !fdFailed
            ? { lastSuccessAt: attemptIso, lastError: null, lastHttpStatus: fdLastHttpStatus ?? 200, lastResponseBody: null }
            : { lastError: lastFailureMsg, lastHttpStatus: lastFailureStatus, lastResponseBody: lastFailureBody }),
          quotaRemaining: fdQuotaRemaining,
          quotaHeaders: fdQuotaHeaders,
          callsUsedLastRun: fdCalls,
        });

        if (fdParsedAll.length > 0) {
          ingestedFixtures.push(...fdParsedAll);
          providerNameUsed = 'Football-Data.org v4';
        }
      }

      // 2. Secondary Free-Tier Provider: Sportmonks v3 (covers SC0 & DNK, and PL/BL1 fallback if primary failed)
      const sportmonksToken =
        process.env.SPORTMONKS_API_TOKEN?.trim() ||
        process.env.SPORTSMONK_API_KEY?.trim() ||
        process.env.SPORTMONKS_API_KEY?.trim();
      if (sportmonksToken && mode !== 'results') {
        let smCalls = 0;
        let smLastOk = false;
        let smLastStatus: number | null = null;
        let smLastErr: string | null = null;
        let smLastBody: string | null = null;
        let smQuotaHeaders: Record<string, string> = {};
        let smQuotaRemaining: string | null = null;
        const smParsedAll: Fixture[] = [];

        for (let page = 1; page <= 3; page++) {
          const smUrl = `https://api.sportmonks.com/v3/football/fixtures/between/${apiDateFrom}/${apiDateTo}?api_token=${sportmonksToken}&include=participants;league;round;scores;state&per_page=50&page=${page}`;
          smCalls++;
          totalCallsMade++;
          const res = await loggedProviderFetch('sportmonks', smUrl, {
            syncMode: mode,
            timeoutMs: 10000,
          });
          smLastStatus = res.status;
          smQuotaHeaders = res.quotaHeaders;
          smQuotaRemaining = res.quotaRemaining;

          if (res.ok && res.json) {
            smLastOk = true;
            const rawList = res.json.data || [];
            const parsed = rawList
              .map((m: any) => parseSportmonksMatch(m, fetchTime))
              .filter((f: Fixture | null): f is Fixture => f !== null);
            smParsedAll.push(...parsed);
            if (!res.json.pagination?.has_more) {
              break;
            }
          } else {
            smLastErr = res.error || `HTTP ${res.status}`;
            smLastBody = res.bodyText.slice(0, 400);
            if (fdParsedAll.length === 0) {
              this.lastFailedProvider = 'Sportmonks';
              this.lastQuotaHeaders = res.quotaHeaders;
              lastFailureMsg = smLastErr;
              lastFailureStatus = res.status;
              lastFailureBody = smLastBody;
            }
            break;
          }
        }

        await upsertProviderSyncState('provider:sportmonks', {
          sport: 'football',
          providerName: 'Sportmonks v3',
          status: smLastOk ? 'ONLINE' : 'ERROR',
          lastAttemptAt: attemptIso,
          ...(smLastOk
            ? { lastSuccessAt: attemptIso, lastError: null, lastHttpStatus: smLastStatus ?? 200, lastResponseBody: null }
            : { lastError: smLastErr, lastHttpStatus: smLastStatus, lastResponseBody: smLastBody }),
          quotaRemaining: smQuotaRemaining,
          quotaHeaders: smQuotaHeaders,
          callsUsedLastRun: smCalls,
        });

        const additionalOnly = fdParsedAll.length > 0
          ? smParsedAll.filter(f => SPORTMONKS_FREE_ADDITIONAL_CODES.has(f.competition.code))
          : smParsedAll;

        if (additionalOnly.length > 0) {
          ingestedFixtures.push(...additionalOnly);
          providerNameUsed = providerNameUsed
            ? `${providerNameUsed} + Sportmonks v3`
            : 'Sportmonks v3';
        }
      }

      // 2b. Upcoming fixtures & pre-kickoff referee assignments from football-data.co.uk/fixtures.csv
      // Parses EVERY row (even without Referee) for secondary leagues (E2,E3,EC,SC1,SC2,SC3,SP2,I2,D2,F2,B1,T1/TSL,G1)
      // and keeps existing referee patching for all leagues.
      const existingTeamsByKey = mode !== 'results' ? await loadExistingTeamsLookupMap() : new Map();
      const csvCoveredCodes = new Set<string>();
      const primaryCoveredCodes = new Set<string>(
        ingestedFixtures.map((f) => String(f.competition?.code || '').toUpperCase()).filter(Boolean)
      );

      const isDuplicateUpcomingFixture = (candidate: Fixture, existingList: Fixture[]): boolean => {
        const candComp = String(candidate.competitionId || '').toLowerCase();
        const candHome = String(candidate.homeTeam?.id || '').toLowerCase();
        const candAway = String(candidate.awayTeam?.id || '').toLowerCase();
        const candDate = String(candidate.kickoffTime || '').slice(0, 10);
        const candMs = Date.parse(candidate.kickoffTime || '');
        return existingList.some((ex) => {
          if (String(ex.competitionId || '').toLowerCase() !== candComp) return false;
          if (String(ex.homeTeam?.id || '').toLowerCase() !== candHome) return false;
          if (String(ex.awayTeam?.id || '').toLowerCase() !== candAway) return false;
          if (candDate && String(ex.kickoffTime || '').slice(0, 10) === candDate) return true;
          const exMs = Date.parse(ex.kickoffTime || '');
          return Number.isFinite(candMs) && Number.isFinite(exMs) && Math.abs(candMs - exMs) <= 36 * 3600_000;
        });
      };

      if (mode !== 'results') {
        try {
          const csvFeed = await fetchFootballDataCoUkUpcomingFixturesAndReferees({
            fetchTime,
            existingTeamsByKey,
          });

          if (csvFeed.assignments.length > 0 && ingestedFixtures.some((f) => !f.referee && f.status !== 'FINISHED')) {
            applyUpcomingRefereesToFixtures(ingestedFixtures, csvFeed.assignments);
          }

          for (const c of csvFeed.coveredCompCodes) {
            csvCoveredCodes.add(c.toUpperCase());
          }

          let csvAdded = 0;
          for (const fix of csvFeed.fixtures) {
            if (!isDuplicateUpcomingFixture(fix, ingestedFixtures)) {
              ingestedFixtures.push(fix);
              csvAdded++;
            }
          }
          if (csvAdded > 0) {
            providerNameUsed = providerNameUsed
              ? `${providerNameUsed} + football-data.co.uk fixtures.csv`
              : 'football-data.co.uk fixtures.csv';
          }
        } catch {
          // Non-fatal: primary fixtures proceed if fixtures.csv is temporarily unavailable
        }
      }

      // 2c. OpenFootball football.json (CC0) fallback ONLY for leagues missed by primary APIs & fixtures.csv
      let openFootballAvailableCodes = new Set<string>();
      if (mode !== 'results') {
        try {
          const excludeCompCodes = new Set<string>([
            ...Array.from(primaryCoveredCodes),
            ...Array.from(csvCoveredCodes),
          ]);
          const ofResult = await openFootballService.fetchUpcomingFixturesFallback({
            dateFrom,
            dateTo,
            fetchTime,
            excludeCompCodes,
            existingTeamsByKey,
          });
          openFootballAvailableCodes = new Set(ofResult.checkedAvailableCompCodes);

          let ofAdded = 0;
          for (const fix of ofResult.fixtures) {
            if (!isDuplicateUpcomingFixture(fix, ingestedFixtures)) {
              ingestedFixtures.push(fix);
              ofAdded++;
            }
          }
          if (ofAdded > 0) {
            providerNameUsed = providerNameUsed
              ? `${providerNameUsed} + OpenFootball CC0`
              : 'OpenFootball CC0';
          }
        } catch {
          // Non-fatal
        }
      }

      // Record leagues still without an active upcoming source in skippedLeagues (no ESPN/API-Football/TheSportsDB polling)
      for (const uncovered of getUncoveredFootballCompetitions()) {
        const upperCode = uncovered.code.toUpperCase();
        if (csvCoveredCodes.has(upperCode) || openFootballAvailableCodes.has(upperCode)) continue;
        skippedLeagues.push({
          leagueCode: uncovered.code,
          leagueName: uncovered.name,
          tier: (uncovered.tier === 1 ? 1 : uncovered.tier === 2 ? 2 : 3) as 1 | 2 | 3,
          provider: 'none',
          reason: FIXTURES_NOT_AVAILABLE_LABEL,
        });
      }

      await upsertProviderSyncState('provider:espn_soccer', {
        sport: 'football',
        providerName: 'ESPN Soccer Scoreboard',
        status: 'RETIRED',
        lastAttemptAt: attemptIso,
        lastError: null,
        lastHttpStatus: null,
        lastResponseBody: 'Retired from scheduled football fixture sync in favor of Football-Data.org, Sportmonks, football-data.co.uk fixtures.csv, and OpenFootball CC0.',
        quotaRemaining: '0/0 retired',
        callsUsedLastRun: 0,
        callsToday: 0,
      });

      // 3. Validate Integrity, Persist Fixtures to `fixtures`, and Persist Finished Results to `matches`
      if (ingestedFixtures.length > 0) {
        const integrityReport = validateFixtureIntegrity(ingestedFixtures, {
          dateFrom,
          dateTo,
        });

        if (integrityReport.validFixtures.length > 0) {
          for (const f of integrityReport.validFixtures) {
            this.liveMetaById.set(f.id, {
              verifiedOdds: f.verifiedOdds,
              matchday: f.matchday,
              minute: f.minute,
              statusDetail: f.statusDetail,
              providerName: f.providerName,
            });
          }

          const dbWrite = await syncFootballFixturesToDatabase(
            integrityReport.validFixtures,
            mode === 'schedule' ? undefined : dateFrom
          );

          // Persist FINISHED match results into `matches` + `teams` so Football-Data.org/Sportmonks update results history too
          const finishedToStore = integrityReport.validFixtures
            .filter(f => f.status === 'FINISHED' && f.homeScore !== null && f.awayScore !== null)
            .map(f => {
              const hs = f.homeScore as number;
              const as = f.awayScore as number;
              const prefix = f.source === 'provider:sportmonks' ? 'sm' : 'fdorg';
              const pid = `${prefix}:${f.providerId}`;
              return {
                id: pid,
                provider_id: pid,
                competition_code: f.competition.code,
                season: f.seasonYear.replace('/', ''),
                matchday: f.matchday ?? null,
                home_team_id: f.homeTeam.id,
                away_team_id: f.awayTeam.id,
                home_team_name: f.homeTeam.name,
                away_team_name: f.awayTeam.name,
                kickoff_time: f.kickoffTime,
                kickoff_date: f.kickoffTime ? f.kickoffTime.slice(0, 10) : null,
                status: 'FINISHED' as const,
                home_score: hs,
                away_score: as,
                home_half_time_score: f.homeHalfTimeScore ?? null,
                away_half_time_score: f.awayHalfTimeScore ?? null,
                referee: f.referee ?? null,
                result: hs > as ? 'H' : hs === as ? 'D' : 'A',
                source: f.source || 'provider:football-data',
              };
            });

          if (finishedToStore.length > 0) {
            try {
              await matchesStore.upsertMatches(finishedToStore);
            } catch (e: any) {
              if (isProductionRuntime()) {
                throw e;
              }
              console.warn('[FootballDataProvider] Non-fatal matches result sync warning:', e?.message || e);
            }
          }

          // 3b. Automatic 14-day results ingestion + FINISHED fixtures completeness check (skipped in fast fixtures step)
          let recentResultsSync: RecentResultsSyncResult | undefined;
          if (!skipRecentResults) {
            try {
              recentResultsSync = await syncRecentResultsAndCompleteness({
                syncMode: mode,
                deadlineMs: resultsSyncBudgetDeadline,
                alreadyFetchedFixtures: integrityReport.validFixtures,
                skipFdYesterdayToday: fdParsedAll.length > 0 && !fdFailed && mode !== 'schedule',
              });
              totalCallsMade +=
                recentResultsSync.callsMade.footballDataOrg +
                recentResultsSync.callsMade.sportmonks +
                recentResultsSync.callsMade.espn;
            } catch (e: any) {
              if (isProductionRuntime()) throw e;
              console.warn('[FootballDataProvider] Recent results sync warning:', e?.message || e);
            }
          }

          this.lastGoodCachedFixtures = integrityReport.validFixtures;
          this.lastGoodSyncTime = formatUtcTimeStamp(attemptIso);
          this.lastSyncEpochMs = Date.now();
          this.lastProviderUsed = providerNameUsed;

          await upsertProviderSyncState('football', {
            sport: 'football',
            providerName: providerNameUsed,
            status: 'ONLINE',
            lastAttemptAt: attemptIso,
            lastSuccessAt: attemptIso,
            lastError: null,
            lastHttpStatus: 200,
            lastResponseBody: null,
            quotaHeaders: this.lastQuotaHeaders || {},
            skippedLeagues,
            callsUsedLastRun: totalCallsMade,
          });

          const ttl = Math.min(900, serverCache.computeFixtureTTL(integrityReport.validFixtures));
          await serverCache.set(syncCacheKey, { count: integrityReport.validFixtures.length, rowsWrittenToFixtures: dbWrite.upserted, providerUsed: providerNameUsed }, ttl);
          matchesStore.clearPreloadCache();
          this.bustCanonicalSlateCache();
          await serverCache.bust('live_fixtures:');

          return {
            ok: true,
            count: integrityReport.validFixtures.length,
            rowsWrittenToFixtures: dbWrite.upserted,
            rejectedFixtures: dbWrite.rejected,
            providerUsed: providerNameUsed,
            recentResultsSync,
          };
        }
      }

      // Even when upcoming/live fixtures refresh returned 0 rows (or mode === 'results'),
      // run last-14-day finished results ingestion & completeness check unless skipped.
      let recentResultsSync: RecentResultsSyncResult | undefined;
      if (!skipRecentResults || mode === 'results') {
        try {
          recentResultsSync = await syncRecentResultsAndCompleteness({
            syncMode: mode,
            deadlineMs: resultsSyncBudgetDeadline,
            skipFdYesterdayToday: false,
          });
          totalCallsMade +=
            recentResultsSync.callsMade.footballDataOrg +
            recentResultsSync.callsMade.sportmonks +
            recentResultsSync.callsMade.espn;
          if (recentResultsSync.upsertedCount > 0) {
            matchesStore.clearPreloadCache();
            this.bustCanonicalSlateCache();
            await serverCache.bust('live_fixtures:');
          }
        } catch (e: any) {
          if (isProductionRuntime()) throw e;
          console.warn('[FootballDataProvider] Standalone results sync warning:', e?.message || e);
        }
      }

      if (mode === 'results' && recentResultsSync) {
        await upsertProviderSyncState('football', {
          sport: 'football',
          providerName: 'Results Sync (FD.org + Sportmonks + ESPN)',
          status: recentResultsSync.ok ? 'ONLINE' : 'ERROR',
          lastAttemptAt: attemptIso,
          ...(recentResultsSync.ok ? { lastSuccessAt: attemptIso, lastError: null, lastHttpStatus: 200 } : { lastError: recentResultsSync.errors.join('; ') || 'Results sync failed' }),
          callsUsedLastRun: totalCallsMade,
        });
        return {
          ok: recentResultsSync.ok,
          count: recentResultsSync.upsertedCount,
          rowsWrittenToFixtures: 0,
          rejectedFixtures: 0,
          providerUsed: 'Results Sync (FD.org + Sportmonks + ESPN)',
          recentResultsSync,
        };
      }

      // Refresh failed or returned 0 fixtures: preserve last good fixtures in DB and record error in sync state
      await upsertProviderSyncState('football', {
        sport: 'football',
        providerName: this.lastFailedProvider || providerNameUsed || 'Football Providers',
        status: 'ERROR',
        lastAttemptAt: attemptIso,
        lastError: lastFailureMsg || 'Refresh returned 0 valid fixtures; keeping last stored fixtures',
        lastHttpStatus: lastFailureStatus,
        lastResponseBody: lastFailureBody,
        quotaHeaders: this.lastQuotaHeaders || {},
        skippedLeagues,
        callsUsedLastRun: totalCallsMade,
      });

      return {
        ok: false,
        count: 0,
        rowsWrittenToFixtures: 0,
        rejectedFixtures: 0,
        providerUsed: this.lastProviderUsed,
        recentResultsSync,
      };
    })();

    try {
      const res = await this.activeSyncPromise;
      return {
        ...res,
        callsMade: totalCallsMade,
        skippedLeagues,
        mode,
      };
    } finally {
      this.activeSyncPromise = null;
    }
  }

  /**
   * Visitor Read Path: Reads STRICTLY from Supabase/DB (`fixtures` + precomputed `football_picks`).
   * NEVER calls external football APIs, preloadForFixtures, or full slate model runs per visitor.
   */
  async getLiveFixtures(params?: {
    competitionId?: string;
    status?: string;
    day?: string;
    timeZone?: string;
    view?: 'main' | 'results';
    page?: number;
    limit?: number;
  }): Promise<LiveFixturesResult> {
    checkAndLogStartupEnv();

    const filterIds = parseCompetitionFilterIds(params?.competitionId);
    const normCompId =
      filterIds === null
        ? 'ALL'
        : filterIds.length === 0
        ? 'INVALID'
        : [...filterIds].sort().join(',');
    const normStatus = params?.status && params.status !== 'ALL' ? params.status.trim() : 'ALL';
    const normDay = params?.day && params.day !== 'ALL' ? params.day.trim().toLowerCase() : 'ALL';
    const normTz = params?.timeZone ? params.timeZone.trim() : 'UTC';
    const normView = params?.view === 'main' || params?.view === 'results' ? params.view : 'all';
    const normPage = params?.page ? Math.max(1, Math.floor(params.page)) : 1;
    const normLimit = params?.limit ? Math.min(200, Math.max(1, Math.floor(params.limit))) : 0;
    const cacheKey = `live_fixtures:football:${normCompId}:${normStatus}:${normDay}:${normTz}:${normView}:p${normPage}:l${normLimit}`;

    const cachedResult = await serverCache.get<LiveFixturesResult>(cacheKey);
    if (cachedResult) {
      return cachedResult;
    }

    const existingPromise = this.inFlightLiveFixtures.get(cacheKey);
    if (existingPromise) {
      return existingPromise;
    }

    const runPromise = (async (): Promise<LiveFixturesResult> => {
      const { dateFrom, dateTo } = computeRequestDateWindow(14);
      let selectedCanonicalComp: Competition | null = null;

      if (filterIds !== null) {
        if (filterIds.length === 0) {
          logCompetitionIntegrityError('api_filter', params?.competitionId, 'getLiveFixtures');
          const freshness = await getStoredSportFreshness('football');
          return {
            fixtures: [],
            liveDataAvailable: true,
            lastUpdated: freshness.lastUpdatedFormatted,
            lastSyncTimestamp: freshness.newestUpdatedAt,
            isDelayed: freshness.isStaleBeyondLimit,
            staleLimitMinutes: FIXTURE_STALE_LIMIT_MINUTES,
            hasFreeFixturesSource: true,
            storedHistoryMode: false,
            providerUsed: this.lastProviderUsed,
            dateRange: { dateFrom, dateTo },
            total: 0,
            page: normPage,
            limit: normLimit || undefined,
            totalPages: 1,
            hasMore: false,
          };
        }
        if (filterIds.length === 1) {
          selectedCanonicalComp = getCanonicalCompetition(filterIds[0]);
        }
      }

      const compCoverage = selectedCanonicalComp
        ? hasFreeFixturesCoverage(selectedCanonicalComp.code)
        : { hasFreeSource: true, provider: 'Football-Data.org v4 + Sportmonks v3' };

      const freshness = await getStoredSportFreshness('football');
      const syncState = freshness.syncState;
      const lastUpdatedStr = freshness.lastUpdatedFormatted !== 'never'
        ? freshness.lastUpdatedFormatted
        : (this.lastGoodSyncTime || 'never');

      // Uncovered League Path: Show stored fixtures & precomputed picks only (never runs model per request)
      if (selectedCanonicalComp && !compCoverage.hasFreeSource) {
        const dbPage = await getFixturesPageFromDatabase({
          competitionId: params?.competitionId,
          status: params?.status,
          day: params?.day,
          timeZone: params?.timeZone,
          view: params?.view,
          sport: 'football',
          page: normLimit > 0 ? normPage : undefined,
          limit: normLimit > 0 ? normLimit : undefined,
        });

        let storedList = dbPage.fixtures;
        let total = dbPage.total;

        if (storedList.length === 0 && normPage === 1) {
          const historicalMatches = await matchesStore.getMatches(selectedCanonicalComp.code);
          const nowIso = new Date().toISOString();
          const cutoffMs = Date.now() - 86_400_000;
          const converted = historicalMatches
            .slice(0, 60)
            .map(m => mapDbMatchToFixture(m, nowIso))
            .filter((f): f is Fixture => f !== null);

          storedList = converted.filter(f => {
            if (params?.status && params.status !== 'ALL' && f.status !== params.status) return false;
            if (params?.day && params.day !== 'ALL' && !matchesDayFilter(f.kickoffTime, params.day)) return false;
            if (params?.view === 'main' || params?.view === 'results') {
              const koMs = new Date(f.kickoffTime).getTime();
              if (Number.isFinite(koMs)) {
                if (params.view === 'main' && koMs < cutoffMs) return false;
                if (params.view === 'results' && koMs >= cutoffMs) return false;
              }
            }
            return true;
          });
          if (params?.view === 'results') {
            storedList.sort((a, b) => new Date(b.kickoffTime).getTime() - new Date(a.kickoffTime).getTime());
          }
          total = storedList.length;
        }

        const logoResolutionMap = await getTeamLogoResolutionMap();
        const bundles = await loadStoredFootballPicksBatch(storedList.map(f => f.id));
        const hydrated = storedList.map(f => {
          const hRes: TeamLogoResolution | undefined = logoResolutionMap.get(f.homeTeam.id);
          const aRes: TeamLogoResolution | undefined = logoResolutionMap.get(f.awayTeam.id);
          const hFallback = hRes?.fallbackCrestUrl || f.homeTeam.fallbackCrestUrl || (isUsableHttpOrStoredUrl(f.homeTeam.crestUrl) ? f.homeTeam.crestUrl : null);
          const aFallback = aRes?.fallbackCrestUrl || f.awayTeam.fallbackCrestUrl || (isUsableHttpOrStoredUrl(f.awayTeam.crestUrl) ? f.awayTeam.crestUrl : null);
          const withLogos: Fixture = {
            ...f,
            homeTeam: {
              ...f.homeTeam,
              crestUrl: hRes?.logoUrl || hFallback || '',
              fallbackCrestUrl: hFallback || undefined,
            },
            awayTeam: {
              ...f.awayTeam,
              crestUrl: aRes?.logoUrl || aFallback || '',
              fallbackCrestUrl: aFallback || undefined,
            },
          };
          return this.attachStoredFootballPickToFixture(withLogos, bundles.get(f.id));
        });
        const effLimit = normLimit > 0 ? normLimit : Math.max(1, total);

        const result: LiveFixturesResult = {
          fixtures: hydrated,
          liveDataAvailable: true,
          lastUpdated: lastUpdatedStr,
          lastSyncTimestamp: freshness.newestUpdatedAt,
          isDelayed: false,
          staleLimitMinutes: FIXTURE_STALE_LIMIT_MINUTES,
          hasFreeFixturesSource: false,
          storedHistoryMode: true,
          providerUsed: 'Stored Match History (Fixtures not available for this league)',
          skippedLeagues: syncState?.skippedLeagues || [],
          dateRange: { dateFrom, dateTo },
          total,
          page: normPage,
          limit: normLimit > 0 ? normLimit : undefined,
          totalPages: Math.max(1, Math.ceil(total / effLimit)),
          hasMore: normLimit > 0 ? normPage * normLimit < total : false,
        };
        if (result.fixtures.length > 0) {
          await serverCache.set(cacheKey, result, 180);
        }
        return result;
      }

      // Primary Single Source of Truth: Database `fixtures` + `football_picks` ONLY
      if (isSupabaseConfigured && supabase) {
        const dbPage = await getFixturesPageFromDatabase({
          competitionId: params?.competitionId,
          status: params?.status,
          day: params?.day,
          timeZone: params?.timeZone,
          view: params?.view,
          sport: 'football',
          page: normLimit > 0 ? normPage : undefined,
          limit: normLimit > 0 ? normLimit : undefined,
        });

        const hasAnyStoredFootball = dbPage.fixtures.length > 0 || dbPage.total > 0 || freshness.fixtureCount > 0;

        if (hasAnyStoredFootball) {
          const bundles = await loadStoredFootballPicksBatch(dbPage.fixtures.map(f => f.id));
          const hydrated = dbPage.fixtures.map(f => this.attachStoredFootballPickToFixture(f, bundles.get(f.id)));
          const isStaleBeyondLimit = freshness.isStaleBeyondLimit;
          const staleError = isStaleBeyondLimit
            ? `Stored fixtures are older than 3 days. Last updated ${lastUpdatedStr}`
            : undefined;
          const effLimit = normLimit > 0 ? normLimit : Math.max(1, dbPage.total);

          const result: LiveFixturesResult = {
            fixtures: hydrated,
            liveDataAvailable: true,
            lastUpdated: lastUpdatedStr,
            lastSyncTimestamp: freshness.newestUpdatedAt,
            isDelayed: isStaleBeyondLimit,
            staleLimitMinutes: FIXTURE_STALE_LIMIT_MINUTES,
            hasFreeFixturesSource: true,
            storedHistoryMode: false,
            error: staleError,
            providerUsed: syncState?.providerName || 'Supabase Verified Fixtures',
            failedProvider: isStaleBeyondLimit && syncState?.status === 'ERROR' ? syncState.providerName : undefined,
            quotaHeaders: syncState?.quotaHeaders || this.lastQuotaHeaders,
            skippedLeagues: syncState?.skippedLeagues || [],
            dateRange: { dateFrom, dateTo },
            total: dbPage.total,
            page: normPage,
            limit: normLimit > 0 ? normLimit : undefined,
            totalPages: Math.max(1, Math.ceil(dbPage.total / effLimit)),
            hasMore: normLimit > 0 ? normPage * normLimit < dbPage.total : false,
          };
          if (result.fixtures.length > 0 && !result.error) {
            await serverCache.set(cacheKey, result, 180);
          }
          return result;
        }
      }

      // In-memory snapshot ONLY if DB has 0 rows (e.g. disconnected local sandbox)
      if (this.lastGoodCachedFixtures.length > 0) {
        const filteredAll = this.applyLiveFilters(this.lastGoodCachedFixtures, params);
        const total = filteredAll.length;
        const paged = normLimit > 0
          ? filteredAll.slice((normPage - 1) * normLimit, normPage * normLimit)
          : filteredAll;
        const logoResolutionMap = await getTeamLogoResolutionMap();
        const bundles = await loadStoredFootballPicksBatch(paged.map(f => f.id));
        const filtered = paged.map(f => {
          const hRes = logoResolutionMap.get(f.homeTeam.id);
          const aRes = logoResolutionMap.get(f.awayTeam.id);
          const hFallback = hRes?.fallbackCrestUrl || f.homeTeam.fallbackCrestUrl || (isUsableHttpOrStoredUrl(f.homeTeam.crestUrl) ? f.homeTeam.crestUrl : null);
          const aFallback = aRes?.fallbackCrestUrl || f.awayTeam.fallbackCrestUrl || (isUsableHttpOrStoredUrl(f.awayTeam.crestUrl) ? f.awayTeam.crestUrl : null);
          const withLogos: Fixture = {
            ...f,
            homeTeam: {
              ...f.homeTeam,
              crestUrl: hRes?.logoUrl || hFallback || '',
              fallbackCrestUrl: hFallback || undefined,
            },
            awayTeam: {
              ...f.awayTeam,
              crestUrl: aRes?.logoUrl || aFallback || '',
              fallbackCrestUrl: aFallback || undefined,
            },
          };
          return this.attachStoredFootballPickToFixture(withLogos, bundles.get(f.id));
        });
        const effLimit = normLimit > 0 ? normLimit : Math.max(1, total);
        return {
          fixtures: filtered,
          liveDataAvailable: true,
          lastUpdated: lastUpdatedStr,
          lastSyncTimestamp: freshness.newestUpdatedAt,
          isDelayed: freshness.isStaleBeyondLimit,
          staleLimitMinutes: FIXTURE_STALE_LIMIT_MINUTES,
          hasFreeFixturesSource: compCoverage.hasFreeSource,
          storedHistoryMode: false,
          providerUsed: `${this.lastGoodCachedFixtures[0]?.providerName || 'Provider'} (Cached snapshot)`,
          failedProvider: freshness.isStaleBeyondLimit ? this.lastFailedProvider : undefined,
          quotaHeaders: this.lastQuotaHeaders,
          skippedLeagues: syncState?.skippedLeagues || [],
          dateRange: { dateFrom, dateTo },
          total,
          page: normPage,
          limit: normLimit > 0 ? normLimit : undefined,
          totalPages: Math.max(1, Math.ceil(total / effLimit)),
          hasMore: normLimit > 0 ? normPage * normLimit < total : false,
        };
      }

      // Required Empty/Stale Error State: Never generate synthetic substitute data!
      const errorMsg = `Fixtures unavailable, last updated ${lastUpdatedStr}`;
      return {
        fixtures: [],
        liveDataAvailable: false,
        lastUpdated: lastUpdatedStr,
        lastSyncTimestamp: freshness.newestUpdatedAt,
        isDelayed: true,
        staleLimitMinutes: FIXTURE_STALE_LIMIT_MINUTES,
        hasFreeFixturesSource: compCoverage.hasFreeSource,
        storedHistoryMode: false,
        error: errorMsg,
        failedProvider: syncState?.providerName || this.lastFailedProvider || 'Football-Data.org / Sportmonks',
        quotaHeaders: syncState?.quotaHeaders || this.lastQuotaHeaders,
        skippedLeagues: syncState?.skippedLeagues || [],
        dateRange: { dateFrom, dateTo },
        total: 0,
        page: normPage,
        limit: normLimit > 0 ? normLimit : undefined,
        totalPages: 1,
        hasMore: false,
      };
    })();

    this.inFlightLiveFixtures.set(cacheKey, runPromise);
    try {
      return await runPromise;
    } finally {
      this.inFlightLiveFixtures.delete(cacheKey);
    }
  }

  async getFixtureById(id: string): Promise<Fixture | null> {
    const cacheKey = `fixture_by_id:v1:${id}`;
    const cachedFixture = await serverCache.get<Fixture>(cacheKey);
    if (cachedFixture) {
      return cachedFixture;
    }

    // DB-only read path: checks precomputed football_picks first (never scans full slate)
    if (isSupabaseConfigured && supabase) {
      try {
        const dbMatch = await getFixtureFromDatabaseById(id);
        if (dbMatch && dbMatch.sport !== 'basketball') {
          const bundles = await loadStoredFootballPicksBatch([dbMatch.id]);
          const bundle = bundles.get(dbMatch.id);
          if (bundle && (bundle.writtenExplanation || bundle.isHidden || bundle.voidedReason)) {
            const attached = this.attachStoredFootballPickToFixture(dbMatch, bundle);
            await serverCache.set(cacheKey, attached, 120);
            return attached;
          }
          const isUpcomingPreKickoff =
            (dbMatch.status === 'TIMED' || dbMatch.status === 'SCHEDULED') &&
            Number.isFinite(Date.parse(dbMatch.kickoffTime)) &&
            Date.parse(dbMatch.kickoffTime) > Date.now();
          if (!isUpcomingPreKickoff) {
            const attached = this.attachStoredFootballPickToFixture(dbMatch, bundle);
            await serverCache.set(cacheKey, attached, 120);
            return attached;
          }
          await matchesStore.preloadForFixtures([dbMatch]);
          const enriched = this.enrichFixtureWithDbStats(dbMatch);
          await serverCache.set(cacheKey, enriched, 120);
          return enriched;
        }
      } catch (_) {}

      // Fallback to stored historical matches (covers uncovered leagues & archived results)
      try {
        const matchHit = await matchesStore.getMatchById(id);
        if (matchHit) {
          const converted = mapDbMatchToFixture(matchHit, new Date().toISOString());
          if (converted) {
            const logoResolutionMap = await getTeamLogoResolutionMap();
            const hRes = logoResolutionMap.get(converted.homeTeam.id);
            const aRes = logoResolutionMap.get(converted.awayTeam.id);
            const hFallback = hRes?.fallbackCrestUrl || converted.homeTeam.fallbackCrestUrl || (isUsableHttpOrStoredUrl(converted.homeTeam.crestUrl) ? converted.homeTeam.crestUrl : null);
            const aFallback = aRes?.fallbackCrestUrl || converted.awayTeam.fallbackCrestUrl || (isUsableHttpOrStoredUrl(converted.awayTeam.crestUrl) ? converted.awayTeam.crestUrl : null);
            converted.homeTeam.crestUrl = hRes?.logoUrl || hFallback || '';
            converted.homeTeam.fallbackCrestUrl = hFallback || undefined;
            converted.awayTeam.crestUrl = aRes?.logoUrl || aFallback || '';
            converted.awayTeam.fallbackCrestUrl = aFallback || undefined;
            const bundles = await loadStoredFootballPicksBatch([converted.id]);
            const bundle = bundles.get(converted.id);
            if (bundle && (bundle.writtenExplanation || bundle.isHidden || bundle.voidedReason)) {
              const attached = this.attachStoredFootballPickToFixture(converted, bundle);
              await serverCache.set(cacheKey, attached, 120);
              return attached;
            }
            await matchesStore.preloadForFixtures([converted]);
            const enriched = this.enrichFixtureWithDbStats(converted);
            await serverCache.set(cacheKey, enriched, 120);
            return enriched;
          }
        }
      } catch (_) {}
    }

    const cachedHit = this.lastGoodCachedFixtures.find(f => f.id === id || f.providerId === id);
    if (cachedHit) {
      const bundles = await loadStoredFootballPicksBatch([cachedHit.id]);
      const bundle = bundles.get(cachedHit.id);
      if (bundle && (bundle.writtenExplanation || bundle.isHidden || bundle.voidedReason)) {
        const attached = this.attachStoredFootballPickToFixture(cachedHit, bundle);
        await serverCache.set(cacheKey, attached, 120);
        return attached;
      }
      await matchesStore.preloadForFixtures([cachedHit]);
      const enriched = this.enrichFixtureWithDbStats(cachedHit);
      await serverCache.set(cacheKey, enriched, 120);
      return enriched;
    }

    return null;
  }

  async getFixtureContext(fixtureId: string): Promise<FixtureContext | null> {
    const fixture = await this.getFixtureById(fixtureId);
    if (!fixture) return null;

    if (!fixture.serverStats) {
      await matchesStore.preloadForFixtures([fixture]);
    }
    const stats = getFixtureStatistics(fixture);
    return buildFixtureContextFromStats(fixture, stats);
  }

  async getFixtures(params?: { competitionId?: string; day?: string; status?: string; page?: number; limit?: number }): Promise<Fixture[]> {
    const res = await this.getLiveFixtures(params);
    return res.fixtures;
  }
}

declare global {
  var __footballProviderInstance: LiveFootballDataProvider | undefined;
}

export const liveFootballDataProvider: LiveFootballDataProvider =
  globalThis.__footballProviderInstance ??
  (globalThis.__footballProviderInstance = new LiveFootballDataProvider());

export function getFootballDataProvider(): LiveFootballDataProvider {
  if (!globalThis.__footballProviderInstance) {
    globalThis.__footballProviderInstance = new LiveFootballDataProvider();
  }
  return globalThis.__footballProviderInstance;
}

export async function getEvaluatedFixture(fixtureId: string) {
  const cacheKey = `eval_fixture:${fixtureId}`;
  const cached = await serverCache.get<any>(cacheKey);
  if (cached) {
    return cached;
  }

  const provider = getFootballDataProvider();
  const fixture = await provider.getFixtureById(fixtureId);
  if (!fixture) return null;

  if (!fixture.serverStats) {
    await matchesStore.preloadForFixtures([fixture]);
  }
  const stats = fixture.serverStats || getFixtureStatistics(fixture);
  const context = buildFixtureContextFromStats(fixture, stats);

  let rawEvaluated = null;
  if (fixture.writtenExplanation) {
    rawEvaluated = reconstructFootballEvalFromStoredBundle(fixture, context, {
      fixtureId: fixture.id,
      writtenExplanation: fixture.writtenExplanation,
      serverStats: fixture.serverStats,
      isHidden: false,
      voidedReason: null,
      modelVersion: CURRENT_FOOTBALL_EXPLANATION_MODEL_VERSION,
      recordedAt: fixture.writtenExplanation.recordedAt ?? null,
    });
  }
  if (!rawEvaluated) {
    rawEvaluated = evaluateFixtureMarkets(context);
  }

  const writtenExplanation =
    fixture.writtenExplanation ||
    generateFootballExplanation({ fixture, evaluation: rawEvaluated, context });
  const evaluated = applyCanonicalTopPick(rawEvaluated, writtenExplanation, fixture);
  fixture.writtenExplanation = writtenExplanation;
  if (evaluated.topPick) {
    evaluated.topPick.writtenExplanation = writtenExplanation;
  }

  const out = {
    fixture,
    context,
    predictions: evaluated.predictions,
    topPick: evaluated.topPick,
    noRecommendationReason: evaluated.noRecommendationReason,
    writtenExplanation,
  };
  await serverCache.set(cacheKey, out, 120);
  return out;
}
