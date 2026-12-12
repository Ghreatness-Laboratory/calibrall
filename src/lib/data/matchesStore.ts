// CALIBRALL: Historical Match Storage, Supabase Integration & Data Status Service
// Strictly enforces:
// 1. Production writes strictly to Supabase and fails loudly if unconfigured or on error
// 2. Teams rows are always created/upserted first so foreign keys home_team_id and away_team_id can never fail
// 3. In-memory local fallback store for seamless development and testing (clearly labeled as sandbox)
// 4. Exact data status reporting for leagues, seasons, date boundaries, joined teams, and unmatched names

import {
  supabase,
  isSupabaseConfigured,
  getLocalDatabase,
  isProductionRuntime,
  persistenceBackendInfo,
} from '@/lib/supabase/client';
import { fetchAllRows, chunkArray } from '@/lib/supabase/pagination';
import { TEAM_STRENGTH_DATABASE, lookupTeamStrength, normalizeTeamLookupKey } from './teamDatabase';
import { COMPETITIONS } from './fixtureStatistics';
import { displayName } from '@/lib/utils/formatText';
import { buildOddsSnapshotUuid, isValidUuid } from '@/lib/utils/uuid';
import { recordProviderCall } from './providerCallLogger';
import {
  lookupCanonicalTeam,
  getUnresolvedTeamsLog,
  recordUnresolvedTeam,
  clearUnresolvedTeamsLog,
  UnresolvedTeamLogEntry,
  CANONICAL_TEAMS,
  CANONICAL_ID_ALIASES,
  getCanonicalTeamAliasIds,
} from './canonicalTeams';
import { CURATED_RIVALRIES } from './rivalriesSeed';
import { PROMOTED_BRAZIL_2026_IDS } from './backfillCatalog';
import { getCalibratedParams, getLeagueCalibratedConfig, getCanonicalLeagueKey } from '@/lib/prediction/calibratedParams';
import type { Fixture, VerifiedMatchOdds } from '@/types';

const MATCH_COLUMNS =
  'id, provider_id, competition_code, season, matchday, home_team_id, away_team_id, home_team_name, away_team_name, kickoff_time, kickoff_date, status, home_score, away_score, home_half_time_score, away_half_time_score, home_corners, away_corners, home_first_half_corners, away_first_half_corners, home_yellow_cards, away_yellow_cards, home_red_cards, away_red_cards, home_shots, away_shots, home_shots_on_target, away_shots_on_target, home_fouls, away_fouls, referee, result, tournament, is_playoff, source';
const ODDS_SNAPSHOT_COLUMNS =
  'id, match_id, bookmaker, market_code, selection, decimal_odds, observed_at, snapshot_type, source';

export interface FormMatchRecord {
  id: string;
  provider_id: string;
  date: string;
  opponentName: string;
  opponentId: string;
  isHome: boolean;
  teamScore: number;
  opponentScore: number;
  result: 'W' | 'D' | 'L';
  competitionCode: string;
}

export interface SplitMetrics {
  matchesCount: number;
  wins: number;
  draws: number;
  losses: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDifference: number;
  cleanSheets: number;
  failedToScore: number;
  points: number;
  ppg: number;
}

export interface TeamHistoryAndForm {
  teamId: string;
  teamName: string;
  storedMatchCount: number;
  daysSinceLastMatch: number | null;
  lastMatchDate: string | null;
  lastScheduledMatchDate?: string | null;
  daysSinceLastScheduledMatch?: number | null;
  isStale?: boolean;
  staleReason?: string;
  last5: {
    matches: FormMatchRecord[];
    formString: string;
    metrics: SplitMetrics;
  };
  last10: {
    matches: FormMatchRecord[];
    formString: string;
    metrics: SplitMetrics;
  };
  homeSplit: SplitMetrics;
  awaySplit: SplitMetrics;
  timeDecayedAttackRating: number;
  timeDecayedDefenseRating: number;
  isRatingClamped?: boolean;
  clampedReason?: string;
  isUsingLeaguePrior?: boolean;
  uncertaintyScore?: number;
  uncertaintyLevel?: 'WIDE' | 'STANDARD';
}

export interface StoredMatch {
  id: string;
  provider_id: string;
  competition_code: string;
  season: string;
  matchday?: number | null;
  home_team_id: string;
  away_team_id: string;
  home_team_name: string;
  away_team_name: string;
  kickoff_time: string;
  kickoff_date?: string | null;
  status: 'SCHEDULED' | 'TIMED' | 'IN_PLAY' | 'PAUSED' | 'FINISHED' | 'POSTPONED' | 'CANCELED';
  home_score: number | null;
  away_score: number | null;
  home_half_time_score?: number | null;
  away_half_time_score?: number | null;
  home_corners?: number | null;
  away_corners?: number | null;
  home_first_half_corners?: number | null;
  away_first_half_corners?: number | null;
  home_yellow_cards?: number | null;
  away_yellow_cards?: number | null;
  home_red_cards?: number | null;
  away_red_cards?: number | null;
  home_shots?: number | null;
  away_shots?: number | null;
  home_shots_on_target?: number | null;
  away_shots_on_target?: number | null;
  home_fouls?: number | null;
  away_fouls?: number | null;
  referee?: string | null;
  result?: string | null;
  tournament?: string | null;
  is_playoff?: number | null;
  source: string;
  created_at?: string;
  updated_at?: string;
}

export interface StoredOddsSnapshot {
  id?: string;
  match_id: string;
  bookmaker: string;
  market_code: string;
  selection: string;
  decimal_odds: number;
  observed_at?: string | null; // NULL for CSV backfill (never now())
  snapshot_type: 'csv_pre_match' | 'csv_closing' | 'live_pre_kickoff' | 'live_in_play';
  source: string;
}

export interface OddsSnapshotInvalidRow {
  match_id?: string;
  market_code?: string;
  bookmaker?: string;
  source?: string;
  id?: string;
  reason: string;
}

export interface OddsSnapshotsUpsertResult {
  upserted: number;
  skipped: number;
  unchangedSkipped?: number;
  invalidCount: number;
  failedCount: number;
  invalidRows: OddsSnapshotInvalidRow[];
  errors: string[];
}

export function isOddsSnapshotUnchanged(
  existing: Pick<StoredOddsSnapshot, 'decimal_odds' | 'snapshot_type' | 'selection'> | undefined,
  incoming: Pick<StoredOddsSnapshot, 'decimal_odds' | 'snapshot_type' | 'selection'>
): boolean {
  if (!existing) return false;
  const oldOdds = Number(existing.decimal_odds);
  const newOdds = Number(incoming.decimal_odds);
  if (!Number.isFinite(oldOdds) || !Number.isFinite(newOdds)) return false;
  if (Math.abs(oldOdds - newOdds) >= 0.001) return false;
  if (existing.snapshot_type !== incoming.snapshot_type) return false;
  if (String(existing.selection || '') !== String(incoming.selection || '')) return false;
  return true;
}

export interface LeagueFeatureCoverage {
  cards: boolean;
  corners: boolean;
  halfTimeGoals: boolean;
  referee: boolean;
  asianHandicapPrices: boolean;
  cardsCount: number;
  cornersCount: number;
  halfTimeGoalsCount: number;
  refereeCount: number;
  asianHandicapCount: number;
  cardsSeasons?: number;
  cornersSeasons?: number;
  halfTimeGoalsSeasons?: number;
  refereeSeasons?: number;
  asianHandicapSeasons?: number;
}

export interface LeagueLatestDateInfo {
  league: string;
  leagueName: string;
  count: number;
  matchesLast14Days: number;
  earliestDate: string | null;
  latestDate: string | null;
  daysAgo: number | null;
  isStale: boolean;
  isStale7d: boolean;
  features: LeagueFeatureCoverage;
}

export interface DbTeamStatsSummary {
  teamId: string;
  teamName: string;
  competitionCode?: string;
  storedMatchCount: number;
  lastMatchDate: string | null;
  daysSinceLastMatch: number | null;
  lastScheduledMatchDate?: string | null;
  daysSinceLastScheduledMatch?: number | null;
  matchesInLast120Days: number;
  isPromoted: boolean;
  isUsingLeaguePrior: boolean;
  uncertaintyScore: number;
  attackRating: number;
  defenseRating: number;
  h1AttackRating: number;
  h1DefenseRating: number;
  h2AttackRating: number;
  h2DefenseRating: number;
  halfTimeSampleCount: number;
  cornerAttackRating: number;
  cornerForRating: number;
  cornerAgainstRating: number;
  cornersSampleCount: number;
  disciplineRating: number;
  cardForRating: number;
  cardAgainstRating: number;
  cardsSampleCount: number;
  recentForm: ('W' | 'D' | 'L')[];
  avgGoalsScored: number;
  avgGoalsConceded: number;
  recentMatchTotals: number[];
  recentTeamGoals: number[];
  avgYellowCards: number | null;
  avgRedCards: number | null;
  avgCardsFor: number | null;
  avgCardsAgainst: number | null;
  cardsWindowCount: number;
  homeVenueCardedCount: number;
  homeVenueCardedSample: number;
  awayVenueCardedCount: number;
  awayVenueCardedSample: number;
  avgCornersFor: number | null;
  avgCornersAgainst: number | null;
  cornersWindowCount: number;
  avgFoulsCommitted: number | null;
  avgFoulsDrawn: number | null;
  foulsWindowCount: number;
  venueSplitShadow?: {
    shrinkageK: number;
    homeMatches: number;
    awayMatches: number;
    homeAttackRating: number;
    homeDefenseRating: number;
    awayAttackRating: number;
    awayDefenseRating: number;
    homeCornerForRating: number;
    homeCornerAgainstRating: number;
    awayCornerForRating: number;
    awayCornerAgainstRating: number;
    homeCardForRating: number;
    homeCardAgainstRating?: number;
    awayCardForRating: number;
    awayCardAgainstRating?: number;
    venueGoalsForDeltaRatio: number;
  };
}

export interface RollingLeagueCardsBaseline {
  avgTotalCards: number;
  avgTeamCards: number;
  o25Rate: number;
  o35Rate: number;
  o45Rate: number;
  o55Rate: number;
  homeO15Rate: number;
  homeO25Rate: number;
  awayO15Rate: number;
  awayO25Rate: number;
  sampleSize: number;
}

export interface StandingsContextSummary {
  homePos: number;
  awayPos: number;
  teamCount: number;
  posGap: number;
  seasonProgress: number;
  homeStakesGap: number | null;
  awayStakesGap: number | null;
  asymmetricMotivation: 'home' | 'away' | 'balanced';
  motivationHomeShift: number;
  shadowMetrics: {
    homePpg: number;
    awayPpg: number;
    homeGdPerMatch: number;
    awayGdPerMatch: number;
    homeLast5Ppg: number;
    awayLast5Ppg: number;
    homeOnlyPpg: number;
    awayOnlyPpg: number;
  };
}

export interface ShrunkRefereeProfile {
  refereeName?: string;
  announced: boolean;
  hasRefereeDataInLeague: boolean;
  sampleSize: number;
  rawAvgCards: number | null;
  shrunkRate: number;
  leagueBaseline: number;
  shrinkageK: number;
  explanation: string;
}

export interface RivalryLookupResult {
  isDerby: boolean;
  derbyName?: string;
  source?: string;
  intensity?: number;
}

export interface TeamLatestDateInfo {
  teamId: string;
  name: string;
  shortName: string;
  competitionCode: string;
  matchCount: number;
  earliestDate: string | null;
  latestDate: string | null;
  daysAgo: number | null;
  isStale: boolean;
}

export interface DataStatusReport {
  totalMatches: number;
  earliestDate: string | null;
  latestDate: string | null;
  matchesPerLeagueAndSeason: {
    league: string;
    season: string;
    count: number;
    earliestDate: string;
    latestDate: string;
  }[];
  leagueLatestDates: LeagueLatestDateInfo[];
  teamLatestDates: TeamLatestDateInfo[];
  teamsWithFewerThan10Matches: {
    teamId: string;
    name: string;
    shortName: string;
    competitionCode: string;
    matchCount: number;
  }[];
  teamsWithUnder8Matches: {
    teamId: string;
    name: string;
    shortName: string;
    competitionCode: string;
    matchCount: number;
  }[];
  unmatchedNamesCount: number;
  unmatchedNames: string[];
  unresolvedTeamsCount: number;
  unresolvedTeams: UnresolvedTeamLogEntry[];
  unmappedFixtureNamesCount: number;
  unmappedFixtureNames: { name: string; provider: string }[];
  aggregationMethod?: 'postgres_sql_rpc' | 'sqlite_sql_aggregates' | 'paginated_fallback';
  storeUsed: 'supabase' | 'in-memory';
  persistenceMode: 'SUPABASE_PRODUCTION' | 'IN_MEMORY_SANDBOX';
}

// In-Memory cache across the runtime session (shared on globalThis)
const getGlobalMatches = (): Map<string, StoredMatch> => {
  if (!(globalThis as any).__calibrall_matches_map) {
    (globalThis as any).__calibrall_matches_map = new Map<string, StoredMatch>();
  }
  return (globalThis as any).__calibrall_matches_map;
};

// Map keyed by `${match_id}:${bookmaker}:${market_code}:${source}` for idempotent upserts
const getGlobalOddsMap = (): Map<string, StoredOddsSnapshot> => {
  if (!(globalThis as any).__calibrall_odds_unique_map) {
    (globalThis as any).__calibrall_odds_unique_map = new Map<string, StoredOddsSnapshot>();
  }
  return (globalThis as any).__calibrall_odds_unique_map;
};

const getGlobalTeamCounts = (): Map<string, number> => {
  if (!(globalThis as any).__calibrall_team_counts) {
    (globalThis as any).__calibrall_team_counts = new Map<string, number>();
  }
  return (globalThis as any).__calibrall_team_counts;
};

const getGlobalUnmatchedNames = (): Set<string> => {
  if (!(globalThis as any).__calibrall_unmatched_names) {
    (globalThis as any).__calibrall_unmatched_names = new Set<string>();
  }
  return (globalThis as any).__calibrall_unmatched_names;
};

const getGlobalUnmappedFixtureNames = (): Map<string, { name: string; provider: string }> => {
  if (!(globalThis as any).__calibrall_unmapped_fixtures) {
    (globalThis as any).__calibrall_unmapped_fixtures = new Map<string, { name: string; provider: string }>();
  }
  return (globalThis as any).__calibrall_unmapped_fixtures;
};

class MatchesStore {
  private get inMemoryMatches(): Map<string, StoredMatch> {
    return getGlobalMatches();
  }
  private get inMemoryOdds(): Map<string, StoredOddsSnapshot> {
    return getGlobalOddsMap();
  }
  private get teamMatchCounts(): Map<string, number> {
    return getGlobalTeamCounts();
  }
  private get unmatchedNamesSet(): Set<string> {
    return getGlobalUnmatchedNames();
  }
  private get unmappedFixtureNamesMap(): Map<string, { name: string; provider: string }> {
    return getGlobalUnmappedFixtureNames();
  }

  private get promotedTeamIds(): Set<string> {
    if (!(globalThis as any).__calibrall_promoted_teams) {
      (globalThis as any).__calibrall_promoted_teams = new Set<string>(PROMOTED_BRAZIL_2026_IDS);
    }
    return (globalThis as any).__calibrall_promoted_teams;
  }

  private get teamMatchesIndex(): Map<string, StoredMatch[]> {
    if (!(globalThis as any).__calibrall_team_matches_index) {
      (globalThis as any).__calibrall_team_matches_index = new Map<string, StoredMatch[]>();
    }
    return (globalThis as any).__calibrall_team_matches_index;
  }

  private get normNameMatchesIndex(): Map<string, StoredMatch[]> {
    if (!(globalThis as any).__calibrall_norm_name_matches_index) {
      (globalThis as any).__calibrall_norm_name_matches_index = new Map<string, StoredMatch[]>();
    }
    return (globalThis as any).__calibrall_norm_name_matches_index;
  }

  private get refereeMatchesIndex(): Map<string, StoredMatch[]> {
    if (!(globalThis as any).__calibrall_referee_matches_index) {
      (globalThis as any).__calibrall_referee_matches_index = new Map<string, StoredMatch[]>();
    }
    return (globalThis as any).__calibrall_referee_matches_index;
  }

  private get kickoffMsCache(): WeakMap<StoredMatch, number> {
    if (!(globalThis as any).__calibrall_kickoff_ms_cache) {
      (globalThis as any).__calibrall_kickoff_ms_cache = new WeakMap<StoredMatch, number>();
    }
    return (globalThis as any).__calibrall_kickoff_ms_cache;
  }

  private get oddsByMatchIndex(): Map<string, StoredOddsSnapshot[]> {
    if (!(globalThis as any).__calibrall_odds_by_match_index) {
      (globalThis as any).__calibrall_odds_by_match_index = new Map<string, StoredOddsSnapshot[]>();
    }
    return (globalThis as any).__calibrall_odds_by_match_index;
  }

  private get teamStatsMemo(): Map<string, { stats: DbTeamStatsSummary; computedAt: number }> {
    if (!(globalThis as any).__calibrall_team_stats_memo) {
      (globalThis as any).__calibrall_team_stats_memo = new Map<string, { stats: DbTeamStatsSummary; computedAt: number }>();
    }
    return (globalThis as any).__calibrall_team_stats_memo;
  }

  private get rivalriesIndex(): Map<string, RivalryLookupResult> {
    if (!(globalThis as any).__calibrall_rivalries_index) {
      (globalThis as any).__calibrall_rivalries_index = new Map<string, RivalryLookupResult>();
    }
    return (globalThis as any).__calibrall_rivalries_index;
  }

  private get leagueMatchesIndex(): Map<string, StoredMatch[]> {
    if (!(globalThis as any).__calibrall_league_matches_index) {
      (globalThis as any).__calibrall_league_matches_index = new Map<string, StoredMatch[]>();
    }
    return (globalThis as any).__calibrall_league_matches_index;
  }

  private get leagueSeasonCardsAvgIndex(): Map<string, number> {
    if (!(globalThis as any).__calibrall_league_season_cards_avg_index) {
      (globalThis as any).__calibrall_league_season_cards_avg_index = new Map<string, number>();
    }
    return (globalThis as any).__calibrall_league_season_cards_avg_index;
  }

  private get fixtureScheduledKickoffsIndex(): Map<string, Set<string>> {
    if (!(globalThis as any).__calibrall_fixture_scheduled_kickoffs) {
      (globalThis as any).__calibrall_fixture_scheduled_kickoffs = new Map<string, Set<string>>();
    }
    return (globalThis as any).__calibrall_fixture_scheduled_kickoffs;
  }

  recordFixtureSchedules(
    fixtures: Array<{
      homeTeam?: { id?: string; name?: string };
      awayTeam?: { id?: string; name?: string };
      home_team_id?: string;
      away_team_id?: string;
      home_team_name?: string;
      away_team_name?: string;
      competition?: { code?: string };
      competition_code?: string;
      kickoffTime?: string;
      kickoff_time?: string;
      status?: string | null;
    }>
  ): void {
    if (!Array.isArray(fixtures) || fixtures.length === 0) return;
    const addKickoff = (teamId: string, kickoffIso: string) => {
      if (!teamId || !kickoffIso) return;
      let set = this.fixtureScheduledKickoffsIndex.get(teamId);
      if (!set) {
        set = new Set<string>();
        this.fixtureScheduledKickoffsIndex.set(teamId, set);
      }
      set.add(kickoffIso);
    };

    for (const f of fixtures) {
      const statusUpper = String(f.status || '').toUpperCase();
      if (statusUpper === 'POSTPONED' || statusUpper === 'CANCELED' || statusUpper === 'CANCELLED') {
        continue;
      }
      const kickoffIso = f.kickoffTime || f.kickoff_time;
      if (!kickoffIso) continue;
      const ms = Date.parse(kickoffIso);
      if (!Number.isFinite(ms)) continue;
      const compCode = f.competition?.code || f.competition_code;
      const rawHomeId = f.homeTeam?.id || f.home_team_id || '';
      const rawHomeName = f.homeTeam?.name || f.home_team_name || '';
      const rawAwayId = f.awayTeam?.id || f.away_team_id || '';
      const rawAwayName = f.awayTeam?.name || f.away_team_name || '';

      const homeId = this.canonicalizeTeamId(rawHomeId, rawHomeName, compCode);
      const awayId = this.canonicalizeTeamId(rawAwayId, rawAwayName, compCode);
      if (homeId) addKickoff(homeId, kickoffIso);
      if (rawHomeId && rawHomeId !== homeId) addKickoff(rawHomeId, kickoffIso);
      if (awayId) addKickoff(awayId, kickoffIso);
      if (rawAwayId && rawAwayId !== awayId) addKickoff(rawAwayId, kickoffIso);
    }
  }

  private computeScheduledRecencyReference(
    idVariants: Set<string>,
    normName: string,
    asOfDate: string | undefined,
    lastFinishedDate: string | null,
    candidateMatches?: StoredMatch[]
  ): {
    lastScheduledMatchDate: string | null;
    daysSinceLastScheduledMatch: number | null;
  } {
    if (!lastFinishedDate) {
      return { lastScheduledMatchDate: null, daysSinceLastScheduledMatch: null };
    }
    const lastFinishedMs = Date.parse(lastFinishedDate);
    if (!Number.isFinite(lastFinishedMs)) {
      return { lastScheduledMatchDate: lastFinishedDate, daysSinceLastScheduledMatch: 0 };
    }

    const nowMs = Date.now();
    const refMs = asOfDate ? Date.parse(asOfDate) : nowMs;
    const effectiveRefMs = Number.isFinite(refMs) ? refMs : nowMs;
    // Prior scheduled fixtures that should already have occurred before the fixture being evaluated
    const upperBoundMs = effectiveRefMs > nowMs ? nowMs : effectiveRefMs - 60_000;

    let latestScheduledMs = lastFinishedMs;

    const allCandidates = candidateMatches || this.getCandidateMatchesForTeam(idVariants, normName);
    for (const m of allCandidates) {
      if (m.is_playoff === 1) continue;
      if (m.source === 'championshipMatchArchive:historical') continue;
      const st = String(m.status || '').toUpperCase();
      if (st === 'POSTPONED' || st === 'CANCELED' || st === 'CANCELLED') continue;
      const kt = this.getKickoffMs(m);
      if (Number.isFinite(kt) && kt <= upperBoundMs && kt > latestScheduledMs) {
        latestScheduledMs = kt;
      }
    }

    for (const vid of idVariants) {
      const set = this.fixtureScheduledKickoffsIndex.get(vid);
      if (!set) continue;
      for (const iso of set) {
        const kt = Date.parse(iso);
        if (Number.isFinite(kt) && kt <= upperBoundMs && kt > latestScheduledMs) {
          latestScheduledMs = kt;
        }
      }
    }

    const lastScheduledMatchDate = new Date(latestScheduledMs).toISOString();
    const daysSinceLastScheduledMatch = Math.max(
      0,
      Math.round((latestScheduledMs - lastFinishedMs) / (1000 * 60 * 60 * 24))
    );
    return { lastScheduledMatchDate, daysSinceLastScheduledMatch };
  }

  private getKickoffMs(m: StoredMatch): number {
    let ms = this.kickoffMsCache.get(m);
    if (ms === undefined) {
      ms = m.kickoff_time ? Date.parse(m.kickoff_time) : NaN;
      this.kickoffMsCache.set(m, ms);
    }
    return ms;
  }

  private rebuildOddsIndex(): void {
    this.oddsByMatchIndex.clear();
    for (const o of Array.from(this.inMemoryOdds.values())) {
      if (!o || !o.match_id) continue;
      let bucket = this.oddsByMatchIndex.get(o.match_id);
      if (!bucket) {
        bucket = [];
        this.oddsByMatchIndex.set(o.match_id, bucket);
      }
      bucket.push(o);
    }
  }

  private getCandidateMatchesForTeam(idVariants: Set<string>, normName: string): StoredMatch[] {
    if (this.teamMatchesIndex.size === 0 && this.inMemoryMatches.size > 0) {
      this.rebuildTeamCounts();
    }

    const seen = new Set<StoredMatch>();
    let singleList: StoredMatch[] | null = null;
    let listCount = 0;

    for (const variant of Array.from(idVariants)) {
      const list = this.teamMatchesIndex.get(variant);
      if (list && list.length > 0) {
        if (listCount === 0) singleList = list;
        listCount++;
        if (listCount > 1) {
          if (seen.size === 0 && singleList) {
            for (const item of singleList) seen.add(item);
          }
          for (const item of list) seen.add(item);
        }
      }
    }

    if (normName) {
      const normList = this.normNameMatchesIndex.get(normName);
      if (normList && normList.length > 0) {
        if (listCount === 0) singleList = normList;
        listCount++;
        if (listCount > 1) {
          if (seen.size === 0 && singleList) {
            for (const item of singleList) seen.add(item);
          }
          for (const item of normList) seen.add(item);
        }
      }
    }

    if (listCount === 0) return [];
    if (listCount === 1 && singleList) {
      // Single bucket is already pre-sorted descending by kickoff_time
      return singleList;
    }

    return Array.from(seen).sort((a, b) => (this.getKickoffMs(b) || 0) - (this.getKickoffMs(a) || 0));
  }

  constructor() {}

  ensureHydratedFromDbSync(): void {
    if (typeof window !== 'undefined' || isProductionRuntime() || persistenceBackendInfo().isRemoteSupabase) return;
    try {
      const db = getLocalDatabase();
      if (!db) return;
      const countRow = db.prepare('SELECT COUNT(*) as c FROM matches').get() as { c: number } | undefined;
      const dbCount = countRow?.c ?? 0;
      const cachedCount = (globalThis as any).__calibrall_hydrated_db_count as number | undefined;
      if (cachedCount !== undefined && cachedCount === dbCount) {
        return;
      }

      if (cachedCount !== undefined && dbCount < cachedCount) {
        this.inMemoryMatches.clear();
      }

      const rows = db.prepare(`SELECT ${MATCH_COLUMNS} FROM matches`).all() as StoredMatch[];
      for (const row of rows) {
        this.inMemoryMatches.set(row.provider_id, row);
      }

      try {
        const promotedRows = db.prepare('SELECT id FROM teams WHERE is_promoted = 1').all() as Array<{ id: string }>;
        for (const r of promotedRows) {
          this.promotedTeamIds.add(CANONICAL_ID_ALIASES[r.id] || r.id);
        }
      } catch (_) {}

      try {
        const schedRows = db
          .prepare(
            `SELECT home_team_id, away_team_id, home_team_name, away_team_name, competition_code, kickoff_time, status
             FROM fixtures
             WHERE competition_id != 'comp_nba'`
          )
          .all() as Array<{
            home_team_id: string;
            away_team_id: string;
            home_team_name: string;
            away_team_name: string;
            competition_code: string;
            kickoff_time: string;
            status: string;
          }>;
        this.recordFixtureSchedules(schedRows);
      } catch (_) {}

      this.ensureRivalriesLoadedSync(db);

      (globalThis as any).__calibrall_hydrated_db_count = dbCount;
      this.rebuildTeamCounts();
    } catch (_) {
      // Ignore if DB unavailable during client bundling
    }
  }

  private ensureRivalriesLoadedSync(dbOverride?: any): void {
    if (typeof window !== 'undefined') return;
    if ((globalThis as any).__calibrall_rivalries_loaded && this.rivalriesIndex.size > 0) return;
    this.rivalriesIndex.clear();
    for (const r of CURATED_RIVALRIES) {
      const pairA = r.teamAId < r.teamBId ? r.teamAId : r.teamBId;
      const pairB = r.teamAId < r.teamBId ? r.teamBId : r.teamAId;
      this.rivalriesIndex.set(`${pairA}|${pairB}`, {
        isDerby: true,
        derbyName: r.rivalryName,
        source: r.source,
        intensity: r.intensity,
      });
    }
    try {
      const db = dbOverride || getLocalDatabase();
      if (db && !isProductionRuntime() && !persistenceBackendInfo().isRemoteSupabase) {
        const rows = db.prepare(`SELECT team_a_id, team_b_id, rivalry_name, source, intensity FROM rivalries`).all() as Array<{
          team_a_id: string;
          team_b_id: string;
          rivalry_name: string;
          source: string;
          intensity: number;
        }>;
        for (const r of rows) {
          this.rivalriesIndex.set(`${r.team_a_id}|${r.team_b_id}`, {
            isDerby: true,
            derbyName: r.rivalry_name,
            source: r.source,
            intensity: r.intensity,
          });
        }
      }
    } catch (_) {}
    (globalThis as any).__calibrall_rivalries_loaded = true;
  }

  private canonicalizeTeamId(
    rawId: string,
    teamNameFallback?: string,
    competitionCode?: string
  ): string {
    const trimmed = typeof rawId === 'string' ? rawId.trim() : '';
    if (!trimmed && !teamNameFallback) return '';
    if (trimmed) {
      if (CANONICAL_ID_ALIASES[trimmed]) return CANONICAL_ID_ALIASES[trimmed];
      const low = trimmed.toLowerCase();
      if (CANONICAL_ID_ALIASES[low]) return CANONICAL_ID_ALIASES[low];
      if (CANONICAL_TEAMS[trimmed]) return trimmed;
      const direct = lookupCanonicalTeam(trimmed, competitionCode);
      if (direct) return direct.canonicalId;
    }
    if (teamNameFallback) {
      const byName = lookupCanonicalTeam(teamNameFallback, competitionCode);
      if (byName) return byName.canonicalId;
    }
    return trimmed || rawId;
  }

  private resolveCanonicalAndAliases(
    teamIdOrName: string | { id?: string; name?: string },
    competitionCodeHint?: string
  ): {
    canonicalId: string;
    teamName: string;
    normName: string;
    idVariants: Set<string>;
  } {
    const rawInput = typeof teamIdOrName === 'string' ? teamIdOrName : (teamIdOrName?.id || teamIdOrName?.name || '');
    const rawName = typeof teamIdOrName === 'string' ? teamIdOrName : (teamIdOrName?.name || '');
    const canon =
      (rawInput ? lookupCanonicalTeam(rawInput, competitionCodeHint) : null) ||
      (rawName ? lookupCanonicalTeam(rawName, competitionCodeHint) : null);

    const canonicalId = canon
      ? canon.canonicalId
      : this.canonicalizeTeamId(
          typeof rawInput === 'string' && rawInput.startsWith('team_')
            ? rawInput
            : `team_${normalizeTeamLookupKey(rawInput || rawName)}`,
          rawName,
          competitionCodeHint
        );

    const teamName = canon?.canonicalName || (rawName ? displayName(rawName) : displayName(rawInput));
    const normName = normalizeTeamLookupKey(teamName);
    const idVariants = new Set<string>([canonicalId]);
    if (rawInput && rawInput.startsWith('team_')) {
      idVariants.add(rawInput);
    }
    for (const v of getCanonicalTeamAliasIds(canonicalId)) {
      idVariants.add(v);
    }
    for (const [legacy, target] of Object.entries(CANONICAL_ID_ALIASES)) {
      if (target === canonicalId) {
        idVariants.add(legacy);
      }
    }
    return { canonicalId, teamName, normName, idVariants };
  }

  private matchSideForTeam(
    m: StoredMatch,
    idVariants: Set<string>,
    normName: string
  ): 'home' | 'away' | null {
    const homeCanonId = this.canonicalizeTeamId(m.home_team_id, m.home_team_name, m.competition_code);
    const awayCanonId = this.canonicalizeTeamId(m.away_team_id, m.away_team_name, m.competition_code);
    if (idVariants.has(m.home_team_id) || idVariants.has(homeCanonId)) return 'home';
    if (idVariants.has(m.away_team_id) || idVariants.has(awayCanonId)) return 'away';

    if (normName) {
      if (!CANONICAL_TEAMS[homeCanonId] && normalizeTeamLookupKey(m.home_team_name) === normName) {
        return 'home';
      }
      if (!CANONICAL_TEAMS[awayCanonId] && normalizeTeamLookupKey(m.away_team_name) === normName) {
        return 'away';
      }
    }
    return null;
  }

  private getPreloadCache(): Map<string, number> {
    if (!(globalThis as any).__calibrall_preloaded_keys) {
      (globalThis as any).__calibrall_preloaded_keys = new Map<string, number>();
    }
    return (globalThis as any).__calibrall_preloaded_keys;
  }

  private markPreloadedKeys(keys: string[]): void {
    const cache = this.getPreloadCache();
    const now = Date.now();
    for (const k of keys) {
      if (k) cache.set(k, now);
    }
  }

  /**
   * Preloads historical matches, odds_snapshots, and promoted flags from Supabase Postgres
   * into `inMemoryMatches` / `inMemoryOdds` before synchronous prediction enrichment (`enrichFixtureWithDbStats`).
   * Uses a single indexed Postgres RPC (`get_fixture_teams_recent_matches`) returning each team's
   * finished matches (up to 200 per team, covering the full 900-day exponential decay window),
   * announced-referee history, fixture odds, and promoted flags in 1 DB round-trip, then performs
   * decay-windowed paginated `fetchAllRows` reads ONLY for any teams whose RPC slice hit a limit.
   */
  async preloadForFixtures(fixtures: Fixture[]): Promise<void> {
    if (!fixtures || fixtures.length === 0) return;

    this.ensureHydratedFromDbSync();
    this.recordFixtureSchedules(fixtures);

    const useRemoteSupabase = isProductionRuntime() || persistenceBackendInfo().isRemoteSupabase;
    const cache = this.getPreloadCache();
    const now = Date.now();
    const TTL_MS = 180_000;
    // Exponential decay exp(-0.005 * 900) = 0.011; 900 days captures >99% of decay weight (~2.5 seasons)
    const DECAY_WINDOW_DAYS = 900;
    const H2H_WINDOW_DAYS = Math.ceil(5 * 365.25) + 7;
    const RPC_PER_TEAM_LIMIT = 200;

    let earliestKickoffMs = now;
    for (const f of fixtures) {
      const kt = f.kickoffTime ? Date.parse(f.kickoffTime) : NaN;
      if (Number.isFinite(kt) && kt < earliestKickoffMs) {
        earliestKickoffMs = kt;
      }
    }
    const decayCutoffIso = new Date(earliestKickoffMs - DECAY_WINDOW_DAYS * 86_400_000).toISOString();
    const h2hCutoffIso = new Date(earliestKickoffMs - H2H_WINDOW_DAYS * 86_400_000).toISOString();
    const leagueSeasonCutoffIso = new Date(earliestKickoffMs - 340 * 86_400_000).toISOString();

    const neededTeamVariants = new Set<string>();
    const neededTeamCacheKeys = new Set<string>();
    const neededReferees = new Set<string>();
    const neededFixtureIds = new Set<string>();
    const neededH2HPairs = new Map<
      string,
      { cacheKey: string; homeVariants: string[]; awayVariants: string[] }
    >();
    const fixtureCompRawCodes = new Map<string, Set<string>>();

    for (const f of fixtures) {
      if (f.id) neededFixtureIds.add(f.id);
      if (f.providerId) neededFixtureIds.add(f.providerId);
      const compCode = f.competition?.code;
      const canonComp = compCode ? (getCanonicalLeagueKey(compCode) || compCode.toUpperCase()) : '';
      if (compCode && canonComp) {
        let codeSet = fixtureCompRawCodes.get(canonComp);
        if (!codeSet) {
          codeSet = new Set<string>();
          fixtureCompRawCodes.set(canonComp, codeSet);
        }
        codeSet.add(compCode.toUpperCase());
        codeSet.add(canonComp);
      }

      const hRes = f.homeTeam ? this.resolveCanonicalAndAliases(f.homeTeam, compCode) : null;
      const aRes = f.awayTeam ? this.resolveCanonicalAndAliases(f.awayTeam, compCode) : null;

      for (const resolved of [hRes, aRes]) {
        if (!resolved) continue;
        const cacheKey = `team:${resolved.canonicalId}`;
        const lastFetched = cache.get(cacheKey);
        if (!lastFetched || now - lastFetched > TTL_MS) {
          neededTeamCacheKeys.add(cacheKey);
          for (const v of resolved.idVariants) {
            neededTeamVariants.add(v);
          }
        }
      }

      if (hRes && aRes && hRes.canonicalId !== aRes.canonicalId) {
        const pA = hRes.canonicalId < aRes.canonicalId ? hRes.canonicalId : aRes.canonicalId;
        const pB = hRes.canonicalId < aRes.canonicalId ? aRes.canonicalId : hRes.canonicalId;
        const h2hCacheKey = `h2h:${pA}|${pB}`;
        const lastH2H = cache.get(h2hCacheKey);
        if (!lastH2H || now - lastH2H > TTL_MS) {
          neededH2HPairs.set(h2hCacheKey, {
            cacheKey: h2hCacheKey,
            homeVariants: Array.from(hRes.idVariants).filter(v => /^[a-zA-Z0-9_-]+$/.test(v)),
            awayVariants: Array.from(aRes.idVariants).filter(v => /^[a-zA-Z0-9_-]+$/.test(v)),
          });
        }
      }

      if (f.referee && f.referee.trim()) {
        const refClean = f.referee.trim();
        const refKey = `ref:${refClean.toLowerCase()}`;
        const lastFetched = cache.get(refKey);
        if (!lastFetched || now - lastFetched > TTL_MS) {
          neededReferees.add(refClean);
        }
      }
    }

    const missingOddsIds = Array.from(neededFixtureIds).filter(id => {
      const last = cache.get(`odds:${id}`);
      return !last || now - last > TTL_MS;
    });

    // Local SQLite fast-path: matches are already hydrated in memory; batch-load missing odds & rivalries once
    if (!isSupabaseConfigured || !supabase || (!useRemoteSupabase && this.inMemoryMatches.size > 0)) {
      if (typeof window === 'undefined' && !useRemoteSupabase) {
        try {
          const db = getLocalDatabase();
          if (db) {
            this.ensureRivalriesLoadedSync(db);
            try {
              const schedRows = db
                .prepare(
                  `SELECT home_team_id, away_team_id, home_team_name, away_team_name, competition_code, kickoff_time, status
                   FROM fixtures
                   WHERE competition_id != 'comp_nba'`
                )
                .all() as any[];
              this.recordFixtureSchedules(schedRows);
            } catch (_) {}
            if (missingOddsIds.length > 0) {
              for (const idBatch of chunkArray(missingOddsIds, 400)) {
                const placeholders = idBatch.map(() => '?').join(', ');
                const oddsRows = db
                  .prepare(`SELECT ${ODDS_SNAPSHOT_COLUMNS} FROM odds_snapshots WHERE match_id IN (${placeholders})`)
                  .all(...idBatch) as StoredOddsSnapshot[];
                for (const o of oddsRows) {
                  const uniqueKey = `${o.match_id}:${o.bookmaker}:${o.market_code}:${o.source}`;
                  this.inMemoryOdds.set(uniqueKey, o);
                }
                this.markPreloadedKeys(idBatch.map(id => `odds:${id}`));
              }
              this.rebuildOddsIndex();
            }
          }
        } catch (_) {}
      }
      return;
    }

    // Helper: preload 5-year H2H pair meetings & league season tables if needed on remote Supabase
    const preloadSupplementalRemoteContext = async () => {
      if (!isSupabaseConfigured || !supabase) return;
      let loadedSupplemental = false;

      // A. 5-year pair-scoped H2H query (captures meetings older than 900d decay window)
      if (neededH2HPairs.size > 0) {
        const pairList = Array.from(neededH2HPairs.values()).filter(
          p => p.homeVariants.length > 0 && p.awayVariants.length > 0
        );
        const h2hResults = await Promise.all(
          chunkArray(pairList, 8).map(async pairBatch => {
            const orParts = pairBatch.flatMap(p => {
              const hIn = p.homeVariants.slice(0, 12).join(',');
              const aIn = p.awayVariants.slice(0, 12).join(',');
              return [
                `and(home_team_id.in.(${hIn}),away_team_id.in.(${aIn}))`,
                `and(home_team_id.in.(${aIn}),away_team_id.in.(${hIn}))`,
              ];
            });
            return fetchAllRows<StoredMatch>((from, to) =>
              supabase
                .from('matches')
                .select(MATCH_COLUMNS)
                .or(orParts.join(','))
                .gte('kickoff_time', h2hCutoffIso)
                .not('home_score', 'is', null)
                .not('away_score', 'is', null)
                .order('kickoff_time', { ascending: false })
                .order('id', { ascending: true })
                .range(from, to)
            ).catch(() => ({ data: null, error: null }));
          })
        );
        for (const res of h2hResults) {
          if (!res.error && res.data && res.data.length > 0) {
            for (const row of res.data) {
              const normalizedRow: StoredMatch = {
                ...row,
                home_team_id: this.canonicalizeTeamId(row.home_team_id, row.home_team_name, row.competition_code),
                away_team_id: this.canonicalizeTeamId(row.away_team_id, row.away_team_name, row.competition_code),
              };
              this.inMemoryMatches.set(normalizedRow.provider_id || normalizedRow.id, normalizedRow);
            }
            loadedSupplemental = true;
          }
        }
        this.markPreloadedKeys(pairList.map(p => p.cacheKey));
      }

      if (loadedSupplemental) {
        this.rebuildTeamCounts();
      }

      // B. Single-fixture / partial-league hydration so standings & rolling cards baseline never fail closed (<8 teams)
      const missingLeagueComps: string[] = [];
      for (const [canonComp, rawCodes] of fixtureCompRawCodes.entries()) {
        const leagueCacheKey = `league_season:${canonComp}`;
        const lastLeague = cache.get(leagueCacheKey);
        if (lastLeague && now - lastLeague <= TTL_MS) continue;
        const leagueRows = this.leagueMatchesIndex.get(canonComp) || [];
        const distinctTeams = new Set<string>();
        for (const rm of leagueRows) {
          if (rm.kickoff_time >= leagueSeasonCutoffIso) {
            distinctTeams.add(this.canonicalizeTeamId(rm.home_team_id, rm.home_team_name, rm.competition_code));
            distinctTeams.add(this.canonicalizeTeamId(rm.away_team_id, rm.away_team_name, rm.competition_code));
          }
        }
        if (distinctTeams.size < 8) {
          missingLeagueComps.push(...Array.from(rawCodes));
        } else {
          this.markPreloadedKeys([leagueCacheKey]);
        }
      }

      if (missingLeagueComps.length > 0) {
        const uniqCodes = Array.from(new Set(missingLeagueComps));
        const leagueRes = await fetchAllRows<StoredMatch>((from, to) =>
          supabase
            .from('matches')
            .select(MATCH_COLUMNS)
            .in('competition_code', uniqCodes)
            .gte('kickoff_time', leagueSeasonCutoffIso)
            .not('home_score', 'is', null)
            .not('away_score', 'is', null)
            .order('kickoff_time', { ascending: false })
            .order('id', { ascending: true })
            .range(from, to)
        ).catch(() => ({ data: null, error: null }));

        if (!leagueRes.error && leagueRes.data && leagueRes.data.length > 0) {
          for (const row of leagueRes.data) {
            const normalizedRow: StoredMatch = {
              ...row,
              home_team_id: this.canonicalizeTeamId(row.home_team_id, row.home_team_name, row.competition_code),
              away_team_id: this.canonicalizeTeamId(row.away_team_id, row.away_team_name, row.competition_code),
            };
            this.inMemoryMatches.set(normalizedRow.provider_id || normalizedRow.id, normalizedRow);
          }
          loadedSupplemental = true;
          this.rebuildTeamCounts();
        }
        for (const canonComp of fixtureCompRawCodes.keys()) {
          this.markPreloadedKeys([`league_season:${canonComp}`]);
        }
      }
    };

    const needTeams = neededTeamVariants.size > 0;
    const needRefs = neededReferees.size > 0;
    if (!needTeams && !needRefs && missingOddsIds.length === 0) {
      await preloadSupplementalRemoteContext();
      return;
    }

    // Load recent scheduled fixtures for needed teams (so international-break recency uses last scheduled match)
    if (needTeams && isSupabaseConfigured && supabase) {
      try {
        const schedCutoffIso = new Date(now - 90 * 86_400_000).toISOString();
        const { data: recentFixturesRows } = await supabase
          .from('fixtures')
          .select('home_team_id, away_team_id, home_team_name, away_team_name, competition_code, kickoff_time, status')
          .neq('competition_id', 'comp_nba')
          .gte('kickoff_time', schedCutoffIso)
          .lte('kickoff_time', new Date(now + 2 * 86_400_000).toISOString())
          .limit(1500);
        if (Array.isArray(recentFixturesRows) && recentFixturesRows.length > 0) {
          this.recordFixtureSchedules(recentFixturesRows);
        }
      } catch (_) {}
    }

    // 1. Primary Single-Call Path: Postgres/SQLite RPC `get_fixture_teams_recent_matches`
    try {
      const { data: rpcData, error: rpcError } = await supabase.rpc('get_fixture_teams_recent_matches', {
        team_ids: Array.from(neededTeamVariants),
        per_team_limit: RPC_PER_TEAM_LIMIT,
        fixture_ids: missingOddsIds,
        referee_names: Array.from(neededReferees),
      });

      if (!rpcError && rpcData && typeof rpcData === 'object') {
        const payload = rpcData as {
          matches?: StoredMatch[];
          odds?: StoredOddsSnapshot[];
          promoted_team_ids?: string[];
        };

        const rpcMatches = Array.isArray(payload.matches) ? payload.matches : [];
        const variantStats = new Map<
          string,
          { total: number; finishedInDecay: number; oldestFinishedKickoff: string | null }
        >();
        const recordVariantRow = (variantId: string | undefined, row: StoredMatch, isFinishedNonPlayoff: boolean) => {
          if (!variantId || !neededTeamVariants.has(variantId)) return;
          let st = variantStats.get(variantId);
          if (!st) {
            st = { total: 0, finishedInDecay: 0, oldestFinishedKickoff: null };
            variantStats.set(variantId, st);
          }
          st.total += 1;
          if (isFinishedNonPlayoff) {
            if (row.kickoff_time >= decayCutoffIso) {
              st.finishedInDecay += 1;
            }
            if (!st.oldestFinishedKickoff || row.kickoff_time < st.oldestFinishedKickoff) {
              st.oldestFinishedKickoff = row.kickoff_time;
            }
          }
        };

        if (rpcMatches.length > 0) {
          for (const row of rpcMatches) {
            const isFinishedNonPlayoff =
              row.is_playoff !== 1 &&
              row.home_score !== null &&
              row.home_score !== undefined &&
              row.away_score !== null &&
              row.away_score !== undefined;

            const normalizedRow: StoredMatch = {
              ...row,
              home_team_id: this.canonicalizeTeamId(row.home_team_id, row.home_team_name, row.competition_code),
              away_team_id: this.canonicalizeTeamId(row.away_team_id, row.away_team_name, row.competition_code),
            };

            const rowVariants = new Set<string>();
            if (row.home_team_id) rowVariants.add(row.home_team_id);
            if (row.away_team_id) rowVariants.add(row.away_team_id);
            if (normalizedRow.home_team_id) rowVariants.add(normalizedRow.home_team_id);
            if (normalizedRow.away_team_id) rowVariants.add(normalizedRow.away_team_id);
            for (const vid of rowVariants) {
              recordVariantRow(vid, normalizedRow, isFinishedNonPlayoff);
            }

            this.inMemoryMatches.set(normalizedRow.provider_id || normalizedRow.id, normalizedRow);
          }
        }

        // If any team appears truncated at a 40-row or 200-row RPC limit inside the decay window,
        // load its full decay-window finished history via paginated `fetchAllRows` reads.
        const truncatedVariants: string[] = [];
        for (const variant of neededTeamVariants) {
          const st = variantStats.get(variant);
          if (!st) continue;
          const hitLegacy40Cap =
            st.total >= 40 &&
            (st.finishedInDecay < 40 ||
              (st.finishedInDecay === 40 && Boolean(st.oldestFinishedKickoff && st.oldestFinishedKickoff > decayCutoffIso)));
          const hitCurrentCap =
            st.total >= RPC_PER_TEAM_LIMIT &&
            Boolean(!st.oldestFinishedKickoff || st.oldestFinishedKickoff > decayCutoffIso);
          if (hitLegacy40Cap || hitCurrentCap) {
            truncatedVariants.push(variant);
          }
        }

        if (truncatedVariants.length > 0) {
          const truncatedBatches = chunkArray(truncatedVariants, 20);
          const extraResults = await Promise.all(
            truncatedBatches.map(async variantBatch => {
              const orFilter = variantBatch
                .flatMap(id => [`home_team_id.eq.${id}`, `away_team_id.eq.${id}`])
                .join(',');
              return fetchAllRows<StoredMatch>((from, to) =>
                supabase
                  .from('matches')
                  .select(MATCH_COLUMNS)
                  .or(orFilter)
                  .gte('kickoff_time', decayCutoffIso)
                  .not('home_score', 'is', null)
                  .not('away_score', 'is', null)
                  .order('kickoff_time', { ascending: false })
                  .order('id', { ascending: true })
                  .range(from, to)
              );
            })
          );
          for (const res of extraResults) {
            if (!res.error && res.data && res.data.length > 0) {
              for (const row of res.data) {
                const normalizedRow: StoredMatch = {
                  ...row,
                  home_team_id: this.canonicalizeTeamId(row.home_team_id, row.home_team_name, row.competition_code),
                  away_team_id: this.canonicalizeTeamId(row.away_team_id, row.away_team_name, row.competition_code),
                };
                this.inMemoryMatches.set(normalizedRow.provider_id || normalizedRow.id, normalizedRow);
              }
            }
          }
        }

        if (rpcMatches.length > 0 || truncatedVariants.length > 0) {
          this.rebuildTeamCounts();
        }

        const rpcOdds = Array.isArray(payload.odds) ? payload.odds : [];
        if (rpcOdds.length > 0) {
          for (const o of rpcOdds) {
            const uniqueKey = `${o.match_id}:${o.bookmaker}:${o.market_code}:${o.source}`;
            this.inMemoryOdds.set(uniqueKey, o);
          }
          this.rebuildOddsIndex();
        }

        const rpcPromoted = Array.isArray(payload.promoted_team_ids) ? payload.promoted_team_ids : [];
        for (const pid of rpcPromoted) {
          if (pid) this.promotedTeamIds.add(this.canonicalizeTeamId(pid));
        }

        if (needTeams) this.markPreloadedKeys(Array.from(neededTeamCacheKeys));
        if (needRefs) this.markPreloadedKeys(Array.from(neededReferees).map(r => `ref:${r.toLowerCase()}`));
        if (missingOddsIds.length > 0) this.markPreloadedKeys(missingOddsIds.map(id => `odds:${id}`));
        this.markPreloadedKeys(['teams:promoted']);
        await preloadSupplementalRemoteContext();
        return;
      }

      if (rpcError) {
        console.warn('[MatchesStore] Single-RPC get_fixture_teams_recent_matches unavailable, using parallel batch fallback:', rpcError.message);
      }
    } catch (err: any) {
      console.warn('[MatchesStore] Single-RPC exception, using parallel batch fallback:', err?.message || err);
    }

    // 2. Fallback Path (if migration has not been applied on remote Postgres yet):
    // Run decay-windowed paginated batches concurrently with Promise.all instead of unbounded scans
    let fetchedAnyMatches = false;
    let fetchedAnyOdds = false;

    const teamBatches = chunkArray(Array.from(neededTeamVariants), 20);
    const refBatches = chunkArray(Array.from(neededReferees), 15);
    const oddsBatches = chunkArray(missingOddsIds, 150);
    const lastPromotedFetch = cache.get('teams:promoted');
    const needPromoted = !lastPromotedFetch || now - lastPromotedFetch > TTL_MS;

    const [teamResults, refResults, oddsResults, promResult] = await Promise.all([
      Promise.all(
        teamBatches.map(async variantBatch => {
          const orFilter = variantBatch
            .flatMap(id => [`home_team_id.eq.${id}`, `away_team_id.eq.${id}`])
            .join(',');
          return fetchAllRows<StoredMatch>((from, to) =>
            supabase
              .from('matches')
              .select(MATCH_COLUMNS)
              .or(orFilter)
              .gte('kickoff_time', decayCutoffIso)
              .not('home_score', 'is', null)
              .not('away_score', 'is', null)
              .order('kickoff_time', { ascending: false })
              .order('id', { ascending: true })
              .range(from, to)
          );
        })
      ),
      Promise.all(
        refBatches.map(async refBatch =>
          fetchAllRows<StoredMatch>((from, to) =>
            supabase
              .from('matches')
              .select(MATCH_COLUMNS)
              .in('referee', refBatch)
              .gte('kickoff_time', decayCutoffIso)
              .not('home_score', 'is', null)
              .not('away_score', 'is', null)
              .order('kickoff_time', { ascending: false })
              .order('id', { ascending: true })
              .range(from, to)
          )
        )
      ),
      Promise.all(
        oddsBatches.map(async idBatch =>
          fetchAllRows<StoredOddsSnapshot>((from, to) =>
            supabase
              .from('odds_snapshots')
              .select(ODDS_SNAPSHOT_COLUMNS)
              .in('match_id', idBatch)
              .order('id', { ascending: true })
              .range(from, to)
          )
        )
      ),
      needPromoted
        ? fetchAllRows<{ id: string }>((from, to) =>
            supabase
              .from('teams')
              .select('id')
              .eq('is_promoted', 1)
              .order('id', { ascending: true })
              .range(from, to)
          ).catch(() => ({ data: null, error: null }))
        : Promise.resolve({ data: null, error: null }),
    ]);

    for (const res of teamResults) {
      if (res.error && isProductionRuntime()) {
        throw new Error(`[MatchesStore] Failed to preload team matches: ${res.error.message}`);
      }
      if (res.data && res.data.length > 0) {
        for (const row of res.data) {
          const normalizedRow: StoredMatch = {
            ...row,
            home_team_id: this.canonicalizeTeamId(row.home_team_id, row.home_team_name, row.competition_code),
            away_team_id: this.canonicalizeTeamId(row.away_team_id, row.away_team_name, row.competition_code),
          };
          this.inMemoryMatches.set(normalizedRow.provider_id || normalizedRow.id, normalizedRow);
        }
        fetchedAnyMatches = true;
      }
    }
    if (needTeams) this.markPreloadedKeys(Array.from(neededTeamCacheKeys));

    for (let i = 0; i < refResults.length; i++) {
      const res = refResults[i];
      if (!res.error && res.data && res.data.length > 0) {
        for (const row of res.data) {
          const normalizedRow: StoredMatch = {
            ...row,
            home_team_id: this.canonicalizeTeamId(row.home_team_id, row.home_team_name, row.competition_code),
            away_team_id: this.canonicalizeTeamId(row.away_team_id, row.away_team_name, row.competition_code),
          };
          this.inMemoryMatches.set(normalizedRow.provider_id || normalizedRow.id, normalizedRow);
        }
        fetchedAnyMatches = true;
      }
      this.markPreloadedKeys(refBatches[i].map(r => `ref:${r.toLowerCase()}`));
    }

    for (let i = 0; i < oddsResults.length; i++) {
      const res = oddsResults[i];
      if (!res.error && res.data && res.data.length > 0) {
        for (const o of res.data) {
          const uniqueKey = `${o.match_id}:${o.bookmaker}:${o.market_code}:${o.source}`;
          this.inMemoryOdds.set(uniqueKey, o);
        }
        fetchedAnyOdds = true;
      }
      this.markPreloadedKeys(oddsBatches[i].map(id => `odds:${id}`));
    }

    if (needPromoted && !promResult.error && promResult.data) {
      for (const r of promResult.data) {
        if (r.id) this.promotedTeamIds.add(this.canonicalizeTeamId(r.id));
      }
      this.markPreloadedKeys(['teams:promoted']);
    }

    if (fetchedAnyMatches) {
      this.rebuildTeamCounts();
    }
    if (fetchedAnyOdds) {
      this.rebuildOddsIndex();
    }

    await preloadSupplementalRemoteContext();
  }

  /**
   * Targeted single-match lookup by `id` or `provider_id` (avoids scanning full matches table).
   */
  async getMatchById(id: string): Promise<StoredMatch | null> {
    if (!id) return null;
    const cleanId = id.trim();
    if (!cleanId) return null;

    if (isSupabaseConfigured && supabase) {
      try {
        const { data, error } = await supabase
          .from('matches')
          .select(MATCH_COLUMNS)
          .or(`id.eq.${cleanId},provider_id.eq.${cleanId}`)
          .limit(1);

        if (!error && Array.isArray(data) && data.length > 0) {
          const row = data[0] as StoredMatch;
          const normalizedRow: StoredMatch = {
            ...row,
            home_team_id: this.canonicalizeTeamId(row.home_team_id, row.home_team_name, row.competition_code),
            away_team_id: this.canonicalizeTeamId(row.away_team_id, row.away_team_name, row.competition_code),
          };
          this.inMemoryMatches.set(normalizedRow.provider_id || normalizedRow.id, normalizedRow);
          return normalizedRow;
        }
      } catch (err) {
        if (isProductionRuntime()) {
          throw err;
        }
      }
    }

    this.ensureHydratedFromDbSync();
    return (
      this.inMemoryMatches.get(cleanId) ||
      Array.from(this.inMemoryMatches.values()).find(m => m.id === cleanId || m.provider_id === cleanId) ||
      null
    );
  }

  private rebuildTeamCounts() {
    this.teamMatchCounts.clear();
    this.teamMatchesIndex.clear();
    this.normNameMatchesIndex.clear();
    this.refereeMatchesIndex.clear();
    this.leagueMatchesIndex.clear();
    this.leagueSeasonCardsAvgIndex.clear();
    this.teamStatsMemo.clear();

    const seasonCardsAccum = new Map<string, { sum: number; count: number }>();

    const addToBucket = (map: Map<string, StoredMatch[]>, key: string, match: StoredMatch) => {
      if (!key) return;
      let bucket = map.get(key);
      if (!bucket) {
        bucket = [];
        map.set(key, bucket);
      }
      bucket.push(match);
    };

    for (const match of Array.from(this.inMemoryMatches.values())) {
      const homeId = this.canonicalizeTeamId(match.home_team_id, match.home_team_name, match.competition_code);
      const awayId = this.canonicalizeTeamId(match.away_team_id, match.away_team_name, match.competition_code);
      const canonComp = getCanonicalLeagueKey(match.competition_code) || (match.competition_code || '').toUpperCase();

      if (match.is_playoff !== 1 && (match.status === 'FINISHED' || match.home_score !== null)) {
        this.teamMatchCounts.set(homeId, (this.teamMatchCounts.get(homeId) || 0) + 1);
        this.teamMatchCounts.set(awayId, (this.teamMatchCounts.get(awayId) || 0) + 1);

        if (canonComp) {
          addToBucket(this.leagueMatchesIndex, canonComp, match);
          const hy = match.home_yellow_cards;
          const ay = match.away_yellow_cards;
          if (typeof hy === 'number' && typeof ay === 'number' && !isNaN(hy) && !isNaN(ay)) {
            const tc = hy + ay + (match.home_red_cards ?? 0) + (match.away_red_cards ?? 0);
            const sKey = `${canonComp}|${match.season || ''}`;
            const curS = seasonCardsAccum.get(sKey) || { sum: 0, count: 0 };
            curS.sum += tc;
            curS.count++;
            seasonCardsAccum.set(sKey, curS);

            const allKey = `${canonComp}|ALL`;
            const curAll = seasonCardsAccum.get(allKey) || { sum: 0, count: 0 };
            curAll.sum += tc;
            curAll.count++;
            seasonCardsAccum.set(allKey, curAll);
          }
        }
      }

      addToBucket(this.teamMatchesIndex, homeId, match);
      if (match.home_team_id && match.home_team_id !== homeId) {
        addToBucket(this.teamMatchesIndex, match.home_team_id, match);
      }
      if (awayId !== homeId) {
        addToBucket(this.teamMatchesIndex, awayId, match);
      }
      if (match.away_team_id && match.away_team_id !== awayId && match.away_team_id !== homeId) {
        addToBucket(this.teamMatchesIndex, match.away_team_id, match);
      }

      if (!CANONICAL_TEAMS[homeId] && match.home_team_name) {
        addToBucket(this.normNameMatchesIndex, normalizeTeamLookupKey(match.home_team_name), match);
      }
      if (!CANONICAL_TEAMS[awayId] && match.away_team_name) {
        addToBucket(this.normNameMatchesIndex, normalizeTeamLookupKey(match.away_team_name), match);
      }

      if (match.referee && match.referee.trim()) {
        addToBucket(this.refereeMatchesIndex, match.referee.trim().toLowerCase(), match);
      }
    }

    for (const [k, acc] of Array.from(seasonCardsAccum.entries())) {
      if (acc.count >= 8) {
        this.leagueSeasonCardsAvgIndex.set(k, acc.sum / acc.count);
      }
    }

    const descByKickoff = (a: StoredMatch, b: StoredMatch) =>
      (this.getKickoffMs(b) || 0) - (this.getKickoffMs(a) || 0);

    for (const bucket of Array.from(this.teamMatchesIndex.values())) {
      if (bucket.length > 1) bucket.sort(descByKickoff);
    }
    for (const bucket of Array.from(this.normNameMatchesIndex.values())) {
      if (bucket.length > 1) bucket.sort(descByKickoff);
    }
    for (const bucket of Array.from(this.refereeMatchesIndex.values())) {
      if (bucket.length > 1) bucket.sort(descByKickoff);
    }
    for (const bucket of Array.from(this.leagueMatchesIndex.values())) {
      if (bucket.length > 1) bucket.sort(descByKickoff);
    }
  }

  private getSeasonalLeagueAvgTotalCards(
    competitionCode: string,
    season?: string | null,
    fallbackTotalCards: number = 4.1
  ): number {
    if (this.leagueMatchesIndex.size === 0 && this.inMemoryMatches.size > 0) {
      this.rebuildTeamCounts();
    }
    const canonComp = getCanonicalLeagueKey(competitionCode) || (competitionCode || '').toUpperCase();
    if (season) {
      const sAvg = this.leagueSeasonCardsAvgIndex.get(`${canonComp}|${season}`);
      if (typeof sAvg === 'number' && sAvg > 0) return sAvg;
    }
    const cfgAvg = getLeagueCalibratedConfig(canonComp)?.cards?.avgTotalCards;
    if (typeof cfgAvg === 'number' && cfgAvg > 0) return cfgAvg;
    const allAvg = this.leagueSeasonCardsAvgIndex.get(`${canonComp}|ALL`);
    if (typeof allAvg === 'number' && allAvg > 0) return allAvg;
    return fallbackTotalCards > 0 ? fallbackTotalCards : 4.1;
  }

  private getSeasonalLeagueAvgTeamCards(
    competitionCode: string,
    season?: string | null,
    fallbackTotalCards: number = 4.1
  ): number {
    return Math.max(0.8, this.getSeasonalLeagueAvgTotalCards(competitionCode, season, fallbackTotalCards) / 2);
  }

  clearPreloadCache() {
    this.getPreloadCache().clear();
    this.teamStatsMemo.clear();
  }

  recordUnmatchedName(name: string) {
    if (name && typeof name === 'string' && name.trim()) {
      this.unmatchedNamesSet.add(name.trim());
    }
  }

  getUnmatchedNames(): string[] {
    return Array.from(this.unmatchedNamesSet).sort();
  }

  clearUnmatchedNames() {
    this.unmatchedNamesSet.clear();
  }

  recordUnmappedFixtureName(rawName: string, provider: string) {
    if (rawName && typeof rawName === 'string' && rawName.trim()) {
      const clean = rawName.trim();
      this.unmappedFixtureNamesMap.set(`${clean.toLowerCase()}:${provider.toLowerCase()}`, {
        name: clean,
        provider,
      });
    }
  }

  getUnmappedFixtureNames(): { name: string; provider: string }[] {
    return Array.from(this.unmappedFixtureNamesMap.values()).sort((a, b) => a.name.localeCompare(b.name));
  }

  clearUnmappedFixtureNames() {
    this.unmappedFixtureNamesMap.clear();
  }

  recordUnresolvedTeam(rawName: string, provider: string = 'matches-store') {
    recordUnresolvedTeam(rawName, provider);
  }

  getUnresolvedTeams(): UnresolvedTeamLogEntry[] {
    return getUnresolvedTeamsLog();
  }

  clearUnresolvedTeams() {
    clearUnresolvedTeamsLog();
  }

  getTeamMatchCountSync(teamIdOrName: string): number {
    this.ensureHydratedFromDbSync();
    const { canonicalId } = this.resolveCanonicalAndAliases(teamIdOrName);
    return this.teamMatchCounts.get(canonicalId) || 0;
  }

  private mergeStoredMatchFields(existing: StoredMatch | undefined, incoming: StoredMatch): StoredMatch {
    if (!existing) {
      return {
        ...incoming,
        kickoff_date: incoming.kickoff_date || (incoming.kickoff_time ? incoming.kickoff_time.slice(0, 10) : null),
      };
    }

    const pickNum = (inc: number | null | undefined, ext: number | null | undefined): number | null => {
      if (typeof inc === 'number' && !Number.isNaN(inc)) return inc;
      if (typeof ext === 'number' && !Number.isNaN(ext)) return ext;
      return null;
    };

    const incomingFinished =
      incoming.status === 'FINISHED' &&
      typeof incoming.home_score === 'number' &&
      typeof incoming.away_score === 'number';
    const existingFinished =
      existing.status === 'FINISHED' &&
      typeof existing.home_score === 'number' &&
      typeof existing.away_score === 'number';

    const homeScore = incomingFinished
      ? incoming.home_score
      : pickNum(incoming.home_score, existing.home_score);
    const awayScore = incomingFinished
      ? incoming.away_score
      : pickNum(incoming.away_score, existing.away_score);

    const status = incomingFinished || existingFinished ? 'FINISHED' : (incoming.status || existing.status);
    const result =
      typeof homeScore === 'number' && typeof awayScore === 'number'
        ? (homeScore > awayScore ? 'H' : homeScore === awayScore ? 'D' : 'A')
        : (incoming.result || existing.result || null);

    const isCsvIncoming = String(incoming.source || '').includes('football-data.co.uk');
    const isCsvExisting = String(existing.source || '').includes('football-data.co.uk');

    return {
      ...existing,
      ...incoming,
      id: existing.id,
      provider_id: existing.provider_id,
      competition_code: existing.competition_code || incoming.competition_code,
      season: existing.season || incoming.season,
      matchday: pickNum(incoming.matchday, existing.matchday),
      home_team_id: incoming.home_team_id || existing.home_team_id,
      away_team_id: incoming.away_team_id || existing.away_team_id,
      home_team_name: existing.home_team_name || incoming.home_team_name,
      away_team_name: existing.away_team_name || incoming.away_team_name,
      kickoff_time: incoming.kickoff_time || existing.kickoff_time,
      kickoff_date:
        incoming.kickoff_date ||
        existing.kickoff_date ||
        (incoming.kickoff_time ? incoming.kickoff_time.slice(0, 10) : null) ||
        (existing.kickoff_time ? existing.kickoff_time.slice(0, 10) : null),
      status,
      home_score: homeScore,
      away_score: awayScore,
      home_half_time_score: pickNum(incoming.home_half_time_score, existing.home_half_time_score),
      away_half_time_score: pickNum(incoming.away_half_time_score, existing.away_half_time_score),
      home_corners: pickNum(incoming.home_corners, existing.home_corners),
      away_corners: pickNum(incoming.away_corners, existing.away_corners),
      home_first_half_corners: pickNum(incoming.home_first_half_corners, existing.home_first_half_corners),
      away_first_half_corners: pickNum(incoming.away_first_half_corners, existing.away_first_half_corners),
      home_yellow_cards: pickNum(incoming.home_yellow_cards, existing.home_yellow_cards),
      away_yellow_cards: pickNum(incoming.away_yellow_cards, existing.away_yellow_cards),
      home_red_cards: pickNum(incoming.home_red_cards, existing.home_red_cards),
      away_red_cards: pickNum(incoming.away_red_cards, existing.away_red_cards),
      home_shots: pickNum(incoming.home_shots, existing.home_shots),
      away_shots: pickNum(incoming.away_shots, existing.away_shots),
      home_shots_on_target: pickNum(incoming.home_shots_on_target, existing.home_shots_on_target),
      away_shots_on_target: pickNum(incoming.away_shots_on_target, existing.away_shots_on_target),
      home_fouls: pickNum(incoming.home_fouls, existing.home_fouls),
      away_fouls: pickNum(incoming.away_fouls, existing.away_fouls),
      referee:
        incoming.referee && incoming.referee.trim()
          ? incoming.referee.trim()
          : existing.referee || null,
      result,
      tournament: incoming.tournament ?? existing.tournament ?? null,
      is_playoff: pickNum(incoming.is_playoff, existing.is_playoff),
      source: isCsvExisting && !isCsvIncoming ? existing.source : (incoming.source || existing.source),
    };
  }

  private compositeMatchKey(m: Pick<StoredMatch, 'kickoff_date' | 'kickoff_time' | 'home_team_id' | 'away_team_id'>): string | null {
    const kDate = m.kickoff_date || (m.kickoff_time ? m.kickoff_time.slice(0, 10) : '');
    if (!kDate || !m.home_team_id || !m.away_team_id) return null;
    const hId = this.canonicalizeTeamId(m.home_team_id);
    const aId = this.canonicalizeTeamId(m.away_team_id);
    return `${kDate}|${hId}|${aId}`;
  }

  /**
   * Upsert matches and optional odds snapshots.
   * Deduplicates across both provider_id AND (kickoff_date, home_team_id, away_team_id)
   * while preserving existing CSV stats (corners/cards/shots/HT/referee) when API rows lack them.
   */
  async upsertMatches(
    matches: StoredMatch[],
    oddsSnapshots?: StoredOddsSnapshot[]
  ): Promise<{ fetched: number; inserted: number; errors?: string[] }> {
    const fetched = matches.length;
    let inserted = 0;
    const errors: string[] = [];

    const isProduction = isProductionRuntime();

    // 1. Strict production check: Fail loudly if Supabase is unconfigured in production
    if (isProduction && (!isSupabaseConfigured || !supabase)) {
      throw new Error(
        '[MatchesStore] Fatal: Supabase persistence is strictly required in production environment, but Supabase credentials (NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY/NEXT_PUBLIC_SUPABASE_ANON_KEY) are not configured.'
      );
    }

    this.ensureHydratedFromDbSync();

    // 1b. Normalize & deduplicate incoming batch before persistence
    const normalizedByPid = new Map<string, StoredMatch>();
    const normalizedByComposite = new Map<string, StoredMatch>();
    for (const raw of matches) {
      const candidate: StoredMatch = {
        ...raw,
        home_team_id: this.canonicalizeTeamId(raw.home_team_id, raw.home_team_name, raw.competition_code),
        away_team_id: this.canonicalizeTeamId(raw.away_team_id, raw.away_team_name, raw.competition_code),
        kickoff_date: raw.kickoff_date || (raw.kickoff_time ? raw.kickoff_time.slice(0, 10) : null),
      };
      const compKey = this.compositeMatchKey(candidate);
      const prev = normalizedByPid.get(candidate.provider_id) || (compKey ? normalizedByComposite.get(compKey) : undefined);
      const merged = this.mergeStoredMatchFields(prev, candidate);
      normalizedByPid.set(merged.provider_id, merged);
      if (compKey) normalizedByComposite.set(compKey, merged);
    }
    let normalizedMatches: StoredMatch[] = Array.from(normalizedByPid.values());

    // Build existing in-memory composite index so in-memory updates also stay duplicate-free
    const inMemCompositeToPid = new Map<string, string>();
    for (const existing of Array.from(this.inMemoryMatches.values())) {
      const ck = this.compositeMatchKey(existing);
      if (ck && !inMemCompositeToPid.has(ck)) {
        inMemCompositeToPid.set(ck, existing.provider_id);
      }
    }

    const rawOddsToPrepare: StoredOddsSnapshot[] = [];
    const preparedInitialOdds = oddsSnapshots && oddsSnapshots.length > 0
      ? this.prepareAndValidateOddsSnapshots(oddsSnapshots, 'football-data.co.uk', 'csv_pre_match')
      : { validRows: [] as Array<StoredOddsSnapshot & { id: string }>, invalidRows: [] as OddsSnapshotInvalidRow[] };
    for (const normalizedSnap of preparedInitialOdds.validRows) {
      rawOddsToPrepare.push(normalizedSnap);
      const uniqueKey = `${normalizedSnap.match_id}:${normalizedSnap.bookmaker}:${normalizedSnap.market_code}:${normalizedSnap.source}`;
      this.inMemoryOdds.set(uniqueKey, normalizedSnap);
    }
    if (preparedInitialOdds.validRows.length > 0) {
      this.rebuildOddsIndex();
    }
    const normalizedOddsSnapshots: Array<StoredOddsSnapshot & { id: string }> = preparedInitialOdds.validRows.slice();
    if (preparedInitialOdds.invalidRows.length > 0) {
      await this.logInvalidOddsSnapshotRows(preparedInitialOdds.invalidRows, 0, 'upsertMatches:validation');
      errors.push(`Skipped ${preparedInitialOdds.invalidRows.length} invalid odds snapshots before upsert`);
    }

    // 3. Merge with existing DB rows & persist to Supabase / SQLite when configured
    if (isSupabaseConfigured && supabase && normalizedMatches.length > 0) {
      try {
        const existingByPid = new Map<string, StoredMatch>();
        const existingByComposite = new Map<string, StoredMatch>();

        const uniqueDates = Array.from(
          new Set(
            normalizedMatches
              .map(m => m.kickoff_date)
              .filter((d): d is string => Boolean(d))
          )
        );
        const selectCols =
          'id, provider_id, competition_code, season, matchday, home_team_id, away_team_id, home_team_name, away_team_name, kickoff_time, kickoff_date, status, home_score, away_score, home_half_time_score, away_half_time_score, home_corners, away_corners, home_first_half_corners, away_first_half_corners, home_yellow_cards, away_yellow_cards, home_red_cards, away_red_cards, home_shots, away_shots, home_shots_on_target, away_shots_on_target, home_fouls, away_fouls, referee, result, tournament, is_playoff, source';

        for (const dateBatch of chunkArray(uniqueDates, 25)) {
          const { data: existingRows } = await fetchAllRows<StoredMatch>((from, to) =>
            supabase
              .from('matches')
              .select(selectCols)
              .in('kickoff_date', dateBatch)
              .order('id', { ascending: true })
              .range(from, to)
          );
          for (const row of existingRows || []) {
            existingByPid.set(row.provider_id, row);
            const ck = this.compositeMatchKey(row);
            if (ck && !existingByComposite.has(ck)) {
              existingByComposite.set(ck, row);
            }
          }
        }

        const pidRemap = new Map<string, string>();
        normalizedMatches = normalizedMatches.map(m => {
          const ck = this.compositeMatchKey(m);
          const existing = existingByPid.get(m.provider_id) || (ck ? existingByComposite.get(ck) : undefined);
          if (!existing) return m;
          const merged = this.mergeStoredMatchFields(existing, m);
          if (merged.provider_id !== m.provider_id) {
            pidRemap.set(m.provider_id, merged.provider_id);
          }
          return merged;
        });

        // Deduplicate once more in case two incoming rows mapped to the same existing row
        const finalDedup = new Map<string, StoredMatch>();
        for (const m of normalizedMatches) {
          const prev = finalDedup.get(m.provider_id);
          finalDedup.set(m.provider_id, prev ? this.mergeStoredMatchFields(prev, m) : m);
        }
        normalizedMatches = Array.from(finalDedup.values());

        let dedupedOddsSnapshots = normalizedOddsSnapshots;
        if (pidRemap.size > 0 && normalizedOddsSnapshots.length > 0) {
          const remapDedup = new Map<string, StoredOddsSnapshot & { id: string }>();
          for (let idx = 0; idx < normalizedOddsSnapshots.length; idx++) {
            const snap = normalizedOddsSnapshots[idx];
            const remapped = pidRemap.get(snap.match_id);
            if (remapped) {
              snap.match_id = remapped;
              snap.id = buildOddsSnapshotUuid({
                match_id: snap.match_id,
                market_code: snap.market_code,
                selection: snap.selection,
                bookmaker: snap.bookmaker,
                source: snap.source,
              });
            }
            const uniqueKey = `${snap.match_id}:${snap.bookmaker}:${snap.market_code}:${snap.source}`;
            remapDedup.set(uniqueKey, snap);
          }
          dedupedOddsSnapshots = Array.from(remapDedup.values());
        }

        // Step 3a: Create canonical teams rows first so foreign keys home_team_id and away_team_id can NEVER fail.
        const teamMap = new Map<string, {
          id: string;
          name: string;
          short_name: string;
          competition_code: string;
          tla: string | null;
          attack_rating: number | null;
          defense_rating: number | null;
          corner_attack_rating: number | null;
          discipline_rating: number | null;
          sample_matches: number | null;
          is_promoted: number;
        }>();

        for (const m of normalizedMatches) {
          const homeId = m.home_team_id;
          const awayId = m.away_team_id;
          if (!teamMap.has(homeId)) {
            const isHomePromoted = PROMOTED_BRAZIL_2026_IDS.has(homeId) || this.promotedTeamIds.has(homeId);
            if (isHomePromoted) this.promotedTeamIds.add(homeId);
            teamMap.set(homeId, {
              id: homeId,
              name: m.home_team_name,
              short_name: displayName(m.home_team_name),
              competition_code: m.competition_code,
              tla: null,
              attack_rating: null,
              defense_rating: null,
              corner_attack_rating: null,
              discipline_rating: null,
              sample_matches: null,
              is_promoted: isHomePromoted ? 1 : 0,
            });
          }

          if (!teamMap.has(awayId)) {
            const isAwayPromoted = PROMOTED_BRAZIL_2026_IDS.has(awayId) || this.promotedTeamIds.has(awayId);
            if (isAwayPromoted) this.promotedTeamIds.add(awayId);
            teamMap.set(awayId, {
              id: awayId,
              name: m.away_team_name,
              short_name: displayName(m.away_team_name),
              competition_code: m.competition_code,
              tla: null,
              attack_rating: null,
              defense_rating: null,
              corner_attack_rating: null,
              discipline_rating: null,
              sample_matches: null,
              is_promoted: isAwayPromoted ? 1 : 0,
            });
          }
        }

        const teamsToInsert = Array.from(teamMap.values());
        if (teamsToInsert.length > 0) {
          for (const teamBatch of chunkArray(teamsToInsert, 500)) {
            const { error: teamErr } = await supabase.from('teams').upsert(teamBatch, { onConflict: 'id' });
            if (teamErr) {
              console.error('[MatchesStore] Supabase teams upsert error:', teamErr.message);
              if (isProduction) {
                throw new Error(`[MatchesStore] Fatal: Teams upsert to Supabase failed: ${teamErr.message}`);
              }
              errors.push(`Teams upsert error: ${teamErr.message}`);
            }
          }
        }

        // Step 3b: Upsert matches in chunks of 500
        const chunkSize = 500;
        for (let i = 0; i < normalizedMatches.length; i += chunkSize) {
          const chunk = normalizedMatches.slice(i, i + chunkSize);
          const { error: matchErr } = await supabase.from('matches').upsert(chunk, { onConflict: 'provider_id' });
          if (matchErr) {
            console.error('[MatchesStore] Supabase matches chunk upsert error:', matchErr.message);
            if (isProduction) {
              throw new Error(`[MatchesStore] Fatal: Matches upsert to Supabase failed: ${matchErr.message}`);
            }
            errors.push(matchErr.message);
          }
        }

        // Step 3c: Upsert only changed/new odds snapshots with deterministic UUID v5 IDs and row-level isolation
        if (dedupedOddsSnapshots.length > 0) {
          const { changedRows } = await this.filterChangedOddsSnapshots(dedupedOddsSnapshots);
          if (changedRows.length > 0) {
            const oddsPersist = await this.upsertOddsSnapshotBatchWithIsolation(
              changedRows,
              'upsertMatches:odds_snapshots'
            );
            if (oddsPersist.failedRows.length > 0) {
              await this.logInvalidOddsSnapshotRows(
                oddsPersist.failedRows,
                oddsPersist.saved,
                'upsertMatches:db_isolation'
              );
              errors.push(`Skipped ${oddsPersist.failedRows.length} failed odds snapshots (${oddsPersist.saved} saved)`);
            }
            if (oddsPersist.fatalError) {
              console.warn('[MatchesStore] Supabase odds snapshot upsert warning:', oddsPersist.fatalError);
              if (isProduction) {
                throw new Error(`[MatchesStore] Fatal: Odds snapshots upsert to Supabase failed: ${oddsPersist.fatalError}`);
              }
              errors.push(oddsPersist.fatalError);
            }
          }
        }
      } catch (err: any) {
        console.error('[MatchesStore] Supabase persistence error:', err?.message || err);
        if (isProduction) {
          throw err instanceof Error ? err : new Error(`[MatchesStore] Fatal: Supabase persistence failed: ${err}`);
        }
        errors.push(err?.message || 'Supabase persistence error');
      }
    } else if (!isProduction) {
      console.log(`[MatchesStore Sandbox Output] Processed ${matches.length} matches and ${oddsSnapshots?.length || 0} odds snapshots into in-memory sandbox store.`);
    }

    // 2. Update in-memory store with merged, duplicate-free records
    for (const m of normalizedMatches) {
      const ck = this.compositeMatchKey(m);
      const memExistingPid = this.inMemoryMatches.has(m.provider_id)
        ? m.provider_id
        : (ck ? inMemCompositeToPid.get(ck) : undefined);
      const existing = memExistingPid ? this.inMemoryMatches.get(memExistingPid) : undefined;
      const merged = this.mergeStoredMatchFields(existing, m);
      this.inMemoryMatches.set(merged.provider_id, merged);
      if (ck) inMemCompositeToPid.set(ck, merged.provider_id);
      inserted++;
    }
    this.rebuildTeamCounts();

    if (typeof window === 'undefined' && !isProduction) {
      try {
        const db = getLocalDatabase();
        if (db) {
          const countRow = db.prepare('SELECT COUNT(*) as c FROM matches').get() as { c: number } | undefined;
          if (typeof countRow?.c === 'number') {
            (globalThis as any).__calibrall_hydrated_db_count = countRow.c;
          }
        }
      } catch (_) {}
    }

    return { fetched, inserted, errors: errors.length > 0 ? errors : undefined };
  }

  /**
   * Get matches for a competition and optional season.
   * Reads from Supabase if configured, falling back to in-memory store in sandbox mode.
   */
  async getMatches(competitionCode?: string, season?: string): Promise<StoredMatch[]> {
    const isProduction = isProductionRuntime();

    if (isProduction && (!isSupabaseConfigured || !supabase)) {
      throw new Error('[MatchesStore] Fatal: Supabase persistence is strictly required in production.');
    }

    if (isSupabaseConfigured && supabase) {
      try {
        const { data, error } = await fetchAllRows<StoredMatch>((from, to) => {
          let query = supabase
            .from('matches')
            .select(MATCH_COLUMNS)
            .order('kickoff_time', { ascending: false })
            .order('id', { ascending: true })
            .range(from, to);

          if (competitionCode && competitionCode !== 'ALL') {
            query = query.eq('competition_code', competitionCode.toUpperCase());
          }
          if (season && season !== 'ALL') {
            query = query.eq('season', season);
          }
          return query;
        });

        if (error) {
          if (isProduction) {
            throw new Error(`[MatchesStore] Fatal: Failed to read matches from Supabase in production: ${error.message}`);
          }
          console.error('[MatchesStore] Failed to read from Supabase matches:', error.message);
        } else if (data) {
          if (isProduction || data.length > 0) {
            return data;
          }
        }
      } catch (e: any) {
        if (isProduction) throw e;
        console.error('[MatchesStore] Failed to read from Supabase matches:', e?.message || e);
      }
    }

    // Non-production sandbox fallback only
    this.ensureHydratedFromDbSync();
    let results = Array.from(this.inMemoryMatches.values());
    if (competitionCode && competitionCode !== 'ALL') {
      results = results.filter(m => m.competition_code.toUpperCase() === competitionCode.toUpperCase());
    }
    if (season && season !== 'ALL') {
      results = results.filter(m => m.season === season);
    }
    return results.sort((a, b) => new Date(b.kickoff_time).getTime() - new Date(a.kickoff_time).getTime());
  }

  /**
   * Returns genuine finished match count for a team directly from stored DB matches.
   */
  async getTeamMatchCount(teamIdOrName: string): Promise<number> {
    this.ensureHydratedFromDbSync();
    const { canonicalId, idVariants } = this.resolveCanonicalAndAliases(teamIdOrName);

    const memCount = this.teamMatchCounts.get(canonicalId) || 0;
    if (memCount > 0) return memCount;

    if (isSupabaseConfigured && supabase) {
      try {
        const orFilter = Array.from(idVariants)
          .flatMap(id => [`home_team_id.eq.${id}`, `away_team_id.eq.${id}`])
          .join(',');
        const { count, error } = await supabase
          .from('matches')
          .select('id', { count: 'exact', head: true })
          .or(orFilter)
          .eq('status', 'FINISHED');
        if (!error && typeof count === 'number') {
          return count;
        }
      } catch {
        // ignore
      }
    }

    return 0;
  }

  /**
   * Defines "history" as team form:
   * Computes from stored matches:
   * - last 5 and last 10 results with scores, opponents, and dates
   * - goals for and against
   * - home and away splits
   * - days since last match
   * - time-decayed attack and defence strengths (with promoted Bayesian shrinkage)
   */
  async getTeamHistoryAndForm(
    teamIdOrName: string | { id?: string; name?: string },
    asOfDate?: string,
    competitionCodeHint?: string
  ): Promise<TeamHistoryAndForm> {
    this.ensureHydratedFromDbSync();
    const { canonicalId, teamName, normName, idVariants } = this.resolveCanonicalAndAliases(
      teamIdOrName,
      competitionCodeHint
    );

    let candidateMatches: StoredMatch[] = Array.from(this.inMemoryMatches.values()).filter(m => {
      if (m.source === 'championshipMatchArchive:historical') return false;
      return this.matchSideForTeam(m, idVariants, normName) !== null;
    });

    const useRemoteSupabase = isProductionRuntime() || persistenceBackendInfo().isRemoteSupabase;
    if ((useRemoteSupabase || candidateMatches.length === 0) && isSupabaseConfigured && supabase) {
      try {
        const orFilter = Array.from(idVariants)
          .flatMap(id => [`home_team_id.eq.${id}`, `away_team_id.eq.${id}`])
          .join(',');
        const { data, error } = await fetchAllRows<StoredMatch>((from, to) =>
          supabase
            .from('matches')
            .select(MATCH_COLUMNS)
            .or(orFilter)
            .order('kickoff_time', { ascending: false })
            .order('id', { ascending: true })
            .range(from, to)
        );
        if (!error && data && data.length > 0) {
          candidateMatches = data;
          for (const row of data) {
            const normalizedRow: StoredMatch = {
              ...row,
              home_team_id: this.canonicalizeTeamId(row.home_team_id, row.home_team_name, row.competition_code),
              away_team_id: this.canonicalizeTeamId(row.away_team_id, row.away_team_name, row.competition_code),
            };
            this.inMemoryMatches.set(normalizedRow.provider_id || normalizedRow.id, normalizedRow);
          }
          this.rebuildTeamCounts();
        }
      } catch (err) {
        if (isProductionRuntime()) {
          throw err;
        }
        console.warn('[MatchesStore] Supabase getTeamHistoryAndForm error:', err);
      }
    }

    // Filter to regular-season finished matches with scores, respecting asOfDate if provided
    const finished = candidateMatches.filter(m => {
      if (m.is_playoff === 1) return false;
      if (m.home_score === null || m.away_score === null || isNaN(m.home_score) || isNaN(m.away_score)) return false;
      const isFinished = m.status === 'FINISHED' || m.status === 'IN_PLAY';
      if (!isFinished && m.home_score === null) return false;
      if (asOfDate && m.kickoff_time > asOfDate) return false;
      return true;
    }).sort((a, b) => new Date(b.kickoff_time).getTime() - new Date(a.kickoff_time).getTime());

    // Map to FormMatchRecord: Compute W/D/L strictly from score (0-0 is D).
    const formMatches: FormMatchRecord[] = finished.map(m => {
      const side = this.matchSideForTeam(m, idVariants, normName);
      const isHome = side === 'home';

      const teamScore = isHome ? m.home_score! : m.away_score!;
      const opponentScore = isHome ? m.away_score! : m.home_score!;
      const opponentName = isHome ? m.away_team_name : m.home_team_name;
      const opponentId = isHome ? m.away_team_id : m.home_team_id;

      // Compute W/D/L strictly from score
      let result: 'W' | 'D' | 'L';
      if (teamScore > opponentScore) {
        result = 'W';
      } else if (teamScore === opponentScore) {
        result = 'D'; // a 0-0 is strictly a D
      } else {
        result = 'L';
      }

      return {
        id: m.id,
        provider_id: m.provider_id,
        date: m.kickoff_time,
        opponentName,
        opponentId,
        isHome,
        teamScore,
        opponentScore,
        result,
        competitionCode: m.competition_code,
      };
    });

    const computeMetrics = (matches: FormMatchRecord[]): SplitMetrics => {
      let wins = 0;
      let draws = 0;
      let losses = 0;
      let goalsFor = 0;
      let goalsAgainst = 0;
      let cleanSheets = 0;
      let failedToScore = 0;

      for (const m of matches) {
        goalsFor += m.teamScore;
        goalsAgainst += m.opponentScore;
        if (m.result === 'W') wins++;
        else if (m.result === 'D') draws++;
        else losses++;

        if (m.opponentScore === 0) cleanSheets++;
        if (m.teamScore === 0) failedToScore++;
      }

      const matchesCount = matches.length;
      const points = wins * 3 + draws * 1;
      const ppg = matchesCount > 0 ? Number((points / matchesCount).toFixed(2)) : 0;
      const goalDifference = goalsFor - goalsAgainst;

      return {
        matchesCount,
        wins,
        draws,
        losses,
        goalsFor,
        goalsAgainst,
        goalDifference,
        cleanSheets,
        failedToScore,
        points,
        ppg,
      };
    };

    // Last 5 sorted strictly by date descending
    const last5Matches = formMatches.slice(0, 5);
    const last10Matches = formMatches.slice(0, 10);
    const homeMatches = formMatches.filter(m => m.isHome);
    const awayMatches = formMatches.filter(m => !m.isHome);

    const last5 = {
      matches: last5Matches,
      formString: last5Matches.map(m => m.result).join('-') || 'N/A',
      metrics: computeMetrics(last5Matches),
    };

    const last10 = {
      matches: last10Matches,
      formString: last10Matches.map(m => m.result).join('-') || 'N/A',
      metrics: computeMetrics(last10Matches),
    };

    const homeSplit = computeMetrics(homeMatches);
    const awaySplit = computeMetrics(awayMatches);

    // Days since last match & Stale Data Guard:
    // Use the team's last scheduled match as the reference date (international break safe)
    let daysSinceLastMatch: number | null = null;
    let lastMatchDate: string | null = null;
    let lastScheduledMatchDate: string | null = null;
    let daysSinceLastScheduledMatch: number | null = null;
    let isStale = false;
    let staleReason: string | undefined = undefined;
    const formattedTeamName = (displayName(teamName) || teamName).replace(/^[a-z]/, c => c.toUpperCase());

    if (formMatches.length > 0) {
      lastMatchDate = formMatches[0].date;
      const refTime = asOfDate ? new Date(asOfDate).getTime() : Date.now();
      const matchTime = new Date(lastMatchDate).getTime();
      daysSinceLastMatch = Math.max(0, Math.round((refTime - matchTime) / (1000 * 60 * 60 * 24)));
      const schedRef = this.computeScheduledRecencyReference(idVariants, normName, asOfDate, lastMatchDate, candidateMatches);
      lastScheduledMatchDate = schedRef.lastScheduledMatchDate;
      daysSinceLastScheduledMatch = schedRef.daysSinceLastScheduledMatch;
      const gateDays = daysSinceLastScheduledMatch ?? daysSinceLastMatch;
      if (gateDays > 21) {
        isStale = true;
        staleReason = `Data out of date: ${formattedTeamName} last match was ${daysSinceLastMatch} ${daysSinceLastMatch === 1 ? 'day' : 'days'} ago (${formMatches.length} ${formMatches.length === 1 ? 'match' : 'matches'} stored)`;
      }
    } else {
      isStale = true;
      staleReason = `Data out of date: ${formattedTeamName} has 0 matches stored in database (needs history backfill)`;
    }

    // Ratings & Uncertainty:
    // Rule: Remove hard clamps (0.60 and 0.65) or report when a rating is clamped,
    // and use the league prior with a wide uncertainty when there are fewer than 10 recent matches.
    const primaryCompCode = formMatches[0]?.competitionCode;
    const compCfg = getLeagueCalibratedConfig(primaryCompCode);
    const baseGoalsPerMatch = compCfg ? compCfg.goals.avgGoals / 2 : 1.29;
    let timeDecayedAttackRating: number;
    let timeDecayedDefenseRating: number;
    let isRatingClamped = false;
    let clampedReason: string | undefined = undefined;
    let isUsingLeaguePrior = false;
    let uncertaintyScore = 0.12;
    let uncertaintyLevel: 'WIDE' | 'STANDARD' = 'STANDARD';

    if (formMatches.length < 10) {
      // Fewer than 10 recent matches: Use league prior (1.00) with wide uncertainty
      isUsingLeaguePrior = true;
      uncertaintyScore = 0.35; // Wide uncertainty (±35%)
      uncertaintyLevel = 'WIDE';
      timeDecayedAttackRating = 1.00;
      timeDecayedDefenseRating = 1.00;
    } else {
      // 10 or more recent matches: Exponential decay weights (~138-day half life)
      let weightSum = 0;
      let weightedGoalsScored = 0;
      let weightedGoalsConceded = 0;
      const refTime = asOfDate ? new Date(asOfDate).getTime() : Date.now();

      for (let i = 0; i < formMatches.length; i++) {
        const m = formMatches[i];
        const daysAgo = Math.max(0, (refTime - new Date(m.date).getTime()) / (1000 * 60 * 60 * 24));
        const w = Math.exp(-0.005 * daysAgo);
        weightSum += w;
        weightedGoalsScored += m.teamScore * w;
        weightedGoalsConceded += m.opponentScore * w;
      }

      if (weightSum > 0) {
        const avgScored = weightedGoalsScored / weightSum;
        const avgConceded = weightedGoalsConceded / weightSum;
        const rawAttack = avgScored / baseGoalsPerMatch;
        const rawDefense = avgConceded / baseGoalsPerMatch;

        // Hard clamps (0.60 and 0.65) removed: values like 0.45 or 0.52 are retained naturally.
        // Report if clamped to outer physical sanity limits [0.20, 2.50]
        let finalAttack = rawAttack;
        let finalDefense = rawDefense;
        if (rawAttack < 0.20 || rawAttack > 2.50 || rawDefense < 0.20 || rawDefense > 2.50) {
          isRatingClamped = true;
          clampedReason = `Rating clamped to statistical boundary [0.20, 2.50] (raw Attack: ${rawAttack.toFixed(2)}, raw Defense: ${rawDefense.toFixed(2)})`;
          finalAttack = Math.max(0.20, Math.min(2.50, rawAttack));
          finalDefense = Math.max(0.20, Math.min(2.50, rawDefense));
        }
        timeDecayedAttackRating = Number(finalAttack.toFixed(2));
        timeDecayedDefenseRating = Number(finalDefense.toFixed(2));
      } else {
        timeDecayedAttackRating = 1.00;
        timeDecayedDefenseRating = 1.00;
      }
      uncertaintyScore = 0.12;
      uncertaintyLevel = 'STANDARD';
    }

    return {
      teamId: canonicalId,
      teamName: formattedTeamName,
      storedMatchCount: formMatches.length,
      daysSinceLastMatch,
      lastMatchDate,
      lastScheduledMatchDate,
      daysSinceLastScheduledMatch,
      isStale,
      staleReason,
      last5,
      last10,
      homeSplit,
      awaySplit,
      timeDecayedAttackRating,
      timeDecayedDefenseRating,
      isRatingClamped,
      clampedReason,
      isUsingLeaguePrior,
      uncertaintyScore,
      uncertaintyLevel,
    };
  }

  /**
   * Computes time-decayed team strength parameters and staleness metrics directly from stored DB matches.
   * - < 10 matches: league prior (1.00) with wide uncertainty (0.35).
   * - Promoted clubs (e.g. Brazil Série B 2026 promotees): Bayesian shrinkage toward 1.00 (K0=18).
   */
  getTeamStatsSync(
    teamIdOrName: string | { id?: string; name?: string },
    asOfDate?: string,
    competitionCodeHint?: string
  ): DbTeamStatsSummary {
    this.ensureHydratedFromDbSync();
    const { canonicalId, teamName, normName, idVariants } = this.resolveCanonicalAndAliases(teamIdOrName, competitionCodeHint);
    const isPromoted = PROMOTED_BRAZIL_2026_IDS.has(canonicalId) || this.promotedTeamIds.has(canonicalId);

    const memoKey = `${canonicalId}|${asOfDate || ''}|${competitionCodeHint || ''}|${isPromoted ? 1 : 0}`;
    const memoHit = this.teamStatsMemo.get(memoKey);
    if (memoHit && (asOfDate || Date.now() - memoHit.computedAt < 5_000)) {
      return memoHit.stats;
    }

    const candidates = this.getCandidateMatchesForTeam(idVariants, normName);
    const matches = candidates.filter(m => {
      if (m.is_playoff === 1) return false;
      if (m.home_score === null || m.away_score === null || isNaN(m.home_score) || isNaN(m.away_score)) return false;
      if (asOfDate && m.kickoff_time > asOfDate) return false;
      if (m.source === 'championshipMatchArchive:historical') return false;
      return true;
    });

    const matchesSorted = [...matches].sort((a, b) =>
      a.kickoff_time > b.kickoff_time ? -1 : a.kickoff_time < b.kickoff_time ? 1 : 0
    );

    const inferredCompCode = competitionCodeHint || matchesSorted[0]?.competition_code;
    const compCfg = getLeagueCalibratedConfig(inferredCompCode);

    const storedMatchCount = matchesSorted.length;
    const formattedTeamName = (displayName({ name: teamName }) || teamName).replace(/^[a-z]/, c => c.toUpperCase());
    if (storedMatchCount === 0) {
      const emptyResult: DbTeamStatsSummary = {
        teamId: canonicalId,
        teamName: formattedTeamName,
        competitionCode: inferredCompCode,
        storedMatchCount: 0,
        lastMatchDate: null,
        daysSinceLastMatch: null,
        lastScheduledMatchDate: null,
        daysSinceLastScheduledMatch: null,
        matchesInLast120Days: 0,
        isPromoted,
        isUsingLeaguePrior: true,
        uncertaintyScore: 0.35,
        attackRating: 1.00,
        defenseRating: 1.00,
        h1AttackRating: 1.00,
        h1DefenseRating: 1.00,
        h2AttackRating: 1.00,
        h2DefenseRating: 1.00,
        halfTimeSampleCount: 0,
        cornerAttackRating: 1.00,
        cornerForRating: 1.00,
        cornerAgainstRating: 1.00,
        cornersSampleCount: 0,
        disciplineRating: 1.00,
        cardForRating: 1.00,
        cardAgainstRating: 1.00,
        cardsSampleCount: 0,
        recentForm: [],
        avgGoalsScored: 0,
        avgGoalsConceded: 0,
        recentMatchTotals: [],
        recentTeamGoals: [],
        avgYellowCards: null,
        avgRedCards: null,
        avgCardsFor: null,
        avgCardsAgainst: null,
        cardsWindowCount: 0,
        homeVenueCardedCount: 0,
        homeVenueCardedSample: 0,
        awayVenueCardedCount: 0,
        awayVenueCardedSample: 0,
        avgCornersFor: null,
        avgCornersAgainst: null,
        cornersWindowCount: 0,
        avgFoulsCommitted: null,
        avgFoulsDrawn: null,
        foulsWindowCount: 0,
      };
      this.teamStatsMemo.set(memoKey, { stats: emptyResult, computedAt: Date.now() });
      return emptyResult;
    }

    const lastMatchDate = matchesSorted[0].kickoff_time;
    const refTime = asOfDate ? new Date(asOfDate).getTime() : Date.now();
    const daysSinceLastMatch = Math.max(0, Math.round((refTime - new Date(lastMatchDate).getTime()) / (1000 * 60 * 60 * 24)));
    const {
      lastScheduledMatchDate,
      daysSinceLastScheduledMatch,
    } = this.computeScheduledRecencyReference(idVariants, normName, asOfDate, lastMatchDate, candidates);
    const window120Start = refTime - (120 * 24 * 60 * 60 * 1000);
    const matchesInLast120Days = matchesSorted.filter(m => {
      const t = new Date(m.kickoff_time).getTime();
      return t >= window120Start && t <= refTime;
    }).length;

    const recentForm: ('W' | 'D' | 'L')[] = matchesSorted.slice(0, 5).map(m => {
      const isHome = this.matchSideForTeam(m, idVariants, normName) === 'home';
      const ts = isHome ? (m.home_score ?? 0) : (m.away_score ?? 0);
      const os = isHome ? (m.away_score ?? 0) : (m.home_score ?? 0);
      return ts > os ? 'W' : ts === os ? 'D' : 'L';
    });

    const recent10Slice = matchesSorted.slice(0, 10);
    const recentMatchTotals: number[] = recent10Slice.map(m => (m.home_score ?? 0) + (m.away_score ?? 0));
    const recentTeamGoals: number[] = recent10Slice.map(m => {
      const isHome = this.matchSideForTeam(m, idVariants, normName) === 'home';
      return isHome ? (m.home_score ?? 0) : (m.away_score ?? 0);
    });
    let rawTotalFor = 0;
    let rawTotalAg = 0;
    for (const m of recent10Slice) {
      const isHome = this.matchSideForTeam(m, idVariants, normName) === 'home';
      rawTotalFor += isHome ? (m.home_score ?? 0) : (m.away_score ?? 0);
      rawTotalAg += isHome ? (m.away_score ?? 0) : (m.home_score ?? 0);
    }
    const rawAvgScored = recent10Slice.length > 0 ? Number((rawTotalFor / recent10Slice.length).toFixed(2)) : 0;
    const rawAvgConceded = recent10Slice.length > 0 ? Number((rawTotalAg / recent10Slice.length).toFixed(2)) : 0;

    // Unweighted last-10 real per-match averages for cards, corners, and fouls
    let recentYellowSum = 0;
    let recentRedSum = 0;
    let recentCardsForSum = 0;
    let recentCardsAgSum = 0;
    let recentCardsCount = 0;
    let homeVenueCardedCount = 0;
    let homeVenueCardedSample = 0;
    let awayVenueCardedCount = 0;
    let awayVenueCardedSample = 0;
    for (const m of matchesSorted) {
      if (recentCardsCount >= 10 && homeVenueCardedSample >= 10 && awayVenueCardedSample >= 10) break;
      const hy = m.home_yellow_cards;
      const ay = m.away_yellow_cards;
      if (typeof hy === 'number' && typeof ay === 'number' && !isNaN(hy) && !isNaN(ay)) {
        const isHome = this.matchSideForTeam(m, idVariants, normName) === 'home';
        const hr = typeof m.home_red_cards === 'number' && !isNaN(m.home_red_cards) ? m.home_red_cards : 0;
        const ar = typeof m.away_red_cards === 'number' && !isNaN(m.away_red_cards) ? m.away_red_cards : 0;
        const teamCards = isHome ? hy + hr : ay + ar;
        if (recentCardsCount < 10) {
          const ty = isHome ? hy : ay;
          const tr = isHome ? hr : ar;
          const oy = isHome ? ay : hy;
          const or = isHome ? ar : hr;
          recentYellowSum += ty;
          recentRedSum += tr;
          recentCardsForSum += ty + tr;
          recentCardsAgSum += oy + or;
          recentCardsCount++;
        }
        if (isHome && homeVenueCardedSample < 10) {
          homeVenueCardedSample++;
          if (teamCards >= 1) homeVenueCardedCount++;
        } else if (!isHome && awayVenueCardedSample < 10) {
          awayVenueCardedSample++;
          if (teamCards >= 1) awayVenueCardedCount++;
        }
      }
    }

    let recentCornersForSum = 0;
    let recentCornersAgSum = 0;
    let recentCornersCount = 0;
    for (const m of matchesSorted) {
      if (recentCornersCount >= 10) break;
      const hc = m.home_corners;
      const ac = m.away_corners;
      if (typeof hc === 'number' && typeof ac === 'number' && !isNaN(hc) && !isNaN(ac)) {
        const isHome = this.matchSideForTeam(m, idVariants, normName) === 'home';
        recentCornersForSum += isHome ? hc : ac;
        recentCornersAgSum += isHome ? ac : hc;
        recentCornersCount++;
      }
    }

    let recentFoulsForSum = 0;
    let recentFoulsAgSum = 0;
    let recentFoulsCount = 0;
    for (const m of matchesSorted) {
      if (recentFoulsCount >= 10) break;
      const hf = m.home_fouls;
      const af = m.away_fouls;
      if (typeof hf === 'number' && typeof af === 'number' && !isNaN(hf) && !isNaN(af)) {
        const isHome = this.matchSideForTeam(m, idVariants, normName) === 'home';
        recentFoulsForSum += isHome ? hf : af;
        recentFoulsAgSum += isHome ? af : hf;
        recentFoulsCount++;
      }
    }

    const avgYellowCards = recentCardsCount > 0 ? Number((recentYellowSum / recentCardsCount).toFixed(2)) : null;
    const avgRedCards = recentCardsCount > 0 ? Number((recentRedSum / recentCardsCount).toFixed(2)) : null;
    const avgCardsFor = recentCardsCount > 0 ? Number((recentCardsForSum / recentCardsCount).toFixed(2)) : null;
    const avgCardsAgainst = recentCardsCount > 0 ? Number((recentCardsAgSum / recentCardsCount).toFixed(2)) : null;
    const avgCornersFor = recentCornersCount > 0 ? Number((recentCornersForSum / recentCornersCount).toFixed(2)) : null;
    const avgCornersAgainst = recentCornersCount > 0 ? Number((recentCornersAgSum / recentCornersCount).toFixed(2)) : null;
    const avgFoulsCommitted = recentFoulsCount > 0 ? Number((recentFoulsForSum / recentFoulsCount).toFixed(2)) : null;
    const avgFoulsDrawn = recentFoulsCount > 0 ? Number((recentFoulsAgSum / recentFoulsCount).toFixed(2)) : null;

    if (storedMatchCount < 10) {
      const lowSampleResult: DbTeamStatsSummary = {
        teamId: canonicalId,
        teamName: formattedTeamName,
        competitionCode: inferredCompCode,
        storedMatchCount,
        lastMatchDate,
        daysSinceLastMatch,
        lastScheduledMatchDate,
        daysSinceLastScheduledMatch,
        matchesInLast120Days,
        isPromoted,
        isUsingLeaguePrior: true,
        uncertaintyScore: 0.35,
        attackRating: 1.00,
        defenseRating: 1.00,
        h1AttackRating: 1.00,
        h1DefenseRating: 1.00,
        h2AttackRating: 1.00,
        h2DefenseRating: 1.00,
        halfTimeSampleCount: 0,
        cornerAttackRating: 1.00,
        cornerForRating: 1.00,
        cornerAgainstRating: 1.00,
        cornersSampleCount: recentCornersCount,
        disciplineRating: 1.00,
        cardForRating: 1.00,
        cardAgainstRating: 1.00,
        cardsSampleCount: recentCardsCount,
        recentForm,
        avgGoalsScored: rawAvgScored,
        avgGoalsConceded: rawAvgConceded,
        recentMatchTotals,
        recentTeamGoals,
        avgYellowCards,
        avgRedCards,
        avgCardsFor,
        avgCardsAgainst,
        cardsWindowCount: recentCardsCount,
        homeVenueCardedCount,
        homeVenueCardedSample,
        awayVenueCardedCount,
        awayVenueCardedSample,
        avgCornersFor,
        avgCornersAgainst,
        cornersWindowCount: recentCornersCount,
        avgFoulsCommitted,
        avgFoulsDrawn,
        foulsWindowCount: recentFoulsCount,
      };
      this.teamStatsMemo.set(memoKey, { stats: lowSampleResult, computedAt: Date.now() });
      return lowSampleResult;
    }

    const calParams = getCalibratedParams();
    const K_HALVES = calParams.halvesValidation?.optimalHalfShrinkageK ?? 60;
    const defaultHomeGoals = compCfg?.goals.avgHomeGoals ?? 1.44;
    const defaultAwayGoals = compCfg?.goals.avgAwayGoals ?? 1.14;
    const defaultH1Home = compCfg?.halves?.avgHome1HGoals ?? 0.65;
    const defaultH1Away = compCfg?.halves?.avgAway1HGoals ?? 0.51;
    const defaultH2Home = compCfg?.halves?.avgHome2HGoals ?? 0.79;
    const defaultH2Away = compCfg?.halves?.avgAway2HGoals ?? 0.63;
    const defaultHomeCorners = compCfg?.corners?.avgHomeCorners ?? 5.45;
    const defaultAwayCorners = compCfg?.corners?.avgAwayCorners ?? 4.50;
    const defaultTeamCards = (compCfg?.cards?.avgTotalCards ?? 4.10) / 2;

    let weightSum = 0;
    let weightedGoalForRatio = 0;
    let weightedGoalAgainstRatio = 0;

    let halfTimeSampleCount = 0;
    let halfWeightSum = 0;
    let weightedH1ForRatio = 0;
    let weightedH1AgainstRatio = 0;
    let weightedH2ForRatio = 0;
    let weightedH2AgainstRatio = 0;

    let cornersSampleCount = 0;
    let cornerWeightSum = 0;
    let weightedCornerForRatio = 0;
    let weightedCornerAgainstRatio = 0;

    let cardsSampleCount = 0;
    let cardWeightSum = 0;
    let weightedCardForRatio = 0;
    let weightedCardAgainstRatio = 0;

    // Shadow venue-split accumulators (Home vs Away separate from team pooled average)
    let homeVenueCount = 0;
    let awayVenueCount = 0;
    let homeGoalWeightSum = 0;
    let awayGoalWeightSum = 0;
    let wHomeGoalForRatio = 0;
    let wHomeGoalAgRatio = 0;
    let wAwayGoalForRatio = 0;
    let wAwayGoalAgRatio = 0;

    let homeCornerCount = 0;
    let awayCornerCount = 0;
    let homeCornerW = 0;
    let awayCornerW = 0;
    let wHomeCornerFor = 0;
    let wHomeCornerAg = 0;
    let wAwayCornerFor = 0;
    let wAwayCornerAg = 0;

    let homeCardCount = 0;
    let awayCardCount = 0;
    let homeCardW = 0;
    let awayCardW = 0;
    let wHomeCardFor = 0;
    let wHomeCardAg = 0;
    let wAwayCardFor = 0;
    let wAwayCardAg = 0;

    for (const m of matches) {
      const isHome = this.matchSideForTeam(m, idVariants, normName) === 'home';
      const ts = isHome ? (m.home_score ?? 0) : (m.away_score ?? 0);
      const os = isHome ? (m.away_score ?? 0) : (m.home_score ?? 0);
      const daysAgo = Math.max(0, (refTime - new Date(m.kickoff_time).getTime()) / (1000 * 60 * 60 * 24));
      const w = Math.exp(-0.005 * daysAgo);

      const mCfg = getLeagueCalibratedConfig(m.competition_code) || compCfg;
      const mHomeG = mCfg?.goals.avgHomeGoals ?? defaultHomeGoals;
      const mAwayG = mCfg?.goals.avgAwayGoals ?? defaultAwayGoals;

      const gfRatio = ts / Math.max(0.4, isHome ? mHomeG : mAwayG);
      const gaRatio = os / Math.max(0.4, isHome ? mAwayG : mHomeG);

      weightSum += w;
      weightedGoalForRatio += gfRatio * w;
      weightedGoalAgainstRatio += gaRatio * w;

      if (isHome) {
        homeVenueCount++;
        homeGoalWeightSum += w;
        wHomeGoalForRatio += gfRatio * w;
        wHomeGoalAgRatio += gaRatio * w;
      } else {
        awayVenueCount++;
        awayGoalWeightSum += w;
        wAwayGoalForRatio += gfRatio * w;
        wAwayGoalAgRatio += gaRatio * w;
      }

      // Half-time goals (only when valid HT scores exist and FT >= HT)
      const hht = m.home_half_time_score;
      const aht = m.away_half_time_score;
      if (
        typeof hht === 'number' && typeof aht === 'number' &&
        !isNaN(hht) && !isNaN(aht) &&
        (m.home_score ?? 0) >= hht && (m.away_score ?? 0) >= aht
      ) {
        const ts1 = isHome ? hht : aht;
        const os1 = isHome ? aht : hht;
        const ts2 = isHome ? ((m.home_score ?? 0) - hht) : ((m.away_score ?? 0) - aht);
        const os2 = isHome ? ((m.away_score ?? 0) - aht) : ((m.home_score ?? 0) - hht);

        const base1For = isHome ? (mCfg?.halves?.avgHome1HGoals ?? defaultH1Home) : (mCfg?.halves?.avgAway1HGoals ?? defaultH1Away);
        const base1Ag = isHome ? (mCfg?.halves?.avgAway1HGoals ?? defaultH1Away) : (mCfg?.halves?.avgHome1HGoals ?? defaultH1Home);
        const base2For = isHome ? (mCfg?.halves?.avgHome2HGoals ?? defaultH2Home) : (mCfg?.halves?.avgAway2HGoals ?? defaultH2Away);
        const base2Ag = isHome ? (mCfg?.halves?.avgAway2HGoals ?? defaultH2Away) : (mCfg?.halves?.avgHome2HGoals ?? defaultH2Home);

        halfTimeSampleCount++;
        halfWeightSum += w;
        weightedH1ForRatio += (ts1 / Math.max(0.25, base1For)) * w;
        weightedH1AgainstRatio += (os1 / Math.max(0.25, base1Ag)) * w;
        weightedH2ForRatio += (ts2 / Math.max(0.25, base2For)) * w;
        weightedH2AgainstRatio += (os2 / Math.max(0.25, base2Ag)) * w;
      }

      // Corners FOR and AGAINST (strictly requires both home and away corners recorded)
      const hc = m.home_corners;
      const ac = m.away_corners;
      if (typeof hc === 'number' && typeof ac === 'number' && !isNaN(hc) && !isNaN(ac)) {
        const cf = isHome ? hc : ac;
        const ca = isHome ? ac : hc;
        const baseCF = isHome ? (mCfg?.corners?.avgHomeCorners ?? defaultHomeCorners) : (mCfg?.corners?.avgAwayCorners ?? defaultAwayCorners);
        const baseCA = isHome ? (mCfg?.corners?.avgAwayCorners ?? defaultAwayCorners) : (mCfg?.corners?.avgHomeCorners ?? defaultHomeCorners);

        const cfRatio = cf / Math.max(1.5, baseCF);
        const caRatio = ca / Math.max(1.5, baseCA);
        cornersSampleCount++;
        cornerWeightSum += w;
        weightedCornerForRatio += cfRatio * w;
        weightedCornerAgainstRatio += caRatio * w;

        if (isHome) {
          homeCornerCount++;
          homeCornerW += w;
          wHomeCornerFor += cfRatio * w;
          wHomeCornerAg += caRatio * w;
        } else {
          awayCornerCount++;
          awayCornerW += w;
          wAwayCornerFor += cfRatio * w;
          wAwayCornerAg += caRatio * w;
        }
      }

      // Disciplinary Cards FOR and AGAINST (normalized by seasonal league card baseline)
      const hy = m.home_yellow_cards;
      const ay = m.away_yellow_cards;
      if (typeof hy === 'number' && typeof ay === 'number' && !isNaN(hy) && !isNaN(ay)) {
        const homeCards = hy + (m.home_red_cards ?? 0);
        const awayCards = ay + (m.away_red_cards ?? 0);
        const cf = isHome ? homeCards : awayCards;
        const ca = isHome ? awayCards : homeCards;
        const baseC = this.getSeasonalLeagueAvgTeamCards(
          m.competition_code,
          m.season,
          mCfg?.cards?.avgTotalCards ?? (defaultTeamCards * 2)
        );

        const cardForR = cf / baseC;
        const cardAgR = ca / baseC;
        cardsSampleCount++;
        cardWeightSum += w;
        weightedCardForRatio += cardForR * w;
        weightedCardAgainstRatio += cardAgR * w;

        if (isHome) {
          homeCardCount++;
          homeCardW += w;
          wHomeCardFor += cardForR * w;
          wHomeCardAg += cardAgR * w;
        } else {
          awayCardCount++;
          awayCardW += w;
          wAwayCardFor += cardForR * w;
          wAwayCardAg += cardAgR * w;
        }
      }
    }

    let rawAttack = weightSum > 0 ? (weightedGoalForRatio / weightSum) : 1.00;
    let rawDefense = weightSum > 0 ? (weightedGoalAgainstRatio / weightSum) : 1.00;

    // Newly promoted clubs without lower-tier history get ratings shrunk toward league average (1.00)
    if (isPromoted) {
      const K0 = 18;
      rawAttack = ((storedMatchCount * rawAttack) + (K0 * 1.00)) / (storedMatchCount + K0);
      rawDefense = ((storedMatchCount * rawDefense) + (K0 * 1.00)) / (storedMatchCount + K0);
    }

    const attackRating = Number(Math.max(0.20, Math.min(2.50, rawAttack)).toFixed(3));
    const defenseRating = Number(Math.max(0.20, Math.min(2.50, rawDefense)).toFixed(3));

    // Half-time goal rates with empirical K_HALVES = 60 shrinkage
    const shrinkHalf = (raw: number, n: number) => ((n * raw) + (K_HALVES * 1.00)) / (n + K_HALVES);
    const h1AttackRating = halfWeightSum > 0
      ? Number(Math.max(0.45, Math.min(1.85, shrinkHalf(weightedH1ForRatio / halfWeightSum, halfTimeSampleCount))).toFixed(3))
      : 1.00;
    const h1DefenseRating = halfWeightSum > 0
      ? Number(Math.max(0.45, Math.min(1.85, shrinkHalf(weightedH1AgainstRatio / halfWeightSum, halfTimeSampleCount))).toFixed(3))
      : 1.00;
    const h2AttackRating = halfWeightSum > 0
      ? Number(Math.max(0.45, Math.min(1.85, shrinkHalf(weightedH2ForRatio / halfWeightSum, halfTimeSampleCount))).toFixed(3))
      : 1.00;
    const h2DefenseRating = halfWeightSum > 0
      ? Number(Math.max(0.45, Math.min(1.85, shrinkHalf(weightedH2AgainstRatio / halfWeightSum, halfTimeSampleCount))).toFixed(3))
      : 1.00;

    // Corners FOR and AGAINST with Bayesian shrinkage K=8 toward 1.00
    const K_CORNERS = 8;
    const cornerForRating = cornerWeightSum > 0
      ? Number(Math.max(0.55, Math.min(1.75, ((cornersSampleCount * (weightedCornerForRatio / cornerWeightSum)) + K_CORNERS) / (cornersSampleCount + K_CORNERS))).toFixed(3))
      : 1.00;
    const cornerAgainstRating = cornerWeightSum > 0
      ? Number(Math.max(0.55, Math.min(1.75, ((cornersSampleCount * (weightedCornerAgainstRatio / cornerWeightSum)) + K_CORNERS) / (cornersSampleCount + K_CORNERS))).toFixed(3))
      : 1.00;

    // Cards FOR and AGAINST with walk-forward calibrated Bayesian shrinkage K=22 toward 1.00
    const K_CARDS = calParams.cardsAndRefereeValidation?.teamCardsShrinkageK ?? 22;
    const cardForRating = cardWeightSum > 0
      ? Number(Math.max(0.60, Math.min(1.65, ((cardsSampleCount * (weightedCardForRatio / cardWeightSum)) + K_CARDS) / (cardsSampleCount + K_CARDS))).toFixed(3))
      : 1.00;
    const cardAgainstRating = cardWeightSum > 0
      ? Number(Math.max(0.60, Math.min(1.65, ((cardsSampleCount * (weightedCardAgainstRatio / cardWeightSum)) + K_CARDS) / (cardsSampleCount + K_CARDS))).toFixed(3))
      : 1.00;

    // Shadow venue-split ratings shrunk with K=16 toward pooled ratings
    const K_VENUE_SHADOW = 16;
    const shrinkVenue = (sumW: number, rawSum: number, n: number, prior: number, lo: number, hi: number) => {
      if (sumW <= 0 || n <= 0) return prior;
      const obs = rawSum / sumW;
      return Number(Math.max(lo, Math.min(hi, ((n * obs) + (K_VENUE_SHADOW * prior)) / (n + K_VENUE_SHADOW))).toFixed(3));
    };
    const homeVenueAttackRating = shrinkVenue(homeGoalWeightSum, wHomeGoalForRatio, homeVenueCount, attackRating, 0.25, 2.50);
    const homeVenueDefenseRating = shrinkVenue(homeGoalWeightSum, wHomeGoalAgRatio, homeVenueCount, defenseRating, 0.25, 2.50);
    const awayVenueAttackRating = shrinkVenue(awayGoalWeightSum, wAwayGoalForRatio, awayVenueCount, attackRating, 0.25, 2.50);
    const awayVenueDefenseRating = shrinkVenue(awayGoalWeightSum, wAwayGoalAgRatio, awayVenueCount, defenseRating, 0.25, 2.50);

    const summaryResult: DbTeamStatsSummary = {
      teamId: canonicalId,
      teamName: formattedTeamName,
      competitionCode: inferredCompCode,
      storedMatchCount,
      lastMatchDate,
      daysSinceLastMatch,
      lastScheduledMatchDate,
      daysSinceLastScheduledMatch,
      matchesInLast120Days,
      isPromoted,
      isUsingLeaguePrior: false,
      uncertaintyScore: isPromoted ? 0.16 : 0.12,
      attackRating,
      defenseRating,
      h1AttackRating,
      h1DefenseRating,
      h2AttackRating,
      h2DefenseRating,
      halfTimeSampleCount,
      cornerAttackRating: Number(cornerForRating.toFixed(2)),
      cornerForRating,
      cornerAgainstRating,
      cornersSampleCount,
      disciplineRating: Number(cardForRating.toFixed(2)),
      cardForRating,
      cardAgainstRating,
      cardsSampleCount,
      recentForm,
      avgGoalsScored: rawAvgScored,
      avgGoalsConceded: rawAvgConceded,
      recentMatchTotals,
      recentTeamGoals,
      avgYellowCards,
      avgRedCards,
      avgCardsFor,
      avgCardsAgainst,
      cardsWindowCount: recentCardsCount,
      homeVenueCardedCount,
      homeVenueCardedSample,
      awayVenueCardedCount,
      awayVenueCardedSample,
      avgCornersFor,
      avgCornersAgainst,
      cornersWindowCount: recentCornersCount,
      avgFoulsCommitted,
      avgFoulsDrawn,
      foulsWindowCount: recentFoulsCount,
      venueSplitShadow: {
        shrinkageK: K_VENUE_SHADOW,
        homeMatches: homeVenueCount,
        awayMatches: awayVenueCount,
        homeAttackRating: homeVenueAttackRating,
        homeDefenseRating: homeVenueDefenseRating,
        awayAttackRating: awayVenueAttackRating,
        awayDefenseRating: awayVenueDefenseRating,
        homeCornerForRating: shrinkVenue(homeCornerW, wHomeCornerFor, homeCornerCount, cornerForRating, 0.55, 1.75),
        homeCornerAgainstRating: shrinkVenue(homeCornerW, wHomeCornerAg, homeCornerCount, cornerAgainstRating, 0.55, 1.75),
        awayCornerForRating: shrinkVenue(awayCornerW, wAwayCornerFor, awayCornerCount, cornerForRating, 0.55, 1.75),
        awayCornerAgainstRating: shrinkVenue(awayCornerW, wAwayCornerAg, awayCornerCount, cornerAgainstRating, 0.55, 1.75),
        homeCardForRating: shrinkVenue(homeCardW, wHomeCardFor, homeCardCount, cardForRating, 0.60, 1.65),
        homeCardAgainstRating: shrinkVenue(homeCardW, wHomeCardAg, homeCardCount, cardAgainstRating, 0.60, 1.65),
        awayCardForRating: shrinkVenue(awayCardW, wAwayCardFor, awayCardCount, cardForRating, 0.60, 1.65),
        awayCardAgainstRating: shrinkVenue(awayCardW, wAwayCardAg, awayCardCount, cardAgainstRating, 0.60, 1.65),
        venueGoalsForDeltaRatio: Number((homeVenueAttackRating - attackRating).toFixed(3)),
      },
    };
    this.teamStatsMemo.set(memoKey, { stats: summaryResult, computedAt: Date.now() });
    return summaryResult;
  }

  hasConfirmedLineupSync(fixtureId: string): boolean {
    if (typeof window !== 'undefined' || isProductionRuntime() || !fixtureId) return false;
    try {
      const db = getLocalDatabase();
      if (!db) return false;
      const row = db
        .prepare(
          `SELECT home_lineup, away_lineup
           FROM lineups
           WHERE fixture_id = ?
           LIMIT 1`
        )
        .get(fixtureId) as { home_lineup?: string | null; away_lineup?: string | null } | undefined;
      if (!row) return false;
      const h = (row.home_lineup || '').trim();
      const a = (row.away_lineup || '').trim();
      return Boolean(h && a && h !== '[]' && a !== '[]');
    } catch {
      return false;
    }
  }

  /**
   * Computes rolling EWMA cards averages and empirical over rates for a league prior to `asOfDate`.
   */
  getRollingLeagueCardsBaselineSync(
    competitionCode: string,
    asOfDate?: string
  ): RollingLeagueCardsBaseline | null {
    this.ensureHydratedFromDbSync();
    if (this.leagueMatchesIndex.size === 0 && this.inMemoryMatches.size > 0) {
      this.rebuildTeamCounts();
    }
    const canonComp = getCanonicalLeagueKey(competitionCode) || (competitionCode || '').toUpperCase();
    const compCfg = getLeagueCalibratedConfig(canonComp);
    const leagueMatches = this.leagueMatchesIndex.get(canonComp) || [];
    const refTime = asOfDate ? Date.parse(asOfDate) : Date.now();

    const validCardMatches: StoredMatch[] = [];
    for (const m of leagueMatches) {
      if (m.is_playoff === 1) continue;
      const ms = this.getKickoffMs(m);
      if (asOfDate && Number.isFinite(refTime) && Number.isFinite(ms) && ms >= refTime) continue;
      if (typeof m.home_yellow_cards !== 'number' || typeof m.away_yellow_cards !== 'number') continue;
      if (isNaN(m.home_yellow_cards) || isNaN(m.away_yellow_cards)) continue;
      validCardMatches.push(m);
      if (validCardMatches.length >= 600) break;
    }

    if (validCardMatches.length < 10) return null;

    // Reverse to chronological order (ascending kickoff) for rolling EWMA alpha=0.012
    validCardMatches.reverse();
    const initLen = Math.min(25, validCardMatches.length);
    let initTotal = 0;
    let initO25 = 0;
    let initO35 = 0;
    let initO45 = 0;
    let initO55 = 0;
    let initHo15 = 0;
    let initHo25 = 0;
    let initAo15 = 0;
    let initAo25 = 0;

    for (let i = 0; i < initLen; i++) {
      const m = validCardMatches[i];
      const hc = (m.home_yellow_cards ?? 0) + (m.home_red_cards ?? 0);
      const ac = (m.away_yellow_cards ?? 0) + (m.away_red_cards ?? 0);
      const tc = hc + ac;
      initTotal += tc;
      if (tc > 2.5) initO25++;
      if (tc > 3.5) initO35++;
      if (tc > 4.5) initO45++;
      if (tc > 5.5) initO55++;
      if (hc > 1.5) initHo15++;
      if (hc > 2.5) initHo25++;
      if (ac > 1.5) initAo15++;
      if (ac > 2.5) initAo25++;
    }

    let avgTotal = initTotal / initLen || (compCfg?.cards?.avgTotalCards ?? 4.1);
    let o25 = initO25 / initLen;
    let o35 = initO35 / initLen;
    let o45 = initO45 / initLen;
    let o55 = initO55 / initLen;
    let ho15 = initHo15 / initLen;
    let ho25 = initHo25 / initLen;
    let ao15 = initAo15 / initLen;
    let ao25 = initAo25 / initLen;

    const alpha = 0.012;
    for (let i = initLen; i < validCardMatches.length; i++) {
      const m = validCardMatches[i];
      const hc = (m.home_yellow_cards ?? 0) + (m.home_red_cards ?? 0);
      const ac = (m.away_yellow_cards ?? 0) + (m.away_red_cards ?? 0);
      const tc = hc + ac;
      avgTotal = (1 - alpha) * avgTotal + alpha * tc;
      o25 = (1 - alpha) * o25 + alpha * (tc > 2.5 ? 1 : 0);
      o35 = (1 - alpha) * o35 + alpha * (tc > 3.5 ? 1 : 0);
      o45 = (1 - alpha) * o45 + alpha * (tc > 4.5 ? 1 : 0);
      o55 = (1 - alpha) * o55 + alpha * (tc > 5.5 ? 1 : 0);
      ho15 = (1 - alpha) * ho15 + alpha * (hc > 1.5 ? 1 : 0);
      ho25 = (1 - alpha) * ho25 + alpha * (hc > 2.5 ? 1 : 0);
      ao15 = (1 - alpha) * ao15 + alpha * (ac > 1.5 ? 1 : 0);
      ao25 = (1 - alpha) * ao25 + alpha * (ac > 2.5 ? 1 : 0);
    }

    return {
      avgTotalCards: Number(avgTotal.toFixed(3)),
      avgTeamCards: Number((avgTotal / 2).toFixed(3)),
      o25Rate: Number(Math.max(0.05, Math.min(0.95, o25)).toFixed(4)),
      o35Rate: Number(Math.max(0.05, Math.min(0.95, o35)).toFixed(4)),
      o45Rate: Number(Math.max(0.05, Math.min(0.95, o45)).toFixed(4)),
      o55Rate: Number(Math.max(0.05, Math.min(0.95, o55)).toFixed(4)),
      homeO15Rate: Number(Math.max(0.05, Math.min(0.95, ho15)).toFixed(4)),
      homeO25Rate: Number(Math.max(0.05, Math.min(0.95, ho25)).toFixed(4)),
      awayO15Rate: Number(Math.max(0.05, Math.min(0.95, ao15)).toFixed(4)),
      awayO25Rate: Number(Math.max(0.05, Math.min(0.95, ao25)).toFixed(4)),
      sampleSize: validCardMatches.length,
    };
  }

  /**
   * Derives causal league table, position gap, form/H&A shadow metrics, and late-season motivation
   * strictly from stored finished matches prior to `asOfDate`.
   */
  computeStandingsContextSync(
    competitionCode: string,
    season: string | undefined,
    homeTeam: string | { id?: string; name?: string },
    awayTeam: string | { id?: string; name?: string },
    asOfDate?: string
  ): StandingsContextSummary | null {
    this.ensureHydratedFromDbSync();
    if (this.leagueMatchesIndex.size === 0 && this.inMemoryMatches.size > 0) {
      this.rebuildTeamCounts();
    }
    const canonComp = getCanonicalLeagueKey(competitionCode) || (competitionCode || '').toUpperCase();
    const leagueMatches = this.leagueMatchesIndex.get(canonComp) || [];
    if (leagueMatches.length === 0) return null;

    const refTime = asOfDate ? Date.parse(asOfDate) : Date.now();
    const priorMatches = leagueMatches.filter((m) => {
      if (m.is_playoff === 1) return false;
      if (m.home_score === null || m.away_score === null) return false;
      const ms = this.getKickoffMs(m);
      if (asOfDate && Number.isFinite(refTime) && Number.isFinite(ms) && ms >= refTime) return false;
      return true;
    });
    if (priorMatches.length === 0) return null;

    const normalizeSeason = (raw?: string): string => {
      const s = (raw || '').trim();
      const slash = s.match(/^(\d{4})\/(\d{2,4})$/);
      if (slash) return `${slash[1].slice(-2)}${slash[2].slice(-2)}`;
      return s;
    };

    let targetSeason = normalizeSeason(season);
    if (!targetSeason || !priorMatches.some((m) => normalizeSeason(m.season) === targetSeason)) {
      targetSeason = normalizeSeason(priorMatches[0].season);
    }

    const seasonMatches = priorMatches.filter((m) => normalizeSeason(m.season) === targetSeason);
    if (seasonMatches.length < 10) return null;

    const hResolved = this.resolveCanonicalAndAliases(homeTeam, canonComp);
    const aResolved = this.resolveCanonicalAndAliases(awayTeam, canonComp);

    interface TableAcc {
      teamId: string;
      pts: number;
      played: number;
      gf: number;
      ga: number;
      homePts: number;
      homePlayed: number;
      awayPts: number;
      awayPlayed: number;
      recentPts: number[];
    }
    const table = new Map<string, TableAcc>();
    const ensureRow = (id: string): TableAcc => {
      let row = table.get(id);
      if (!row) {
        row = {
          teamId: id,
          pts: 0,
          played: 0,
          gf: 0,
          ga: 0,
          homePts: 0,
          homePlayed: 0,
          awayPts: 0,
          awayPlayed: 0,
          recentPts: [],
        };
        table.set(id, row);
      }
      return row;
    };

    // Traverse chronological ascending for L5 slice accuracy
    const ascSeason = [...seasonMatches].reverse();
    for (const m of ascSeason) {
      const hid = this.canonicalizeTeamId(m.home_team_id, m.home_team_name, canonComp);
      const aid = this.canonicalizeTeamId(m.away_team_id, m.away_team_name, canonComp);
      const hg = m.home_score ?? 0;
      const ag = m.away_score ?? 0;
      const hRow = ensureRow(hid);
      const aRow = ensureRow(aid);

      const hPts = hg > ag ? 3 : hg === ag ? 1 : 0;
      const aPts = ag > hg ? 3 : ag === hg ? 1 : 0;

      hRow.played++;
      hRow.pts += hPts;
      hRow.gf += hg;
      hRow.ga += ag;
      hRow.homePlayed++;
      hRow.homePts += hPts;
      hRow.recentPts.push(hPts);

      aRow.played++;
      aRow.pts += aPts;
      aRow.gf += ag;
      aRow.ga += hg;
      aRow.awayPlayed++;
      aRow.awayPts += aPts;
      aRow.recentPts.push(aPts);
    }

    const sorted = Array.from(table.values()).sort((x, y) => {
      if (y.pts !== x.pts) return y.pts - x.pts;
      const gdY = y.gf - y.ga;
      const gdX = x.gf - x.ga;
      if (gdY !== gdX) return gdY - gdX;
      if (y.gf !== x.gf) return y.gf - x.gf;
      return x.teamId.localeCompare(y.teamId);
    });

    const teamCount = sorted.length;
    if (teamCount < 8) return null;

    const findPos = (variants: Set<string>, canonId: string) => {
      const idx = sorted.findIndex((r) => r.teamId === canonId || variants.has(r.teamId));
      return idx >= 0 ? idx : -1;
    };
    const hIdx = findPos(hResolved.idVariants, hResolved.canonicalId);
    const aIdx = findPos(aResolved.idVariants, aResolved.canonicalId);
    if (hIdx < 0 || aIdx < 0) return null;

    const hRow = sorted[hIdx];
    const aRow = sorted[aIdx];
    if (hRow.played < 3 || aRow.played < 3) return null;

    const totalExpectedRounds = Math.max(20, (teamCount - 1) * 2);
    const avgPlayed = sorted.reduce((acc, r) => acc + r.played, 0) / teamCount;
    const seasonProgress = Number(Math.min(1, avgPlayed / totalExpectedRounds).toFixed(3));

    const leaderPts = sorted[0].pts;
    const euroRankIdx = Math.min(teamCount - 1, 3);
    const euroCutPts = sorted[euroRankIdx].pts;
    const euroNextPts = sorted[Math.min(teamCount - 1, euroRankIdx + 1)].pts;
    const relZoneCount = teamCount >= 18 ? 3 : 2;
    const relSafeIdx = Math.max(0, teamCount - relZoneCount - 1);
    const relDropIdx = Math.max(0, teamCount - relZoneCount);
    const relSafePts = sorted[relSafeIdx].pts;
    const relDropPts = sorted[relDropIdx].pts;

    const minStakesGap = (idx: number, pts: number): number => {
      const titleGap = idx === 0 ? Math.max(0, pts - sorted[1].pts) : leaderPts - pts;
      const euroGap = idx <= euroRankIdx ? Math.max(0, pts - euroNextPts) : euroCutPts - pts;
      const relGap = idx >= relDropIdx ? relSafePts - pts : Math.max(0, pts - relDropPts);
      return Math.min(titleGap, euroGap, relGap);
    };

    const homeStakesGap = minStakesGap(hIdx, hRow.pts);
    const awayStakesGap = minStakesGap(aIdx, aRow.pts);

    let asymmetricMotivation: 'home' | 'away' | 'balanced' = 'balanced';
    let motivationHomeShift = 0;
    if (seasonProgress >= 0.70) {
      const homeHighStakes = homeStakesGap <= 6;
      const awayHighStakes = awayStakesGap <= 6;
      if (homeHighStakes && !awayHighStakes) {
        asymmetricMotivation = 'home';
        motivationHomeShift = 0.025;
      } else if (awayHighStakes && !homeHighStakes) {
        asymmetricMotivation = 'away';
        motivationHomeShift = -0.025;
      }
    }

    const last5Ppg = (arr: number[]) => {
      const slice = arr.slice(-5);
      return slice.length > 0 ? Number((slice.reduce((a, b) => a + b, 0) / slice.length).toFixed(3)) : 1.3;
    };

    return {
      homePos: hIdx + 1,
      awayPos: aIdx + 1,
      teamCount,
      posGap: Math.abs(hIdx - aIdx),
      seasonProgress,
      homeStakesGap,
      awayStakesGap,
      asymmetricMotivation,
      motivationHomeShift,
      shadowMetrics: {
        homePpg: Number((hRow.pts / Math.max(1, hRow.played)).toFixed(3)),
        awayPpg: Number((aRow.pts / Math.max(1, aRow.played)).toFixed(3)),
        homeGdPerMatch: Number(((hRow.gf - hRow.ga) / Math.max(1, hRow.played)).toFixed(3)),
        awayGdPerMatch: Number(((aRow.gf - aRow.ga) / Math.max(1, aRow.played)).toFixed(3)),
        homeLast5Ppg: last5Ppg(hRow.recentPts),
        awayLast5Ppg: last5Ppg(aRow.recentPts),
        homeOnlyPpg: Number((hRow.homePts / Math.max(1, hRow.homePlayed)).toFixed(3)),
        awayOnlyPpg: Number((aRow.awayPts / Math.max(1, aRow.awayPlayed)).toFixed(3)),
      },
    };
  }

  /**
   * Computes a time-decayed referee card issuance rate shrunk toward the contemporary league baseline (K=25).
   * If no referee is announced (or the league lacks referee records), returns league baseline explicitly.
   */
  getShrunkRefereeProfileSync(
    refereeName: string | undefined,
    competitionCode: string,
    asOfDate?: string
  ): ShrunkRefereeProfile {
    this.ensureHydratedFromDbSync();
    const calParams = getCalibratedParams();
    const shrinkageK = calParams.cardsAndRefereeValidation?.optimalRefShrinkageK ?? 25;
    const compCfg = getLeagueCalibratedConfig(competitionCode);
    const hasRefereeDataInLeague = Boolean(compCfg?.capabilities.hasReferee);
    const rollingBase = this.getRollingLeagueCardsBaselineSync(competitionCode, asOfDate);
    const leagueBaseline = Number(
      (rollingBase?.avgTotalCards ?? compCfg?.cards?.avgTotalCards ?? 4.05).toFixed(3)
    );

    const hasPositiveBaseline = leagueBaseline > 0;
    const cleanRef = (refereeName || '').trim();
    if (!hasRefereeDataInLeague || !cleanRef) {
      return {
        refereeName: undefined,
        announced: false,
        hasRefereeDataInLeague,
        sampleSize: 0,
        rawAvgCards: null,
        shrunkRate: leagueBaseline,
        leagueBaseline,
        shrinkageK,
        explanation: !hasRefereeDataInLeague
          ? hasPositiveBaseline
            ? `Referee column unavailable for ${competitionCode}; league baseline ${leagueBaseline.toFixed(2)} cards/match.`
            : `Referee column unavailable for ${competitionCode}.`
          : hasPositiveBaseline
          ? `No referee announced yet; league baseline ${leagueBaseline.toFixed(2)} cards/match.`
          : 'Referee unannounced.',
      };
    }

    const normRef = cleanRef.toLowerCase();
    const refTime = asOfDate ? new Date(asOfDate).getTime() : Date.now();
    let sampleSize = 0;
    let weightSum = 0;
    let weightedCardRatio = 0;

    if (this.refereeMatchesIndex.size === 0 && this.inMemoryMatches.size > 0) {
      this.rebuildTeamCounts();
    }
    const refMatches = this.refereeMatchesIndex.get(normRef) || [];

    for (const m of refMatches) {
      if (asOfDate && m.kickoff_time >= asOfDate) continue;
      if (m.home_yellow_cards === null || m.home_yellow_cards === undefined) continue;
      if (m.away_yellow_cards === null || m.away_yellow_cards === undefined) continue;

      const totalCards =
        m.home_yellow_cards +
        m.away_yellow_cards +
        (m.home_red_cards ?? 0) +
        (m.away_red_cards ?? 0);
      const seasonBaseline = Math.max(
        1.5,
        this.getSeasonalLeagueAvgTotalCards(m.competition_code, m.season, leagueBaseline)
      );

      const daysAgo = Math.max(0, (refTime - (this.getKickoffMs(m) || refTime)) / (1000 * 60 * 60 * 24));
      const w = Math.exp(-0.005 * daysAgo);
      sampleSize++;
      weightSum += w;
      weightedCardRatio += (totalCards / seasonBaseline) * w;
    }

    if (sampleSize === 0 || weightSum <= 0) {
      return {
        refereeName: cleanRef,
        announced: true,
        hasRefereeDataInLeague,
        sampleSize: 0,
        rawAvgCards: null,
        shrunkRate: leagueBaseline,
        leagueBaseline,
        shrinkageK,
        explanation: hasPositiveBaseline
          ? `Appointed referee ${cleanRef} has 0 stored matches; shadow shrunk toward league baseline (${leagueBaseline.toFixed(2)} cards/match).`
          : `Appointed referee ${cleanRef} has 0 stored matches.`,
      };
    }

    const rawAvgCards = Number(((weightedCardRatio / weightSum) * leagueBaseline).toFixed(3));
    const shrunkRate = Number(
      (((sampleSize * rawAvgCards) + (shrinkageK * leagueBaseline)) / (sampleSize + shrinkageK)).toFixed(3)
    );

    return {
      refereeName: cleanRef,
      announced: true,
      hasRefereeDataInLeague,
      sampleSize,
      rawAvgCards,
      shrunkRate,
      leagueBaseline,
      shrinkageK,
      explanation: hasPositiveBaseline
        ? `Appointed referee ${cleanRef}: ${rawAvgCards.toFixed(2)} season-normalized cards/match across ${sampleSize} matches, shrunk toward league baseline (K=${shrinkageK}) to ${shrunkRate.toFixed(2)} vs ${leagueBaseline.toFixed(2)} (shadow mode only).`
        : `Appointed referee ${cleanRef}: ${rawAvgCards.toFixed(2)} cards/match across ${sampleSize} matches.`,
    };
  }

  /**
   * Queries the local SQLite rivalries table by canonical ordered team pair IDs.
   */
  getDerbyInfoSync(
    homeTeam: string | { id?: string; name?: string },
    awayTeam: string | { id?: string; name?: string },
    competitionCodeHint?: string
  ): RivalryLookupResult {
    const hCanon = this.resolveCanonicalAndAliases(homeTeam, competitionCodeHint).canonicalId;
    const aCanon = this.resolveCanonicalAndAliases(awayTeam, competitionCodeHint).canonicalId;
    if (!hCanon || !aCanon || hCanon === aCanon) {
      return { isDerby: false };
    }

    const pairA = hCanon < aCanon ? hCanon : aCanon;
    const pairB = hCanon < aCanon ? aCanon : hCanon;
    const pairKey = `${pairA}|${pairB}`;

    this.ensureRivalriesLoadedSync();
    const cached = this.rivalriesIndex.get(pairKey);
    if (cached) {
      return cached;
    }

    return { isDerby: false };
  }

  /**
   * Helper to retrieve days since last stored match for a team.
   * Used by the stale data guard.
   */
  getTeamDaysSinceLastMatch(
    teamIdOrName: string | { id?: string; name?: string },
    asOfDate?: string,
    competitionCodeHint?: string
  ): { days: number | null; lastMatchDate: string | null; matchesInLast120Days: number } {
    this.ensureHydratedFromDbSync();
    const { normName, idVariants } = this.resolveCanonicalAndAliases(teamIdOrName, competitionCodeHint);

    const matches = this.getCandidateMatchesForTeam(idVariants, normName).filter(m => {
      if (m.is_playoff === 1) return false;
      if (m.home_score === null || m.away_score === null || isNaN(m.home_score) || isNaN(m.away_score)) return false;
      if (asOfDate && m.kickoff_time > asOfDate) return false;
      if (m.source === 'championshipMatchArchive:historical') return false;
      return true;
    });

    if (matches.length === 0) {
      return { days: null, lastMatchDate: null, matchesInLast120Days: 0 };
    }

    const lastMatchDate = matches[0].kickoff_time;
    const refTime = asOfDate ? new Date(asOfDate).getTime() : Date.now();
    const days = Math.max(0, Math.round((refTime - (this.getKickoffMs(matches[0]) || refTime)) / (1000 * 60 * 60 * 24)));
    const window120Start = refTime - (120 * 24 * 60 * 60 * 1000);
    const matchesInLast120Days = matches.filter(m => {
      const t = this.getKickoffMs(m);
      return t >= window120Start && t <= refTime;
    }).length;

    return { days, lastMatchDate, matchesInLast120Days };
  }

  /**
   * Contextual Head-to-Head query between two clubs from stored matches.
   * Returns:
   * - Last 8 meetings within 5 seasons across both venue orders
   * - Half-time scores, corners, first-half corners, shots, shots on target, cards
   * - Marked competition code and name
   * - Summary aggregates (averages, hit rates, Bayesian sample weight)
   */
  getHeadToHeadMeetingsSync(
    teamA: string | { id?: string; name?: string },
    teamB: string | { id?: string; name?: string },
    asOfDate?: string,
    competitionCodeHint?: string
  ) {
    this.ensureHydratedFromDbSync();
    const resA = this.resolveCanonicalAndAliases(teamA, competitionCodeHint);
    const resB = this.resolveCanonicalAndAliases(teamB, competitionCodeHint);
    const normA = resA.normName;
    const normB = resB.normName;

    const refTime = asOfDate ? new Date(asOfDate).getTime() : Date.now();
    const fiveSeasonsAgo = refTime - (5 * 365.25 * 24 * 60 * 60 * 1000);

    const teamACandidates = this.getCandidateMatchesForTeam(resA.idVariants, normA);

    // Filter to finished matches between these two clubs (both venue orders) within 5 seasons
    const h2hMatches = teamACandidates.filter(m => {
      const isFinished = m.status === 'FINISHED' || m.home_score !== null;
      if (!isFinished) return false;

      const matchTime = this.getKickoffMs(m);
      // Zero temporal leakage: when asOfDate is provided, match must be strictly before asOfDate
      if (asOfDate && !isNaN(matchTime) && matchTime >= refTime) return false;
      // 5 seasons cutoff
      if (!isNaN(matchTime) && matchTime < fiveSeasonsAgo) return false;

      const sideA = this.matchSideForTeam(m, resA.idVariants, normA);
      const sideB = this.matchSideForTeam(m, resB.idVariants, normB);

      const matchesAB = sideA === 'home' && sideB === 'away';
      const matchesBA = sideB === 'home' && sideA === 'away';
      return matchesAB || matchesBA;
    });

    // Limit to the last 8 meetings within 5 seasons across all competitions
    const recent8Matches = h2hMatches.slice(0, 8);

    let winsA = 0;
    let draws = 0;
    let winsB = 0;
    let totalGoalsA = 0;
    let totalGoalsB = 0;
    let sumTotalGoals = 0;
    let sumCorners = 0;
    let cornerMatchesCount = 0;
    let sumCards = 0;
    let cardMatchesCount = 0;
    let sumNormCardRatio = 0;
    let sumSameVenueCards = 0;
    let sameVenueCardMatchesCount = 0;
    let sumShots = 0;
    let shotMatchesCount = 0;
    let sumShotsOnTarget = 0;
    let sotMatchesCount = 0;
    let bttsHitCount = 0;
    let over15GoalsCount = 0;
    let over25GoalsCount = 0;
    let over35GoalsCount = 0;

    let sameVenueN = 0;
    let sameVenueWinsA = 0;
    let sameVenueDraws = 0;
    let sameVenueWinsB = 0;
    let sameVenueGoalsA = 0;
    let sameVenueGoalsB = 0;

    let reverseVenueN = 0;
    let reverseVenueWinsA = 0;
    let reverseVenueDraws = 0;
    let reverseVenueWinsB = 0;
    let reverseVenueGoalsA = 0;
    let reverseVenueGoalsB = 0;

    const refereeSet = new Set<string>();

    const meetings = recent8Matches.map(m => {
      const isAHome = this.matchSideForTeam(m, resA.idVariants, normA) === 'home';

      const homeGoals = m.home_score ?? 0;
      const awayGoals = m.away_score ?? 0;
      const totalGoals = homeGoals + awayGoals;
      const scoreA = isAHome ? homeGoals : awayGoals;
      const scoreB = isAHome ? awayGoals : homeGoals;

      totalGoalsA += scoreA;
      totalGoalsB += scoreB;
      sumTotalGoals += totalGoals;

      if (scoreA > scoreB) winsA++;
      else if (scoreA === scoreB) draws++;
      else winsB++;

      if (isAHome) {
        sameVenueN++;
        sameVenueGoalsA += scoreA;
        sameVenueGoalsB += scoreB;
        if (scoreA > scoreB) sameVenueWinsA++;
        else if (scoreA === scoreB) sameVenueDraws++;
        else sameVenueWinsB++;
      } else {
        reverseVenueN++;
        reverseVenueGoalsA += scoreA;
        reverseVenueGoalsB += scoreB;
        if (scoreA > scoreB) reverseVenueWinsA++;
        else if (scoreA === scoreB) reverseVenueDraws++;
        else reverseVenueWinsB++;
      }

      const bttsHit = homeGoals >= 1 && awayGoals >= 1;
      const over15Goals = totalGoals > 1.5;
      const over25Goals = totalGoals > 2.5;
      const over35Goals = totalGoals > 3.5;

      if (bttsHit) bttsHitCount++;
      if (over15Goals) over15GoalsCount++;
      if (over25Goals) over25GoalsCount++;
      if (over35Goals) over35GoalsCount++;

      // Corners
      const homeCorners = m.home_corners ?? null;
      const awayCorners = m.away_corners ?? null;
      const totalCorners = (homeCorners !== null && awayCorners !== null) ? homeCorners + awayCorners : null;
      if (totalCorners !== null) {
        sumCorners += totalCorners;
        cornerMatchesCount++;
      }

      // First-half corners
      const homeFirstHalfCorners = m.home_first_half_corners ?? null;
      const awayFirstHalfCorners = m.away_first_half_corners ?? null;
      const totalFirstHalfCorners = (homeFirstHalfCorners !== null && awayFirstHalfCorners !== null)
        ? homeFirstHalfCorners + awayFirstHalfCorners
        : null;

      // Half-time scores
      const homeHalfTimeGoals = m.home_half_time_score ?? null;
      const awayHalfTimeGoals = m.away_half_time_score ?? null;
      const totalHalfTimeGoals = (homeHalfTimeGoals !== null && awayHalfTimeGoals !== null)
        ? homeHalfTimeGoals + awayHalfTimeGoals
        : null;

      // Shots & Shots on target
      const homeShots = m.home_shots ?? null;
      const awayShots = m.away_shots ?? null;
      const totalShots = (homeShots !== null && awayShots !== null) ? homeShots + awayShots : null;
      if (totalShots !== null) {
        sumShots += totalShots;
        shotMatchesCount++;
      }

      const homeShotsOnTarget = m.home_shots_on_target ?? null;
      const awayShotsOnTarget = m.away_shots_on_target ?? null;
      const totalShotsOnTarget = (homeShotsOnTarget !== null && awayShotsOnTarget !== null)
        ? homeShotsOnTarget + awayShotsOnTarget
        : null;
      if (totalShotsOnTarget !== null) {
        sumShotsOnTarget += totalShotsOnTarget;
        sotMatchesCount++;
      }

      // Disciplinary Cards
      const homeYellowCards = m.home_yellow_cards ?? null;
      const awayYellowCards = m.away_yellow_cards ?? null;
      const homeRedCards = m.home_red_cards ?? null;
      const awayRedCards = m.away_red_cards ?? null;
      const totalCards = (homeYellowCards !== null || awayYellowCards !== null)
        ? ((homeYellowCards ?? 0) + (homeRedCards ?? 0) + (awayYellowCards ?? 0) + (awayRedCards ?? 0))
        : null;
      if (totalCards !== null) {
        sumCards += totalCards;
        cardMatchesCount++;
        const seasonCardsAvg = Math.max(
          1.5,
          this.getSeasonalLeagueAvgTotalCards(m.competition_code, m.season, 4.1)
        );
        sumNormCardRatio += totalCards / seasonCardsAvg;
        if (isAHome) {
          sumSameVenueCards += totalCards;
          sameVenueCardMatchesCount++;
        }
      }

      const refereeName = typeof m.referee === 'string' && m.referee.trim().length > 0 ? m.referee.trim() : null;
      if (refereeName) refereeSet.add(refereeName);

      const winner: 'home' | 'away' | 'draw' = homeGoals > awayGoals ? 'home' : homeGoals < awayGoals ? 'away' : 'draw';
      const compMeta = COMPETITIONS.find(c => c.code === m.competition_code);
      const competitionName = compMeta?.name || (m.competition_code === 'CL' ? 'UEFA Champions League' : m.competition_code === 'SA' ? 'Serie A' : m.competition_code);

      return {
        id: m.id,
        date: m.kickoff_time,
        season: m.season,
        homeTeam: displayName(m.home_team_name) || m.home_team_name,
        awayTeam: displayName(m.away_team_name) || m.away_team_name,
        homeGoals,
        awayGoals,
        scoreA,
        scoreB,
        totalGoals,
        bttsHit,
        over15Goals,
        over25Goals,
        over35Goals,
        homeHalfTimeGoals,
        awayHalfTimeGoals,
        totalHalfTimeGoals,
        homeCorners,
        awayCorners,
        totalCorners,
        homeFirstHalfCorners,
        awayFirstHalfCorners,
        totalFirstHalfCorners,
        homeShots,
        awayShots,
        totalShots,
        homeShotsOnTarget,
        awayShotsOnTarget,
        totalShotsOnTarget,
        homeYellowCards,
        awayYellowCards,
        homeRedCards,
        awayRedCards,
        totalCards,
        referee: refereeName,
        competitionCode: m.competition_code,
        competitionName,
        isHomeForA: isAHome,
        winner,
      };
    });

    const n = meetings.length;
    const sampleWeight = n === 0 ? 0 : Math.min(0.45, n / (n + 10));
    const avgGoalDiff = n > 0 ? Number(((totalGoalsA - totalGoalsB) / n).toFixed(2)) : 0.0;
    const avgGoalsA = n > 0 ? Number((totalGoalsA / n).toFixed(2)) : 0.0;
    const avgGoalsB = n > 0 ? Number((totalGoalsB / n).toFixed(2)) : 0.0;
    const avgTotalGoals = n > 0 ? Number((sumTotalGoals / n).toFixed(2)) : 0.0;
    const avgTotalCorners = cornerMatchesCount > 0 ? Number((sumCorners / cornerMatchesCount).toFixed(2)) : null;
    const avgTotalCards = cardMatchesCount > 0 ? Number((sumCards / cardMatchesCount).toFixed(2)) : null;
    const avgTotalShots = shotMatchesCount > 0 ? Number((sumShots / shotMatchesCount).toFixed(2)) : null;
    const avgTotalShotsOnTarget = sotMatchesCount > 0 ? Number((sumShotsOnTarget / sotMatchesCount).toFixed(2)) : null;

    const lastMeeting = meetings[0] || null;
    let lastMeetingWinner: 'teamA' | 'teamB' | 'draw' | null = null;
    if (lastMeeting) {
      if (lastMeeting.homeGoals === lastMeeting.awayGoals) {
        lastMeetingWinner = 'draw';
      } else {
        const homeWon = lastMeeting.homeGoals > lastMeeting.awayGoals;
        lastMeetingWinner = (homeWon === lastMeeting.isHomeForA) ? 'teamA' : 'teamB';
      }
    }

    // Venue contradiction: Team A is playing at home, but Team B won the last venue meeting
    const lastVenueMeeting = meetings.find(m => m.isHomeForA);
    const venueContradictionFlag = Boolean(
      lastVenueMeeting && (lastVenueMeeting.homeGoals < lastVenueMeeting.awayGoals)
    );

    const meetingNoun = n === 1 ? 'meeting' : 'meetings';

    return {
      totalMeetings: h2hMatches.length,
      filteredRecentCount: n,
      meetings,
      winsA,
      draws,
      winsB,
      sameVenue: {
        n: sameVenueN,
        winsA: sameVenueWinsA,
        draws: sameVenueDraws,
        winsB: sameVenueWinsB,
        avgGoalDiff: sameVenueN > 0 ? Number(((sameVenueGoalsA - sameVenueGoalsB) / sameVenueN).toFixed(2)) : 0,
        avgTotalGoals: sameVenueN > 0 ? Number(((sameVenueGoalsA + sameVenueGoalsB) / sameVenueN).toFixed(2)) : 0,
      },
      reverseVenue: {
        n: reverseVenueN,
        winsA: reverseVenueWinsA,
        draws: reverseVenueDraws,
        winsB: reverseVenueWinsB,
        avgGoalDiff: reverseVenueN > 0 ? Number(((reverseVenueGoalsA - reverseVenueGoalsB) / reverseVenueN).toFixed(2)) : 0,
        avgTotalGoals: reverseVenueN > 0 ? Number(((reverseVenueGoalsA + reverseVenueGoalsB) / reverseVenueN).toFixed(2)) : 0,
      },
      sampleWeight: Number(sampleWeight.toFixed(3)),
      weightDescription: `H2H context (${n} ${meetingNoun} within 5 seasons, weight ${(sampleWeight * 100).toFixed(1)}%, shrinkage applied)`,
      avgGoalDifference: avgGoalDiff,
      avgGoalsA,
      avgGoalsB,
      avgTotalGoals,
      avgTotalCorners,
      cornerMatchesCount,
      avgTotalCards,
      cardMatchesCount,
      normalizedCardRatio: cardMatchesCount > 0 ? Number((sumNormCardRatio / cardMatchesCount).toFixed(4)) : null,
      sameVenueCardMatchesCount,
      sameVenueAvgTotalCards:
        sameVenueCardMatchesCount > 0 ? Number((sumSameVenueCards / sameVenueCardMatchesCount).toFixed(2)) : null,
      avgTotalShots,
      avgTotalShotsOnTarget,
      bttsHitCount,
      over15GoalsCount,
      over25GoalsCount,
      over35GoalsCount,
      bttsRate: n > 0 ? Number((bttsHitCount / n).toFixed(3)) : null,
      over15Rate: n > 0 ? Number((over15GoalsCount / n).toFixed(3)) : null,
      over25Rate: n > 0 ? Number((over25GoalsCount / n).toFixed(3)) : null,
      over35Rate: n > 0 ? Number((over35GoalsCount / n).toFixed(3)) : null,
      referees: Array.from(refereeSet),
      lastMeetingWinner,
      venueContradictionFlag,
    };
  }

  async getHeadToHeadMeetings(
    teamA: string | { id?: string; name?: string },
    teamB: string | { id?: string; name?: string },
    asOfDate?: string,
    competitionCodeHint?: string
  ) {
    this.ensureHydratedFromDbSync();
    const resA = this.resolveCanonicalAndAliases(teamA, competitionCodeHint);
    const resB = this.resolveCanonicalAndAliases(teamB, competitionCodeHint);
    const useRemoteSupabase = isProductionRuntime() || persistenceBackendInfo().isRemoteSupabase;

    if ((useRemoteSupabase || this.inMemoryMatches.size === 0) && isSupabaseConfigured && supabase) {
      try {
        const refMs = asOfDate ? Date.parse(asOfDate) : Date.now();
        const h2hCutoffIso = new Date((Number.isFinite(refMs) ? refMs : Date.now()) - (5 * 365.25 + 7) * 86_400_000).toISOString();
        const homeV = Array.from(resA.idVariants).filter(v => /^[a-zA-Z0-9_-]+$/.test(v)).slice(0, 12);
        const awayV = Array.from(resB.idVariants).filter(v => /^[a-zA-Z0-9_-]+$/.test(v)).slice(0, 12);
        if (homeV.length > 0 && awayV.length > 0) {
          const hIn = homeV.join(',');
          const aIn = awayV.join(',');
          const pairFilter = `and(home_team_id.in.(${hIn}),away_team_id.in.(${aIn})),and(home_team_id.in.(${aIn}),away_team_id.in.(${hIn}))`;
          const { data, error } = await fetchAllRows<StoredMatch>((from, to) =>
            supabase
              .from('matches')
              .select(MATCH_COLUMNS)
              .or(pairFilter)
              .gte('kickoff_time', h2hCutoffIso)
              .not('home_score', 'is', null)
              .not('away_score', 'is', null)
              .order('kickoff_time', { ascending: false })
              .order('id', { ascending: true })
              .range(from, to)
          );
          if (!error && data && data.length > 0) {
            for (const row of data) {
              const normalizedRow: StoredMatch = {
                ...row,
                home_team_id: this.canonicalizeTeamId(row.home_team_id, row.home_team_name, row.competition_code),
                away_team_id: this.canonicalizeTeamId(row.away_team_id, row.away_team_name, row.competition_code),
              };
              this.inMemoryMatches.set(normalizedRow.provider_id || normalizedRow.id, normalizedRow);
            }
            this.rebuildTeamCounts();
          }
        }
      } catch (_) {}
    }

    return this.getHeadToHeadMeetingsSync(teamA, teamB, asOfDate, competitionCodeHint);
  }

  /**
   * Diagnostic Data Status Report
   * Returns:
   * - Joined teams table check: every team with fewer than 10 matches
   * - Per league and season counts
   * - Total matches, earliest and latest date
   * - Unmatched names list and count
   */
  /**
   * Retrieves odds snapshots for a match.
   * If preKickoffOnly is true, only returns odds marked as pre-kickoff
   * (snapshot_type === 'csv_pre_match' or 'live_pre_kickoff'), strictly excluding closing odds.
   */
  async getOdds(matchId: string, preKickoffOnly: boolean = false): Promise<StoredOddsSnapshot[]> {
    const isProduction = isProductionRuntime();

    if (isProduction && (!isSupabaseConfigured || !supabase)) {
      throw new Error('[MatchesStore] Fatal: Supabase persistence is strictly required in production.');
    }

    if (isSupabaseConfigured && supabase) {
      try {
        let query = supabase.from('odds_snapshots').select(ODDS_SNAPSHOT_COLUMNS).eq('match_id', matchId);
        if (preKickoffOnly) {
          query = query.in('snapshot_type', ['csv_pre_match', 'live_pre_kickoff']);
        }
        const { data, error } = await query;
        if (error) {
          if (isProduction) {
            throw new Error(`[MatchesStore] Fatal: Failed to read odds from Supabase in production: ${error.message}`);
          }
          console.warn('[MatchesStore] Supabase getOdds error:', error.message);
        } else if (data) {
          return data as StoredOddsSnapshot[];
        }
      } catch (e) {
        if (isProduction) throw e;
        console.warn('[MatchesStore] Supabase getOdds error:', e);
      }
    }

    // Non-production sandbox fallback only
    const all = Array.from(this.inMemoryOdds.values()).filter(o => o.match_id === matchId);
    if (preKickoffOnly) {
      return all.filter(o => o.snapshot_type === 'csv_pre_match' || o.snapshot_type === 'live_pre_kickoff');
    }
    return all;
  }

  /**
   * Only pre-kickoff odds may be used for forward evaluation and benchmarking.
   */
  async getPreKickoffOdds(matchId: string): Promise<StoredOddsSnapshot[]> {
    return this.getOdds(matchId, true);
  }

  /**
   * Synchronous lookup of real stored bookmaker odds (including Asian Handicap prices)
   * from local SQLite odds_snapshots or in-memory snapshots. Never invents prices.
   */
  getVerifiedOddsSync(matchId: string, existing?: VerifiedMatchOdds): VerifiedMatchOdds | undefined {
    if (!matchId) return existing;

    if (this.oddsByMatchIndex.size === 0 && this.inMemoryOdds.size > 0) {
      this.rebuildOddsIndex();
    }

    let rows: StoredOddsSnapshot[] = [];
    const indexed = this.oddsByMatchIndex.get(matchId);
    if (indexed && indexed.length > 0) {
      rows = indexed.slice();
    } else if (!this.getPreloadCache().has(`odds:${matchId}`)) {
      if (typeof window === 'undefined' && !isProductionRuntime() && !persistenceBackendInfo().isRemoteSupabase) {
        try {
          const db = getLocalDatabase();
          if (db) {
            rows = db
              .prepare(`SELECT ${ODDS_SNAPSHOT_COLUMNS} FROM odds_snapshots WHERE match_id = ?`)
              .all(matchId) as StoredOddsSnapshot[];
            for (const o of rows) {
              const uniqueKey = `${o.match_id}:${o.bookmaker}:${o.market_code}:${o.source}`;
              this.inMemoryOdds.set(uniqueKey, o);
            }
            if (rows.length > 0) {
              this.oddsByMatchIndex.set(matchId, rows.slice());
            }
            this.markPreloadedKeys([`odds:${matchId}`]);
          }
        } catch (_) {}
      }
    }

    if (rows.length === 0) {
      return existing;
    }

    const merged: VerifiedMatchOdds = existing ? { ...existing } : {};
    const ahHome: Record<string, number> = { ...(merged.asianHandicapHome || {}) };
    const ahAway: Record<string, number> = { ...(merged.asianHandicapAway || {}) };
    let hasAh = Object.keys(ahHome).length > 0 || Object.keys(ahAway).length > 0;

    // Prefer pre-kickoff snapshots and Avg / Pinnacle / B365 bookmakers
    const snapshotPriority = (st: string) =>
      st === 'live_pre_kickoff' || st === 'csv_pre_match' ? 0 : 1;
    const bookmakerPriority = (bm: string) => {
      const b = (bm || '').toLowerCase();
      if (b.includes('avg') || b.includes('market')) return 0;
      if (b.includes('pinnacle') || b.includes('ps')) return 1;
      if (b.includes('bet365') || b.includes('b365')) return 2;
      return 3;
    };
    rows.sort(
      (a, b) =>
        snapshotPriority(a.snapshot_type) - snapshotPriority(b.snapshot_type) ||
        bookmakerPriority(a.bookmaker) - bookmakerPriority(b.bookmaker)
    );

    const parseAhLine = (selection: string): number | null => {
      const m = (selection || '').trim().match(/([+-]?\d+(?:\.\d+)?)\s*$/);
      if (!m) return null;
      const val = Number(m[1]);
      return Number.isFinite(val) ? val : null;
    };

    for (const r of rows) {
      if (!r || !r.decimal_odds || r.decimal_odds <= 1.0) continue;
      if (!merged.bookmakerName && r.bookmaker) merged.bookmakerName = r.bookmaker;
      if (!merged.observedAt && r.observed_at) merged.observedAt = r.observed_at;

      if (r.market_code === '1X2_HOME' && !merged.homeWin) merged.homeWin = r.decimal_odds;
      else if (r.market_code === '1X2_DRAW' && !merged.draw) merged.draw = r.decimal_odds;
      else if (r.market_code === '1X2_AWAY' && !merged.awayWin) merged.awayWin = r.decimal_odds;
      else if (r.market_code === 'TOTAL_GOALS_O15' && !merged.over15Goals) merged.over15Goals = r.decimal_odds;
      else if (r.market_code === 'TOTAL_GOALS_U15' && !merged.under15Goals) merged.under15Goals = r.decimal_odds;
      else if (r.market_code === 'TOTAL_GOALS_O25' && !merged.over25Goals) merged.over25Goals = r.decimal_odds;
      else if (r.market_code === 'TOTAL_GOALS_U25' && !merged.under25Goals) merged.under25Goals = r.decimal_odds;
      else if (r.market_code === 'TOTAL_GOALS_O35' && !merged.over35Goals) merged.over35Goals = r.decimal_odds;
      else if (r.market_code === 'TOTAL_GOALS_U35' && !merged.under35Goals) merged.under35Goals = r.decimal_odds;
      else if (r.market_code === 'ASIAN_HANDICAP_HOME') {
        const line = parseAhLine(r.selection);
        if (line !== null) {
          const key = String(line);
          if (!ahHome[key]) {
            ahHome[key] = r.decimal_odds;
            if (merged.asianHandicapLine === undefined) merged.asianHandicapLine = line;
            hasAh = true;
          }
        }
      } else if (r.market_code === 'ASIAN_HANDICAP_AWAY') {
        const line = parseAhLine(r.selection);
        if (line !== null) {
          const key = String(line);
          if (!ahAway[key]) {
            ahAway[key] = r.decimal_odds;
            hasAh = true;
          }
        }
      }
    }

    if (hasAh) {
      merged.asianHandicapHome = ahHome;
      merged.asianHandicapAway = ahAway;
    }

    return Object.keys(merged).length > 0 ? merged : existing;
  }

  /**
   * Batch-reads all stored bookmaker quotes for a set of match IDs (live_pre_kickoff & csv_pre_match).
   * Strictly DB/in-memory read only (0 external API calls).
   */
  async getBookmakerQuotesForMatches(matchIds: string[]): Promise<Record<string, StoredOddsSnapshot[]>> {
    const out: Record<string, StoredOddsSnapshot[]> = {};
    const cleanIds = Array.from(new Set(matchIds.map((id) => String(id).trim()).filter(Boolean)));
    if (cleanIds.length === 0) return out;

    const addRow = (row: StoredOddsSnapshot) => {
      if (!row || !row.match_id || !Number.isFinite(Number(row.decimal_odds)) || Number(row.decimal_odds) <= 1.01) {
        return;
      }
      const list = out[row.match_id] || [];
      list.push({
        id: row.id,
        match_id: String(row.match_id),
        bookmaker: String(row.bookmaker || 'Bookmaker'),
        market_code: String(row.market_code || ''),
        selection: String(row.selection || ''),
        decimal_odds: Number(row.decimal_odds),
        observed_at: row.observed_at ? String(row.observed_at) : null,
        snapshot_type: row.snapshot_type,
        source: String(row.source || 'odds_snapshots'),
      });
      out[row.match_id] = list;
    };

    const oddsColumns = 'id, match_id, bookmaker, market_code, selection, decimal_odds, observed_at, snapshot_type, source';
    const isRemote = persistenceBackendInfo().isRemoteSupabase;
    if (isSupabaseConfigured && supabase && isRemote) {
      for (const batch of chunkArray(cleanIds, 200)) {
        const { data, error } = await supabase
          .from('odds_snapshots')
          .select(oddsColumns)
          .in('match_id', batch)
          .in('snapshot_type', ['live_pre_kickoff', 'csv_pre_match']);
        if (!error && Array.isArray(data)) {
          for (const r of data) addRow(r as StoredOddsSnapshot);
        }
      }
      return out;
    }

    if (typeof window === 'undefined' && !isProductionRuntime()) {
      try {
        const db = getLocalDatabase();
        if (db) {
          for (const batch of chunkArray(cleanIds, 200)) {
            const placeholders = batch.map(() => '?').join(', ');
            const rows = db
              .prepare(
                `SELECT ${oddsColumns} FROM odds_snapshots WHERE match_id IN (${placeholders}) AND snapshot_type IN ('live_pre_kickoff', 'csv_pre_match') ORDER BY observed_at DESC, decimal_odds DESC`
              )
              .all(...batch) as StoredOddsSnapshot[];
            for (const r of rows) addRow(r);
          }
          return out;
        }
      } catch (_) {}
    }

    const wanted = new Set(cleanIds);
    for (const o of this.inMemoryOdds.values()) {
      if (wanted.has(o.match_id) && (o.snapshot_type === 'live_pre_kickoff' || o.snapshot_type === 'csv_pre_match')) {
        addRow(o);
      }
    }
    return out;
  }

  private prepareAndValidateOddsSnapshots(
    snapshots: StoredOddsSnapshot[],
    defaultSource: string,
    defaultSnapshotType: StoredOddsSnapshot['snapshot_type']
  ): {
    validRows: Array<StoredOddsSnapshot & { id: string }>;
    invalidRows: OddsSnapshotInvalidRow[];
  } {
    const ALLOWED_SNAPSHOT_TYPES = new Set<StoredOddsSnapshot['snapshot_type']>([
      'csv_pre_match',
      'csv_closing',
      'live_pre_kickoff',
      'live_in_play',
    ]);
    const deduped = new Map<string, StoredOddsSnapshot & { id: string }>();
    const invalidRows: OddsSnapshotInvalidRow[] = [];

    for (const s of snapshots || []) {
      const matchId = typeof s?.match_id === 'string' ? s.match_id.trim() : '';
      const bookmaker = typeof s?.bookmaker === 'string' ? s.bookmaker.trim() : '';
      const marketCode = typeof s?.market_code === 'string' ? s.market_code.trim() : '';
      const selection = typeof s?.selection === 'string' ? s.selection.trim() : '';
      const source = typeof s?.source === 'string' && s.source.trim() ? s.source.trim() : defaultSource;
      const snapshotType = (s?.snapshot_type || defaultSnapshotType) as StoredOddsSnapshot['snapshot_type'];
      const decOdds = Number(s?.decimal_odds);

      if (!matchId || !bookmaker || !marketCode || !selection) {
        invalidRows.push({
          match_id: matchId || undefined,
          bookmaker: bookmaker || undefined,
          market_code: marketCode || undefined,
          source,
          reason: 'Missing required composite key field (match_id, bookmaker, market_code, selection)',
        });
        continue;
      }

      if (!Number.isFinite(decOdds) || decOdds < 1.01) {
        invalidRows.push({
          match_id: matchId,
          bookmaker,
          market_code: marketCode,
          source,
          reason: `Invalid decimal_odds (${String(s?.decimal_odds)}): must be finite >= 1.01`,
        });
        continue;
      }

      if (!ALLOWED_SNAPSHOT_TYPES.has(snapshotType)) {
        invalidRows.push({
          match_id: matchId,
          bookmaker,
          market_code: marketCode,
          source,
          reason: `Unsupported snapshot_type "${String(snapshotType)}"`,
        });
        continue;
      }

      let resolvedId: string;
      const explicitId = s?.id !== undefined && s?.id !== null ? String(s.id).trim() : '';
      if (explicitId) {
        if (!isValidUuid(explicitId)) {
          invalidRows.push({
            match_id: matchId,
            bookmaker,
            market_code: marketCode,
            source,
            id: explicitId,
            reason: `Invalid UUID syntax for odds_snapshots.id: "${explicitId}"`,
          });
          continue;
        }
        resolvedId = explicitId.toLowerCase();
      } else {
        resolvedId = buildOddsSnapshotUuid({
          match_id: matchId,
          market_code: marketCode,
          selection,
          bookmaker,
          source,
        });
        if (!isValidUuid(resolvedId)) {
          invalidRows.push({
            match_id: matchId,
            bookmaker,
            market_code: marketCode,
            source,
            reason: 'Generated deterministic UUID failed validation',
          });
          continue;
        }
      }

      const observedAt =
        s.observed_at === null
          ? null
          : typeof s.observed_at === 'string' && s.observed_at.trim()
            ? s.observed_at.trim()
            : snapshotType === 'live_pre_kickoff' || snapshotType === 'live_in_play'
              ? new Date().toISOString()
              : null;

      const normalized: StoredOddsSnapshot & { id: string } = {
        id: resolvedId,
        match_id: matchId,
        bookmaker,
        market_code: marketCode,
        selection,
        decimal_odds: Math.round(decOdds * 1000) / 1000,
        observed_at: observedAt,
        snapshot_type: snapshotType,
        source,
      };
      const uniqueKey = `${matchId}:${bookmaker}:${marketCode}:${source}`;
      deduped.set(uniqueKey, normalized);
    }

    return {
      validRows: Array.from(deduped.values()),
      invalidRows,
    };
  }

  private async logInvalidOddsSnapshotRows(
    rows: OddsSnapshotInvalidRow[],
    savedCount: number,
    contextTag: string
  ): Promise<void> {
    if (!rows || rows.length === 0) return;
    const sampleReasons = rows.slice(0, 8).map((r) => ({
      match_id: r.match_id || null,
      market_code: r.market_code || null,
      bookmaker: r.bookmaker || null,
      source: r.source || null,
      reason: r.reason,
    }));
    const summaryReason = `${contextTag}: skipped ${rows.length} invalid/failed odds_snapshots rows (${savedCount} upserted). First reason: ${rows[0].reason}`;
    try {
      await recordProviderCall({
        timestamp: new Date().toISOString(),
        provider: 'odds_snapshots_upsert',
        endpoint: 'odds_snapshots',
        method: 'UPSERT',
        statusCode: savedCount > 0 ? 207 : 422,
        ok: false,
        latencyMs: 0,
        syncMode: 'partial_failure',
        quotaHeaders: {},
        quotaRemaining: null,
        responseBody: JSON.stringify({
          skipped: rows.length,
          upserted: savedCount,
          samples: sampleReasons,
        }).slice(0, 600),
        error: summaryReason.slice(0, 500),
      });
    } catch {
      // Never block sync pipeline on diagnostic log write
    }
  }

  private async upsertOddsSnapshotBatchWithIsolation(
    rows: Array<StoredOddsSnapshot & { id: string }>,
    contextTag: string
  ): Promise<{
    saved: number;
    succeededRows: Array<StoredOddsSnapshot & { id: string }>;
    failedRows: OddsSnapshotInvalidRow[];
    fatalError: string | null;
  }> {
    if (!rows || rows.length === 0) {
      return { saved: 0, succeededRows: [], failedRows: [], fatalError: null };
    }
    if (!isSupabaseConfigured || !supabase) {
      return {
        saved: rows.length,
        succeededRows: rows,
        failedRows: [],
        fatalError: null,
      };
    }

    const succeededRows: Array<StoredOddsSnapshot & { id: string }> = [];
    const failedRows: OddsSnapshotInvalidRow[] = [];
    let fatalError: string | null = null;
    const MAX_SINGLE_ROW_FAILURES = 25;

    const processSlice = async (slice: Array<StoredOddsSnapshot & { id: string }>): Promise<void> => {
      if (slice.length === 0 || fatalError) return;
      const { error } = await supabase.from('odds_snapshots').upsert(slice, {
        onConflict: 'match_id,bookmaker,market_code,source',
      });
      if (!error) {
        succeededRows.push(...slice);
        return;
      }

      if (error.code === 'PERSISTENCE_MISCONFIGURED') {
        fatalError = error.message;
        return;
      }

      if (slice.length === 1) {
        const row = slice[0];
        failedRows.push({
          match_id: row.match_id,
          bookmaker: row.bookmaker,
          market_code: row.market_code,
          source: row.source,
          id: row.id,
          reason: `${contextTag}: ${error.message}`,
        });
        if (failedRows.length >= MAX_SINGLE_ROW_FAILURES && succeededRows.length === 0) {
          fatalError = `Systemic odds_snapshots upsert failure after ${failedRows.length} rejected rows: ${error.message}`;
        }
        return;
      }

      const mid = Math.floor(slice.length / 2);
      await processSlice(slice.slice(0, mid));
      await processSlice(slice.slice(mid));
    };

    for (const chunk of chunkArray(rows, 250)) {
      await processSlice(chunk);
      if (fatalError) break;
    }

    return {
      saved: succeededRows.length,
      succeededRows,
      failedRows,
      fatalError,
    };
  }

  /**
   * Ensures parent `matches` (and `teams`) rows exist for upcoming fixtures before inserting
   * `odds_snapshots` rows so `fk_odds_snapshots_match` does not reject upcoming match prices.
   * Never overwrites existing `matches` rows (especially FINISHED historical matches).
   */
  async ensureParentMatchesForLiveOdds(parentMatches: StoredMatch[]): Promise<number> {
    if (!parentMatches || parentMatches.length === 0) return 0;
    this.ensureHydratedFromDbSync();

    const uniqueById = new Map<string, StoredMatch>();
    for (const raw of parentMatches) {
      const id = String(raw?.id || '').trim();
      if (!id) continue;
      const homeId = this.canonicalizeTeamId(raw.home_team_id, raw.home_team_name, raw.competition_code);
      const awayId = this.canonicalizeTeamId(raw.away_team_id, raw.away_team_name, raw.competition_code);
      uniqueById.set(id, {
        ...raw,
        id,
        provider_id: String(raw.provider_id || id),
        home_team_id: homeId,
        away_team_id: awayId,
        kickoff_date: raw.kickoff_date || (raw.kickoff_time ? raw.kickoff_time.slice(0, 10) : null),
      });
    }

    const candidates = Array.from(uniqueById.values());
    if (candidates.length === 0) return 0;

    if (!isSupabaseConfigured || !supabase) {
      for (const m of candidates) {
        if (!this.inMemoryMatches.has(m.provider_id)) {
          this.inMemoryMatches.set(m.provider_id, m);
        }
      }
      return candidates.length;
    }

    const existingIds = new Set<string>();
    const existingPids = new Set<string>();
    const allIds = candidates.map((c) => c.id);
    for (const batch of chunkArray(allIds, 100)) {
      const { data } = await supabase
        .from('matches')
        .select('id, provider_id')
        .in('id', batch);
      for (const r of data || []) {
        if (r?.id) existingIds.add(String(r.id));
        if (r?.provider_id) existingPids.add(String(r.provider_id));
      }
    }

    const missing = candidates.filter((c) => !existingIds.has(c.id) && !existingPids.has(c.provider_id));
    if (missing.length === 0) return 0;

    const teamMap = new Map<string, {
      id: string;
      name: string;
      short_name: string;
      competition_code: string;
      tla: null;
      attack_rating: null;
      defense_rating: null;
      corner_attack_rating: null;
      discipline_rating: null;
      sample_matches: null;
      is_promoted: number;
    }>();

    for (const m of missing) {
      for (const [tId, tName] of [
        [m.home_team_id, m.home_team_name],
        [m.away_team_id, m.away_team_name],
      ] as const) {
        if (!tId || teamMap.has(tId)) continue;
        teamMap.set(tId, {
          id: tId,
          name: tName || tId,
          short_name: displayName(tName || tId),
          competition_code: m.competition_code,
          tla: null,
          attack_rating: null,
          defense_rating: null,
          corner_attack_rating: null,
          discipline_rating: null,
          sample_matches: null,
          is_promoted: PROMOTED_BRAZIL_2026_IDS.has(tId) || this.promotedTeamIds.has(tId) ? 1 : 0,
        });
      }
    }

    for (const teamBatch of chunkArray(Array.from(teamMap.values()), 250)) {
      const { error: teamErr } = await supabase.from('teams').upsert(teamBatch, { onConflict: 'id' });
      if (teamErr) {
        console.warn('[MatchesStore] ensureParentMatchesForLiveOdds teams warning:', teamErr.message);
      }
    }

    let created = 0;
    for (const matchBatch of chunkArray(missing, 100)) {
      const { error } = await supabase.from('matches').upsert(matchBatch, { onConflict: 'provider_id' });
      if (!error) {
        created += matchBatch.length;
        for (const m of matchBatch) {
          if (!this.inMemoryMatches.has(m.provider_id)) {
            this.inMemoryMatches.set(m.provider_id, m);
          }
        }
      } else {
        for (const single of matchBatch) {
          const { error: singleErr } = await supabase.from('matches').upsert(single, { onConflict: 'provider_id' });
          if (!singleErr) {
            created++;
            if (!this.inMemoryMatches.has(single.provider_id)) {
              this.inMemoryMatches.set(single.provider_id, single);
            }
          }
        }
      }
    }

    return created;
  }

  private async filterChangedOddsSnapshots(
    rows: Array<StoredOddsSnapshot & { id: string }>
  ): Promise<{
    changedRows: Array<StoredOddsSnapshot & { id: string }>;
    unchangedCount: number;
  }> {
    if (!rows || rows.length === 0) {
      return { changedRows: [], unchangedCount: 0 };
    }

    const existingByKey = new Map<string, Pick<StoredOddsSnapshot, 'decimal_odds' | 'snapshot_type' | 'selection'>>();
    for (const [k, v] of this.inMemoryOdds.entries()) {
      existingByKey.set(k, v);
    }

    if (isSupabaseConfigured && supabase) {
      const matchIds = Array.from(new Set(rows.map((r) => r.match_id).filter(Boolean)));
      for (const batch of chunkArray(matchIds, 150)) {
        try {
          const { data } = await supabase
            .from('odds_snapshots')
            .select('match_id, bookmaker, market_code, source, decimal_odds, snapshot_type, selection')
            .in('match_id', batch);
          if (Array.isArray(data)) {
            for (const item of data as any[]) {
              const key = `${item.match_id}:${item.bookmaker}:${item.market_code}:${item.source}`;
              existingByKey.set(key, {
                decimal_odds: Number(item.decimal_odds),
                snapshot_type: item.snapshot_type,
                selection: String(item.selection || ''),
              });
            }
          }
        } catch {
          // If lookup fails, fall back to writing all valid rows safely
          return { changedRows: rows, unchangedCount: 0 };
        }
      }
    }

    const changedRows: Array<StoredOddsSnapshot & { id: string }> = [];
    let unchangedCount = 0;
    for (const row of rows) {
      const key = `${row.match_id}:${row.bookmaker}:${row.market_code}:${row.source}`;
      const existing = existingByKey.get(key);
      if (isOddsSnapshotUnchanged(existing, row)) {
        unchangedCount++;
      } else {
        changedRows.push(row);
      }
    }
    return { changedRows, unchangedCount };
  }

  /**
   * Persists only changed/new live pre-kickoff bookmaker snapshots into odds_snapshots + in-memory cache.
   * Uses deterministic RFC 4122 UUID v5 IDs, validates every row before persistence,
   * skips unchanged odds to minimize DB churn, and isolates partial batch failures.
   */
  async upsertLiveOddsSnapshotsDetailed(snapshots: StoredOddsSnapshot[]): Promise<OddsSnapshotsUpsertResult> {
    if (!snapshots || snapshots.length === 0) {
      return { upserted: 0, skipped: 0, unchangedSkipped: 0, invalidCount: 0, failedCount: 0, invalidRows: [], errors: [] };
    }

    const { validRows, invalidRows } = this.prepareAndValidateOddsSnapshots(
      snapshots,
      'the-odds-api',
      'live_pre_kickoff'
    );
    const errors: string[] = [];

    let saved = 0;
    let unchangedSkipped = 0;
    let failedRows: OddsSnapshotInvalidRow[] = [];

    if (validRows.length > 0) {
      const { changedRows, unchangedCount } = await this.filterChangedOddsSnapshots(validRows);
      unchangedSkipped = unchangedCount;

      if (changedRows.length > 0) {
        if (isSupabaseConfigured && supabase) {
          const persistOut = await this.upsertOddsSnapshotBatchWithIsolation(
            changedRows,
            'upsertLiveOddsSnapshots'
          );
          saved = persistOut.saved;
          failedRows = persistOut.failedRows;
          for (const row of persistOut.succeededRows) {
            const uniqueKey = `${row.match_id}:${row.bookmaker}:${row.market_code}:${row.source}`;
            this.inMemoryOdds.set(uniqueKey, row);
          }
          if (persistOut.succeededRows.length > 0) {
            this.rebuildOddsIndex();
          }
          if (persistOut.fatalError) {
            errors.push(persistOut.fatalError);
          }
        } else {
          for (const row of changedRows) {
            const uniqueKey = `${row.match_id}:${row.bookmaker}:${row.market_code}:${row.source}`;
            this.inMemoryOdds.set(uniqueKey, row);
          }
          this.rebuildOddsIndex();
          saved = changedRows.length;
        }
      }
    }

    const allSkippedRows = [...invalidRows, ...failedRows];
    if (allSkippedRows.length > 0) {
      await this.logInvalidOddsSnapshotRows(allSkippedRows, saved, 'upsertLiveOddsSnapshots');
      if (failedRows.length > 0) {
        errors.push(`Skipped ${failedRows.length} rows during odds_snapshots upsert (see provider_call_logs)`);
      }
      if (invalidRows.length > 0) {
        errors.push(`Skipped ${invalidRows.length} invalid rows before odds_snapshots upsert (see provider_call_logs)`);
      }
    }

    return {
      upserted: saved,
      skipped: allSkippedRows.length + unchangedSkipped,
      unchangedSkipped,
      invalidCount: invalidRows.length,
      failedCount: failedRows.length,
      invalidRows: allSkippedRows,
      errors,
    };
  }

  /**
   * Daily retention job for odds_snapshots + ephemeral logs:
   * - Drops non-closing odds_snapshots older than retentionDays (120d) not tied to Record picks
   * - Drops duplicate intermediate snapshots (>7d) while keeping first, latest pre-kickoff, and closing
   * - Prunes ephemeral provider_call_logs (>30d) and api_response_logs (>14d)
   */
  async pruneRetentionData(options?: {
    retentionDays?: number;
    intermediateDays?: number;
    callLogDays?: number;
  }): Promise<{
    deletedExpiredOdds: number;
    deletedIntermediateOdds: number;
    deletedOldCallLogs: number;
  }> {
    const retentionDays = Math.max(30, options?.retentionDays ?? 120);
    const intermediateDays = Math.max(3, options?.intermediateDays ?? 7);
    const callLogDays = Math.max(7, options?.callLogDays ?? 30);

    let deletedExpiredOdds = 0;
    let deletedIntermediateOdds = 0;
    let deletedOldCallLogs = 0;

    if (!isSupabaseConfigured || !supabase) {
      return { deletedExpiredOdds, deletedIntermediateOdds, deletedOldCallLogs };
    }

    const cutoffRetentionIso = new Date(Date.now() - retentionDays * 86_400_000).toISOString();
    const cutoffIntermediateIso = new Date(Date.now() - intermediateDays * 86_400_000).toISOString();
    const cutoffCallLogIso = new Date(Date.now() - callLogDays * 86_400_000).toISOString();
    const cutoffApiLogIso = new Date(Date.now() - 14 * 86_400_000).toISOString();

    try {
      const protectedIds = new Set<string>();
      const { data: pickRows } = await fetchAllRows<{ fixture_id: string }>((from, to) =>
        supabase
          .from('football_picks')
          .select('fixture_id')
          .order('fixture_id', { ascending: true })
          .range(from, to)
      );
      for (const r of pickRows || []) {
        if (r?.fixture_id) protectedIds.add(String(r.fixture_id));
      }

      const { data: oldRows } = await supabase
        .from('odds_snapshots')
        .select('id, match_id, market_code, bookmaker, observed_at, snapshot_type')
        .not('observed_at', 'is', null)
        .lt('observed_at', cutoffIntermediateIso)
        .neq('snapshot_type', 'csv_closing')
        .order('observed_at', { ascending: true })
        .limit(3000);

      if (Array.isArray(oldRows) && oldRows.length > 0) {
        const toDeleteExpired: string[] = [];
        const byGroup = new Map<string, Array<{ id: string; observed_at: string; snapshot_type: string }>>();

        for (const r of oldRows as any[]) {
          const matchId = String(r.match_id || '');
          const obsAt = String(r.observed_at || '');
          if (obsAt && obsAt < cutoffRetentionIso && !protectedIds.has(matchId)) {
            toDeleteExpired.push(String(r.id));
            continue;
          }
          const groupKey = `${matchId}:${r.market_code}:${r.bookmaker}`;
          const list = byGroup.get(groupKey) || [];
          list.push({ id: String(r.id), observed_at: obsAt, snapshot_type: String(r.snapshot_type || '') });
          byGroup.set(groupKey, list);
        }

        const toDeleteIntermediate: string[] = [];
        for (const group of byGroup.values()) {
          if (group.length <= 2) continue;
          group.sort((a, b) => a.observed_at.localeCompare(b.observed_at));
          const keepIds = new Set<string>();
          keepIds.add(group[0].id);
          const preRows = group.filter(
            (g) => g.snapshot_type === 'live_pre_kickoff' || g.snapshot_type === 'csv_pre_match'
          );
          if (preRows.length > 0) keepIds.add(preRows[preRows.length - 1].id);
          const closeRows = group.filter((g) => g.snapshot_type === 'csv_closing');
          if (closeRows.length > 0) keepIds.add(closeRows[closeRows.length - 1].id);
          for (const g of group) {
            if (!keepIds.has(g.id)) toDeleteIntermediate.push(g.id);
          }
        }

        for (const chunk of chunkArray(toDeleteExpired, 200)) {
          const { error } = await supabase.from('odds_snapshots').delete().in('id', chunk);
          if (!error) deletedExpiredOdds += chunk.length;
        }
        for (const chunk of chunkArray(toDeleteIntermediate, 200)) {
          const { error } = await supabase.from('odds_snapshots').delete().in('id', chunk);
          if (!error) deletedIntermediateOdds += chunk.length;
        }
      }

      const { data: deletedLogs } = await supabase
        .from('provider_call_logs')
        .delete()
        .lt('timestamp', cutoffCallLogIso)
        .select('id');
      if (Array.isArray(deletedLogs)) deletedOldCallLogs += deletedLogs.length;

      await supabase.from('api_response_logs').delete().lt('created_at', cutoffApiLogIso);
    } catch (err: any) {
      console.warn('[MatchesStore] Retention pruning warning:', err?.message || err);
    }

    return {
      deletedExpiredOdds,
      deletedIntermediateOdds,
      deletedOldCallLogs,
    };
  }

  /**
   * Backward-compatible wrapper returning count of upserted live odds snapshots.
   */
  async upsertLiveOddsSnapshots(snapshots: StoredOddsSnapshot[]): Promise<number> {
    const res = await this.upsertLiveOddsSnapshotsDetailed(snapshots);
    return res.upserted;
  }

  /**
   * Diagnostic Data Status Report
   * Reads from Supabase in production and fails loudly otherwise.
   * Computes counts, earliest/latest dates, league aggregates, and teams under 8 matches using SQL aggregates
   * (Postgres RPC `get_calibrall_data_status_aggregates` or local SQLite SQL), with full paginated fallback.
   */
  async getDataStatus(): Promise<DataStatusReport> {
    const isProduction = isProductionRuntime();
    const isRemote = persistenceBackendInfo().isRemoteSupabase;
    let storeUsed: 'supabase' | 'in-memory' = 'in-memory';
    let aggregationMethod: DataStatusReport['aggregationMethod'] = 'paginated_fallback';

    if (isProduction && (!isSupabaseConfigured || !supabase)) {
      throw new Error(
        '[MatchesStore] Fatal: Supabase persistence is strictly required in production environment, but Supabase is not configured.'
      );
    }

    const KNOWN_LEAGUES: { code: string; name: string; aliases: string[] }[] = [
      { code: 'E0', name: 'Premier League (England)', aliases: ['PL'] },
      { code: 'E1', name: 'Championship (England)', aliases: ['ELC'] },
      { code: 'E2', name: 'League One (England)', aliases: [] },
      { code: 'E3', name: 'League Two (England)', aliases: [] },
      { code: 'EC', name: 'National League (England)', aliases: [] },
      { code: 'SC0', name: 'Premiership (Scotland)', aliases: ['SP'] },
      { code: 'SC1', name: 'Championship (Scotland)', aliases: [] },
      { code: 'SC2', name: 'League One (Scotland)', aliases: [] },
      { code: 'SC3', name: 'League Two (Scotland)', aliases: [] },
      { code: 'SP1', name: 'La Liga (Spain)', aliases: ['PD'] },
      { code: 'SP2', name: 'Segunda División (Spain)', aliases: [] },
      { code: 'I1', name: 'Serie A (Italy)', aliases: ['SA'] },
      { code: 'I2', name: 'Serie B (Italy)', aliases: [] },
      { code: 'D1', name: 'Bundesliga (Germany)', aliases: ['BL1'] },
      { code: 'D2', name: '2. Bundesliga (Germany)', aliases: [] },
      { code: 'F1', name: 'Ligue 1 (France)', aliases: ['FL1'] },
      { code: 'F2', name: 'Ligue 2 (France)', aliases: [] },
      { code: 'N1', name: 'Eredivisie (Netherlands)', aliases: ['DED'] },
      { code: 'B1', name: 'Pro League (Belgium)', aliases: [] },
      { code: 'P1', name: 'Primeira Liga (Portugal)', aliases: ['PPL'] },
      { code: 'T1', name: 'Süper Lig (Turkey)', aliases: ['TSL'] },
      { code: 'G1', name: 'Super League (Greece)', aliases: [] },
      { code: 'ARG', name: 'Liga Profesional (Argentina)', aliases: [] },
      { code: 'AUT', name: 'Bundesliga (Austria)', aliases: [] },
      { code: 'BSA', name: 'Série A (Brazil)', aliases: ['BRA'] },
      { code: 'CHN', name: 'Super League (China)', aliases: [] },
      { code: 'DNK', name: 'Superliga (Denmark)', aliases: [] },
      { code: 'FIN', name: 'Veikkausliiga (Finland)', aliases: [] },
      { code: 'IRL', name: 'Premier Division (Ireland)', aliases: [] },
      { code: 'JPN', name: 'J1 League (Japan)', aliases: [] },
      { code: 'MEX', name: 'Liga MX (Mexico)', aliases: [] },
      { code: 'NOR', name: 'Eliteserien (Norway)', aliases: [] },
      { code: 'POL', name: 'Ekstraklasa (Poland)', aliases: [] },
      { code: 'ROU', name: 'Liga I (Romania)', aliases: ['ROM'] },
      { code: 'RUS', name: 'Premier League (Russia)', aliases: [] },
      { code: 'SWE', name: 'Allsvenskan (Sweden)', aliases: [] },
      { code: 'SWZ', name: 'Super League (Switzerland)', aliases: ['SUI'] },
      { code: 'USA', name: 'Major League Soccer (USA)', aliases: [] },
    ];

    interface LeagueAggBucket {
      count: number;
      earliestDate: string | null;
      latestDate: string | null;
      cardsCount: number;
      cornersCount: number;
      halfTimeGoalsCount: number;
      refereeCount: number;
      cardsSeasons: Set<string>;
      cornersSeasons: Set<string>;
      halfTimeGoalsSeasons: Set<string>;
      refereeSeasons: Set<string>;
    }

    let totalMatches = 0;
    let earliestDate: string | null = null;
    let latestDate: string | null = null;
    const leagueSeasonList: DataStatusReport['matchesPerLeagueAndSeason'] = [];
    const leagueStatsMap = new Map<string, LeagueAggBucket>();
    const league14dMap = new Map<string, number>();
    const cutoff14dYmd = new Date(Date.now() - 14 * 86_400_000).toISOString().slice(0, 10);
    const cutoff14dIso = `${cutoff14dYmd}T00:00:00Z`;
    const leagueAhCountMap = new Map<string, number>();
    const leagueAhSeasonsMap = new Map<string, Set<string>>();
    const teamMatchesMap = new Map<string, { count: number; earliestDate: string | null; latestDate: string | null }>();
    const teamFinishedCounts = new Map<string, number>();
    let registeredTeams: { id: string; name: string; shortName: string; competitionCode: string; sampleMatches: number }[] = [];

    const mergeTeamMetric = (
      map: Map<string, { count: number; earliestDate: string | null; latestDate: string | null }>,
      rawId: string,
      addCount: number,
      eDate: string | null,
      lDate: string | null
    ) => {
      const canonId = this.canonicalizeTeamId(rawId);
      const prev = map.get(canonId) || { count: 0, earliestDate: null, latestDate: null };
      prev.count += addCount;
      if (eDate && (!prev.earliestDate || eDate < prev.earliestDate)) prev.earliestDate = eDate;
      if (lDate && (!prev.latestDate || lDate > prev.latestDate)) prev.latestDate = lDate;
      map.set(canonId, prev);
    };

    const mergeFinishedTeamCount = (rawId: string, addCount: number) => {
      const canonId = this.canonicalizeTeamId(rawId);
      teamFinishedCounts.set(canonId, (teamFinishedCounts.get(canonId) || 0) + addCount);
    };

    let sqlAggregated = false;

    // 1A. Primary Production Path: Postgres SQL Aggregate RPC (`get_calibrall_data_status_aggregates`)
    if (isRemote && isSupabaseConfigured && supabase) {
      try {
        const rpcRes = await supabase.rpc('get_calibrall_data_status_aggregates');
        if (!rpcRes.error && rpcRes.data && typeof rpcRes.data === 'object') {
          const payload = rpcRes.data as any;
          totalMatches = Number(payload.totalMatches) || 0;
          earliestDate = payload.earliestDate || null;
          latestDate = payload.latestDate || null;

          if (Array.isArray(payload.matchesPerLeagueAndSeason)) {
            for (const row of payload.matchesPerLeagueAndSeason) {
              leagueSeasonList.push({
                league: String(row.league || ''),
                season: String(row.season || ''),
                count: Number(row.count) || 0,
                earliestDate: String(row.earliestDate || ''),
                latestDate: String(row.latestDate || ''),
              });
            }
          }

          if (Array.isArray(payload.leagueAggs)) {
            for (const row of payload.leagueAggs) {
              const code = String(row.league || '').toUpperCase();
              if (!code) continue;
              leagueStatsMap.set(code, {
                count: Number(row.count) || 0,
                earliestDate: row.earliestDate || null,
                latestDate: row.latestDate || null,
                cardsCount: Number(row.cardsCount) || 0,
                cornersCount: Number(row.cornersCount) || 0,
                halfTimeGoalsCount: Number(row.halfTimeGoalsCount) || 0,
                refereeCount: Number(row.refereeCount) || 0,
                cardsSeasons: new Set(Array.isArray(row.cardsSeasons) ? row.cardsSeasons : []),
                cornersSeasons: new Set(Array.isArray(row.cornersSeasons) ? row.cornersSeasons : []),
                halfTimeGoalsSeasons: new Set(Array.isArray(row.halfTimeGoalsSeasons) ? row.halfTimeGoalsSeasons : []),
                refereeSeasons: new Set(Array.isArray(row.refereeSeasons) ? row.refereeSeasons : []),
              });
            }
          }

          if (Array.isArray(payload.leagueAhAggs)) {
            for (const row of payload.leagueAhAggs) {
              const code = String(row.league || '').toUpperCase();
              if (!code) continue;
              leagueAhCountMap.set(code, Number(row.asianHandicapCount) || 0);
              leagueAhSeasonsMap.set(code, new Set(Array.isArray(row.asianHandicapSeasons) ? row.asianHandicapSeasons : []));
            }
          }

          if (Array.isArray(payload.teamAggs)) {
            for (const row of payload.teamAggs) {
              const rawId = String(row.teamId || '');
              if (!rawId) continue;
              mergeTeamMetric(
                teamMatchesMap,
                rawId,
                Number(row.totalCount) || 0,
                row.earliestDate || null,
                row.latestDate || null
              );
              mergeFinishedTeamCount(rawId, Number(row.finishedCount) || 0);
            }
          }

          const [{ data: teamRows, error: teamErr }, { data: recent14Rows }] = await Promise.all([
            fetchAllRows((from, to) =>
              supabase
                .from('teams')
                .select('id, name, short_name, competition_code, sample_matches')
                .order('id', { ascending: true })
                .range(from, to)
            ),
            fetchAllRows<{ competition_code: string }>((from, to) =>
              supabase
                .from('matches')
                .select('id, competition_code')
                .gte('kickoff_time', cutoff14dIso)
                .order('id', { ascending: true })
                .range(from, to)
            ).catch(() => ({ data: [] as Array<{ competition_code: string }> })),
          ]);
          if (teamErr && isProduction) {
            throw new Error(`[MatchesStore] Fatal: Failed to read teams from Supabase: ${teamErr.message}`);
          }
          if (teamRows) {
            registeredTeams = teamRows.map((t: any) => ({
              id: t.id,
              name: t.name,
              shortName: t.short_name,
              competitionCode: t.competition_code,
              sampleMatches: t.sample_matches ?? 0,
            }));
          }
          for (const r of recent14Rows || []) {
            const code = String((r as any).competition_code || '').toUpperCase();
            if (code) league14dMap.set(code, (league14dMap.get(code) || 0) + 1);
          }

          storeUsed = 'supabase';
          aggregationMethod = 'postgres_sql_rpc';
          sqlAggregated = true;
        }
      } catch (err) {
        if (isProduction && String((err as any)?.message || '').includes('Fatal:')) {
          throw err;
        }
        // If RPC isn't installed in live DB yet, gracefully fall through to full paginated fallback
      }
    }

    // 1B. Local Development / Test SQLite SQL Aggregates Path (no full row dump into Node memory)
    if (!sqlAggregated && !isProduction && !isRemote && typeof window === 'undefined') {
      try {
        const db = getLocalDatabase();
        if (db) {
          const summaryRow = db.prepare(`
            SELECT
              COUNT(*) AS totalMatches,
              MIN(COALESCE(kickoff_time, kickoff_date)) AS earliestDate,
              MAX(COALESCE(kickoff_time, kickoff_date)) AS latestDate
            FROM matches
          `).get() as { totalMatches: number; earliestDate: string | null; latestDate: string | null } | undefined;

          totalMatches = Number(summaryRow?.totalMatches) || 0;
          earliestDate = summaryRow?.earliestDate || null;
          latestDate = summaryRow?.latestDate || null;

          const lsRows = db.prepare(`
            SELECT
              competition_code AS league,
              season,
              COUNT(*) AS count,
              MIN(COALESCE(kickoff_time, kickoff_date)) AS earliestDate,
              MAX(COALESCE(kickoff_time, kickoff_date)) AS latestDate
            FROM matches
            GROUP BY competition_code, season
            ORDER BY competition_code ASC, season DESC
          `).all() as Array<{ league: string; season: string; count: number; earliestDate: string; latestDate: string }>;

          for (const r of lsRows) {
            leagueSeasonList.push({
              league: r.league,
              season: r.season,
              count: Number(r.count) || 0,
              earliestDate: r.earliestDate || '',
              latestDate: r.latestDate || '',
            });
          }

          const leagueAggRows = db.prepare(`
            SELECT
              UPPER(competition_code) AS league,
              COUNT(*) AS count,
              MIN(COALESCE(kickoff_time, kickoff_date)) AS earliestDate,
              MAX(COALESCE(kickoff_time, kickoff_date)) AS latestDate,
              SUM(CASE WHEN COALESCE(kickoff_date, SUBSTR(kickoff_time, 1, 10)) >= ? THEN 1 ELSE 0 END) AS matchesLast14Days,
              SUM(CASE WHEN home_yellow_cards IS NOT NULL OR away_yellow_cards IS NOT NULL OR home_red_cards IS NOT NULL OR away_red_cards IS NOT NULL THEN 1 ELSE 0 END) AS cardsCount,
              SUM(CASE WHEN home_corners IS NOT NULL OR away_corners IS NOT NULL THEN 1 ELSE 0 END) AS cornersCount,
              SUM(CASE WHEN home_half_time_score IS NOT NULL OR away_half_time_score IS NOT NULL THEN 1 ELSE 0 END) AS halfTimeGoalsCount,
              SUM(CASE WHEN referee IS NOT NULL AND TRIM(referee) != '' THEN 1 ELSE 0 END) AS refereeCount,
              GROUP_CONCAT(DISTINCT CASE WHEN home_yellow_cards IS NOT NULL OR away_yellow_cards IS NOT NULL OR home_red_cards IS NOT NULL OR away_red_cards IS NOT NULL THEN season END) AS cardsSeasonsCsv,
              GROUP_CONCAT(DISTINCT CASE WHEN home_corners IS NOT NULL OR away_corners IS NOT NULL THEN season END) AS cornersSeasonsCsv,
              GROUP_CONCAT(DISTINCT CASE WHEN home_half_time_score IS NOT NULL OR away_half_time_score IS NOT NULL THEN season END) AS htSeasonsCsv,
              GROUP_CONCAT(DISTINCT CASE WHEN referee IS NOT NULL AND TRIM(referee) != '' THEN season END) AS refSeasonsCsv
            FROM matches
            GROUP BY UPPER(competition_code)
          `).all(cutoff14dYmd) as Array<any>;

          for (const r of leagueAggRows) {
            const splitSet = (csv: unknown) =>
              new Set(typeof csv === 'string' && csv ? csv.split(',').filter(Boolean) : []);
            const code = String(r.league);
            league14dMap.set(code, Number(r.matchesLast14Days) || 0);
            leagueStatsMap.set(code, {
              count: Number(r.count) || 0,
              earliestDate: r.earliestDate || null,
              latestDate: r.latestDate || null,
              cardsCount: Number(r.cardsCount) || 0,
              cornersCount: Number(r.cornersCount) || 0,
              halfTimeGoalsCount: Number(r.halfTimeGoalsCount) || 0,
              refereeCount: Number(r.refereeCount) || 0,
              cardsSeasons: splitSet(r.cardsSeasonsCsv),
              cornersSeasons: splitSet(r.cornersSeasonsCsv),
              halfTimeGoalsSeasons: splitSet(r.htSeasonsCsv),
              refereeSeasons: splitSet(r.refSeasonsCsv),
            });
          }

          const ahAggRows = db.prepare(`
            SELECT
              UPPER(m.competition_code) AS league,
              COUNT(DISTINCT o.match_id) AS asianHandicapCount,
              GROUP_CONCAT(DISTINCT m.season) AS ahSeasonsCsv
            FROM odds_snapshots o
            JOIN matches m ON m.provider_id = o.match_id
            WHERE o.market_code LIKE 'ASIAN_HANDICAP%'
            GROUP BY UPPER(m.competition_code)
          `).all() as Array<any>;

          for (const r of ahAggRows) {
            const code = String(r.league || '').toUpperCase();
            if (!code) continue;
            leagueAhCountMap.set(code, Number(r.asianHandicapCount) || 0);
            leagueAhSeasonsMap.set(
              code,
              new Set(typeof r.ahSeasonsCsv === 'string' && r.ahSeasonsCsv ? r.ahSeasonsCsv.split(',').filter(Boolean) : [])
            );
          }

          const teamAggRows = db.prepare(`
            SELECT
              team_id AS teamId,
              COUNT(*) AS totalCount,
              SUM(CASE WHEN status = 'FINISHED' OR home_score IS NOT NULL THEN 1 ELSE 0 END) AS finishedCount,
              MIN(dt) AS earliestDate,
              MAX(dt) AS latestDate
            FROM (
              SELECT home_team_id AS team_id, status, home_score, COALESCE(kickoff_time, kickoff_date) AS dt FROM matches
              UNION ALL
              SELECT away_team_id AS team_id, status, home_score, COALESCE(kickoff_time, kickoff_date) AS dt FROM matches
            ) t
            GROUP BY team_id
          `).all() as Array<{ teamId: string; totalCount: number; finishedCount: number; earliestDate: string | null; latestDate: string | null }>;

          for (const r of teamAggRows) {
            if (!r.teamId) continue;
            mergeTeamMetric(teamMatchesMap, r.teamId, Number(r.totalCount) || 0, r.earliestDate, r.latestDate);
            mergeFinishedTeamCount(r.teamId, Number(r.finishedCount) || 0);
          }

          const teamRows = db.prepare(`SELECT id, name, short_name, competition_code, sample_matches FROM teams`).all() as Array<any>;
          registeredTeams = teamRows.map(t => ({
            id: t.id,
            name: t.name,
            shortName: t.short_name,
            competitionCode: t.competition_code,
            sampleMatches: t.sample_matches ?? 0,
          }));

          storeUsed = 'supabase';
          aggregationMethod = 'sqlite_sql_aggregates';
          sqlAggregated = true;
        }
      } catch (_) {}
    }

    // 1C. Full Paginated Fallback (no 1,000-row cap) if SQL RPC is not yet installed in Postgres or local DB unavailable
    if (!sqlAggregated) {
      let allMatches: StoredMatch[] = [];

      if (isSupabaseConfigured && supabase) {
        try {
          const { data: matchData, error: matchErr } = await fetchAllRows<StoredMatch>((from, to) =>
            supabase
              .from('matches')
              .select('id, provider_id, competition_code, season, tournament, is_playoff, kickoff_time, kickoff_date, home_team_id, away_team_id, status, home_score, home_half_time_score, away_half_time_score, home_corners, away_corners, home_yellow_cards, away_yellow_cards, home_red_cards, away_red_cards, referee')
              .order('id', { ascending: true })
              .range(from, to)
          );

          if (matchErr) {
            if (isProduction) {
              throw new Error(`[MatchesStore] Fatal: Failed to read matches from Supabase in production: ${matchErr.message}`);
            }
            console.warn('[MatchesStore] Could not read matches from Supabase:', matchErr.message);
          } else if (matchData) {
            allMatches = matchData;
            storeUsed = 'supabase';
          }

          const { data: teamData, error: teamErr } = await fetchAllRows((from, to) =>
            supabase
              .from('teams')
              .select('id, name, short_name, competition_code, sample_matches')
              .order('id', { ascending: true })
              .range(from, to)
          );

          if (teamErr) {
            if (isProduction) {
              throw new Error(`[MatchesStore] Fatal: Failed to read teams from Supabase in production: ${teamErr.message}`);
            }
            console.warn('[MatchesStore] Could not read teams from Supabase:', teamErr.message);
          } else if (teamData && teamData.length > 0) {
            registeredTeams = teamData.map((t: any) => ({
              id: t.id,
              name: t.name,
              shortName: t.short_name,
              competitionCode: t.competition_code,
              sampleMatches: t.sample_matches ?? 0,
            }));
          }
        } catch (err: any) {
          if (isProduction) {
            throw err instanceof Error ? err : new Error(`[MatchesStore] Fatal: Supabase read failed in production: ${err}`);
          }
          console.warn('[MatchesStore] Could not read all data from Supabase in sandbox:', err);
        }
      }

      if (!isProduction && storeUsed !== 'supabase' && allMatches.length === 0) {
        this.ensureHydratedFromDbSync();
        allMatches = Array.from(this.inMemoryMatches.values());
        storeUsed = 'in-memory';
      }

      if (!isProduction && registeredTeams.length === 0 && storeUsed !== 'supabase') {
        registeredTeams = Object.values(TEAM_STRENGTH_DATABASE).map(t => ({
          id: this.canonicalizeTeamId(t.id),
          name: t.name,
          shortName: t.shortName,
          competitionCode: t.competitionCode,
          sampleMatches: 0,
        }));
      }

      totalMatches = allMatches.length;
      const leagueSeasonMap = new Map<string, { league: string; season: string; count: number; earliestDate: string; latestDate: string }>();

      for (const m of allMatches) {
        const key = `${m.competition_code}_${m.season}`;
        const kDate = m.kickoff_time || m.kickoff_date || '';

        if (kDate) {
          if (!earliestDate || kDate < earliestDate) earliestDate = kDate;
          if (!latestDate || kDate > latestDate) latestDate = kDate;
        }

        const existing = leagueSeasonMap.get(key) || {
          league: m.competition_code,
          season: m.season,
          count: 0,
          earliestDate: kDate,
          latestDate: kDate,
        };
        existing.count++;
        if (kDate && (!existing.earliestDate || kDate < existing.earliestDate)) existing.earliestDate = kDate;
        if (kDate && (!existing.latestDate || kDate > existing.latestDate)) existing.latestDate = kDate;
        leagueSeasonMap.set(key, existing);

        if (m.status === 'FINISHED' || m.home_score !== null) {
          mergeFinishedTeamCount(m.home_team_id, 1);
          mergeFinishedTeamCount(m.away_team_id, 1);
        }

        const lCode = m.competition_code.toUpperCase();
        const kDay = m.kickoff_date || (m.kickoff_time ? m.kickoff_time.slice(0, 10) : '');
        if (kDay && kDay >= cutoff14dYmd) {
          league14dMap.set(lCode, (league14dMap.get(lCode) || 0) + 1);
        }
        const lStat = leagueStatsMap.get(lCode) || {
          count: 0,
          earliestDate: null,
          latestDate: null,
          cardsCount: 0,
          cornersCount: 0,
          halfTimeGoalsCount: 0,
          refereeCount: 0,
          cardsSeasons: new Set<string>(),
          cornersSeasons: new Set<string>(),
          halfTimeGoalsSeasons: new Set<string>(),
          refereeSeasons: new Set<string>(),
        };
        lStat.count++;
        if (kDate && (!lStat.earliestDate || kDate < lStat.earliestDate)) lStat.earliestDate = kDate;
        if (kDate && (!lStat.latestDate || kDate > lStat.latestDate)) lStat.latestDate = kDate;
        if (
          (m.home_yellow_cards !== null && m.home_yellow_cards !== undefined) ||
          (m.away_yellow_cards !== null && m.away_yellow_cards !== undefined) ||
          (m.home_red_cards !== null && m.home_red_cards !== undefined) ||
          (m.away_red_cards !== null && m.away_red_cards !== undefined)
        ) {
          lStat.cardsCount++;
          if (m.season) lStat.cardsSeasons.add(m.season);
        }
        if (
          (m.home_corners !== null && m.home_corners !== undefined) ||
          (m.away_corners !== null && m.away_corners !== undefined)
        ) {
          lStat.cornersCount++;
          if (m.season) lStat.cornersSeasons.add(m.season);
        }
        if (
          (m.home_half_time_score !== null && m.home_half_time_score !== undefined) ||
          (m.away_half_time_score !== null && m.away_half_time_score !== undefined)
        ) {
          lStat.halfTimeGoalsCount++;
          if (m.season) lStat.halfTimeGoalsSeasons.add(m.season);
        }
        if (typeof m.referee === 'string' && m.referee.trim().length > 0) {
          lStat.refereeCount++;
          if (m.season) lStat.refereeSeasons.add(m.season);
        }
        leagueStatsMap.set(lCode, lStat);

        mergeTeamMetric(teamMatchesMap, m.home_team_id, 1, kDate || null, kDate || null);
        mergeTeamMetric(teamMatchesMap, m.away_team_id, 1, kDate || null, kDate || null);
      }

      leagueSeasonList.push(...Array.from(leagueSeasonMap.values()));

      const matchCompById = new Map<string, { comp: string; season: string }>();
      for (const m of allMatches) {
        matchCompById.set(m.provider_id, { comp: m.competition_code.toUpperCase(), season: m.season });
      }
      const ahMatchIdsByComp = new Map<string, Set<string>>();

      if (isSupabaseConfigured && supabase && storeUsed === 'supabase') {
        try {
          const { data: ahRows } = await fetchAllRows<{ match_id: string; market_code: string }>((from, to) =>
            supabase
              .from('odds_snapshots')
              .select('id, match_id, market_code')
              .in('market_code', ['ASIAN_HANDICAP_HOME', 'ASIAN_HANDICAP_AWAY'])
              .order('id', { ascending: true })
              .range(from, to)
          );
          for (const r of ahRows || []) {
            const meta = matchCompById.get(r.match_id);
            if (meta) {
              let set = ahMatchIdsByComp.get(meta.comp);
              if (!set) {
                set = new Set<string>();
                ahMatchIdsByComp.set(meta.comp, set);
              }
              set.add(r.match_id);
              if (meta.season) {
                let sSet = leagueAhSeasonsMap.get(meta.comp);
                if (!sSet) {
                  sSet = new Set<string>();
                  leagueAhSeasonsMap.set(meta.comp, sSet);
                }
                sSet.add(meta.season);
              }
            }
          }
        } catch (_) {}
      } else {
        for (const o of Array.from(this.inMemoryOdds.values())) {
          if (o.market_code.startsWith('ASIAN_HANDICAP')) {
            const meta = matchCompById.get(o.match_id);
            if (meta) {
              let set = ahMatchIdsByComp.get(meta.comp);
              if (!set) {
                set = new Set<string>();
                ahMatchIdsByComp.set(meta.comp, set);
              }
              set.add(o.match_id);
              if (meta.season) {
                let sSet = leagueAhSeasonsMap.get(meta.comp);
                if (!sSet) {
                  sSet = new Set<string>();
                  leagueAhSeasonsMap.set(meta.comp, sSet);
                }
                sSet.add(meta.season);
              }
            }
          }
        }
      }
      for (const [comp, set] of ahMatchIdsByComp.entries()) {
        leagueAhCountMap.set(comp, set.size);
      }

      aggregationMethod = 'paginated_fallback';
    }

    const nowMs = Date.now();
    const STALE_THRESHOLD_DAYS = 21;

    const leagueLatestDates: LeagueLatestDateInfo[] = KNOWN_LEAGUES.map((l) => {
      const altCodes = [l.code, ...l.aliases];

      let totalCount = 0;
      let matchesLast14Days = 0;
      let earliest: string | null = null;
      let latest: string | null = null;
      let cardsCount = 0;
      let cornersCount = 0;
      let halfTimeGoalsCount = 0;
      let refereeCount = 0;
      let asianHandicapCount = 0;
      const cardsSeasonsSet = new Set<string>();
      const cornersSeasonsSet = new Set<string>();
      const htSeasonsSet = new Set<string>();
      const refSeasonsSet = new Set<string>();
      const ahSeasonsSet = new Set<string>();

      for (const code of altCodes) {
        matchesLast14Days += league14dMap.get(code) || 0;
        const stat = leagueStatsMap.get(code);
        if (stat) {
          totalCount += stat.count;
          if (!earliest || (stat.earliestDate && stat.earliestDate < earliest)) earliest = stat.earliestDate;
          if (!latest || (stat.latestDate && stat.latestDate > latest)) latest = stat.latestDate;
          cardsCount += stat.cardsCount;
          cornersCount += stat.cornersCount;
          halfTimeGoalsCount += stat.halfTimeGoalsCount;
          refereeCount += stat.refereeCount;
          stat.cardsSeasons.forEach(s => cardsSeasonsSet.add(s));
          stat.cornersSeasons.forEach(s => cornersSeasonsSet.add(s));
          stat.halfTimeGoalsSeasons.forEach(s => htSeasonsSet.add(s));
          stat.refereeSeasons.forEach(s => refSeasonsSet.add(s));
        }
        asianHandicapCount += leagueAhCountMap.get(code) || 0;
        const ahS = leagueAhSeasonsMap.get(code);
        if (ahS) ahS.forEach(s => ahSeasonsSet.add(s));
      }

      const daysAgo = latest
        ? Math.floor((nowMs - new Date(latest).getTime()) / (1000 * 60 * 60 * 24))
        : null;
      const isStale = daysAgo === null || daysAgo > STALE_THRESHOLD_DAYS;
      const isStale7d = daysAgo === null || daysAgo > 7;

      return {
        league: l.code,
        leagueName: l.name,
        count: totalCount,
        matchesLast14Days,
        earliestDate: earliest,
        latestDate: latest,
        daysAgo,
        isStale,
        isStale7d,
        features: {
          cards: cardsCount > 0 && cardsSeasonsSet.size >= 2,
          corners: cornersCount > 0 && cornersSeasonsSet.size >= 2,
          halfTimeGoals: halfTimeGoalsCount > 0,
          referee: refereeCount > 0,
          asianHandicapPrices: asianHandicapCount > 0,
          cardsCount,
          cornersCount,
          halfTimeGoalsCount,
          refereeCount,
          asianHandicapCount,
          cardsSeasons: cardsSeasonsSet.size,
          cornersSeasons: cornersSeasonsSet.size,
          halfTimeGoalsSeasons: htSeasonsSet.size,
          refereeSeasons: refSeasonsSet.size,
          asianHandicapSeasons: ahSeasonsSet.size,
        },
      };
    });

    // Deduplicate canonicalized registered teams in case legacy alias IDs existed in teams table
    const dedupedRegisteredTeams = new Map<string, { id: string; name: string; shortName: string; competitionCode: string }>();
    for (const t of registeredTeams) {
      const canonId = this.canonicalizeTeamId(t.id);
      if (!dedupedRegisteredTeams.has(canonId) || t.id === canonId) {
        dedupedRegisteredTeams.set(canonId, {
          id: canonId,
          name: t.name,
          shortName: t.shortName,
          competitionCode: t.competitionCode,
        });
      }
    }

    const teamLatestDates: TeamLatestDateInfo[] = Array.from(dedupedRegisteredTeams.values()).map((t) => {
      const stat = teamMatchesMap.get(t.id) || { count: 0, earliestDate: null, latestDate: null };
      const daysAgo = stat.latestDate
        ? Math.floor((nowMs - new Date(stat.latestDate).getTime()) / (1000 * 60 * 60 * 24))
        : null;
      const isStale = daysAgo === null || daysAgo > STALE_THRESHOLD_DAYS;

      return {
        teamId: t.id,
        name: t.name,
        shortName: t.shortName,
        competitionCode: t.competitionCode,
        matchCount: stat.count,
        earliestDate: stat.earliestDate,
        latestDate: stat.latestDate,
        daysAgo,
        isStale,
      };
    });

    const teamsWithFewerThan10Matches: DataStatusReport['teamsWithFewerThan10Matches'] = [];
    const teamsWithUnder8Matches: DataStatusReport['teamsWithUnder8Matches'] = [];

    for (const team of dedupedRegisteredTeams.values()) {
      const matchCount = teamFinishedCounts.get(team.id) ?? 0;
      if (matchCount < 8) {
        teamsWithUnder8Matches.push({
          teamId: team.id,
          name: team.name,
          shortName: team.shortName,
          competitionCode: team.competitionCode,
          matchCount,
        });
      }
      if (matchCount < 10) {
        teamsWithFewerThan10Matches.push({
          teamId: team.id,
          name: team.name,
          shortName: team.shortName,
          competitionCode: team.competitionCode,
          matchCount,
        });
      }
    }

    const unmatched = this.getUnmatchedNames();
    const unmappedFixtures = this.getUnmappedFixtureNames();
    let unresolvedTeams = getUnresolvedTeamsLog();

    if (isSupabaseConfigured && supabase) {
      try {
        const { data: unresRows } = await fetchAllRows((from, to) =>
          supabase
            .from('unresolved_teams')
            .select('id, source_name, source_provider, count, first_seen, last_seen')
            .eq('resolved', 0)
            .order('id', { ascending: true })
            .range(from, to)
        );
        if (unresRows && unresRows.length > 0) {
          const mergedMap = new Map<string, UnresolvedTeamLogEntry>();
          for (const e of unresolvedTeams) {
            mergedMap.set(`${e.sourceName.toLowerCase()}:${e.sourceProvider.toLowerCase()}`, e);
          }
          for (const r of unresRows as any[]) {
            const key = `${String(r.source_name).toLowerCase()}:${String(r.source_provider).toLowerCase()}`;
            if (!mergedMap.has(key)) {
              mergedMap.set(key, {
                sourceName: r.source_name,
                sourceProvider: r.source_provider,
                count: r.count,
                firstSeen: r.first_seen,
                lastSeen: r.last_seen,
              });
            }
          }
          unresolvedTeams = Array.from(mergedMap.values()).sort(
            (a, b) => b.count - a.count || a.sourceName.localeCompare(b.sourceName)
          );
        }
      } catch (_) {}
    }

    return {
      totalMatches,
      earliestDate,
      latestDate,
      matchesPerLeagueAndSeason: leagueSeasonList.sort(
        (a, b) => a.league.localeCompare(b.league) || b.season.localeCompare(a.season)
      ),
      leagueLatestDates: leagueLatestDates.sort((a, b) => {
        if (a.count === 0 && b.count > 0) return 1;
        if (b.count === 0 && a.count > 0) return -1;
        return (a.daysAgo ?? 9999) - (b.daysAgo ?? 9999);
      }),
      teamLatestDates: teamLatestDates.sort((a, b) => {
        if (a.matchCount === 0 && b.matchCount > 0) return 1;
        if (b.matchCount === 0 && a.matchCount > 0) return -1;
        return (a.daysAgo ?? 9999) - (b.daysAgo ?? 9999) || a.name.localeCompare(b.name);
      }),
      teamsWithFewerThan10Matches: teamsWithFewerThan10Matches.sort(
        (a, b) => a.matchCount - b.matchCount || a.name.localeCompare(b.name)
      ),
      teamsWithUnder8Matches: teamsWithUnder8Matches.sort(
        (a, b) => a.matchCount - b.matchCount || a.name.localeCompare(b.name)
      ),
      unmatchedNamesCount: unmatched.length,
      unmatchedNames: unmatched,
      unresolvedTeamsCount: unresolvedTeams.length,
      unresolvedTeams,
      unmappedFixtureNamesCount: unmappedFixtures.length,
      unmappedFixtureNames: unmappedFixtures,
      aggregationMethod,
      storeUsed,
      persistenceMode: (isSupabaseConfigured && supabase) ? 'SUPABASE_PRODUCTION' : 'IN_MEMORY_SANDBOX',
    };
  }

  getAllMatches(): any[] {
    this.ensureHydratedFromDbSync();
    return Array.from(this.inMemoryMatches.values()).map(m => ({
      id: m.id,
      competitionCode: m.competition_code,
      season: m.season,
      date: m.kickoff_time ? m.kickoff_time.slice(0, 10) : '',
      kickoffTime: m.kickoff_time,
      homeTeamName: m.home_team_name,
      awayTeamName: m.away_team_name,
      homeScore: m.home_score,
      awayScore: m.away_score,
      homeHalfTimeScore: m.home_half_time_score,
      awayHalfTimeScore: m.away_half_time_score,
      homeCorners: m.home_corners,
      awayCorners: m.away_corners,
      homeYellowCards: m.home_yellow_cards,
      awayYellowCards: m.away_yellow_cards,
      homeRedCards: m.home_red_cards,
      awayRedCards: m.away_red_cards,
      homeShots: m.home_shots,
      awayShots: m.away_shots,
      homeShotsOnTarget: m.home_shots_on_target,
      awayShotsOnTarget: m.away_shots_on_target,
      referee: (m as any).referee || null,
      oddsHomeWin: (m as any).odds_home_win || null,
      provenance: m.source || '',
    }));
  }

  getHealthSummaryFast(): {
    storeStats: {
      totalMatches: number;
      earliestDate: string | null;
      latestDate: string | null;
      uniqueLeagues: number;
      uniqueTeams: number;
    };
    newestResultPerLeague: Array<{
      league: string;
      latestDate: string;
      fixture: string;
      score: string;
      totalMatches: number;
    }>;
    fullStatsCount: number;
    partialStatsCount: number;
    scoreOnlyCount: number;
    footballDataCoUkCount: number;
  } {
    if (typeof window === 'undefined' && !isProductionRuntime() && !persistenceBackendInfo().isRemoteSupabase) {
      try {
        const db = getLocalDatabase();
        if (db) {
          const agg = db
            .prepare(
              `SELECT
                COUNT(*) AS totalMatches,
                MIN(substr(kickoff_time, 1, 10)) AS earliestDate,
                MAX(substr(kickoff_time, 1, 10)) AS latestDate,
                COUNT(DISTINCT competition_code) AS uniqueLeagues,
                SUM(CASE WHEN home_corners IS NOT NULL AND home_yellow_cards IS NOT NULL AND home_shots IS NOT NULL AND 0 = 1 THEN 1 ELSE 0 END) AS fullStatsCount,
                SUM(CASE WHEN home_corners IS NOT NULL OR home_yellow_cards IS NOT NULL THEN 1 ELSE 0 END) AS partialStatsCount,
                SUM(CASE WHEN source LIKE '%football-data.co.uk%' THEN 1 ELSE 0 END) AS footballDataCoUkCount
              FROM matches`
            )
            .get() as Record<string, any> | undefined;

          const teamsAgg = db
            .prepare(
              `SELECT COUNT(*) AS uniqueTeams FROM (
                SELECT home_team_name AS name FROM matches WHERE home_team_name IS NOT NULL
                UNION
                SELECT away_team_name AS name FROM matches WHERE away_team_name IS NOT NULL
              )`
            )
            .get() as { uniqueTeams?: number } | undefined;

          const latestPerLeagueRows = db
            .prepare(
              `SELECT
                m.competition_code AS league,
                substr(m.kickoff_time, 1, 10) AS latestDate,
                m.home_team_name AS homeTeamName,
                m.away_team_name AS awayTeamName,
                m.home_score AS homeScore,
                m.away_score AS awayScore,
                counts.totalMatches AS totalMatches
              FROM (
                SELECT competition_code, MAX(kickoff_time) AS max_ko, COUNT(*) AS totalMatches
                FROM matches
                GROUP BY competition_code
              ) counts
              JOIN matches m
                ON m.competition_code = counts.competition_code
               AND m.kickoff_time = counts.max_ko
              GROUP BY m.competition_code
              ORDER BY latestDate DESC`
            )
            .all() as Array<Record<string, any>>;

          const totalMatches = Number(agg?.totalMatches) || 0;
          const fullStatsCount = Number(agg?.fullStatsCount) || 0;
          const partialStatsCount = Number(agg?.partialStatsCount) || 0;
          const scoreOnlyCount = Math.max(0, totalMatches - fullStatsCount - partialStatsCount);

          return {
            storeStats: {
              totalMatches,
              earliestDate: agg?.earliestDate || null,
              latestDate: agg?.latestDate || null,
              uniqueLeagues: Number(agg?.uniqueLeagues) || 0,
              uniqueTeams: Number(teamsAgg?.uniqueTeams) || 0,
            },
            newestResultPerLeague: latestPerLeagueRows.map((r) => ({
              league: String(r.league || ''),
              latestDate: String(r.latestDate || ''),
              fixture: `${r.homeTeamName || ''} vs ${r.awayTeamName || ''}`,
              score: `${r.homeScore ?? 0}-${r.awayScore ?? 0}`,
              totalMatches: Number(r.totalMatches) || 0,
            })),
            fullStatsCount,
            partialStatsCount,
            scoreOnlyCount,
            footballDataCoUkCount: Number(agg?.footballDataCoUkCount) || 0,
          };
        }
      } catch {
        // Fallback to in-memory summary below
      }
    }

    const allMatches = this.getAllMatches();
    const storeStats = this.getStats();
    const leagueLatestMap = new Map<
      string,
      { league: string; latestDate: string; fixture: string; score: string; totalMatches: number }
    >();
    let fullStatsCount = 0;
    let partialStatsCount = 0;
    let scoreOnlyCount = 0;
    let footballDataCoUkCount = 0;

    for (const m of allMatches) {
      const existing = leagueLatestMap.get(m.competitionCode);
      if (!existing || m.date > existing.latestDate) {
        leagueLatestMap.set(m.competitionCode, {
          league: m.competitionCode,
          latestDate: m.date,
          fixture: `${m.homeTeamName} vs ${m.awayTeamName}`,
          score: `${m.homeScore}-${m.awayScore}`,
          totalMatches: (existing?.totalMatches || 0) + 1,
        });
      } else {
        existing.totalMatches += 1;
      }

      const hasCorners = m.homeCorners !== undefined && m.homeCorners !== null;
      const hasCards = m.homeYellowCards !== undefined && m.homeYellowCards !== null;
      const hasShots = m.homeShots !== undefined && m.homeShots !== null;
      const hasOdds = Boolean(m.oddsHomeWin);

      if (hasCorners && hasCards && hasShots && hasOdds) {
        fullStatsCount++;
      } else if (hasCorners || hasCards) {
        partialStatsCount++;
      } else {
        scoreOnlyCount++;
      }

      if (m.provenance && m.provenance.includes('football-data.co.uk')) {
        footballDataCoUkCount++;
      }
    }

    return {
      storeStats,
      newestResultPerLeague: Array.from(leagueLatestMap.values()).sort((a, b) =>
        b.latestDate.localeCompare(a.latestDate)
      ),
      fullStatsCount,
      partialStatsCount,
      scoreOnlyCount,
      footballDataCoUkCount,
    };
  }

  getStats(): {
    totalMatches: number;
    earliestDate: string | null;
    latestDate: string | null;
    uniqueLeagues: number;
    uniqueTeams: number;
  } {
    this.ensureHydratedFromDbSync();
    const matches = Array.from(this.inMemoryMatches.values());
    const leagues = new Set<string>();
    const teams = new Set<string>();
    let earliestDate: string | null = null;
    let latestDate: string | null = null;

    for (const m of matches) {
      if (m.competition_code) leagues.add(m.competition_code);
      if (m.home_team_name) teams.add(m.home_team_name);
      if (m.away_team_name) teams.add(m.away_team_name);
      const d = m.kickoff_time ? m.kickoff_time.slice(0, 10) : '';
      if (d) {
        if (!earliestDate || d < earliestDate) earliestDate = d;
        if (!latestDate || d > latestDate) latestDate = d;
      }
    }

    return {
      totalMatches: matches.length,
      earliestDate,
      latestDate,
      uniqueLeagues: leagues.size,
      uniqueTeams: teams.size,
    };
  }
}

export const matchesStore = new MatchesStore();

export function getMatchesStore(): MatchesStore {
  return matchesStore;
}

