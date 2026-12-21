// CALIBRALL: Automated Match Results Ingestion, Season Catch-up & Completeness Check
// Enforces:
// - Automatic last-14-day finished match ingestion on every sync run
// - Football-Data.org v4 first (<=10d windows, respecting 10 req/min limit), Sportmonks for SC0/DNK, ESPN only where needed
// - Current-season resumable catch-up batches + football-data.co.uk CSV corners/cards enrichment (null when CSV lags; never guesses)
// - Completeness check: every FINISHED row in `fixtures` missing from `matches` triggers ingestion
// - All external API requests logged to `provider_call_logs` via `loggedProviderFetch`

import { parse } from 'csv-parse/sync';
import { Fixture } from '@/types';
import { matchesStore, StoredMatch, StoredOddsSnapshot } from './matchesStore';
import {
  supabase,
  isSupabaseConfigured,
  isProductionRuntime,
  getLocalDatabase,
} from '@/lib/supabase/client';
import { getSupabaseServiceClient } from '@/lib/supabase/serverAuth';
import { fetchAllRows, chunkArray } from '@/lib/supabase/pagination';
import { getCanonicalCompetition, isBasketballCompetitionId } from './canonicalCompetitions';
import {
  lookupCanonicalTeam,
  markUnresolvedTeamResolved,
  recordUnresolvedTeam,
  resolveFixtureTeamCanonical,
} from './canonicalTeams';
import { lookupTeamStrength } from './teamDatabase';
import { displayName, getTeamAbbreviation } from '../utils/formatText';
import { mapDbRowToFixture } from './fixturesDatabase';
import { parseFootballDataMatch, parseSportmonksMatch, parseESPNMatch, ESPN_LEAGUE_MAP, splitDateRangeChunks } from './provider';
import {
  DIVISION_MAP,
  EXTRA_LEAGUES_MAP,
  getCanonicalTeamForCsv,
  parseBrazilCsvDate,
  parseLondonCsvDateTime,
  sanitizeRawTeamForId,
} from './backfillCatalog';
import {
  SyncMode,
  FOOTBALL_DATA_ORG_COVERED_CODES,
  SPORTMONKS_FREE_ADDITIONAL_CODES,
  FOOTBALL_DATA_CO_UK_FIXTURES_CSV_CODES,
  hasFreeFixturesCoverage,
  sortLeaguesByPriority,
} from './providerBudget';
import {
  FOOTBALL_DATA_ORG_MIN_INTERVAL_MS,
  loggedProviderFetch,
} from './providerCallLogger';

const FD_ORG_MIN_INTERVAL_MS = FOOTBALL_DATA_ORG_MIN_INTERVAL_MS;
export const CATCHUP_TIME_BUDGET_MS = 20_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function addDaysYmd(ymd: string, deltaDays: number): string {
  const dt = new Date(`${ymd}T00:00:00Z`);
  if (isNaN(dt.getTime())) return ymd;
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

function toCompactYmd(ymd: string): string {
  return ymd.replace(/-/g, '');
}

export function resolveSeasonCodeForKickoff(compCode: string, kickoffTime: string): string {
  const upper = compCode.trim().toUpperCase();
  const ymd = (kickoffTime || '').slice(0, 10);
  const year = parseInt(ymd.slice(0, 4), 10);
  const month = parseInt(ymd.slice(5, 7), 10);

  if (EXTRA_LEAGUES_MAP[upper]) {
    if (['ARG', 'BSA', 'BRA', 'CHN', 'FIN', 'IRL', 'JPN', 'NOR', 'SWE', 'USA'].includes(upper)) {
      return Number.isFinite(year) ? String(year) : '2026';
    }
    if (!Number.isFinite(year) || !Number.isFinite(month)) return '2026';
    return String(month >= 7 ? year : year - 1);
  }

  if (!Number.isFinite(year) || !Number.isFinite(month)) return '2627';
  const startYear = month >= 7 ? year : year - 1;
  const endYear = startYear + 1;
  return `${String(startYear).slice(-2)}${String(endYear).slice(-2)}`;
}

function canonicalStoredCompetitionCode(rawCode: string): string {
  const comp = getCanonicalCompetition(rawCode);
  return comp ? comp.code : rawCode.trim().toUpperCase();
}

export function normalizeStoredMatchProviderPrefix(source?: string | null, providerId?: string | null): string {
  const pid = String(providerId || '').trim();
  if (
    pid.startsWith('fdorg:') ||
    pid.startsWith('sm:') ||
    pid.startsWith('espn:') ||
    pid.startsWith('fdco:') ||
    pid.startsWith('of:')
  ) {
    return pid;
  }
  const src = String(source || '').toLowerCase();
  if (src.includes('sportmonks')) return `sm:${pid}`;
  if (src.includes('espn')) return `espn:${pid}`;
  if (src.includes('openfootball')) return `of:${pid}`;
  return `fdorg:${pid}`;
}

export function fixtureToStoredMatch(f: Fixture): StoredMatch | null {
  if (!f || f.status !== 'FINISHED') return null;
  if (typeof f.homeScore !== 'number' || typeof f.awayScore !== 'number') return null;
  if (!Number.isFinite(f.homeScore) || !Number.isFinite(f.awayScore)) return null;
  if (!f.kickoffTime) return null;

  const compCode = canonicalStoredCompetitionCode(f.competition?.code || f.competitionId || '');
  if (!compCode) return null;

  const providerKey = String(f.source || '').includes('sportmonks')
    ? 'sportmonks'
    : String(f.source || '').includes('espn')
    ? 'espn'
    : 'footballDataOrg';

  const homeCanon = resolveFixtureTeamCanonical({
    provider: providerKey,
    providerTeamId: f.homeTeam?.providerTeamId ?? null,
    canonicalOrLegacyTeamId: f.homeTeam?.id,
    name: f.homeTeam?.name,
    shortName: f.homeTeam?.shortName,
    competitionCode: compCode,
  });
  const awayCanon = resolveFixtureTeamCanonical({
    provider: providerKey,
    providerTeamId: f.awayTeam?.providerTeamId ?? null,
    canonicalOrLegacyTeamId: f.awayTeam?.id,
    name: f.awayTeam?.name,
    shortName: f.awayTeam?.shortName,
    competitionCode: compCode,
  });

  const homeId = homeCanon?.canonicalId || f.homeTeam.id;
  const awayId = awayCanon?.canonicalId || f.awayTeam.id;
  const homeName = homeCanon?.canonicalName || f.homeTeam.name;
  const awayName = awayCanon?.canonicalName || f.awayTeam.name;

  if (!homeId || !awayId || !homeName || !awayName) return null;

  const pid = normalizeStoredMatchProviderPrefix(f.source, f.providerId || f.id);
  const hs = f.homeScore;
  const as = f.awayScore;
  const kickoffDate = f.kickoffTime.slice(0, 10);
  const seasonCode =
    f.seasonYear && /^\d{4}\/\d{4}$/.test(f.seasonYear)
      ? resolveSeasonCodeForKickoff(compCode, f.kickoffTime)
      : f.seasonYear
      ? f.seasonYear.replace('/', '')
      : resolveSeasonCodeForKickoff(compCode, f.kickoffTime);

  return {
    id: pid,
    provider_id: pid,
    competition_code: compCode,
    season: seasonCode,
    matchday: typeof f.matchday === 'number' && Number.isFinite(f.matchday) ? f.matchday : null,
    home_team_id: homeId,
    away_team_id: awayId,
    home_team_name: homeName,
    away_team_name: awayName,
    kickoff_time: f.kickoffTime,
    kickoff_date: kickoffDate,
    status: 'FINISHED',
    home_score: hs,
    away_score: as,
    home_half_time_score: typeof f.homeHalfTimeScore === 'number' ? f.homeHalfTimeScore : null,
    away_half_time_score: typeof f.awayHalfTimeScore === 'number' ? f.awayHalfTimeScore : null,
    home_corners: typeof f.homeCorners === 'number' ? f.homeCorners : null,
    away_corners: typeof f.awayCorners === 'number' ? f.awayCorners : null,
    home_first_half_corners: typeof f.homeFirstHalfCorners === 'number' ? f.homeFirstHalfCorners : null,
    away_first_half_corners: typeof f.awayFirstHalfCorners === 'number' ? f.awayFirstHalfCorners : null,
    home_yellow_cards: typeof f.homeYellowCards === 'number' ? f.homeYellowCards : null,
    away_yellow_cards: typeof f.awayYellowCards === 'number' ? f.awayYellowCards : null,
    home_red_cards: typeof f.homeRedCards === 'number' ? f.homeRedCards : null,
    away_red_cards: typeof f.awayRedCards === 'number' ? f.awayRedCards : null,
    home_shots: typeof f.homeShots === 'number' ? f.homeShots : null,
    away_shots: typeof f.awayShots === 'number' ? f.awayShots : null,
    home_shots_on_target: typeof f.homeShotsOnTarget === 'number' ? f.homeShotsOnTarget : null,
    away_shots_on_target: typeof f.awayShotsOnTarget === 'number' ? f.awayShotsOnTarget : null,
    referee: f.referee ? f.referee.trim() : null,
    result: hs > as ? 'H' : hs === as ? 'D' : 'A',
    source: f.source || 'provider:football-data',
  };
}

export const ALL_CSV_CATCHUP_LEAGUES: string[] = [
  'PL', 'ELC', 'E2', 'E3', 'EC',
  'SC0', 'SC1', 'SC2', 'SC3',
  'PD', 'SP2', 'SA', 'I2', 'BL1', 'D2', 'FL1', 'F2',
  'DED', 'B1', 'PPL', 'TSL', 'G1',
  'ARG', 'AUT', 'BSA', 'CHN', 'DNK', 'FIN', 'IRL', 'JPN',
  'MEX', 'NOR', 'POL', 'ROU', 'RUS', 'SWE', 'SWZ', 'USA',
];

function parseOptionalInt(val: unknown): number | null {
  if (val === undefined || val === null) return null;
  const s = String(val).trim();
  if (!s) return null;
  const n = parseInt(s, 10);
  return Number.isFinite(n) ? n : null;
}

/**
 * Fetches current-season CSVs from football-data.co.uk (2627 for European seasonal divisions,
 * 2026 for extra-league files). Returns ONLY finished matches present in the CSV — matches
 * from the most recent days not yet added to the CSV keep null cards/corners when ingested
 * via Football-Data.org / Sportmonks / ESPN (never guessing).
 */
export async function fetchFootballDataCoUkCurrentSeason(options: {
  leagueCodes: string[];
  euroSeason?: string;
  extraSeason?: string;
  deadlineMs?: number;
}): Promise<{
  matches: StoredMatch[];
  oddsSnapshots: StoredOddsSnapshot[];
  countsByLeague: Record<string, number>;
  errors: string[];
}> {
  const euroSeason = options.euroSeason || '2627';
  const extraSeason = options.extraSeason || '2026';
  const matches: StoredMatch[] = [];
  const oddsSnapshots: StoredOddsSnapshot[] = [];
  const countsByLeague: Record<string, number> = {};
  const errors: string[] = [];
  const resolveTimeoutMs = () =>
    options.deadlineMs !== undefined
      ? Math.max(2000, Math.min(10000, options.deadlineMs - Date.now()))
      : 10000;

  const fetchedList = await Promise.all(
    options.leagueCodes.map(async (rawCode) => {
      const compCode = canonicalStoredCompetitionCode(rawCode);
      const extraFileCode = EXTRA_LEAGUES_MAP[compCode];
      const divCode = DIVISION_MAP[compCode];
      const outMatches: StoredMatch[] = [];
      const outOdds: StoredOddsSnapshot[] = [];

      try {
        if (extraFileCode) {
          const url = `https://football-data.co.uk/new/${extraFileCode}.csv`;
          const res = await fetch(url, {
            headers: { 'User-Agent': 'Calibrall/1.0' },
            cache: 'no-store',
            signal: AbortSignal.timeout(resolveTimeoutMs()),
          });
          if (!res.ok) {
            return { compCode, outMatches, outOdds, error: `${compCode}: CSV HTTP ${res.status}` };
          }
          const cleanText = (await res.text()).replace(/^\uFEFF/, '');
          const records: Record<string, string>[] = parse(cleanText, {
            columns: true,
            skip_empty_lines: true,
            bom: true,
            quote: '"',
            trim: true,
            relax_column_count: true,
          });

          const seasonRows = records.filter((row) => {
            const rs = (row['Season'] || '').trim();
            return rs === extraSeason || rs === '2026' || rs === '2026/2027' || rs === '2627';
          });

          for (const row of seasonRows) {
            const rawHome = row['Home']?.trim();
            const rawAway = row['Away']?.trim();
            const rawDate = row['Date']?.trim();
            if (!rawHome || !rawAway || !rawDate) continue;

            const hg = parseOptionalInt(row['HG']);
            const ag = parseOptionalInt(row['AG']);
            if (hg === null || ag === null) continue;

            const isoKickoff =
              extraFileCode === 'BRA'
                ? parseBrazilCsvDate(rawDate)
                : parseLondonCsvDateTime(rawDate, row['Time']?.trim() || null) || parseBrazilCsvDate(rawDate);
            if (!isoKickoff) continue;

            const homeResolved = getCanonicalTeamForCsv(compCode, rawHome);
            const awayResolved = getCanonicalTeamForCsv(compCode, rawAway);
            if (!homeResolved || !awayResolved) continue;

            const cleanDateStr = rawDate.replace(/\//g, '');
            const providerId = `fdco:${extraFileCode.toLowerCase()}:${extraSeason}:${cleanDateStr}:${sanitizeRawTeamForId(rawHome)}:${sanitizeRawTeamForId(rawAway)}`;
            const matchday = parseOptionalInt(row['Round'] || row['Matchday'] || row['MW']);

            outMatches.push({
              id: providerId,
              provider_id: providerId,
              competition_code: compCode,
              season: extraSeason,
              matchday,
              home_team_id: homeResolved.id,
              away_team_id: awayResolved.id,
              home_team_name: homeResolved.name,
              away_team_name: awayResolved.name,
              kickoff_time: isoKickoff,
              kickoff_date: isoKickoff.slice(0, 10),
              status: 'FINISHED',
              home_score: hg,
              away_score: ag,
              home_half_time_score: parseOptionalInt(row['HTHG']),
              away_half_time_score: parseOptionalInt(row['HTAG']),
              home_corners: parseOptionalInt(row['HC']),
              away_corners: parseOptionalInt(row['AC']),
              home_first_half_corners: parseOptionalInt(row['HHC']),
              away_first_half_corners: parseOptionalInt(row['AHC']),
              home_yellow_cards: parseOptionalInt(row['HY']),
              away_yellow_cards: parseOptionalInt(row['AY']),
              home_red_cards: parseOptionalInt(row['HR']),
              away_red_cards: parseOptionalInt(row['AR']),
              home_shots: parseOptionalInt(row['HS']),
              away_shots: parseOptionalInt(row['AS']),
              home_shots_on_target: parseOptionalInt(row['HST']),
              away_shots_on_target: parseOptionalInt(row['AST']),
              home_fouls: parseOptionalInt(row['HF']),
              away_fouls: parseOptionalInt(row['AF']),
              referee: row['Referee'] ? row['Referee'].trim() : null,
              result: row['FTR'] ? row['FTR'].trim() : hg > ag ? 'H' : hg === ag ? 'D' : 'A',
              source: `football-data.co.uk:${extraFileCode.toLowerCase()}`,
            });

            const closeH = parseFloat(row['AvgCH'] || row['PSCH'] || row['MaxCH'] || row['B365CH']);
            const closeD = parseFloat(row['AvgCD'] || row['PSCD'] || row['MaxCD'] || row['B365CD']);
            const closeA = parseFloat(row['AvgCA'] || row['PSCA'] || row['MaxCA'] || row['B365CA']);
            const bkClose = row['PSCH'] ? 'Pinnacle' : 'MarketAvg';
            if (Number.isFinite(closeH) && closeH >= 1.01) {
              outOdds.push({
                match_id: providerId,
                bookmaker: bkClose,
                market_code: '1X2_HOME',
                selection: `${homeResolved.shortName} Win`,
                decimal_odds: closeH,
                observed_at: null,
                snapshot_type: 'csv_closing',
                source: `football-data.co.uk:${extraFileCode.toLowerCase()}:closing`,
              });
            }
            if (Number.isFinite(closeD) && closeD >= 1.01) {
              outOdds.push({
                match_id: providerId,
                bookmaker: bkClose,
                market_code: '1X2_DRAW',
                selection: 'Draw',
                decimal_odds: closeD,
                observed_at: null,
                snapshot_type: 'csv_closing',
                source: `football-data.co.uk:${extraFileCode.toLowerCase()}:closing`,
              });
            }
            if (Number.isFinite(closeA) && closeA >= 1.01) {
              outOdds.push({
                match_id: providerId,
                bookmaker: bkClose,
                market_code: '1X2_AWAY',
                selection: `${awayResolved.shortName} Win`,
                decimal_odds: closeA,
                observed_at: null,
                snapshot_type: 'csv_closing',
                source: `football-data.co.uk:${extraFileCode.toLowerCase()}:closing`,
              });
            }
          }

          return { compCode, outMatches, outOdds, error: null };
        }

        if (divCode) {
          const url = `https://football-data.co.uk/mmz4281/${euroSeason}/${divCode}.csv`;
          const res = await fetch(url, {
            headers: { 'User-Agent': 'Calibrall/1.0' },
            cache: 'no-store',
            signal: AbortSignal.timeout(resolveTimeoutMs()),
          });
          if (!res.ok) {
            return { compCode, outMatches, outOdds, error: `${compCode}: CSV HTTP ${res.status}` };
          }
          const cleanText = (await res.text()).replace(/^\uFEFF/, '');
          const records: Record<string, string>[] = parse(cleanText, {
            columns: true,
            skip_empty_lines: true,
            bom: true,
            quote: '"',
            trim: true,
            relax_column_count: true,
          });

          for (const row of records) {
            const rawHome = row['HomeTeam']?.trim();
            const rawAway = row['AwayTeam']?.trim();
            const rawDate = row['Date']?.trim();
            if (!rawHome || !rawAway || !rawDate) continue;

            const fthg = parseOptionalInt(row['FTHG']);
            const ftag = parseOptionalInt(row['FTAG']);
            if (fthg === null || ftag === null) continue;

            const isoKickoff = parseLondonCsvDateTime(rawDate, row['Time']?.trim() || null);
            if (!isoKickoff) continue;

            const homeResolved = getCanonicalTeamForCsv(compCode, rawHome);
            const awayResolved = getCanonicalTeamForCsv(compCode, rawAway);
            if (!homeResolved || !awayResolved) continue;

            const cleanDateStr = rawDate.replace(/\//g, '');
            const providerId = `fdco:${divCode.toLowerCase()}:${euroSeason}:${cleanDateStr}:${sanitizeRawTeamForId(rawHome)}:${sanitizeRawTeamForId(rawAway)}`;
            const matchday = parseOptionalInt(row['Round'] || row['Matchday'] || row['MW']);

            outMatches.push({
              id: providerId,
              provider_id: providerId,
              competition_code: compCode,
              season: euroSeason,
              matchday,
              home_team_id: homeResolved.id,
              away_team_id: awayResolved.id,
              home_team_name: homeResolved.name,
              away_team_name: awayResolved.name,
              kickoff_time: isoKickoff,
              kickoff_date: isoKickoff.slice(0, 10),
              status: 'FINISHED',
              home_score: fthg,
              away_score: ftag,
              home_half_time_score: parseOptionalInt(row['HTHG']),
              away_half_time_score: parseOptionalInt(row['HTAG']),
              home_corners: parseOptionalInt(row['HC']),
              away_corners: parseOptionalInt(row['AC']),
              home_first_half_corners: parseOptionalInt(row['HHC']),
              away_first_half_corners: parseOptionalInt(row['AHC']),
              home_yellow_cards: parseOptionalInt(row['HY']),
              away_yellow_cards: parseOptionalInt(row['AY']),
              home_red_cards: parseOptionalInt(row['HR']),
              away_red_cards: parseOptionalInt(row['AR']),
              home_shots: parseOptionalInt(row['HS']),
              away_shots: parseOptionalInt(row['AS']),
              home_shots_on_target: parseOptionalInt(row['HST']),
              away_shots_on_target: parseOptionalInt(row['AST']),
              home_fouls: parseOptionalInt(row['HF']),
              away_fouls: parseOptionalInt(row['AF']),
              referee: row['Referee'] ? row['Referee'].trim() : null,
              result: row['FTR'] ? row['FTR'].trim() : fthg > ftag ? 'H' : fthg === ftag ? 'D' : 'A',
              source: `football-data.co.uk:${divCode}`,
            });

            const psCH = parseFloat(row['PSCH'] || row['AvgCH']);
            const psCD = parseFloat(row['PSCD'] || row['AvgCD']);
            const psCA = parseFloat(row['PSCA'] || row['AvgCA']);
            const bkClose = row['PSCH'] ? 'Pinnacle' : 'MarketAvg';
            if (Number.isFinite(psCH) && psCH >= 1.01) {
              outOdds.push({
                match_id: providerId,
                bookmaker: bkClose,
                market_code: '1X2_HOME',
                selection: `${homeResolved.shortName} Win`,
                decimal_odds: psCH,
                observed_at: null,
                snapshot_type: 'csv_closing',
                source: `football-data.co.uk:${euroSeason}:closing`,
              });
            }
            if (Number.isFinite(psCD) && psCD >= 1.01) {
              outOdds.push({
                match_id: providerId,
                bookmaker: bkClose,
                market_code: '1X2_DRAW',
                selection: 'Draw',
                decimal_odds: psCD,
                observed_at: null,
                snapshot_type: 'csv_closing',
                source: `football-data.co.uk:${euroSeason}:closing`,
              });
            }
            if (Number.isFinite(psCA) && psCA >= 1.01) {
              outOdds.push({
                match_id: providerId,
                bookmaker: bkClose,
                market_code: '1X2_AWAY',
                selection: `${awayResolved.shortName} Win`,
                decimal_odds: psCA,
                observed_at: null,
                snapshot_type: 'csv_closing',
                source: `football-data.co.uk:${euroSeason}:closing`,
              });
            }
          }

          return { compCode, outMatches, outOdds, error: null };
        }
      } catch (err: any) {
        return { compCode, outMatches, outOdds, error: `${compCode}: ${err?.message || 'CSV fetch error'}` };
      }

      return { compCode, outMatches, outOdds, error: null };
    })
  );

  for (const res of fetchedList) {
    if (res.outMatches.length > 0) {
      countsByLeague[res.compCode] = (countsByLeague[res.compCode] || 0) + res.outMatches.length;
      matches.push(...res.outMatches);
      oddsSnapshots.push(...res.outOdds);
    }
    if (res.error) errors.push(res.error);
  }

  return { matches, oddsSnapshots, countsByLeague, errors };
}

export interface RecentResultsSyncResult {
  ok: boolean;
  upsertedCount: number;
  fetchedBySource: {
    footballDataOrg: number;
    sportmonks: number;
    espn: number;
    fixturesCompleteness: number;
  };
  callsMade: {
    footballDataOrg: number;
    sportmonks: number;
    espn: number;
  };
  ingestedByLeague: Record<string, number>;
  completenessCheck: {
    checkedFinishedFixtures: number;
    missingFromMatches: number;
    repairedCount: number;
  };
  errors: string[];
}

function buildCompositeKeyForMatch(m: Pick<StoredMatch, 'kickoff_date' | 'kickoff_time' | 'home_team_id' | 'away_team_id'>): string | null {
  const datePart = m.kickoff_date || (m.kickoff_time ? m.kickoff_time.slice(0, 10) : '');
  if (!datePart || !m.home_team_id || !m.away_team_id) return null;
  return `${datePart}|${m.home_team_id}|${m.away_team_id}`;
}

/**
 * Completeness check (Requirement #4):
 * Finds any row in `fixtures` with status = 'FINISHED' that has no matching row in `matches`,
 * converts it from `fixtures` or fetches its final score from its provider, and returns StoredMatch rows.
 */
async function collectMissingFinishedFixturesForMatches(params: {
  alreadyCollected: StoredMatch[];
  syncMode: SyncMode;
  deadlineMs: number;
  lastFdCallMs: number;
  fdCallsUsed: number;
}): Promise<{
  checkedFinishedFixtures: number;
  missingFromMatches: number;
  repairedCount: number;
  repairedMatches: StoredMatch[];
  errors: string[];
}> {
  const repairedMatches: StoredMatch[] = [];
  const errors: string[] = [];

  if (!isSupabaseConfigured || !supabase) {
    return {
      checkedFinishedFixtures: 0,
      missingFromMatches: 0,
      repairedCount: 0,
      repairedMatches,
      errors,
    };
  }

  const { data: finishedRows, error } = await fetchAllRows<any>((from, to) =>
    supabase
      .from('fixtures')
      .select(
        'id, provider_id, competition_id, competition_code, home_team_id, away_team_id, home_team_name, away_team_name, kickoff_time, status, home_score, away_score, venue, referee, source, payload_json, updated_at'
      )
      .eq('status', 'FINISHED')
      .order('kickoff_time', { ascending: false })
      .order('id', { ascending: true })
      .range(from, to)
  );

  if (error || !finishedRows || finishedRows.length === 0) {
    if (error) errors.push(`Completeness fixtures query error: ${error.message}`);
    return {
      checkedFinishedFixtures: 0,
      missingFromMatches: 0,
      repairedCount: 0,
      repairedMatches,
      errors,
    };
  }

  const footballFinished = finishedRows.filter(
    (r) => !isBasketballCompetitionId(String(r.competition_id || ''))
  );
  if (footballFinished.length === 0) {
    return {
      checkedFinishedFixtures: 0,
      missingFromMatches: 0,
      repairedCount: 0,
      repairedMatches,
      errors,
    };
  }

  const existingPids = new Set<string>();
  const existingCompositeKeys = new Set<string>();
  for (const m of params.alreadyCollected) {
    existingPids.add(m.provider_id);
    const ck = buildCompositeKeyForMatch(m);
    if (ck) existingCompositeKeys.add(ck);
  }

  const uniqueDates = Array.from(
    new Set(
      footballFinished
        .map((r) => (r.kickoff_time ? String(r.kickoff_time).slice(0, 10) : ''))
        .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    )
  );

  for (const dateBatch of chunkArray(uniqueDates, 25)) {
    const { data: matchRows } = await fetchAllRows<Pick<StoredMatch, 'provider_id' | 'kickoff_date' | 'kickoff_time' | 'home_team_id' | 'away_team_id'>>((from, to) =>
      supabase
        .from('matches')
        .select('id, provider_id, kickoff_date, kickoff_time, home_team_id, away_team_id')
        .in('kickoff_date', dateBatch)
        .order('id', { ascending: true })
        .range(from, to)
    );
    for (const mr of matchRows || []) {
      existingPids.add(String(mr.provider_id));
      const ck = buildCompositeKeyForMatch(mr);
      if (ck) existingCompositeKeys.add(ck);
    }
  }

  const missingRows: any[] = [];
  const fetchTime = new Date().toISOString();

  for (const row of footballFinished) {
    const mappedFixture = mapDbRowToFixture(row);
    const rawPid = String(row.provider_id || '').trim();
    const prefPid = normalizeStoredMatchProviderPrefix(row.source, rawPid);
    const kDate = row.kickoff_time ? String(row.kickoff_time).slice(0, 10) : '';
    const ck = mappedFixture && kDate
      ? `${kDate}|${mappedFixture.homeTeam.id}|${mappedFixture.awayTeam.id}`
      : null;

    const alreadyExists =
      (rawPid && (
        existingPids.has(rawPid) ||
        existingPids.has(prefPid) ||
        existingPids.has(`fdorg:${rawPid}`) ||
        existingPids.has(`sm:${rawPid}`) ||
        existingPids.has(`espn:${rawPid}`)
      )) ||
      (ck !== null && existingCompositeKeys.has(ck));

    if (!alreadyExists) {
      missingRows.push({ row, mappedFixture });
    }
  }

  if (missingRows.length === 0) {
    return {
      checkedFinishedFixtures: footballFinished.length,
      missingFromMatches: 0,
      repairedCount: 0,
      repairedMatches,
      errors,
    };
  }

  const footballDataKey = process.env.FOOTBALL_DATA_API_KEY?.trim();
  const sportmonksToken =
    process.env.SPORTMONKS_API_TOKEN?.trim() ||
    process.env.SPORTSMONK_API_KEY?.trim() ||
    process.env.SPORTMONKS_API_KEY?.trim();
  let lastFdCallMs = params.lastFdCallMs;
  let fdCallsUsed = params.fdCallsUsed;

  for (const item of missingRows) {
    const { row, mappedFixture } = item;

    if (mappedFixture && typeof mappedFixture.homeScore === 'number' && typeof mappedFixture.awayScore === 'number') {
      const stored = fixtureToStoredMatch(mappedFixture);
      if (stored) {
        repairedMatches.push(stored);
        existingPids.add(stored.provider_id);
        const ck = buildCompositeKeyForMatch(stored);
        if (ck) existingCompositeKeys.add(ck);
        continue;
      }
    }

    // Score missing on FINISHED fixture row -> fetch single fixture from provider within time budget
    if (Date.now() + 2500 > params.deadlineMs) break;
    const rawPid = String(row.provider_id || '').replace(/^(fdorg|sm|espn):/, '').trim();
    const src = String(row.source || '').toLowerCase();

    try {
      if ((src.includes('football-data') || (!src.includes('sportmonks') && !src.includes('espn'))) && footballDataKey && /^\d+$/.test(rawPid)) {
        if (fdCallsUsed > 0) {
          const waitMs = Math.max(0, lastFdCallMs + FD_ORG_MIN_INTERVAL_MS - Date.now());
          if (waitMs > 0) {
            if (Date.now() + waitMs + 2000 > params.deadlineMs) continue;
            await sleep(waitMs);
          }
        }
        lastFdCallMs = Date.now();
        fdCallsUsed++;
        const res = await loggedProviderFetch('football-data', `https://api.football-data.org/v4/matches/${rawPid}`, {
          headers: { 'X-Auth-Token': footballDataKey, 'X-Unfold-Goals': 'true' },
          syncMode: params.syncMode,
          timeoutMs: 8000,
          deadlineMs: params.deadlineMs,
        });
        if (res.ok && res.json) {
          const parsed = parseFootballDataMatch(res.json, fetchTime);
          const stored = parsed ? fixtureToStoredMatch(parsed) : null;
          if (stored) {
            repairedMatches.push(stored);
            existingPids.add(stored.provider_id);
            await supabase
              .from('fixtures')
              .update({ home_score: stored.home_score, away_score: stored.away_score, updated_at: fetchTime })
              .eq('id', row.id);
          }
        }
      } else if (src.includes('sportmonks') && sportmonksToken && /^\d+$/.test(rawPid)) {
        const res = await loggedProviderFetch(
          'sportmonks',
          `https://api.sportmonks.com/v3/football/fixtures/${rawPid}?api_token=${sportmonksToken}&include=participants;league;round;scores;state`,
          { syncMode: params.syncMode, timeoutMs: 8000 }
        );
        if (res.ok && res.json?.data) {
          const parsed = parseSportmonksMatch(res.json.data, fetchTime);
          const stored = parsed ? fixtureToStoredMatch(parsed) : null;
          if (stored) {
            repairedMatches.push(stored);
            existingPids.add(stored.provider_id);
          }
        }
      } else {
        const compCode = canonicalStoredCompetitionCode(String(row.competition_code || row.competition_id || ''));
        const espnMeta = ESPN_LEAGUE_MAP[compCode];
        const ymd = String(row.kickoff_time || '').slice(0, 10);
        if (espnMeta && /^\d{4}-\d{2}-\d{2}$/.test(ymd)) {
          const res = await loggedProviderFetch(
            'espn_soccer',
            `https://site.api.espn.com/apis/site/v2/sports/soccer/${espnMeta.slug}/scoreboard?dates=${toCompactYmd(ymd)}`,
            { leagueCode: compCode, syncMode: params.syncMode, timeoutMs: 8000 }
          );
          if (res.ok && Array.isArray(res.json?.events)) {
            for (const ev of res.json.events) {
              const parsed = parseESPNMatch(ev, compCode, espnMeta, espnMeta.defaultMatchday, fetchTime);
              const stored = parsed ? fixtureToStoredMatch(parsed) : null;
              if (stored) {
                repairedMatches.push(stored);
                existingPids.add(stored.provider_id);
              }
            }
          }
        }
      }
    } catch (err: any) {
      errors.push(`Completeness repair failed for ${row.id}: ${err?.message || 'unknown'}`);
    }
  }

  return {
    checkedFinishedFixtures: footballFinished.length,
    missingFromMatches: missingRows.length,
    repairedCount: repairedMatches.length,
    repairedMatches,
    errors,
  };
}

/**
 * Automatic last-14-day results ingestion + FINISHED fixtures completeness check
 * invoked on every /api/v1/sync run.
 */
export async function syncRecentResultsAndCompleteness(options?: {
  syncMode?: SyncMode;
  timeBudgetMs?: number;
  deadlineMs?: number;
  alreadyFetchedFixtures?: Fixture[];
  skipFdYesterdayToday?: boolean;
}): Promise<RecentResultsSyncResult> {
  const syncMode: SyncMode = options?.syncMode || 'full';
  const deadlineMs = options?.deadlineMs ?? Date.now() + (options?.timeBudgetMs ?? 25_000);
  const fetchTime = new Date().toISOString();
  const todayYmd = fetchTime.slice(0, 10);
  const past14Ymd = addDaysYmd(todayYmd, -14);
  const yesterdayYmd = addDaysYmd(todayYmd, -1);

  const collected = new Map<string, StoredMatch>();
  const collectedComposite = new Set<string>();
  const coveredLeaguesLast14d = new Set<string>();
  const fetchedBySource = {
    footballDataOrg: 0,
    sportmonks: 0,
    espn: 0,
    fixturesCompleteness: 0,
  };
  const callsMade = {
    footballDataOrg: 0,
    sportmonks: 0,
    espn: 0,
  };
  const errors: string[] = [];

  const addCollected = (m: StoredMatch | null, sourceBucket: keyof typeof fetchedBySource) => {
    if (!m) return;
    if (collected.has(m.provider_id)) return;
    const ck = buildCompositeKeyForMatch(m);
    if (ck && collectedComposite.has(ck)) return;
    collected.set(m.provider_id, m);
    if (ck) collectedComposite.add(ck);
    coveredLeaguesLast14d.add(m.competition_code.toUpperCase());
    fetchedBySource[sourceBucket]++;
  };

  for (const fix of options?.alreadyFetchedFixtures || []) {
    if (fix.status === 'FINISHED') {
      const m = fixtureToStoredMatch(fix);
      if (m) {
        const src = String(fix.source || '').includes('sportmonks') ? 'sportmonks' : 'footballDataOrg';
        addCollected(m, src);
      }
    }
  }

  let fdSucceeded = Boolean(options?.skipFdYesterdayToday);
  let lastFdCallMs = 0;

  // 1. Football-Data.org v4 first (<=10d spans, status=FINISHED, respecting 10 req/min)
  const footballDataKey = process.env.FOOTBALL_DATA_API_KEY?.trim();
  if (footballDataKey) {
    const fdRangeEnd = options?.skipFdYesterdayToday ? addDaysYmd(yesterdayYmd, -1) : todayYmd;
    const chunks = splitDateRangeChunks(past14Ymd, fdRangeEnd, 10);

    for (let i = 0; i < chunks.length; i++) {
      if (Date.now() + 3000 > deadlineMs) break;
      if (i > 0) {
        const waitMs = Math.max(0, lastFdCallMs + FD_ORG_MIN_INTERVAL_MS - Date.now());
        if (waitMs > 0) {
          if (Date.now() + waitMs + 2500 > deadlineMs) break;
          await sleep(waitMs);
        }
      }
      const chunk = chunks[i];
      const url = `https://api.football-data.org/v4/matches?status=FINISHED&dateFrom=${chunk.dateFrom}&dateTo=${chunk.dateTo}`;
      lastFdCallMs = Date.now();
      callsMade.footballDataOrg++;
      const res = await loggedProviderFetch('football-data', url, {
        headers: {
          'X-Auth-Token': footballDataKey,
          'X-Unfold-Goals': 'true',
        },
        syncMode,
        timeoutMs: 9000,
        deadlineMs,
      });

      if (res.ok && res.json) {
        fdSucceeded = true;
        for (const raw of res.json.matches || []) {
          const parsed = parseFootballDataMatch(raw, fetchTime);
          addCollected(fixtureToStoredMatch(parsed as Fixture), 'footballDataOrg');
        }
      } else {
        errors.push(`FD.org ${chunk.dateFrom}..${chunk.dateTo}: ${res.error || `HTTP ${res.status}`}`);
        if (res.status === 429) break;
      }

      const rem = res.quotaRemaining ? parseInt(res.quotaRemaining, 10) : NaN;
      if (Number.isFinite(rem) && rem <= 1) break;
    }
  }

  // 2. Sportmonks v3 (SC0 & DNK, plus gap fallback if FD.org unavailable/failed)
  const sportmonksToken =
    process.env.SPORTMONKS_API_TOKEN?.trim() ||
    process.env.SPORTSMONK_API_KEY?.trim() ||
    process.env.SPORTMONKS_API_KEY?.trim();

  if (sportmonksToken && Date.now() + 2500 < deadlineMs) {
    for (let page = 1; page <= 5; page++) {
      if (Date.now() + 2500 > deadlineMs) break;
      const smUrl = `https://api.sportmonks.com/v3/football/fixtures/between/${past14Ymd}/${todayYmd}?api_token=${sportmonksToken}&include=participants;league;round;scores;state&per_page=50&page=${page}`;
      callsMade.sportmonks++;
      const res = await loggedProviderFetch('sportmonks', smUrl, {
        syncMode,
        timeoutMs: 9000,
      });

      if (res.ok && res.json) {
        for (const raw of res.json.data || []) {
          const parsed = parseSportmonksMatch(raw, fetchTime);
          if (!parsed || parsed.status !== 'FINISHED') continue;
          const code = parsed.competition.code.toUpperCase();
          if (SPORTMONKS_FREE_ADDITIONAL_CODES.has(code) || !fdSucceeded) {
            addCollected(fixtureToStoredMatch(parsed), 'sportmonks');
          }
        }
        if (!res.json.pagination?.has_more) break;
      } else {
        errors.push(`Sportmonks page ${page}: ${res.error || `HTTP ${res.status}`}`);
        break;
      }
    }
  }

  // 3. ESPN Free Scoreboard ONLY where needed (covered leagues without FD.org / Sportmonks data or failed primary)
  const espnRangeParam = `${toCompactYmd(past14Ymd)}-${toCompactYmd(todayYmd)}`;
  const espnCandidateLeagues = sortLeaguesByPriority(
    Object.keys(ESPN_LEAGUE_MAP).filter((code) => {
      const upper = code.toUpperCase();
      if (coveredLeaguesLast14d.has(upper)) return false;
      if (fdSucceeded && FOOTBALL_DATA_ORG_COVERED_CODES.has(upper)) return false;
      if (sportmonksToken && SPORTMONKS_FREE_ADDITIONAL_CODES.has(upper) && coveredLeaguesLast14d.has(upper)) {
        return false;
      }
      return true;
    })
  );

  for (const batch of chunkArray(espnCandidateLeagues, 4)) {
    if (Date.now() + 2500 > deadlineMs) break;
    await Promise.all(
      batch.map(async (compCode) => {
        const meta = ESPN_LEAGUE_MAP[compCode];
        if (!meta) return;
        const url = `https://site.api.espn.com/apis/site/v2/sports/soccer/${meta.slug}/scoreboard?dates=${espnRangeParam}`;
        callsMade.espn++;
        const res = await loggedProviderFetch('espn_soccer', url, {
          leagueCode: compCode,
          syncMode,
          timeoutMs: 7000,
        });
        if (res.ok && Array.isArray(res.json?.events)) {
          for (const ev of res.json.events) {
            const parsed = parseESPNMatch(ev, compCode, meta, meta.defaultMatchday, fetchTime);
            if (parsed && parsed.status === 'FINISHED') {
              addCollected(fixtureToStoredMatch(parsed), 'espn');
            }
          }
        }
      })
    );
  }

  // 4. Completeness check: any FINISHED fixture missing from `matches`
  const completeness = await collectMissingFinishedFixturesForMatches({
    alreadyCollected: Array.from(collected.values()),
    syncMode,
    deadlineMs,
    lastFdCallMs,
    fdCallsUsed: callsMade.footballDataOrg,
  });
  for (const m of completeness.repairedMatches) {
    addCollected(m, 'fixturesCompleteness');
  }
  errors.push(...completeness.errors);

  // 5. Idempotently upsert all results into `matches` + `teams`
  const allToUpsert = Array.from(collected.values());
  const ingestedByLeague: Record<string, number> = {};
  let upsertedCount = 0;

  if (allToUpsert.length > 0) {
    const upsertRes = await matchesStore.upsertMatches(allToUpsert);
    upsertedCount = upsertRes.inserted;
    if (upsertRes.errors && upsertRes.errors.length > 0) {
      errors.push(...upsertRes.errors);
    }
    for (const m of allToUpsert) {
      ingestedByLeague[m.competition_code] = (ingestedByLeague[m.competition_code] || 0) + 1;
    }
  }

  return {
    ok: errors.length === 0 || upsertedCount > 0,
    upsertedCount,
    fetchedBySource,
    callsMade,
    ingestedByLeague,
    completenessCheck: {
      checkedFinishedFixtures: completeness.checkedFinishedFixtures,
      missingFromMatches: completeness.missingFromMatches,
      repairedCount: completeness.repairedCount,
    },
    errors,
  };
}

export interface CatchupStep {
  kind: 'csv' | 'fdorg' | 'sportmonks' | 'espn' | 'completeness';
  label: string;
  leagues?: string[];
  dateFrom?: string;
  dateTo?: string;
}

export function buildSeasonCatchupManifest(todayYmd?: string): CatchupStep[] {
  const today = todayYmd || new Date().toISOString().slice(0, 10);
  const seasonStart = '2026-07-01';
  const effectiveStart = seasonStart <= today ? seasonStart : addDaysYmd(today, -120);
  const steps: CatchupStep[] = [];

  // Step Group 1: football-data.co.uk current-season CSVs (gives cards, corners, shots, HT, referee + closing odds)
  for (const group of chunkArray(ALL_CSV_CATCHUP_LEAGUES, 6)) {
    steps.push({
      kind: 'csv',
      label: `CSVs (${group.join(', ')})`,
      leagues: group,
    });
  }

  // Step Group 2: Football-Data.org 10-day windows from season start to today
  for (const win of splitDateRangeChunks(effectiveStart, today, 10)) {
    steps.push({
      kind: 'fdorg',
      label: `Football-Data.org ${win.dateFrom}..${win.dateTo}`,
      dateFrom: win.dateFrom,
      dateTo: win.dateTo,
    });
  }

  // Step Group 3: Sportmonks 30-day windows (SC0 & DNK)
  for (const win of splitDateRangeChunks(effectiveStart, today, 30)) {
    steps.push({
      kind: 'sportmonks',
      label: `Sportmonks ${win.dateFrom}..${win.dateTo}`,
      dateFrom: win.dateFrom,
      dateTo: win.dateTo,
    });
  }

  // Step Group 4: ESPN scoreboard chunks ONLY for covered leagues not served by FD.org or Sportmonks free tiers
  const espnOnlyLeagues = sortLeaguesByPriority(
    Object.keys(ESPN_LEAGUE_MAP).filter((code) => !hasFreeFixturesCoverage(code).hasFreeSource)
  );
  const espnWindows = splitDateRangeChunks(effectiveStart, today, 45);
  for (const leagueGroup of chunkArray(espnOnlyLeagues, 4)) {
    for (const win of espnWindows) {
      steps.push({
        kind: 'espn',
        label: `ESPN ${leagueGroup.join(', ')} (${win.dateFrom}..${win.dateTo})`,
        leagues: leagueGroup,
        dateFrom: win.dateFrom,
        dateTo: win.dateTo,
      });
    }
  }

  // Step Group 5: FINISHED fixtures completeness check
  steps.push({
    kind: 'completeness',
    label: 'Finished fixtures completeness audit',
  });

  return steps;
}

export interface CatchupBatchResult {
  done: boolean;
  status: 'done' | 'more to do';
  message: 'done' | 'more to do';
  cursor: number;
  nextCursor: number;
  resumedFromStep: number | null;
  resumedFromDb: boolean;
  totalSteps: number;
  completedSteps: number;
  progressPct: number;
  batchSize: number;
  durationMs: number;
  batchInserted: number;
  totalInserted: number;
  ingestedByLeague: Record<string, number>;
  stepsExecuted: Array<{ index: number; kind: string; label: string; fetched: number; inserted: number; error?: string }>;
  rateLimitedPause?: boolean;
  errors: string[];
}

export interface CatchupJobProgress {
  hasPendingJob: boolean;
  status: 'IDLE' | 'RUNNING' | 'PARTIAL' | 'COMPLETED' | 'ERROR';
  cursor: number;
  nextCursor: number;
  totalSteps: number;
  completedSteps: number;
  totalInserted: number;
  lastLabel: string | null;
  databaseSizeBytesBefore: number | null;
  startedAt: string | null;
  updatedAt: string | null;
  lastError: string | null;
}

interface RawCatchupStepRow {
  step_name: string;
  status: string;
  sport: string;
  cursor: string | null;
  total_items: number;
  processed_items: number;
  last_started_at: string | null;
  last_finished_at: string | null;
  duration_ms: number | null;
  last_error: string | null;
  details_json: unknown;
  updated_at: string | null;
}

function parseStepDetailsJson(raw: unknown): Record<string, any> {
  if (!raw) return {};
  if (typeof raw === 'object') return raw as Record<string, any>;
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  return {};
}

async function readRawCatchupStepRow(): Promise<RawCatchupStepRow | null> {
  try {
    const serviceClient = getSupabaseServiceClient();
    if (serviceClient) {
      const { data, error } = await serviceClient
        .from('sync_step_state')
        .select('*')
        .eq('step_name', 'catchup')
        .limit(1);
      if (!error && Array.isArray(data) && data.length > 0) {
        return data[0] as RawCatchupStepRow;
      }
      return null;
    }

    if (!isProductionRuntime()) {
      const db = getLocalDatabase();
      if (db) {
        const row = db
          .prepare(`SELECT * FROM sync_step_state WHERE step_name = 'catchup' LIMIT 1`)
          .get() as RawCatchupStepRow | undefined;
        return row || null;
      }
    }
  } catch {
    // Non-fatal
  }
  return null;
}

async function writeRawCatchupStepRow(params: {
  status: 'IDLE' | 'RUNNING' | 'PARTIAL' | 'COMPLETED' | 'ERROR';
  cursor: string | null;
  totalItems: number;
  processedItems: number;
  lastStartedAt: string | null;
  lastFinishedAt: string | null;
  durationMs: number | null;
  lastError: string | null;
  details: Record<string, any>;
}): Promise<void> {
  const nowIso = new Date().toISOString();
  try {
    const serviceClient = getSupabaseServiceClient();
    if (serviceClient) {
      await serviceClient.from('sync_step_state').upsert(
        {
          step_name: 'catchup',
          status: params.status,
          sport: 'football',
          cursor: params.cursor,
          total_items: params.totalItems,
          processed_items: params.processedItems,
          last_started_at: params.lastStartedAt,
          last_finished_at: params.lastFinishedAt,
          duration_ms: params.durationMs,
          last_error: params.lastError,
          details_json: params.details,
          updated_at: nowIso,
        },
        { onConflict: 'step_name' }
      );
      return;
    }

    if (!isProductionRuntime()) {
      const db = getLocalDatabase();
      if (db) {
        db.prepare(
          `INSERT INTO sync_step_state (
            step_name, status, sport, cursor, total_items, processed_items,
            last_started_at, last_finished_at, duration_ms, last_error, details_json, updated_at
          ) VALUES ('catchup', ?, 'football', ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(step_name) DO UPDATE SET
            status = excluded.status,
            sport = excluded.sport,
            cursor = excluded.cursor,
            total_items = excluded.total_items,
            processed_items = excluded.processed_items,
            last_started_at = excluded.last_started_at,
            last_finished_at = excluded.last_finished_at,
            duration_ms = excluded.duration_ms,
            last_error = excluded.last_error,
            details_json = excluded.details_json,
            updated_at = excluded.updated_at`
        ).run(
          params.status,
          params.cursor,
          params.totalItems,
          params.processedItems,
          params.lastStartedAt,
          params.lastFinishedAt,
          params.durationMs,
          params.lastError,
          JSON.stringify(params.details || {}),
          nowIso
        );
      }
    }
  } catch {
    // Non-fatal
  }
}

export async function readCatchupProgress(): Promise<CatchupJobProgress> {
  const row = await readRawCatchupStepRow();
  if (!row) {
    return {
      hasPendingJob: false,
      status: 'IDLE',
      cursor: 0,
      nextCursor: 0,
      totalSteps: 0,
      completedSteps: 0,
      totalInserted: 0,
      lastLabel: null,
      databaseSizeBytesBefore: null,
      startedAt: null,
      updatedAt: null,
      lastError: null,
    };
  }

  const details = parseStepDetailsJson(row.details_json);
  const savedCursor = Number(row.cursor ?? row.processed_items ?? 0);
  const cursor = Number.isFinite(savedCursor) ? Math.max(0, Math.floor(savedCursor)) : 0;
  const totalSteps = Number(row.total_items || details.totalSteps || 0);
  const isPartial = row.status === 'PARTIAL' && cursor > 0 && (totalSteps === 0 || cursor < totalSteps);

  return {
    hasPendingJob: isPartial,
    status: (row.status as CatchupJobProgress['status']) || 'IDLE',
    cursor,
    nextCursor: isPartial ? cursor : 0,
    totalSteps,
    completedSteps: Number(row.processed_items || cursor || 0),
    totalInserted: Number(details.totalInserted || 0),
    lastLabel: typeof details.lastLabel === 'string' ? details.lastLabel : null,
    databaseSizeBytesBefore:
      typeof details.databaseSizeBytesBefore === 'number' ? details.databaseSizeBytesBefore : null,
    startedAt: row.last_started_at || null,
    updatedAt: row.updated_at || null,
    lastError: row.last_error || null,
  };
}

/**
 * Resumable current-season catch-up pipeline bounded to 20s per batch.
 * Persists its cursor in `sync_step_state` (`step_name = 'catchup'`), stops itself after 20s of work,
 * and returns `"more to do"` until all steps complete (`"done"`).
 */
export async function runSeasonCatchupBatch(options?: {
  cursor?: number;
  timeBudgetMs?: number;
  allowExtendedBudget?: boolean;
  reset?: boolean;
  skipStepStateWrite?: boolean;
  databaseSizeBytesBefore?: number | null;
}): Promise<CatchupBatchResult> {
  const t0 = Date.now();
  const fetchTime = new Date(t0).toISOString();
  const todayYmd = fetchTime.slice(0, 10);
  const manifest = buildSeasonCatchupManifest(todayYmd);
  const totalSteps = manifest.length;

  const prevRow = options?.skipStepStateWrite ? null : await readRawCatchupStepRow();
  const prevDetails = parseStepDetailsJson(prevRow?.details_json);
  const prevCursorNum = Number(prevRow?.cursor);
  const hasSavedPartial =
    !options?.reset &&
    prevRow?.status === 'PARTIAL' &&
    Number.isFinite(prevCursorNum) &&
    prevCursorNum > 0 &&
    prevCursorNum < totalSteps;

  let cursor =
    typeof options?.cursor === 'number' && Number.isFinite(options.cursor) && !options?.reset
      ? Math.max(0, Math.min(totalSteps, Math.floor(options.cursor)))
      : hasSavedPartial
      ? Math.max(0, Math.min(totalSteps, Math.floor(prevCursorNum)))
      : 0;

  const startCursor = cursor;
  const resumedFromDb = !options?.reset && startCursor > 0 && (hasSavedPartial || Boolean(prevRow));
  const resumedFromStep = startCursor > 0 ? startCursor : null;
  const budgetMs = Math.max(
    2_000,
    Math.min(CATCHUP_TIME_BUDGET_MS, Number(options?.timeBudgetMs) || CATCHUP_TIME_BUDGET_MS)
  );
  const deadlineMs = t0 + budgetMs;

  const footballDataKey = process.env.FOOTBALL_DATA_API_KEY?.trim();
  const sportmonksToken =
    process.env.SPORTMONKS_API_TOKEN?.trim() ||
    process.env.SPORTSMONK_API_KEY?.trim() ||
    process.env.SPORTMONKS_API_KEY?.trim();

  let batchInserted = 0;
  let lastFdCallMs = 0;
  let fdCallsInBatch = 0;
  let rateLimitedPause = false;
  const ingestedByLeague: Record<string, number> = {};
  const stepsExecuted: CatchupBatchResult['stepsExecuted'] = [];
  const errors: string[] = [];

  while (cursor < totalSteps) {
    const step = manifest[cursor];
    const remainingMs = deadlineMs - Date.now();
    if (remainingMs <= 0 || (cursor > startCursor && remainingMs < 1500)) {
      break;
    }

    let stepMatches: StoredMatch[] = [];
    let stepOdds: StoredOddsSnapshot[] = [];
    let stepError: string | undefined;

    try {
      if (step.kind === 'csv') {
        const csvOut = await fetchFootballDataCoUkCurrentSeason({
          leagueCodes: step.leagues || [],
          euroSeason: '2627',
          extraSeason: '2026',
          deadlineMs,
        });
        stepMatches = csvOut.matches;
        stepOdds = csvOut.oddsSnapshots;
        if (csvOut.errors.length > 0 && csvOut.matches.length === 0) {
          stepError = csvOut.errors.join('; ');
        }
      } else if (step.kind === 'fdorg') {
        if (footballDataKey && step.dateFrom && step.dateTo) {
          if (fdCallsInBatch > 0) {
            const waitMs = Math.max(0, lastFdCallMs + FD_ORG_MIN_INTERVAL_MS - Date.now());
            if (waitMs > 0) {
              if (Date.now() + waitMs + 1500 > deadlineMs) {
                break;
              }
              await sleep(waitMs);
            }
          }
          lastFdCallMs = Date.now();
          fdCallsInBatch++;
          const url = `https://api.football-data.org/v4/matches?status=FINISHED&dateFrom=${step.dateFrom}&dateTo=${step.dateTo}`;
          const res = await loggedProviderFetch('football-data', url, {
            headers: {
              'X-Auth-Token': footballDataKey,
              'X-Unfold-Goals': 'true',
            },
            syncMode: 'results',
            timeoutMs: 9000,
            deadlineMs,
          });
          if (res.ok && res.json) {
            for (const raw of res.json.matches || []) {
              const parsed = parseFootballDataMatch(raw, fetchTime);
              const stored = parsed ? fixtureToStoredMatch(parsed) : null;
              if (stored) stepMatches.push(stored);
            }
          } else {
            stepError = res.error || `HTTP ${res.status}`;
            if (res.status === 429 || res.budgetExceeded) {
              rateLimitedPause = true;
              stepsExecuted.push({ index: cursor, kind: step.kind, label: step.label, fetched: 0, inserted: 0, error: stepError });
              errors.push(`${step.label}: ${stepError}`);
              break;
            }
          }
        }
      } else if (step.kind === 'sportmonks') {
        if (sportmonksToken && step.dateFrom && step.dateTo) {
          for (let page = 1; page <= 6; page++) {
            if (Date.now() + 1500 > deadlineMs) break;
            const smUrl = `https://api.sportmonks.com/v3/football/fixtures/between/${step.dateFrom}/${step.dateTo}?api_token=${sportmonksToken}&include=participants;league;round;scores;state&per_page=50&page=${page}`;
            const res = await loggedProviderFetch('sportmonks', smUrl, {
              syncMode: 'results',
              timeoutMs: Math.max(1500, Math.min(9000, deadlineMs - Date.now())),
            });
            if (res.ok && res.json) {
              for (const raw of res.json.data || []) {
                const parsed = parseSportmonksMatch(raw, fetchTime);
                if (!parsed || parsed.status !== 'FINISHED') continue;
                const stored = fixtureToStoredMatch(parsed);
                if (stored) stepMatches.push(stored);
              }
              if (!res.json.pagination?.has_more) break;
            } else {
              stepError = res.error || `HTTP ${res.status}`;
              break;
            }
          }
        }
      } else if (step.kind === 'espn') {
        if (step.dateFrom && step.dateTo && step.leagues && step.leagues.length > 0) {
          const rangeParam = `${toCompactYmd(step.dateFrom)}-${toCompactYmd(step.dateTo)}`;
          const results = await Promise.all(
            step.leagues.map(async (compCode) => {
              const meta = ESPN_LEAGUE_MAP[compCode];
              if (!meta) return [] as StoredMatch[];
              const url = `https://site.api.espn.com/apis/site/v2/sports/soccer/${meta.slug}/scoreboard?dates=${rangeParam}`;
              const res = await loggedProviderFetch('espn_soccer', url, {
                leagueCode: compCode,
                syncMode: 'results',
                timeoutMs: Math.max(1500, Math.min(8000, deadlineMs - Date.now())),
              });
              const rows: StoredMatch[] = [];
              if (res.ok && Array.isArray(res.json?.events)) {
                for (const ev of res.json.events) {
                  const parsed = parseESPNMatch(ev, compCode, meta, meta.defaultMatchday, fetchTime);
                  const stored = parsed ? fixtureToStoredMatch(parsed) : null;
                  if (stored) rows.push(stored);
                }
              }
              return rows;
            })
          );
          stepMatches = results.flat();
        }
      } else if (step.kind === 'completeness') {
        const compOut = await collectMissingFinishedFixturesForMatches({
          alreadyCollected: [],
          syncMode: 'results',
          deadlineMs,
          lastFdCallMs,
          fdCallsUsed: fdCallsInBatch,
        });
        stepMatches = compOut.repairedMatches;
        if (compOut.errors.length > 0) {
          stepError = compOut.errors.join('; ');
        }
      }
    } catch (err: any) {
      stepError = err?.message || 'Step execution failed';
    }

    let stepInserted = 0;
    if (stepMatches.length > 0) {
      const upRes = await matchesStore.upsertMatches(stepMatches, stepOdds);
      stepInserted = upRes.inserted;
      batchInserted += stepInserted;
      for (const m of stepMatches) {
        ingestedByLeague[m.competition_code] = (ingestedByLeague[m.competition_code] || 0) + 1;
      }
      if (upRes.errors && upRes.errors.length > 0) {
        stepError = stepError ? `${stepError}; ${upRes.errors.join('; ')}` : upRes.errors.join('; ');
      }
    }

    if (stepError) {
      errors.push(`${step.label}: ${stepError}`);
    }

    stepsExecuted.push({
      index: cursor,
      kind: step.kind,
      label: step.label,
      fetched: stepMatches.length,
      inserted: stepInserted,
      ...(stepError ? { error: stepError } : {}),
    });

    cursor++;

    if (Date.now() >= deadlineMs) {
      break;
    }
  }

  const done = cursor >= totalSteps && !rateLimitedPause;
  const statusText: 'done' | 'more to do' = done ? 'done' : 'more to do';
  const durationMs = Math.max(0, Date.now() - t0);
  const priorInserted =
    !options?.reset && startCursor > 0 ? Number(prevDetails?.totalInserted || 0) : 0;
  const totalInserted = priorInserted + batchInserted;
  const lastLabel =
    stepsExecuted.length > 0
      ? stepsExecuted[stepsExecuted.length - 1].label
      : typeof prevDetails?.lastLabel === 'string'
      ? prevDetails.lastLabel
      : null;

  if (!options?.skipStepStateWrite) {
    await writeRawCatchupStepRow({
      status: done ? 'COMPLETED' : 'PARTIAL',
      cursor: done ? null : String(cursor),
      totalItems: totalSteps,
      processedItems: cursor,
      lastStartedAt:
        !options?.reset && startCursor > 0 && prevRow?.last_started_at
          ? prevRow.last_started_at
          : fetchTime,
      lastFinishedAt: done ? new Date().toISOString() : null,
      durationMs,
      lastError: errors.length > 0 ? errors.slice(0, 3).join('; ').slice(0, 500) : null,
      details: {
        totalSteps,
        totalInserted,
        lastBatchInserted: batchInserted,
        lastLabel,
        databaseSizeBytesBefore:
          options?.databaseSizeBytesBefore ?? prevDetails?.databaseSizeBytesBefore ?? null,
      },
    });
  }

  return {
    done,
    status: statusText,
    message: statusText,
    cursor: startCursor,
    nextCursor: cursor,
    resumedFromStep,
    resumedFromDb,
    totalSteps,
    completedSteps: cursor,
    progressPct: totalSteps > 0 ? Math.min(100, Math.round((cursor / totalSteps) * 100)) : 100,
    batchSize: stepsExecuted.length,
    durationMs,
    batchInserted,
    totalInserted,
    ingestedByLeague,
    stepsExecuted,
    ...(rateLimitedPause ? { rateLimitedPause: true } : {}),
    errors,
  };
}

export interface StaleFixtureAuditItem {
  id: string;
  providerId: string;
  competitionCode: string;
  homeTeamName: string;
  awayTeamName: string;
  matchLabel: string;
  kickoffTime: string;
  status: string;
  hoursPastKickoff: number;
  lastCheckedAt: string | null;
}

export interface StaleFixturesAuditReport {
  count: number;
  minAgeHours: number;
  oldestKickoffTime: string | null;
  items: StaleFixtureAuditItem[];
}

function safeParseJsonObj(raw: unknown): Record<string, any> {
  if (!raw) return {};
  if (typeof raw === 'object') return { ...(raw as Record<string, any>) };
  if (typeof raw !== 'string') return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function stripPidPrefix(pid: unknown): string {
  return String(pid || '')
    .replace(/^(fdorg|sm|espn|fdco|of):/i, '')
    .trim();
}

function inferProviderKeyForRow(source?: unknown): 'footballDataOrg' | 'sportmonks' | 'espn' {
  const s = String(source || '').toLowerCase();
  if (s.includes('sportmonks')) return 'sportmonks';
  if (s.includes('espn')) return 'espn';
  return 'footballDataOrg';
}

function resolveCanonicalTeamIdsForFixtureRow(row: any, compCode: string): {
  homeId: string;
  awayId: string;
} {
  const payload = safeParseJsonObj(row.payload_json);
  const providerKey = inferProviderKeyForRow(row.source);
  const homeCanon = resolveFixtureTeamCanonical({
    provider: providerKey,
    providerTeamId: payload?.homeProviderTeamId ?? null,
    canonicalOrLegacyTeamId: row.home_team_id,
    name: row.home_team_name,
    competitionCode: compCode,
  });
  const awayCanon = resolveFixtureTeamCanonical({
    provider: providerKey,
    providerTeamId: payload?.awayProviderTeamId ?? null,
    canonicalOrLegacyTeamId: row.away_team_id,
    name: row.away_team_name,
    competitionCode: compCode,
  });
  return {
    homeId: homeCanon?.canonicalId || String(row.home_team_id || ''),
    awayId: awayCanon?.canonicalId || String(row.away_team_id || ''),
  };
}

async function fetchNonFinalStaleFixtureRows(minAgeHours: number): Promise<{
  rows: any[];
  errors: string[];
}> {
  if (!isSupabaseConfigured || !supabase) {
    return { rows: [], errors: [] };
  }

  const cutoffIso = new Date(Date.now() - Math.max(0, minAgeHours) * 3600_000).toISOString();
  const { data, error } = await fetchAllRows<any>((from, to) =>
    supabase
      .from('fixtures')
      .select(
        'id, provider_id, competition_id, competition_code, home_team_id, away_team_id, home_team_name, away_team_name, kickoff_time, status, home_score, away_score, venue, referee, source, payload_json, updated_at'
      )
      .lt('kickoff_time', cutoffIso)
      .neq('status', 'FINISHED')
      .neq('status', 'POSTPONED')
      .neq('status', 'CANCELED')
      .order('kickoff_time', { ascending: true })
      .order('id', { ascending: true })
      .range(from, to)
  );

  if (error || !data) {
    return {
      rows: [],
      errors: error ? [`Stale fixtures query error: ${error.message}`] : [],
    };
  }

  const footballOnly = data.filter(
    (r) => !isBasketballCompetitionId(String(r.competition_id || ''))
  );
  return { rows: footballOnly, errors: [] };
}

/**
 * Audits football fixtures more than `minAgeHours` past kickoff that are still not FINISHED/POSTPONED/CANCELED.
 * Used by /admin System Health alerts and settlement reporting.
 */
export async function getStaleFixturesAudit(minAgeHours = 6): Promise<StaleFixturesAuditReport> {
  const { rows } = await fetchNonFinalStaleFixtureRows(minAgeHours);
  const nowMs = Date.now();
  const items: StaleFixtureAuditItem[] = rows.map((r) => {
    const payload = safeParseJsonObj(r.payload_json);
    const kickoffIso = String(r.kickoff_time || '');
    const kickoffMs = Date.parse(kickoffIso);
    const hoursPastKickoff = Number.isFinite(kickoffMs)
      ? Math.max(0, Math.round(((nowMs - kickoffMs) / 3600_000) * 10) / 10)
      : minAgeHours;
    const homeName = String(r.home_team_name || r.home_team_id || 'Home');
    const awayName = String(r.away_team_name || r.away_team_id || 'Away');
    const compCode = canonicalStoredCompetitionCode(String(r.competition_code || r.competition_id || ''));
    const lastCheckedAt =
      typeof payload?.lastCheckedAt === 'string' && payload.lastCheckedAt
        ? payload.lastCheckedAt
        : r.updated_at
        ? String(r.updated_at)
        : null;

    return {
      id: String(r.id),
      providerId: String(r.provider_id || r.id),
      competitionCode: compCode,
      homeTeamName: homeName,
      awayTeamName: awayName,
      matchLabel: `${homeName} v ${awayName}`,
      kickoffTime: kickoffIso,
      status: String(r.status || 'TIMED'),
      hoursPastKickoff,
      lastCheckedAt,
    };
  });

  return {
    count: items.length,
    minAgeHours,
    oldestKickoffTime: items.length > 0 ? items[0].kickoffTime : null,
    items,
  };
}

async function patchFixtureRowInDb(
  row: any,
  patch: {
    status?: string;
    homeScore?: number | null;
    awayScore?: number | null;
    homeHalfTimeScore?: number | null;
    awayHalfTimeScore?: number | null;
    goalEvents?: Fixture['goalEvents'];
    minute?: number;
    statusDetail?: string;
    lastCheckedAt: string;
  }
): Promise<boolean> {
  if (!isSupabaseConfigured || !supabase) return false;

  const payload = safeParseJsonObj(row.payload_json);
  payload.lastCheckedAt = patch.lastCheckedAt;
  if (typeof patch.homeHalfTimeScore === 'number') {
    payload.homeHalfTimeScore = patch.homeHalfTimeScore;
  }
  if (typeof patch.awayHalfTimeScore === 'number') {
    payload.awayHalfTimeScore = patch.awayHalfTimeScore;
  }
  if (Array.isArray(patch.goalEvents) && patch.goalEvents.length > 0) {
    payload.goalEvents = patch.goalEvents;
  }
  if (typeof patch.minute === 'number') {
    payload.minute = patch.minute;
  }
  if (patch.statusDetail !== undefined) {
    payload.statusDetail = patch.statusDetail;
  }

  const updateFields: Record<string, any> = {
    payload_json: JSON.stringify(payload),
    updated_at: patch.lastCheckedAt,
  };
  if (patch.status) {
    updateFields.status = patch.status;
  }
  if (patch.homeScore !== undefined) {
    updateFields.home_score = patch.homeScore;
  }
  if (patch.awayScore !== undefined) {
    updateFields.away_score = patch.awayScore;
  }

  const { error } = await supabase.from('fixtures').update(updateFields).eq('id', row.id);
  if (!error) return true;

  if (String(error.message || '').includes('payload_json')) {
    const { payload_json: _ignored, ...rest } = updateFields;
    const retry = await supabase.from('fixtures').update(rest).eq('id', row.id);
    return !retry.error;
  }
  return false;
}

async function applyMatchesTableReconciliation(staleRows: any[], checkedAtIso: string): Promise<{
  resolvedRowIds: Set<string>;
  updatedCount: number;
  finishedCount: number;
  errors: string[];
}> {
  const resolvedRowIds = new Set<string>();
  const errors: string[] = [];
  let updatedCount = 0;
  let finishedCount = 0;

  if (!isSupabaseConfigured || !supabase || staleRows.length === 0) {
    return { resolvedRowIds, updatedCount, finishedCount, errors };
  }

  const expandedDates = new Set<string>();
  for (const r of staleRows) {
    const ymd = String(r.kickoff_time || '').slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(ymd)) {
      expandedDates.add(ymd);
      expandedDates.add(addDaysYmd(ymd, -1));
      expandedDates.add(addDaysYmd(ymd, 1));
    }
  }

  const matchRows: any[] = [];
  for (const dateBatch of chunkArray(Array.from(expandedDates), 25)) {
    const { data, error } = await fetchAllRows<any>((from, to) =>
      supabase
        .from('matches')
        .select(
          'id, provider_id, competition_code, home_team_id, away_team_id, kickoff_time, kickoff_date, status, home_score, away_score, home_half_time_score, away_half_time_score'
        )
        .in('kickoff_date', dateBatch)
        .order('id', { ascending: true })
        .range(from, to)
    );
    if (error) {
      errors.push(`Matches table lookup error: ${error.message}`);
    } else if (Array.isArray(data)) {
      matchRows.push(...data);
    }
  }

  if (matchRows.length === 0) {
    return { resolvedRowIds, updatedCount, finishedCount, errors };
  }

  const byPid = new Map<string, any>();
  const byTeamPair = new Map<string, any[]>();
  for (const m of matchRows) {
    const rawPid = stripPidPrefix(m.provider_id || m.id);
    if (rawPid) byPid.set(rawPid, m);
    if (m.provider_id) byPid.set(String(m.provider_id), m);
    const pairKey = `${m.home_team_id}|${m.away_team_id}`;
    const list = byTeamPair.get(pairKey) || [];
    list.push(m);
    byTeamPair.set(pairKey, list);
  }

  for (const row of staleRows) {
    const rawPid = stripPidPrefix(row.provider_id || row.id);
    const compCode = canonicalStoredCompetitionCode(String(row.competition_code || row.competition_id || ''));
    const { homeId, awayId } = resolveCanonicalTeamIdsForFixtureRow(row, compCode);
    const rowYmd = String(row.kickoff_time || '').slice(0, 10);
    const rowMs = Date.parse(String(row.kickoff_time || ''));

    let matched =
      (row.provider_id && byPid.get(String(row.provider_id))) ||
      (rawPid && byPid.get(rawPid)) ||
      null;

    if (!matched && homeId && awayId) {
      const candidates = byTeamPair.get(`${homeId}|${awayId}`) || [];
      matched =
        candidates.find((c) => {
          const cYmd = String(c.kickoff_date || c.kickoff_time || '').slice(0, 10);
          if (rowYmd && cYmd === rowYmd) return true;
          const cMs = Date.parse(String(c.kickoff_time || ''));
          return Number.isFinite(rowMs) && Number.isFinite(cMs) && Math.abs(rowMs - cMs) <= 3 * 86_400_000;
        }) || null;
    }

    if (!matched) continue;
    const mStatus = String(matched.status || '').toUpperCase();
    const hasScore =
      typeof matched.home_score === 'number' &&
      Number.isFinite(matched.home_score) &&
      typeof matched.away_score === 'number' &&
      Number.isFinite(matched.away_score);

    if (mStatus === 'FINISHED' && hasScore) {
      const ok = await patchFixtureRowInDb(row, {
        status: 'FINISHED',
        homeScore: matched.home_score,
        awayScore: matched.away_score,
        homeHalfTimeScore:
          typeof matched.home_half_time_score === 'number' ? matched.home_half_time_score : null,
        awayHalfTimeScore:
          typeof matched.away_half_time_score === 'number' ? matched.away_half_time_score : null,
        lastCheckedAt: checkedAtIso,
      });
      if (ok) {
        resolvedRowIds.add(String(row.id));
        updatedCount++;
        finishedCount++;
      }
    } else if (mStatus === 'POSTPONED' || mStatus === 'CANCELED') {
      const ok = await patchFixtureRowInDb(row, {
        status: mStatus,
        lastCheckedAt: checkedAtIso,
      });
      if (ok) {
        resolvedRowIds.add(String(row.id));
        updatedCount++;
      }
    }
  }

  return { resolvedRowIds, updatedCount, finishedCount, errors };
}

/**
 * Fast 0-API-call pass that reconciles any non-final stale fixtures > `minAgeHours`
 * against already-ingested `matches` rows (useful right after season catchup batches).
 */
export async function reconcileStaleFixturesFromMatchesOnly(options?: {
  minAgeHours?: number;
}): Promise<{ checkedCount: number; updatedCount: number; finishedCount: number; errors: string[] }> {
  const minAgeHours = options?.minAgeHours ?? 3;
  const { rows, errors } = await fetchNonFinalStaleFixtureRows(minAgeHours);
  if (rows.length === 0) {
    return { checkedCount: 0, updatedCount: 0, finishedCount: 0, errors };
  }
  const nowIso = new Date().toISOString();
  const res = await applyMatchesTableReconciliation(rows, nowIso);
  return {
    checkedCount: rows.length,
    updatedCount: res.updatedCount,
    finishedCount: res.finishedCount,
    errors: [...errors, ...res.errors],
  };
}

export interface StaleResultsSyncResult {
  ok: boolean;
  minAgeHours: number;
  totalStaleFound: number;
  reconciledFromMatches: number;
  checkedCount: number;
  updatedCount: number;
  finishedUpdatedCount: number;
  postponedOrCanceledCount: number;
  remainingStaleCount: number;
  done: boolean;
  cursor: number;
  nextCursor: number;
  totalTasks: number;
  updatedByLeague: Record<string, number>;
  rateLimitedPause?: boolean;
  errors: string[];
}

interface StaleSyncTask {
  provider: 'fdorg_comp' | 'fdorg_match' | 'sportmonks' | 'espn';
  compCode: string;
  dateFrom: string;
  dateTo: string;
  rows: any[];
  rawMatchPid?: string;
}

/**
 * Results sync for ALL non-final fixtures older than `minAgeHours` (default 3h) across every league.
 * - First reconciles from `matches` table in DB.
 * - Then groups unresolved stale fixtures by competition & contiguous date windows, fetches results
 *   respecting Football-Data.org's 10 req/min rate limit, updates BOTH `fixtures` and `matches`,
 *   updates `payload_json.lastCheckedAt` on checked fixtures without guessing missing scores,
 *   and supports resumable pagination via `cursor`.
 */
export async function reconcileAndSyncStaleFixtures(options?: {
  syncMode?: SyncMode;
  cursor?: number;
  timeBudgetMs?: number;
  deadlineMs?: number;
  minAgeHours?: number;
}): Promise<StaleResultsSyncResult> {
  const minAgeHours = options?.minAgeHours ?? 3;
  const syncMode: SyncMode = options?.syncMode || 'results';
  const budgetMs = Math.max(5_000, Math.min(45_000, options?.timeBudgetMs ?? 24_000));
  const deadlineMs = options?.deadlineMs ?? Date.now() + budgetMs;
  const nowIso = new Date().toISOString();

  const initial = await fetchNonFinalStaleFixtureRows(minAgeHours);
  const errors: string[] = [...initial.errors];
  const updatedByLeague: Record<string, number> = {};

  if (initial.rows.length === 0) {
    return {
      ok: errors.length === 0,
      minAgeHours,
      totalStaleFound: 0,
      reconciledFromMatches: 0,
      checkedCount: 0,
      updatedCount: 0,
      finishedUpdatedCount: 0,
      postponedOrCanceledCount: 0,
      remainingStaleCount: 0,
      done: true,
      cursor: 0,
      nextCursor: 0,
      totalTasks: 0,
      updatedByLeague,
      errors,
    };
  }

  // Pass 1: DB reconciliation against `matches`
  const dbPass = await applyMatchesTableReconciliation(initial.rows, nowIso);
  errors.push(...dbPass.errors);

  let updatedCount = dbPass.updatedCount;
  let finishedUpdatedCount = dbPass.finishedCount;
  let postponedOrCanceledCount = Math.max(0, dbPass.updatedCount - dbPass.finishedCount);
  const resolvedRowIds = new Set<string>(dbPass.resolvedRowIds);

  for (const row of initial.rows) {
    if (resolvedRowIds.has(String(row.id))) {
      const cc = canonicalStoredCompetitionCode(String(row.competition_code || row.competition_id || ''));
      if (cc) updatedByLeague[cc] = (updatedByLeague[cc] || 0) + 1;
    }
  }

  const unresolvedRows = initial.rows.filter((r) => !resolvedRowIds.has(String(r.id)));
  if (unresolvedRows.length === 0) {
    return {
      ok: errors.length === 0,
      minAgeHours,
      totalStaleFound: initial.rows.length,
      reconciledFromMatches: dbPass.updatedCount,
      checkedCount: initial.rows.length,
      updatedCount,
      finishedUpdatedCount,
      postponedOrCanceledCount,
      remainingStaleCount: 0,
      done: true,
      cursor: 0,
      nextCursor: 0,
      totalTasks: 0,
      updatedByLeague,
      errors,
    };
  }

  const footballDataKey = process.env.FOOTBALL_DATA_API_KEY?.trim();
  const sportmonksToken =
    process.env.SPORTMONKS_API_TOKEN?.trim() ||
    process.env.SPORTSMONK_API_KEY?.trim() ||
    process.env.SPORTMONKS_API_KEY?.trim();

  // Build grouped competition/date-range tasks for unresolved rows across ALL leagues
  const byComp = new Map<string, any[]>();
  for (const row of unresolvedRows) {
    const cc = canonicalStoredCompetitionCode(String(row.competition_code || row.competition_id || ''));
    if (!cc) continue;
    const arr = byComp.get(cc) || [];
    arr.push(row);
    byComp.set(cc, arr);
  }

  const sortedComps = sortLeaguesByPriority(Array.from(byComp.keys()));
  const tasks: StaleSyncTask[] = [];

  for (const compCode of sortedComps) {
    const rows = byComp.get(compCode) || [];
    const validYmds = rows
      .map((r) => String(r.kickoff_time || '').slice(0, 10))
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
      .sort();
    if (validYmds.length === 0) continue;

    const minYmd = addDaysYmd(validYmds[0], -1);
    const maxYmd = addDaysYmd(validYmds[validYmds.length - 1], 1);

    if (FOOTBALL_DATA_ORG_COVERED_CODES.has(compCode) && footballDataKey) {
      for (const win of splitDateRangeChunks(minYmd, maxYmd, 10)) {
        const chunkRows = rows.filter((r) => {
          const ymd = String(r.kickoff_time || '').slice(0, 10);
          return ymd >= win.dateFrom && ymd <= win.dateTo;
        });
        if (chunkRows.length > 0) {
          tasks.push({
            provider: 'fdorg_comp',
            compCode,
            dateFrom: win.dateFrom,
            dateTo: win.dateTo,
            rows: chunkRows,
          });
        }
      }
      // Also enqueue single-match fallback for any numeric FD.org ID if not covered or rescheduled outside chunk
      for (const r of rows) {
        const rawPid = stripPidPrefix(r.provider_id || r.id);
        const ymd = String(r.kickoff_time || '').slice(0, 10);
        if (/^\d+$/.test(rawPid) && String(r.source || '').includes('football-data')) {
          tasks.push({
            provider: 'fdorg_match',
            compCode,
            dateFrom: ymd,
            dateTo: ymd,
            rows: [r],
            rawMatchPid: rawPid,
          });
        }
      }
    } else if (
      sportmonksToken &&
      (SPORTMONKS_FREE_ADDITIONAL_CODES.has(compCode) ||
        rows.some((r) => String(r.source || '').toLowerCase().includes('sportmonks')))
    ) {
      for (const win of splitDateRangeChunks(minYmd, maxYmd, 30)) {
        const chunkRows = rows.filter((r) => {
          const ymd = String(r.kickoff_time || '').slice(0, 10);
          return ymd >= win.dateFrom && ymd <= win.dateTo;
        });
        if (chunkRows.length > 0) {
          tasks.push({
            provider: 'sportmonks',
            compCode,
            dateFrom: win.dateFrom,
            dateTo: win.dateTo,
            rows: chunkRows,
          });
        }
      }
    } else if (ESPN_LEAGUE_MAP[compCode]) {
      for (const win of splitDateRangeChunks(minYmd, maxYmd, 30)) {
        const chunkRows = rows.filter((r) => {
          const ymd = String(r.kickoff_time || '').slice(0, 10);
          return ymd >= win.dateFrom && ymd <= win.dateTo;
        });
        if (chunkRows.length > 0) {
          tasks.push({
            provider: 'espn',
            compCode,
            dateFrom: win.dateFrom,
            dateTo: win.dateTo,
            rows: chunkRows,
          });
        }
      }
    }
  }

  const totalTasks = tasks.length;
  let cursor = Math.max(0, Math.min(totalTasks, Math.floor(Number(options?.cursor) || 0)));
  const startCursor = cursor;
  let lastFdCallMs = 0;
  let fdCallsMade = 0;
  let rateLimitedPause = false;
  const checkedRowIds = new Set<string>(resolvedRowIds);
  const storedMatchesToUpsert: StoredMatch[] = [];

  const matchAndApplyFetchedFixtures = async (
    taskRows: any[],
    compCode: string,
    fetched: Fixture[]
  ) => {
    const byPid = new Map<string, Fixture>();
    const byPair = new Map<string, Fixture[]>();

    for (const f of fetched) {
      const pid = stripPidPrefix(f.providerId || f.id);
      if (pid) byPid.set(pid, f);
      const provKey = inferProviderKeyForRow(f.source);
      const hCanon = resolveFixtureTeamCanonical({
        provider: provKey,
        providerTeamId: f.homeTeam?.providerTeamId ?? null,
        canonicalOrLegacyTeamId: f.homeTeam?.id,
        name: f.homeTeam?.name,
        shortName: f.homeTeam?.shortName,
        competitionCode: compCode,
      });
      const aCanon = resolveFixtureTeamCanonical({
        provider: provKey,
        providerTeamId: f.awayTeam?.providerTeamId ?? null,
        canonicalOrLegacyTeamId: f.awayTeam?.id,
        name: f.awayTeam?.name,
        shortName: f.awayTeam?.shortName,
        competitionCode: compCode,
      });
      const hId = hCanon?.canonicalId || f.homeTeam?.id || '';
      const aId = aCanon?.canonicalId || f.awayTeam?.id || '';
      if (hId && aId) {
        const k = `${hId}|${aId}`;
        const arr = byPair.get(k) || [];
        arr.push(f);
        byPair.set(k, arr);
      }
    }

    for (const row of taskRows) {
      if (resolvedRowIds.has(String(row.id))) continue;
      checkedRowIds.add(String(row.id));

      const rawPid = stripPidPrefix(row.provider_id || row.id);
      const { homeId, awayId } = resolveCanonicalTeamIdsForFixtureRow(row, compCode);
      const rowYmd = String(row.kickoff_time || '').slice(0, 10);
      const rowMs = Date.parse(String(row.kickoff_time || ''));

      let found = (rawPid && byPid.get(rawPid)) || null;
      if (!found && homeId && awayId) {
        const candidates = byPair.get(`${homeId}|${awayId}`) || [];
        found =
          candidates.find((c) => {
            const cYmd = String(c.kickoffTime || '').slice(0, 10);
            if (rowYmd && cYmd === rowYmd) return true;
            const cMs = Date.parse(String(c.kickoffTime || ''));
            return Number.isFinite(rowMs) && Number.isFinite(cMs) && Math.abs(rowMs - cMs) <= 3 * 86_400_000;
          }) || null;
      }

      if (!found) {
        // Record verified check timestamp without guessing a score
        await patchFixtureRowInDb(row, { lastCheckedAt: nowIso });
        continue;
      }

      const hasScore =
        typeof found.homeScore === 'number' &&
        Number.isFinite(found.homeScore) &&
        typeof found.awayScore === 'number' &&
        Number.isFinite(found.awayScore);

      if (found.status === 'FINISHED' && hasScore) {
        const ok = await patchFixtureRowInDb(row, {
          status: 'FINISHED',
          homeScore: found.homeScore,
          awayScore: found.awayScore,
          homeHalfTimeScore: found.homeHalfTimeScore ?? null,
          awayHalfTimeScore: found.awayHalfTimeScore ?? null,
          goalEvents: found.goalEvents,
          minute: found.minute,
          statusDetail: found.statusDetail,
          lastCheckedAt: nowIso,
        });
        if (ok) {
          resolvedRowIds.add(String(row.id));
          updatedCount++;
          finishedUpdatedCount++;
          updatedByLeague[compCode] = (updatedByLeague[compCode] || 0) + 1;
          const stored = fixtureToStoredMatch(found);
          if (stored) storedMatchesToUpsert.push(stored);
        }
      } else if (found.status === 'POSTPONED' || found.status === 'CANCELED') {
        const ok = await patchFixtureRowInDb(row, {
          status: found.status,
          statusDetail: found.statusDetail,
          lastCheckedAt: nowIso,
        });
        if (ok) {
          resolvedRowIds.add(String(row.id));
          updatedCount++;
          postponedOrCanceledCount++;
          updatedByLeague[compCode] = (updatedByLeague[compCode] || 0) + 1;
        }
      } else {
        // Still IN_PLAY/PAUSED/TIMED at provider — bump lastCheckedAt & any partial score
        await patchFixtureRowInDb(row, {
          status: found.status !== 'SCHEDULED' ? found.status : undefined,
          homeScore: hasScore ? found.homeScore : undefined,
          awayScore: hasScore ? found.awayScore : undefined,
          minute: found.minute,
          statusDetail: found.statusDetail,
          lastCheckedAt: nowIso,
        });
      }
    }
  };

  while (cursor < totalTasks) {
    const task = tasks[cursor];
    // Skip redundant single-match fallback if its row was already resolved by competition window task
    const activeRows = task.rows.filter((r) => !resolvedRowIds.has(String(r.id)));
    if (activeRows.length === 0) {
      cursor++;
      continue;
    }

    if (cursor > startCursor && Date.now() + 3000 > deadlineMs) {
      break;
    }

    let taskAttemptedOk = false;

    try {
      if (task.provider === 'fdorg_comp' || task.provider === 'fdorg_match') {
        if (!footballDataKey) {
          cursor++;
          continue;
        }
        if (fdCallsMade > 0) {
          const waitMs = Math.max(0, lastFdCallMs + FD_ORG_MIN_INTERVAL_MS - Date.now());
          if (waitMs > 0) {
            if (Date.now() + waitMs + 2500 > deadlineMs) {
              break;
            }
            await sleep(waitMs);
          }
        }
        lastFdCallMs = Date.now();
        fdCallsMade++;

        const fdCompCode = task.compCode === 'EURO' ? 'EC' : task.compCode;
        const url =
          task.provider === 'fdorg_match' && task.rawMatchPid
            ? `https://api.football-data.org/v4/matches/${task.rawMatchPid}`
            : `https://api.football-data.org/v4/competitions/${fdCompCode}/matches?dateFrom=${task.dateFrom}&dateTo=${task.dateTo}`;

        const res = await loggedProviderFetch('football-data', url, {
          leagueCode: task.compCode,
          headers: {
            'X-Auth-Token': footballDataKey,
            'X-Unfold-Goals': 'true',
          },
          syncMode,
          timeoutMs: 9000,
          deadlineMs,
        });

        if (res.ok && res.json) {
          taskAttemptedOk = true;
          const rawList =
            task.provider === 'fdorg_match'
              ? [res.json]
              : Array.isArray(res.json.matches)
              ? res.json.matches
              : [];
          const parsed = rawList
            .map((m: any) => parseFootballDataMatch(m, nowIso))
            .filter((f: Fixture | null): f is Fixture => f !== null);
          await matchAndApplyFetchedFixtures(activeRows, task.compCode, parsed);
        } else {
          errors.push(`FD.org stale ${task.compCode} (${task.dateFrom}..${task.dateTo}): ${res.error || `HTTP ${res.status}`}`);
          if (res.status === 429) {
            rateLimitedPause = true;
            break;
          }
        }

        const rem = res.quotaRemaining ? parseInt(res.quotaRemaining, 10) : NaN;
        if (Number.isFinite(rem) && rem <= 1) {
          rateLimitedPause = true;
          cursor++;
          break;
        }
      } else if (task.provider === 'sportmonks' && sportmonksToken) {
        const parsedAll: Fixture[] = [];
        let smOk = false;
        for (let page = 1; page <= 5; page++) {
          if (Date.now() + 2500 > deadlineMs) break;
          const smUrl = `https://api.sportmonks.com/v3/football/fixtures/between/${task.dateFrom}/${task.dateTo}?api_token=${sportmonksToken}&include=participants;league;round;scores;state&per_page=50&page=${page}`;
          const res = await loggedProviderFetch('sportmonks', smUrl, {
            leagueCode: task.compCode,
            syncMode,
            timeoutMs: 9000,
          });
          if (res.ok && res.json) {
            smOk = true;
            for (const raw of res.json.data || []) {
              const parsed = parseSportmonksMatch(raw, nowIso);
              if (parsed) parsedAll.push(parsed);
            }
            if (!res.json.pagination?.has_more) break;
          } else {
            errors.push(`Sportmonks stale ${task.compCode}: ${res.error || `HTTP ${res.status}`}`);
            break;
          }
        }
        if (smOk) {
          taskAttemptedOk = true;
          await matchAndApplyFetchedFixtures(activeRows, task.compCode, parsedAll);
        }
      } else if (task.provider === 'espn') {
        const meta = ESPN_LEAGUE_MAP[task.compCode];
        if (meta) {
          const rangeParam = `${toCompactYmd(task.dateFrom)}-${toCompactYmd(task.dateTo)}`;
          const url = `https://site.api.espn.com/apis/site/v2/sports/soccer/${meta.slug}/scoreboard?dates=${rangeParam}`;
          const res = await loggedProviderFetch('espn_soccer', url, {
            leagueCode: task.compCode,
            syncMode,
            timeoutMs: 8000,
          });
          if (res.ok && Array.isArray(res.json?.events)) {
            taskAttemptedOk = true;
            const parsed = res.json.events
              .map((ev: any) => parseESPNMatch(ev, task.compCode, meta, meta.defaultMatchday, nowIso))
              .filter((f: Fixture | null): f is Fixture => f !== null);
            await matchAndApplyFetchedFixtures(activeRows, task.compCode, parsed);
          } else {
            errors.push(`ESPN stale ${task.compCode}: ${res.error || `HTTP ${res.status}`}`);
          }
        }
      }
    } catch (err: any) {
      errors.push(`Stale task ${task.compCode} (${task.provider}): ${err?.message || 'failed'}`);
    }

    if (taskAttemptedOk) {
      for (const r of activeRows) {
        checkedRowIds.add(String(r.id));
      }
    }
    cursor++;
  }

  // Upsert newly resolved FINISHED matches into `matches` table too
  if (storedMatchesToUpsert.length > 0) {
    try {
      await matchesStore.upsertMatches(storedMatchesToUpsert);
    } catch (err: any) {
      errors.push(`Stale matches upsert error: ${err?.message || 'failed'}`);
    }
  }

  // Record DB check timestamp on any unresolved row inspected in this run if not already stamped via provider task
  if (!rateLimitedPause) {
    for (const r of unresolvedRows) {
      if (!resolvedRowIds.has(String(r.id)) && !checkedRowIds.has(String(r.id))) {
        await patchFixtureRowInDb(r, { lastCheckedAt: nowIso });
        checkedRowIds.add(String(r.id));
      }
    }
  }

  const remainingStaleCount = unresolvedRows.filter((r) => !resolvedRowIds.has(String(r.id))).length;
  const done = cursor >= totalTasks && !rateLimitedPause;

  return {
    ok: errors.length === 0 || updatedCount > 0,
    minAgeHours,
    totalStaleFound: initial.rows.length,
    reconciledFromMatches: dbPass.updatedCount,
    checkedCount: checkedRowIds.size,
    updatedCount,
    finishedUpdatedCount,
    postponedOrCanceledCount,
    remainingStaleCount,
    done,
    cursor: startCursor,
    nextCursor: done ? 0 : cursor,
    totalTasks,
    updatedByLeague,
    ...(rateLimitedPause ? { rateLimitedPause: true } : {}),
    errors,
  };
}

export interface UpcomingRefereeAssignment {
  competitionCode: string;
  divCode: string;
  kickoffDate: string;
  kickoffTime: string | null;
  homeTeamId: string;
  awayTeamId: string;
  homeTeamName: string;
  awayTeamName: string;
  referee: string;
}

export interface ExistingDbTeamRef {
  id: string;
  name: string;
  shortName: string;
  tla?: string;
  crestUrl?: string;
  competitionCode?: string;
}

export interface UnresolvedFixtureTeamEntry {
  rawName: string;
  league: string;
  source: string;
}

export const FOOTBALL_DATA_CO_UK_LICENCE =
  'Free for non-commercial/research use (football-data.co.uk)';

function normalizeTeamMatchKey(name: string): string {
  return String(name || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function resolveExistingTeamStrictly(
  compCode: string,
  rawName: string,
  existingTeamsByKey?: Map<string, ExistingDbTeamRef>,
  sourceTag: string = 'football-data.co.uk:fixtures.csv'
): { id: string; name: string; shortName: string; tla: string; crestUrl: string } | null {
  const cleanName = String(rawName || '').trim();
  if (!cleanName) return null;

  const canon = lookupCanonicalTeam(cleanName, compCode);
  if (canon) {
    return {
      id: canon.canonicalId,
      name: canon.canonicalName,
      shortName: canon.shortName,
      tla: canon.tla,
      crestUrl: canon.crestUrl || '',
    };
  }

  const strength = lookupTeamStrength(cleanName);
  const normLeague = compCode.toUpperCase() === 'T1' ? 'TSL' : compCode.toUpperCase();
  const normFoundComp =
    strength.data?.competitionCode?.toUpperCase() === 'T1'
      ? 'TSL'
      : strength.data?.competitionCode?.toUpperCase();
  if (strength.found && strength.data && (normFoundComp === normLeague || (normLeague === 'TSL' && normFoundComp === 'T1'))) {
    markUnresolvedTeamResolved(cleanName);
    return {
      id: strength.data.id,
      name: strength.data.name,
      shortName: strength.data.shortName,
      tla: strength.data.tla || getTeamAbbreviation({ name: strength.data.name }),
      crestUrl: strength.data.crestUrl || '',
    };
  }

  if (existingTeamsByKey && existingTeamsByKey.size > 0) {
    const lower = cleanName.toLowerCase();
    const norm = normalizeTeamMatchKey(cleanName);
    const dbHit =
      existingTeamsByKey.get(`${normLeague}::${lower}`) ||
      (norm ? existingTeamsByKey.get(`${normLeague}::${norm}`) : undefined) ||
      existingTeamsByKey.get(`*::${lower}`) ||
      (norm ? existingTeamsByKey.get(`*::${norm}`) : undefined);
    if (dbHit) {
      markUnresolvedTeamResolved(cleanName);
      return {
        id: dbHit.id,
        name: dbHit.name,
        shortName: dbHit.shortName || dbHit.name,
        tla: dbHit.tla || getTeamAbbreviation({ name: dbHit.name }),
        crestUrl: dbHit.crestUrl || '',
      };
    }
  }

  recordUnresolvedTeam(cleanName, `${sourceTag}:${compCode}`);
  return null;
}

export interface FootballDataCoUkUpcomingParseResult {
  fixtures: Fixture[];
  assignments: UpcomingRefereeAssignment[];
  coveredCompCodes: string[];
  unresolvedTeams: UnresolvedFixtureTeamEntry[];
  parsedRowsCount: number;
}

export function parseFootballDataCoUkUpcomingFixturesCsv(
  csvText: string,
  options?: {
    fetchTime?: string;
    existingTeamsByKey?: Map<string, ExistingDbTeamRef>;
    targetCompCodes?: Set<string>;
  }
): FootballDataCoUkUpcomingParseResult {
  const cleanText = String(csvText || '').replace(/^\uFEFF/, '');
  if (!cleanText.trim()) {
    return {
      fixtures: [],
      assignments: [],
      coveredCompCodes: [],
      unresolvedTeams: [],
      parsedRowsCount: 0,
    };
  }

  const records: Record<string, string>[] = parse(cleanText, {
    columns: true,
    skip_empty_lines: true,
    bom: true,
    quote: '"',
    trim: true,
    relax_column_count: true,
  });

  const fetchTime = options?.fetchTime || new Date().toISOString();
  const targetCodes = options?.targetCompCodes || FOOTBALL_DATA_CO_UK_FIXTURES_CSV_CODES;
  const fixtures: Fixture[] = [];
  const assignments: UpcomingRefereeAssignment[] = [];
  const coveredSet = new Set<string>();
  const unresolvedTeams: UnresolvedFixtureTeamEntry[] = [];
  const unresolvedSeen = new Set<string>();
  const seenFixtureKeys = new Set<string>();
  let parsedRowsCount = 0;

  for (const row of records) {
    const rawDiv = (row['Div'] || '').trim().toUpperCase();
    const rawHome = (row['HomeTeam'] || row['Home'] || '').trim();
    const rawAway = (row['AwayTeam'] || row['Away'] || '').trim();
    const rawDate = (row['Date'] || '').trim();
    const rawTime = (row['Time'] || '').trim() || null;
    const referee = (row['Referee'] || '').trim();
    if (!rawDiv || !rawHome || !rawAway || !rawDate) continue;
    parsedRowsCount++;

    const mappedDiv = DIVISION_MAP[rawDiv] || rawDiv;
    const comp = getCanonicalCompetition(mappedDiv, 'football-data.co.uk');
    const compCode = comp ? comp.code.toUpperCase() : canonicalStoredCompetitionCode(mappedDiv);

    const isoKickoffOrDate = parseLondonCsvDateTime(rawDate, rawTime);
    if (!isoKickoffOrDate) continue;
    const kickoffDate = isoKickoffOrDate.slice(0, 10);
    const hasKickoffTime = isoKickoffOrDate.includes('T');
    const kickoffTime = hasKickoffTime ? isoKickoffOrDate : `${kickoffDate}T00:00:00.000Z`;
    const status = hasKickoffTime ? ('TIMED' as const) : ('SCHEDULED' as const);

    const homeResolved = resolveExistingTeamStrictly(
      compCode,
      rawHome,
      options?.existingTeamsByKey,
      'football-data.co.uk:fixtures.csv'
    );
    const awayResolved = resolveExistingTeamStrictly(
      compCode,
      rawAway,
      options?.existingTeamsByKey,
      'football-data.co.uk:fixtures.csv'
    );

    if (!homeResolved) {
      const uk = `${compCode}:${rawHome.toLowerCase()}`;
      if (!unresolvedSeen.has(uk)) {
        unresolvedSeen.add(uk);
        unresolvedTeams.push({
          rawName: rawHome,
          league: compCode,
          source: 'football-data.co.uk:fixtures.csv',
        });
      }
    }
    if (!awayResolved) {
      const uk = `${compCode}:${rawAway.toLowerCase()}`;
      if (!unresolvedSeen.has(uk)) {
        unresolvedSeen.add(uk);
        unresolvedTeams.push({
          rawName: rawAway,
          league: compCode,
          source: 'football-data.co.uk:fixtures.csv',
        });
      }
    }

    if (!homeResolved || !awayResolved) continue;

    if (referee) {
      assignments.push({
        competitionCode: compCode,
        divCode: mappedDiv,
        kickoffDate,
        kickoffTime: hasKickoffTime ? isoKickoffOrDate : null,
        homeTeamId: homeResolved.id,
        awayTeamId: awayResolved.id,
        homeTeamName: homeResolved.name,
        awayTeamName: awayResolved.name,
        referee,
      });
    }

    // Create upcoming fixtures for target leagues (E2, E3, EC, SC1, SC2, SC3, SP2, I2, D2, F2, B1, T1/TSL, G1)
    // Do NOT skip rows without a Referee.
    const isTargetLeague = targetCodes.has(compCode) || targetCodes.has(rawDiv) || targetCodes.has(mappedDiv);
    if (!isTargetLeague || !comp) continue;

    const dedupKey = `${comp.id}:${homeResolved.id}:${awayResolved.id}:${kickoffDate}`;
    if (seenFixtureKeys.has(dedupKey)) continue;
    seenFixtureKeys.add(dedupKey);

    coveredSet.add(comp.code.toUpperCase());

    const b365H = parseFloat(row['B365H'] || row['AvgH'] || '');
    const b365D = parseFloat(row['B365D'] || row['AvgD'] || '');
    const b365A = parseFloat(row['B365A'] || row['AvgA'] || '');
    const has1x2 =
      Number.isFinite(b365H) && b365H >= 1.01 &&
      Number.isFinite(b365D) && b365D >= 1.01 &&
      Number.isFinite(b365A) && b365A >= 1.01;
    const o25 = parseFloat(row['B365>2.5'] || row['Avg>2.5'] || '');
    const u25 = parseFloat(row['B365<2.5'] || row['Avg<2.5'] || '');
    const hasOu25 = Number.isFinite(o25) && o25 >= 1.01 && Number.isFinite(u25) && u25 >= 1.01;

    const seasonCode = resolveSeasonCodeForKickoff(comp.code, kickoffTime);
    const seasonYear =
      seasonCode.length === 4 && /^\d{4}$/.test(seasonCode)
        ? `20${seasonCode.slice(0, 2)}/20${seasonCode.slice(2, 4)}`
        : seasonCode;

    const pid = `fdco_${comp.code.toLowerCase()}_${kickoffDate}_${homeResolved.id}_${awayResolved.id}`;
    fixtures.push({
      id: `fix_${pid}`,
      providerId: pid,
      providerName: 'football-data.co.uk fixtures.csv',
      fetchTime,
      source: 'provider:football-data.co.uk:fixtures.csv',
      licence: FOOTBALL_DATA_CO_UK_LICENCE,
      competitionId: comp.id,
      competitionCode: comp.code,
      competitionName: comp.name,
      competition: comp,
      seasonYear,
      homeTeam: {
        id: homeResolved.id,
        name: homeResolved.name,
        shortName: displayName({ shortName: homeResolved.shortName, name: homeResolved.name }),
        tla: homeResolved.tla || getTeamAbbreviation({ name: homeResolved.name }),
        crestUrl: homeResolved.crestUrl,
        competitionCode: comp.code,
        hasRealTeamStrength: true,
      },
      awayTeam: {
        id: awayResolved.id,
        name: awayResolved.name,
        shortName: displayName({ shortName: awayResolved.shortName, name: awayResolved.name }),
        tla: awayResolved.tla || getTeamAbbreviation({ name: awayResolved.name }),
        crestUrl: awayResolved.crestUrl,
        competitionCode: comp.code,
        hasRealTeamStrength: true,
      },
      kickoffTime,
      matchday: parseOptionalInt(row['Round'] || row['Matchday'] || row['MW']) ?? 1,
      status,
      homeScore: null,
      awayScore: null,
      venue: 'Stadium',
      referee: referee || undefined,
      dataFreshness: fetchTime,
      ...(has1x2 || hasOu25
        ? {
            verifiedOdds: {
              provider: 'football-data.co.uk',
              bookmaker: row['B365H'] ? 'Bet365 (CSV)' : 'MarketAvg (CSV)',
              source: 'football-data.co.uk:fixtures.csv',
              ...(has1x2 ? { homeWin: b365H, draw: b365D, awayWin: b365A } : {}),
              ...(hasOu25 ? { over25: o25, under25: u25 } : {}),
            },
          }
        : {}),
    });
  }

  return {
    fixtures,
    assignments,
    coveredCompCodes: Array.from(coveredSet).sort(),
    unresolvedTeams,
    parsedRowsCount,
  };
}

export function parseFootballDataCoUkUpcomingRefereesCsv(csvText: string): UpcomingRefereeAssignment[] {
  return parseFootballDataCoUkUpcomingFixturesCsv(csvText).assignments;
}

export function applyUpcomingRefereesToFixtures(
  fixtures: Fixture[],
  assignments: UpcomingRefereeAssignment[]
): number {
  if (!fixtures.length || !assignments.length) return 0;
  let patched = 0;

  for (const fix of fixtures) {
    if (fix.referee && fix.referee.trim()) continue;
    const compCode = canonicalStoredCompetitionCode(fix.competition?.code || fix.competitionId || '');
    const fixHomeId = fix.homeTeam?.id || '';
    const fixAwayId = fix.awayTeam?.id || '';
    const fixHomeLower = (fix.homeTeam?.name || '').trim().toLowerCase();
    const fixAwayLower = (fix.awayTeam?.name || '').trim().toLowerCase();
    const fixMs = Date.parse(fix.kickoffTime || '');

    const match = assignments.find((a) => {
      if (canonicalStoredCompetitionCode(a.competitionCode) !== compCode) return false;
      const homeOk =
        (fixHomeId && a.homeTeamId === fixHomeId) ||
        (fixHomeLower && a.homeTeamName.toLowerCase() === fixHomeLower);
      const awayOk =
        (fixAwayId && a.awayTeamId === fixAwayId) ||
        (fixAwayLower && a.awayTeamName.toLowerCase() === fixAwayLower);
      if (!homeOk || !awayOk) return false;

      const assignMs = Date.parse(`${a.kickoffDate}T12:00:00Z`);
      if (Number.isFinite(fixMs) && Number.isFinite(assignMs)) {
        return Math.abs(fixMs - assignMs) <= 48 * 3600_000;
      }
      return (fix.kickoffTime || '').slice(0, 10) === a.kickoffDate;
    });

    if (match) {
      fix.referee = match.referee;
      fix.refereeAnnounced = true;
      patched++;
    }
  }
  return patched;
}

export async function fetchFootballDataCoUkUpcomingFixturesAndReferees(options?: {
  fetchTime?: string;
  existingTeamsByKey?: Map<string, ExistingDbTeamRef>;
}): Promise<FootballDataCoUkUpcomingParseResult & { error?: string }> {
  try {
    const url = 'https://www.football-data.co.uk/fixtures.csv';
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Calibrall/1.0' },
      cache: 'no-store',
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
      return {
        fixtures: [],
        assignments: [],
        coveredCompCodes: [],
        unresolvedTeams: [],
        parsedRowsCount: 0,
        error: `HTTP ${res.status}`,
      };
    }
    const text = await res.text();
    return parseFootballDataCoUkUpcomingFixturesCsv(text, {
      fetchTime: options?.fetchTime,
      existingTeamsByKey: options?.existingTeamsByKey,
    });
  } catch (err: any) {
    return {
      fixtures: [],
      assignments: [],
      coveredCompCodes: [],
      unresolvedTeams: [],
      parsedRowsCount: 0,
      error: err?.message || 'fixtures.csv fetch failed',
    };
  }
}

export async function fetchFootballDataCoUkUpcomingReferees(): Promise<{
  assignments: UpcomingRefereeAssignment[];
  error?: string;
}> {
  const res = await fetchFootballDataCoUkUpcomingFixturesAndReferees();
  return {
    assignments: res.assignments,
    ...(res.error ? { error: res.error } : {}),
  };
}

