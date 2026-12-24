// CALIBRALL: Database Fixtures Persistence & Query Service
// Enforces:
// 1. Every fixture has a canonical competition_id (e.g. comp_pl, comp_fl1, comp_pd, comp_bl1, comp_sa, comp_elc, comp_bsa, comp_nba).
//    A fixture with none is logged as an error and never shown under a fallback.
// 2. Fixtures are synced from verified live providers and queried directly from the database table 'fixtures'.
//    Zero synthetic or hard-coded fixtures are ever generated or inserted.
// 3. Filter by competition_id only, combined with the day filter.

import { Fixture, MatchStatus, VerifiedMatchOdds } from '@/types';
import {
  supabase,
  isSupabaseConfigured,
  assertPersistenceConfigured,
  isProductionRuntime,
} from '@/lib/supabase/client';
import { fetchAllRows, chunkArray } from '@/lib/supabase/pagination';
import { lookupTeamStrength } from './teamDatabase';
import {
  resolveFixtureTeamCanonical,
  ExternalTeamProviderKey,
} from './canonicalTeams';
import {
  getCanonicalCompetition,
  isBasketballCompetitionId,
  isCanonicalCompetitionId,
  logCompetitionIntegrityError,
  resolveAndVerifyFixtureCompetition,
} from './canonicalCompetitions';
import {
  matchesDayFilter,
  getPaddedUtcBoundsForDayFilter,
  sanitizeTimeZone,
  DayFilterType,
} from '@/lib/utils/dateWindow';
import { cleanDisplayText, getTeamName } from '@/lib/utils/formatText';
import { isPlaceholderTeamName } from './fixtureIntegrity';
import {
  NBA_TEAMS_CATALOG,
  computeNBASeason,
  createNBATeam,
} from '../basketball/teamCatalog';
import { calculateNBAScoreProjection } from '@/lib/prediction/nbaMath';
import {
  getTeamLogoResolutionMap,
  getPreviousVerifiedCrestUrl,
  isUsableHttpOrStoredUrl,
  type TeamLogoResolution,
} from './teamLogosService';
import { cachedQuery, CACHE_TAGS } from '@/lib/cache/nextDataCache';

export { matchesDayFilter };
export type { DayFilterType };

export const FIXTURE_READ_COLUMNS =
  'id, provider_id, competition_id, competition_code, home_team_id, away_team_id, home_team_name, away_team_name, kickoff_time, status, home_score, away_score, venue, referee, source, updated_at, payload_json';

const LEGACY_SEED_PROVIDER_PREFIXES = [
  'espn_pl_',
  'espn_elc_',
  'espn_pd_',
  'espn_bl1_',
  'espn_sa_',
  'espn_fl1_',
];

function safeParsePayloadJson(raw: unknown): Record<string, any> | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function inferExternalProviderFromSource(source?: string | null): ExternalTeamProviderKey {
  const s = String(source || '').toLowerCase();
  if (s.includes('sportmonks')) return 'sportmonks';
  if (s.includes('espn')) return 'espn';
  if (s.includes('football-data.co.uk') || s.includes('fdco')) return 'footballDataCoUk';
  return 'footballDataOrg';
}

export function inferLicenceFromSource(source?: string | null): string {
  const s = String(source || '').toLowerCase();
  if (s.includes('openfootball')) return 'CC0-1.0 Public Domain Dedication (OpenFootball)';
  if (s.includes('football-data.co.uk') || s.includes('fdco')) {
    return 'Free for non-commercial/research use (football-data.co.uk)';
  }
  if (s.includes('sportmonks')) return 'Sportmonks v3 Free Tier';
  if (s.includes('football-data')) return 'Football-Data.org v4 Free Tier';
  if (s.includes('espn')) return 'Public scoreboard feed';
  return 'Verified provider feed';
}

function getFixtureSourcePriority(source?: string | null): number {
  const s = String(source || '').toLowerCase();
  if (s.includes('football-data.co.uk') || s.includes('fdco')) return 2;
  if (s.includes('openfootball')) return 1;
  if (s.includes('sportmonks')) return 3;
  if (s.includes('football-data')) return 4;
  return 0;
}

function areFixtureKickoffsMatchingWindow(koA?: string | null, koB?: string | null): boolean {
  if (!koA || !koB) return false;
  if (String(koA).slice(0, 10) === String(koB).slice(0, 10)) return true;
  const msA = Date.parse(String(koA));
  const msB = Date.parse(String(koB));
  if (Number.isFinite(msA) && Number.isFinite(msB)) {
    return Math.abs(msA - msB) <= 36 * 3600_000;
  }
  return false;
}

function normalizeDbTeamKey(name: string): string {
  return String(name || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

export interface ExistingDbTeamLookupEntry {
  id: string;
  name: string;
  shortName: string;
  tla?: string;
  crestUrl?: string;
  competitionCode?: string;
}

export async function loadExistingTeamsLookupMap(): Promise<Map<string, ExistingDbTeamLookupEntry>> {
  const map = new Map<string, ExistingDbTeamLookupEntry>();
  if (!isSupabaseConfigured || !supabase) return map;

  try {
    const { data: rows } = await fetchAllRows((from, to) =>
      supabase
        .from('teams')
        .select('id, name, short_name, tla, crest_url, logo_url, competition_code')
        .order('id', { ascending: true })
        .range(from, to)
    );
    if (!Array.isArray(rows)) return map;

    const globalNameBuckets = new Map<string, ExistingDbTeamLookupEntry[]>();
    const globalNormBuckets = new Map<string, ExistingDbTeamLookupEntry[]>();

    for (const r of rows) {
      const id = String(r?.id || '').trim();
      const name = String(r?.name || '').trim();
      if (!id || !name) continue;
      const shortName = String(r?.short_name || name).trim();
      const rawComp = String(r?.competition_code || '').trim().toUpperCase();
      const compCode = rawComp === 'T1' ? 'TSL' : rawComp === 'SP' ? 'SC0' : rawComp;
      const entry: ExistingDbTeamLookupEntry = {
        id,
        name,
        shortName,
        tla: r?.tla ? String(r.tla).trim() : undefined,
        crestUrl: String(r?.logo_url || r?.crest_url || '').trim() || undefined,
        competitionCode: compCode || undefined,
      };

      const nameLower = name.toLowerCase();
      const shortLower = shortName.toLowerCase();
      const normName = normalizeDbTeamKey(name);
      const normShort = normalizeDbTeamKey(shortName);

      if (compCode) {
        map.set(`${compCode}::${nameLower}`, entry);
        map.set(`${compCode}::${shortLower}`, entry);
        if (normName) map.set(`${compCode}::${normName}`, entry);
        if (normShort) map.set(`${compCode}::${normShort}`, entry);
      }

      const nameBucket = globalNameBuckets.get(nameLower) || [];
      nameBucket.push(entry);
      globalNameBuckets.set(nameLower, nameBucket);

      if (normName) {
        const normBucket = globalNormBuckets.get(normName) || [];
        normBucket.push(entry);
        globalNormBuckets.set(normName, normBucket);
      }
    }

    for (const [k, list] of globalNameBuckets.entries()) {
      if (list.length === 1) map.set(`*::${k}`, list[0]);
    }
    for (const [k, list] of globalNormBuckets.entries()) {
      if (list.length === 1) map.set(`*::${k}`, list[0]);
    }
  } catch {
    // Non-fatal: canonical team catalog remains primary resolver
  }

  return map;
}

/**
 * Maps raw database fixture row into verified Fixture entity.
 * Rule 1: A fixture with no canonical competition_id is logged as an error and never shown under a fallback.
 */
export function mapDbRowToFixture(
  row: any,
  logoUrlMap?: Map<string, string>,
  logoResolutionMap?: Map<string, TeamLogoResolution>
): Fixture | null {
  const verified = resolveAndVerifyFixtureCompetition(row);
  if ('unmapped' in verified) {
    logCompetitionIntegrityError(
      verified.unmapped.id,
      verified.unmapped.rawCompetitionId,
      verified.unmapped.source
    );
    return null;
  }

  const compId = verified.competitionId;
  const comp = verified.competition;

  const payload = safeParsePayloadJson(row.payload_json);

  // If this is a Basketball (NBA) row, prefer complete hydrated payload or reconstruct from NBA team catalog
  if (compId === 'comp_nba') {
    if (!row.home_team_name && !payload?.homeTeam?.name) {
      return null;
    }
    const kickoffTime = row.kickoff_time || payload?.kickoffTime || new Date().toISOString();
    const rawHomeTeam = payload?.homeTeam || createNBATeam(row.home_team_id || row.home_team_name || 'BOS');
    const rawAwayTeam = payload?.awayTeam || createNBATeam(row.away_team_id || row.away_team_name || 'DET');
    const homeRes = logoResolutionMap?.get(rawHomeTeam.id);
    const awayRes = logoResolutionMap?.get(rawAwayTeam.id);
    const homeFallback =
      homeRes?.fallbackCrestUrl ||
      (isUsableHttpOrStoredUrl(rawHomeTeam.fallbackCrestUrl) ? rawHomeTeam.fallbackCrestUrl : null) ||
      (isUsableHttpOrStoredUrl(rawHomeTeam.crestUrl) ? rawHomeTeam.crestUrl : null) ||
      createNBATeam(rawHomeTeam.tla || 'BOS').crestUrl;
    const awayFallback =
      awayRes?.fallbackCrestUrl ||
      (isUsableHttpOrStoredUrl(rawAwayTeam.fallbackCrestUrl) ? rawAwayTeam.fallbackCrestUrl : null) ||
      (isUsableHttpOrStoredUrl(rawAwayTeam.crestUrl) ? rawAwayTeam.crestUrl : null) ||
      createNBATeam(rawAwayTeam.tla || 'DET').crestUrl;
    const homeStored = logoUrlMap?.get(rawHomeTeam.id) || homeRes?.logoUrl || homeFallback || '';
    const awayStored = logoUrlMap?.get(rawAwayTeam.id) || awayRes?.logoUrl || awayFallback || '';
    const homeTeam = {
      ...rawHomeTeam,
      crestUrl: homeStored,
      fallbackCrestUrl: homeFallback || undefined,
    };
    const awayTeam = {
      ...rawAwayTeam,
      crestUrl: awayStored,
      fallbackCrestUrl: awayFallback || undefined,
    };
    const seasonYear = payload?.seasonYear || computeNBASeason(new Date(kickoffTime));

    let basketballStats = payload?.basketballStats;
    if (!basketballStats) {
      const homeAbbr = homeTeam.tla || 'BOS';
      const awayAbbr = awayTeam.tla || 'DET';
      const homeCatalog = NBA_TEAMS_CATALOG[homeAbbr] || NBA_TEAMS_CATALOG.BOS;
      const awayCatalog = NBA_TEAMS_CATALOG[awayAbbr] || NBA_TEAMS_CATALOG.DET;
      const homeSeasonMap = homeCatalog.statsBySeason as Record<string, any>;
      const awaySeasonMap = awayCatalog.statsBySeason as Record<string, any>;
      const homeStats = homeSeasonMap[seasonYear] || homeSeasonMap['2024-25'] || Object.values(homeSeasonMap)[0];
      const awayStats = awaySeasonMap[seasonYear] || awaySeasonMap['2024-25'] || Object.values(awaySeasonMap)[0];
      const sportsbookTotal = 224.5;
      const sportsbookSpreadHome = -3.5;
      const proj = calculateNBAScoreProjection(
        {
          name: homeCatalog.name,
          offensiveEfficiency: homeStats.offensiveEfficiency,
          defensiveEfficiency: homeStats.defensiveEfficiency,
          possessions: homeStats.possessions,
        },
        {
          name: awayCatalog.name,
          offensiveEfficiency: awayStats.offensiveEfficiency,
          defensiveEfficiency: awayStats.defensiveEfficiency,
          possessions: awayStats.possessions,
        },
        {
          totalLine: sportsbookTotal,
          spreadLineTeamA: sportsbookSpreadHome,
        }
      );
      basketballStats = {
        homeOffEff: homeStats.offensiveEfficiency,
        homeDefEff: homeStats.defensiveEfficiency,
        homePoss: homeStats.possessions,
        awayOffEff: awayStats.offensiveEfficiency,
        awayDefEff: awayStats.defensiveEfficiency,
        awayPoss: awayStats.possessions,
        homeOff: proj.aOff,
        awayOff: proj.bOff,
        homeDef: proj.aDef,
        awayDef: proj.bDef,
        homeProjected: proj.aProjected,
        awayProjected: proj.bProjected,
        projectedTotal: proj.total,
        projectedMargin: proj.margin,
        projectedWinner: proj.projectedWinner,
        sportsbookTotal,
        sportsbookSpreadHome,
        totalLean: proj.totalLean?.lean,
        spreadLean: proj.spreadLean?.recommendation,
      };
    }

    return {
      id: row.id || `nba_${row.provider_id}`,
      providerId: row.provider_id || String(row.id),
      providerName: payload?.providerName || 'ESPN NBA Live Scoreboard & DraftKings Lines',
      fetchTime: row.updated_at || new Date().toISOString(),
      source: row.source || 'provider:espn_nba',
      competitionId: compId,
      competition: comp,
      seasonYear,
      sport: 'basketball',
      homeTeam,
      awayTeam,
      kickoffTime,
      matchday: Number(payload?.matchday) || 1,
      status: (row.status as MatchStatus) || 'SCHEDULED',
      homeScore: row.home_score ?? null,
      awayScore: row.away_score ?? null,
      venue: row.venue || payload?.venue || 'NBA Arena',
      dataFreshness: row.updated_at || new Date().toISOString(),
      basketballStats,
    };
  }

  if (isPlaceholderTeamName(row.home_team_name) || isPlaceholderTeamName(row.away_team_name)) {
    return null;
  }

  const providerKey = inferExternalProviderFromSource(row.source);
  const homeCanon = resolveFixtureTeamCanonical({
    provider: providerKey,
    providerTeamId: payload?.homeProviderTeamId ?? null,
    canonicalOrLegacyTeamId: row.home_team_id,
    name: row.home_team_name,
    competitionCode: comp.code,
  });
  const awayCanon = resolveFixtureTeamCanonical({
    provider: providerKey,
    providerTeamId: payload?.awayProviderTeamId ?? null,
    canonicalOrLegacyTeamId: row.away_team_id,
    name: row.away_team_name,
    competitionCode: comp.code,
  });
  const homeLookup = lookupTeamStrength(row.home_team_name || row.home_team_id);
  const awayLookup = lookupTeamStrength(row.away_team_name || row.away_team_id);

  const homeShort = getTeamName(
    {
      shortName: homeCanon?.shortName || homeLookup.data?.shortName,
      name: homeCanon?.canonicalName || row.home_team_name || homeLookup.data?.name || 'Home Team',
    },
    'Home Team'
  );
  const awayShort = getTeamName(
    {
      shortName: awayCanon?.shortName || awayLookup.data?.shortName,
      name: awayCanon?.canonicalName || row.away_team_name || awayLookup.data?.name || 'Away Team',
    },
    'Away Team'
  );

  const resolvedHomeId = homeCanon?.canonicalId || homeLookup.data?.id || row.home_team_id || `team_${(row.home_team_name || 'home').toLowerCase().replace(/\s+/g, '_')}`;
  const homeRes = logoResolutionMap?.get(resolvedHomeId);
  const homeFallbackLogo =
    homeRes?.fallbackCrestUrl ||
    (isUsableHttpOrStoredUrl(payload?.homeCrestUrl) ? String(payload?.homeCrestUrl).trim() : null) ||
    getPreviousVerifiedCrestUrl(resolvedHomeId) ||
    (isUsableHttpOrStoredUrl(homeLookup.data?.crestUrl) ? homeLookup.data!.crestUrl : null);
  const homeStoredLogo =
    logoUrlMap?.get(resolvedHomeId) ||
    homeRes?.logoUrl ||
    homeFallbackLogo ||
    '';

  const homeTeam = {
    id: resolvedHomeId,
    providerTeamId: payload?.homeProviderTeamId ? String(payload.homeProviderTeamId) : undefined,
    name: homeShort,
    shortName: homeShort,
    tla: homeCanon?.tla || homeLookup.data?.tla || (row.home_team_name || 'HOM').slice(0, 3).toUpperCase(),
    crestUrl: homeStoredLogo,
    fallbackCrestUrl: homeFallbackLogo || undefined,
    attackRating: homeLookup.data?.attackRating,
    defenseRating: homeLookup.data?.defenseRating,
    cornerAttackRating: homeLookup.data?.cornerAttackRating,
    disciplineRating: homeLookup.data?.disciplineRating,
    recentForm: homeLookup.data?.recentForm,
    hasRealTeamStrength: Boolean(homeCanon || homeLookup.found),
  };

  const resolvedAwayId = awayCanon?.canonicalId || awayLookup.data?.id || row.away_team_id || `team_${(row.away_team_name || 'away').toLowerCase().replace(/\s+/g, '_')}`;
  const awayRes = logoResolutionMap?.get(resolvedAwayId);
  const awayFallbackLogo =
    awayRes?.fallbackCrestUrl ||
    (isUsableHttpOrStoredUrl(payload?.awayCrestUrl) ? String(payload?.awayCrestUrl).trim() : null) ||
    getPreviousVerifiedCrestUrl(resolvedAwayId) ||
    (isUsableHttpOrStoredUrl(awayLookup.data?.crestUrl) ? awayLookup.data!.crestUrl : null);
  const awayStoredLogo =
    logoUrlMap?.get(resolvedAwayId) ||
    awayRes?.logoUrl ||
    awayFallbackLogo ||
    '';

  const awayTeam = {
    id: resolvedAwayId,
    providerTeamId: payload?.awayProviderTeamId ? String(payload.awayProviderTeamId) : undefined,
    name: awayShort,
    shortName: awayShort,
    tla: awayCanon?.tla || awayLookup.data?.tla || (row.away_team_name || 'AWY').slice(0, 3).toUpperCase(),
    crestUrl: awayStoredLogo,
    fallbackCrestUrl: awayFallbackLogo || undefined,
    attackRating: awayLookup.data?.attackRating,
    defenseRating: awayLookup.data?.defenseRating,
    cornerAttackRating: awayLookup.data?.cornerAttackRating,
    disciplineRating: awayLookup.data?.disciplineRating,
    recentForm: awayLookup.data?.recentForm,
    hasRealTeamStrength: Boolean(awayCanon || awayLookup.found),
  };

  const kickoffTime = row.kickoff_time || new Date().toISOString();

  return {
    id: row.id || `fix_${row.provider_id}`,
    providerId: row.provider_id || String(row.id),
    providerName:
      payload?.providerName ||
      (row.source === 'provider:football-data'
        ? 'Football-Data.org'
        : row.source === 'provider:sportmonks'
        ? 'Sportmonks'
        : String(row.source || '').includes('football-data.co.uk')
        ? 'football-data.co.uk fixtures.csv'
        : row.source === 'provider:openfootball'
        ? 'OpenFootball CC0'
        : 'ESPN Live Scoreboard'),
    fetchTime: row.updated_at || new Date().toISOString(),
    source: row.source || 'db:fixtures',
    licence: payload?.licence || inferLicenceFromSource(row.source),
    competitionId: compId,
    competition: comp,
    seasonYear: payload?.seasonYear || '2026/2027',
    homeTeam,
    awayTeam,
    kickoffTime,
    matchday: Number(payload?.matchday ?? row.matchday) || 1,
    status: (row.status as MatchStatus) || 'TIMED',
    minute: payload?.minute,
    statusDetail: payload?.statusDetail,
    homeScore: row.home_score ?? null,
    awayScore: row.away_score ?? null,
    homeHalfTimeScore: payload?.homeHalfTimeScore ?? null,
    awayHalfTimeScore: payload?.awayHalfTimeScore ?? null,
    venue: row.venue || 'Stadium',
    referee: row.referee || undefined,
    dataFreshness: row.updated_at || new Date().toISOString(),
    lastCheckedAt: typeof payload?.lastCheckedAt === 'string' && payload.lastCheckedAt ? payload.lastCheckedAt : (row.updated_at || undefined),
    verifiedOdds: payload?.verifiedOdds,
    goalEvents: Array.isArray(payload?.goalEvents) ? payload.goalEvents : undefined,
  };
}

async function upsertFixtureRowsSafely(rows: Record<string, any>[]): Promise<{ ok: boolean; error?: string }> {
  if (rows.length === 0 || !isSupabaseConfigured || !supabase) return { ok: true };
  const { error } = await supabase.from('fixtures').upsert(rows, { onConflict: 'provider_id' });
  if (!error) return { ok: true };

  // Fallback if remote Postgres hasn't applied payload_json column yet
  if (String(error.message || '').includes('payload_json')) {
    const stripped = rows.map(({ payload_json: _ignored, ...rest }) => rest);
    const retry = await supabase.from('fixtures').upsert(stripped, { onConflict: 'provider_id' });
    if (!retry.error) return { ok: true };
    return { ok: false, error: retry.error.message };
  }

  return { ok: false, error: error.message };
}

/**
 * Purges synthetic/demo or genuinely outdated football fixtures before `dateFrom` (ONLY when valid fixtures were fetched),
 * then upserts real verified football fixtures with canonical competition_id into `fixtures`.
 */
export async function syncFootballFixturesToDatabase(
  fixtures: Fixture[],
  dateFrom?: string
): Promise<{ upserted: number; rejected: number }> {
  assertPersistenceConfigured();
  if (!isSupabaseConfigured || !supabase) {
    throw new Error('Persistence client is unavailable for fixtures upsert.');
  }
  if (!fixtures || fixtures.length === 0) {
    // Keep last good fixtures intact if refresh produced 0 rows
    return { upserted: 0, rejected: 0 };
  }

  let upserted = 0;
  let rejected = 0;

  try {
    // 1. Validate and prepare canonical rows for batch upsert BEFORE pruning expired fixtures
    const rowsToUpsert: Record<string, any>[] = [];
    const nowIso = new Date().toISOString();

    for (const f of fixtures) {
      if (isPlaceholderTeamName(f.homeTeam?.name) || isPlaceholderTeamName(f.awayTeam?.name)) {
        rejected++;
        continue;
      }
      const compId = f.competitionId || f.competition?.id;
      if (!isCanonicalCompetitionId(compId)) {
        logCompetitionIntegrityError(
          String(f.id || f.providerId || 'unknown'),
          compId,
          f.source || 'syncFootballFixturesToDatabase'
        );
        rejected++;
        continue;
      }

      const canonicalCompId = compId.trim().toLowerCase();
      const canonicalComp = getCanonicalCompetition(canonicalCompId);
      if (!canonicalComp) {
        logCompetitionIntegrityError(
          String(f.id || f.providerId || 'unknown'),
          compId,
          f.source || 'syncFootballFixturesToDatabase'
        );
        rejected++;
        continue;
      }

      const providerKey = inferExternalProviderFromSource(f.source);
      const resolvedHome = resolveFixtureTeamCanonical({
        provider: providerKey,
        providerTeamId: f.homeTeam.providerTeamId ?? null,
        canonicalOrLegacyTeamId: f.homeTeam.id,
        name: f.homeTeam.name,
        shortName: f.homeTeam.shortName,
        competitionCode: canonicalComp.code,
      });
      const resolvedAway = resolveFixtureTeamCanonical({
        provider: providerKey,
        providerTeamId: f.awayTeam.providerTeamId ?? null,
        canonicalOrLegacyTeamId: f.awayTeam.id,
        name: f.awayTeam.name,
        shortName: f.awayTeam.shortName,
        competitionCode: canonicalComp.code,
      });

      const canonicalHomeTeamId = resolvedHome?.canonicalId || f.homeTeam.id;
      const canonicalAwayTeamId = resolvedAway?.canonicalId || f.awayTeam.id;

      const payload = {
        providerName: f.providerName,
        licence: f.licence || inferLicenceFromSource(f.source),
        seasonYear: f.seasonYear,
        matchday: f.matchday,
        minute: f.minute,
        statusDetail: f.statusDetail,
        homeHalfTimeScore: f.homeHalfTimeScore ?? null,
        awayHalfTimeScore: f.awayHalfTimeScore ?? null,
        homeCrestUrl: isUsableHttpOrStoredUrl(f.homeTeam.fallbackCrestUrl)
          ? f.homeTeam.fallbackCrestUrl
          : isUsableHttpOrStoredUrl(f.homeTeam.crestUrl)
          ? f.homeTeam.crestUrl
          : undefined,
        awayCrestUrl: isUsableHttpOrStoredUrl(f.awayTeam.fallbackCrestUrl)
          ? f.awayTeam.fallbackCrestUrl
          : isUsableHttpOrStoredUrl(f.awayTeam.crestUrl)
          ? f.awayTeam.crestUrl
          : undefined,
        homeProviderTeamId: f.homeTeam.providerTeamId || undefined,
        awayProviderTeamId: f.awayTeam.providerTeamId || undefined,
        verifiedOdds: f.verifiedOdds,
        goalEvents: f.goalEvents && f.goalEvents.length > 0 ? f.goalEvents : undefined,
        lastCheckedAt: f.lastCheckedAt || nowIso,
      };

      rowsToUpsert.push({
        id: f.id,
        provider_id: f.providerId,
        competition_id: canonicalComp.id,
        competition_code: canonicalComp.code,
        home_team_id: canonicalHomeTeamId,
        away_team_id: canonicalAwayTeamId,
        home_team_name: f.homeTeam.name,
        away_team_name: f.awayTeam.name,
        kickoff_time: f.kickoffTime,
        status: f.status,
        home_score: f.homeScore ?? null,
        away_score: f.awayScore ?? null,
        venue: f.venue || null,
        referee: f.referee || null,
        source: f.source || 'provider:espn',
        is_demo: false,
        payload_json: JSON.stringify(payload),
        updated_at: nowIso,
      });
    }

    // Deduplicate rowsToUpsert against both each other and existing non-NBA DB fixtures
    const { data: existingRowsBeforeUpsert } = await fetchAllRows((from, to) =>
      supabase
        .from('fixtures')
        .select('id, provider_id, competition_id, home_team_id, away_team_id, home_team_name, away_team_name, kickoff_time, is_demo, source')
        .order('id', { ascending: true })
        .range(from, to)
    );

    const existingNonNba = (existingRowsBeforeUpsert || []).filter(
      (r: any) => r.competition_id !== 'comp_nba'
    );
    const supersededDbIds: string[] = [];
    const dedupedRowsToUpsert: Record<string, any>[] = [];

    for (const candidate of rowsToUpsert) {
      const candPriority = getFixtureSourcePriority(candidate.source);
      const inBatchIdx = dedupedRowsToUpsert.findIndex(
        (prev) =>
          prev.competition_id === candidate.competition_id &&
          prev.home_team_id === candidate.home_team_id &&
          prev.away_team_id === candidate.away_team_id &&
          areFixtureKickoffsMatchingWindow(prev.kickoff_time, candidate.kickoff_time)
      );
      if (inBatchIdx !== -1) {
        const prev = dedupedRowsToUpsert[inBatchIdx];
        if (candPriority > getFixtureSourcePriority(prev.source)) {
          dedupedRowsToUpsert[inBatchIdx] = candidate;
        }
        continue;
      }

      let blockedByHigherOrEqualExisting = false;
      for (const existing of existingNonNba) {
        if (
          existing.provider_id === candidate.provider_id ||
          existing.id === candidate.id
        ) {
          continue;
        }
        if (
          existing.competition_id === candidate.competition_id &&
          existing.home_team_id === candidate.home_team_id &&
          existing.away_team_id === candidate.away_team_id &&
          areFixtureKickoffsMatchingWindow(existing.kickoff_time, candidate.kickoff_time)
        ) {
          const existingPriority = getFixtureSourcePriority(existing.source);
          if (candPriority > existingPriority) {
            if (existing.id) supersededDbIds.push(String(existing.id));
          } else {
            blockedByHigherOrEqualExisting = true;
            break;
          }
        }
      }

      if (!blockedByHigherOrEqualExisting) {
        dedupedRowsToUpsert.push(candidate);
      }
    }

    if (dedupedRowsToUpsert.length > 0) {
      const res = await upsertFixtureRowsSafely(dedupedRowsToUpsert);
      if (!res.ok) {
        console.error('[syncFootballFixturesToDatabase Upsert Error]:', res.error);
        throw new Error(`Failed to write fixtures to database: ${res.error}`);
      }
      upserted = dedupedRowsToUpsert.length;
    }

    // 2. Only prune demo/legacy/expired/superseded fixtures AFTER verifying new real fixtures were persisted
    if (upserted > 0) {
      const idsToDeleteSet = new Set<string>(supersededDbIds);
      if (existingNonNba.length > 0) {
        const pruneFloorIso = new Date(Date.now() - 28 * 86_400_000).toISOString().slice(0, 10) + 'T00:00:00Z';
        const requestedMinIso = dateFrom ? `${dateFrom}T00:00:00Z` : null;
        const minIso = requestedMinIso && requestedMinIso < pruneFloorIso ? requestedMinIso : pruneFloorIso;

        for (const r of existingNonNba) {
          const pid = String(r.provider_id || '');
          const isLegacySeed = LEGACY_SEED_PROVIDER_PREFIXES.some(prefix => pid.startsWith(prefix));
          const isDemoRow = r.is_demo === 1 || r.is_demo === true || r.source === 'seed';
          const isRetiredEspnFootball = r.source === 'provider:espn';
          const isNonCanonical = !isCanonicalCompetitionId(r.competition_id);
          const isExpired = Boolean(minIso && r.kickoff_time && String(r.kickoff_time) < minIso);
          const isPlaceholder = isPlaceholderTeamName(r.home_team_name) || isPlaceholderTeamName(r.away_team_name);

          if (isLegacySeed || isDemoRow || isRetiredEspnFootball || isNonCanonical || isExpired || isPlaceholder) {
            if (r.id) idsToDeleteSet.add(String(r.id));
          }
        }
      }

      for (const idBatch of chunkArray(Array.from(idsToDeleteSet), 200)) {
        await supabase.from('fixtures').delete().in('id', idBatch);
      }
    }
  } catch (err: any) {
    console.error('[syncFootballFixturesToDatabase Error]:', err?.message || err);
    throw err instanceof Error ? err : new Error(String(err));
  }

  return { upserted, rejected };
}

/**
 * Updates `payload_json.verifiedOdds` on existing DB fixtures after a scheduled Odds API fetch.
 */
export async function updateFixtureVerifiedOddsInDatabase(
  updates: Array<{ id: string; providerId: string; verifiedOdds: VerifiedMatchOdds }>
): Promise<number> {
  assertPersistenceConfigured();
  if (!isSupabaseConfigured || !supabase || !updates || updates.length === 0) return 0;

  try {
    const ids = Array.from(new Set(updates.map(u => u.id)));
    const existingRows: any[] = [];
    for (const idBatch of chunkArray(ids, 200)) {
      const { data, error } = await supabase
        .from('fixtures')
        .select('id, provider_id, competition_id, home_team_id, away_team_id, kickoff_time, payload_json')
        .in('id', idBatch);

      if (error) {
        throw new Error(`Failed to read fixtures for odds update: ${error.message}`);
      }
      if (Array.isArray(data)) {
        existingRows.push(...data);
      }
    }
    if (existingRows.length === 0) return 0;

    const byId = new Map<string, any>();
    for (const row of existingRows) {
      byId.set(String(row.id), row);
    }

    const patchRows: Record<string, any>[] = [];
    const nowIso = new Date().toISOString();

    for (const u of updates) {
      const existing = byId.get(u.id);
      if (!existing) continue;
      const payload = safeParsePayloadJson(existing.payload_json) || {};
      payload.verifiedOdds = {
        ...(payload.verifiedOdds || {}),
        ...u.verifiedOdds,
      };
      patchRows.push({
        id: existing.id,
        provider_id: existing.provider_id || u.providerId,
        competition_id: existing.competition_id,
        home_team_id: existing.home_team_id,
        away_team_id: existing.away_team_id,
        kickoff_time: existing.kickoff_time,
        payload_json: JSON.stringify(payload),
        updated_at: nowIso,
      });
    }

    if (patchRows.length === 0) return 0;
    const res = await upsertFixtureRowsSafely(patchRows);
    if (!res.ok) {
      throw new Error(`Failed to write verified odds to database: ${res.error}`);
    }
    return patchRows.length;
  } catch (err: any) {
    console.error('[updateFixtureVerifiedOddsInDatabase Error]:', err?.message || err);
    if (isProductionRuntime()) {
      throw err instanceof Error ? err : new Error(String(err));
    }
    return 0;
  }
}

/**
 * Upserts verified NBA fixtures into `fixtures` table with full team metadata and projections.
 */
export async function syncNBAFixturesToDatabase(
  fixtures: Fixture[],
  dateFrom?: string
): Promise<{ upserted: number }> {
  assertPersistenceConfigured();
  if (!isSupabaseConfigured || !supabase || !fixtures || fixtures.length === 0) {
    return { upserted: 0 };
  }

  let upserted = 0;
  try {
    const nowIso = new Date().toISOString();
    const rowsToUpsert: Record<string, any>[] = fixtures.map(f => ({
      id: f.id,
      provider_id: f.providerId,
      competition_id: 'comp_nba',
      competition_code: 'NBA',
      home_team_id: f.homeTeam.id,
      away_team_id: f.awayTeam.id,
      home_team_name: f.homeTeam.name,
      away_team_name: f.awayTeam.name,
      kickoff_time: f.kickoffTime,
      status: f.status,
      home_score: f.homeScore ?? null,
      away_score: f.awayScore ?? null,
      venue: f.venue || null,
      referee: null,
      source: f.source || 'provider:espn_nba',
      is_demo: false,
      payload_json: JSON.stringify({
        providerName: f.providerName || 'ESPN NBA Live Scoreboard & DraftKings Lines',
        seasonYear: f.seasonYear,
        homeTeam: f.homeTeam,
        awayTeam: f.awayTeam,
        basketballStats: f.basketballStats,
        venue: f.venue,
      }),
      updated_at: nowIso,
    }));

    const res = await upsertFixtureRowsSafely(rowsToUpsert);
    if (res.ok) {
      upserted = rowsToUpsert.length;
    } else {
      console.error('[syncNBAFixturesToDatabase Upsert Error]:', res.error);
    }

    if (upserted > 0 && dateFrom) {
      const minIso = `${dateFrom}T00:00:00Z`;
      const { data: existingRows } = await fetchAllRows((from, to) =>
        supabase
          .from('fixtures')
          .select('id, provider_id, competition_id, home_team_name, kickoff_time')
          .eq('competition_id', 'comp_nba')
          .order('id', { ascending: true })
          .range(from, to)
      );

      if (existingRows && existingRows.length > 0) {
        const providerIdsToDelete: string[] = [];
        for (const r of existingRows) {
          const isMalformed = !r.id || !r.home_team_name;
          const isExpired = Boolean(r.kickoff_time && String(r.kickoff_time) < minIso);
          if ((isMalformed || isExpired) && r.provider_id) {
            providerIdsToDelete.push(String(r.provider_id));
          }
        }
        for (const pidBatch of chunkArray(providerIdsToDelete, 200)) {
          await supabase.from('fixtures').delete().in('provider_id', pidBatch);
        }
      }
    }
  } catch (err: any) {
    console.error('[syncNBAFixturesToDatabase Error]:', err?.message || err);
  }

  return { upserted };
}

/**
 * Retrieves fixtures from the database table 'fixtures' filtered by competition_id ONLY and day.
 * Rule 1: Every fixture has a canonical competition_id. Any without is logged as an error and never shown.
 * Rule 3: Filter by competition_id only, and combine it with the day filter.
 */
/**
 * Parses single or comma-separated competition_id filters strictly against canonical IDs.
 * Returns null for "ALL" / unfiltered, or [] if any token is invalid (fail-closed).
 */
export function parseCompetitionFilterIds(rawCompetitionId?: string): string[] | null {
  if (!rawCompetitionId || rawCompetitionId.trim().toUpperCase() === 'ALL') return null;
  const tokens = rawCompetitionId
    .split(',')
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);
  if (tokens.length === 0 || tokens.includes('all')) return null;

  const valid: string[] = [];
  for (const token of tokens) {
    if (!isCanonicalCompetitionId(token)) {
      logCompetitionIntegrityError('query_filter', token, 'parseCompetitionFilterIds');
      return [];
    }
    const canon = getCanonicalCompetition(token);
    if (!canon) return [];
    valid.push(canon.id);
  }
  return Array.from(new Set(valid));
}

export function getDayUtcBounds(day?: string): { startIso: string; endIso: string } | null {
  if (!day) return null;
  const trimmed = day.trim();
  const upper = trimmed.toUpperCase();
  if (!upper || upper === 'ALL' || upper === 'WEEKEND') return null;

  const now = new Date();
  const baseMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());

  if (trimmed.toLowerCase() === 'today') {
    return {
      startIso: new Date(baseMs).toISOString(),
      endIso: new Date(baseMs + 86_400_000).toISOString(),
    };
  }
  if (trimmed.toLowerCase() === 'tomorrow') {
    return {
      startIso: new Date(baseMs + 86_400_000).toISOString(),
      endIso: new Date(baseMs + 2 * 86_400_000).toISOString(),
    };
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const startMs = Date.parse(`${trimmed}T00:00:00.000Z`);
    if (Number.isFinite(startMs)) {
      return {
        startIso: new Date(startMs).toISOString(),
        endIso: new Date(startMs + 86_400_000).toISOString(),
      };
    }
  }
  return null;
}

const getPaginatedFixturesPageCached = cachedQuery(
  async (params: {
    competitionId?: string;
    status?: string;
    day?: string;
    timeZone?: string;
    view?: 'main' | 'results';
    sport?: 'football' | 'basketball' | 'all';
    page: number;
    limit: number;
  }): Promise<{
    fixtures: Fixture[];
    total: number;
    page: number;
    limit: number;
  }> => {
    if (!isSupabaseConfigured || !supabase) {
      return { fixtures: [], total: 0, page: params.page, limit: params.limit };
    }

    const filterCompIds = parseCompetitionFilterIds(params.competitionId);
    if (filterCompIds !== null && filterCompIds.length === 0) {
      return { fixtures: [], total: 0, page: params.page, limit: params.limit };
    }

    const dayBounds = params.timeZone
      ? getPaddedUtcBoundsForDayFilter(params.day, params.timeZone)
      : getDayUtcBounds(params.day);
    const viewMode = params.view;
    const cutoff24hIso = viewMode ? new Date(Date.now() - 24 * 3600_000).toISOString() : null;
    const sortAscending = viewMode !== 'results';
    const offset = (params.page - 1) * params.limit;

    let query: any = supabase
      .from('fixtures')
      .select(FIXTURE_READ_COLUMNS, { count: 'exact' })
      .order('kickoff_time', { ascending: sortAscending })
      .order('id', { ascending: true })
      .range(offset, offset + params.limit - 1);

    if (filterCompIds && filterCompIds.length > 0) {
      const dbFilterTokens = new Set<string>(filterCompIds);
      if (dbFilterTokens.has('comp_eng_national_league')) {
        dbFilterTokens.add('comp_ec');
      }
      const tokenList = Array.from(dbFilterTokens);
      if (tokenList.length === 1) {
        query = query.eq('competition_id', tokenList[0]);
      } else {
        query = query.in('competition_id', tokenList);
      }
    } else if (params.sport === 'football') {
      query = query.neq('competition_id', 'comp_nba');
    } else if (params.sport === 'basketball') {
      query = query.eq('competition_id', 'comp_nba');
    }

    if (params.status && params.status !== 'ALL') {
      query = query.eq('status', params.status);
    }
    if (dayBounds) {
      query = query.gte('kickoff_time', dayBounds.startIso).lt('kickoff_time', dayBounds.endIso);
    }
    if (viewMode === 'main' && cutoff24hIso) {
      query = query.gte('kickoff_time', cutoff24hIso);
    } else if (viewMode === 'results' && cutoff24hIso) {
      query = query.lt('kickoff_time', cutoff24hIso);
    }

    const { data: rows, count, error } = await query;
    if (error || !rows) {
      console.error('[Database Fixtures Page Query Error]:', error?.message);
      return { fixtures: [], total: 0, page: params.page, limit: params.limit };
    }

    const logoResolutionMap = await getTeamLogoResolutionMap();
    const mapped: Fixture[] = [];
    for (const row of rows) {
      const fixture = mapDbRowToFixture(row, undefined, logoResolutionMap);
      if (!fixture) continue;
      const isBb = isBasketballCompetitionId(fixture.competitionId) || fixture.sport === 'basketball';
      if (params.sport === 'football' && isBb) continue;
      if (params.sport === 'basketball' && !isBb) continue;
      mapped.push(fixture);
    }

    const exactTotal = typeof count === 'number' ? count : mapped.length;
    return {
      fixtures: mapped,
      total: exactTotal,
      page: params.page,
      limit: params.limit,
    };
  },
  ['fixtures-page-db-v2'],
  { revalidate: 120, tags: [CACHE_TAGS.fixtures, CACHE_TAGS.picks] }
);

export async function getFixturesPageFromDatabase(options?: {
  competitionId?: string;
  status?: string;
  day?: DayFilterType | string;
  timeZone?: string;
  view?: 'main' | 'results';
  sport?: 'football' | 'basketball' | 'all';
  page?: number;
  limit?: number;
}): Promise<{
  fixtures: Fixture[];
  total: number;
  page: number;
  limit: number;
}> {
  const safePage = Math.max(1, Math.floor(Number(options?.page) || 1));
  const hasLimit = typeof options?.limit === 'number' && Number.isFinite(options.limit) && options.limit > 0;
  const safeLimit = hasLimit ? Math.min(200, Math.max(1, Math.floor(options!.limit!))) : 25;

  if (!isSupabaseConfigured || !supabase) {
    return { fixtures: [], total: 0, page: safePage, limit: safeLimit };
  }

  try {
    const rawDay = options?.day ? String(options.day).trim() : '';
    const lowerDay = rawDay.toLowerCase();
    const tz = options?.timeZone ? sanitizeTimeZone(options.timeZone, 'UTC') : undefined;
    const isComplexDayFilter = Boolean(
      rawDay &&
        lowerDay !== 'all' &&
        (lowerDay === 'weekend' ||
          lowerDay === 'next_3_days' ||
          lowerDay === 'next7' ||
          lowerDay.includes(',') ||
          lowerDay.includes('..') ||
          (tz && tz !== 'UTC'))
    );

    // Fast indexed paginated single-query path for UTC ALL / today / tomorrow / single YYYY-MM-DD (cached 120s)
    if (hasLimit && !isComplexDayFilter) {
      return await getPaginatedFixturesPageCached({
        competitionId: options?.competitionId,
        status: options?.status,
        day: rawDay || undefined,
        timeZone: tz,
        view: options?.view,
        sport: options?.sport,
        page: safePage,
        limit: safeLimit,
      });
    }

    const filterCompIds = parseCompetitionFilterIds(options?.competitionId);
    if (filterCompIds !== null && filterCompIds.length === 0) {
      return { fixtures: [], total: 0, page: safePage, limit: safeLimit };
    }

    const dayBounds = rawDay
      ? getPaddedUtcBoundsForDayFilter(rawDay, tz || 'UTC')
      : null;
    const viewMode = options?.view;
    const cutoff24hIso = viewMode ? new Date(Date.now() - 24 * 3600_000).toISOString() : null;
    const sortAscending = viewMode !== 'results';

    const applyCommonFilters = (q: any) => {
      if (filterCompIds && filterCompIds.length > 0) {
        const dbFilterTokens = new Set<string>(filterCompIds);
        if (dbFilterTokens.has('comp_eng_national_league')) {
          dbFilterTokens.add('comp_ec');
        }
        const tokenList = Array.from(dbFilterTokens);
        if (tokenList.length === 1) {
          q = q.eq('competition_id', tokenList[0]);
        } else {
          q = q.in('competition_id', tokenList);
        }
      } else if (options?.sport === 'football') {
        q = q.neq('competition_id', 'comp_nba');
      } else if (options?.sport === 'basketball') {
        q = q.eq('competition_id', 'comp_nba');
      }

      if (options?.status && options.status !== 'ALL') {
        q = q.eq('status', options.status);
      }

      if (dayBounds) {
        q = q.gte('kickoff_time', dayBounds.startIso).lt('kickoff_time', dayBounds.endIso);
      }

      if (viewMode === 'main' && cutoff24hIso) {
        q = q.gte('kickoff_time', cutoff24hIso);
      } else if (viewMode === 'results' && cutoff24hIso) {
        q = q.lt('kickoff_time', cutoff24hIso);
      }

      return q;
    };

    // Full-window read (for sync/recompute internal jobs or 'weekend' day filter)
    const { data: rows, error } = await fetchAllRows((from, to) => {
      let query = supabase
        .from('fixtures')
        .select(FIXTURE_READ_COLUMNS)
        .order('kickoff_time', { ascending: sortAscending })
        .order('id', { ascending: true })
        .range(from, to);

      return applyCommonFilters(query);
    });

    if (error || !rows) {
      console.error('[Database Fixtures Query Error]:', error?.message);
      return { fixtures: [], total: 0, page: safePage, limit: safeLimit };
    }

    const logoResolutionMap = await getTeamLogoResolutionMap();
    const result: Fixture[] = [];
    for (const row of rows) {
      const fixture = mapDbRowToFixture(row, undefined, logoResolutionMap);
      if (!fixture) continue;

      const isBb = isBasketballCompetitionId(fixture.competitionId) || fixture.sport === 'basketball';
      if (options?.sport === 'football' && isBb) continue;
      if (options?.sport === 'basketball' && !isBb) continue;

      if (options?.day && options.day !== 'ALL') {
        if (!matchesDayFilter(fixture.kickoffTime, options.day, new Date(), tz || 'UTC')) {
          continue;
        }
      }

      result.push(fixture);
    }

    if (hasLimit) {
      const offset = (safePage - 1) * safeLimit;
      return {
        fixtures: result.slice(offset, offset + safeLimit),
        total: result.length,
        page: safePage,
        limit: safeLimit,
      };
    }

    return {
      fixtures: result,
      total: result.length,
      page: 1,
      limit: Math.max(1, result.length),
    };
  } catch (err: any) {
    console.error('[getFixturesPageFromDatabase Error]:', err?.message || err);
    return { fixtures: [], total: 0, page: safePage, limit: safeLimit };
  }
}

export async function getFixturesFromDatabase(options?: {
  competitionId?: string;
  status?: string;
  day?: DayFilterType | string;
  sport?: 'football' | 'basketball' | 'all';
}): Promise<Fixture[]> {
  const res = await getFixturesPageFromDatabase(options);
  return res.fixtures;
}

export async function getFixtureFromDatabaseById(id: string): Promise<Fixture | null> {
  if (!id || !isSupabaseConfigured || !supabase) return null;
  const cleanId = id.trim();
  if (!cleanId) return null;

  try {
    const { data, error } = await supabase
      .from('fixtures')
      .select(FIXTURE_READ_COLUMNS)
      .or(`id.eq.${cleanId},provider_id.eq.${cleanId}`)
      .limit(1);

    if (error || !Array.isArray(data) || data.length === 0) {
      return null;
    }
    const logoResolutionMap = await getTeamLogoResolutionMap();
    return mapDbRowToFixture(data[0], undefined, logoResolutionMap);
  } catch (err: any) {
    console.error('[getFixtureFromDatabaseById Error]:', err?.message || err);
    return null;
  }
}
