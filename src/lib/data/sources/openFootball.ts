// CALIBRALL: OpenFootball Fallback Fixtures Service
// Sourced from https://github.com/openfootball/football.json (Public Domain / CC0-1.0)
// Fallback upcoming fixtures ONLY for leagues missed by Football-Data.org, Sportmonks, and football-data.co.uk/fixtures.csv.

import { canonicalMatchStore, CanonicalMatch } from '../canonicalMatches';
import {
  lookupCanonicalTeam,
  markUnresolvedTeamResolved,
  recordUnresolvedTeam,
} from '../canonicalTeams';
import { getCanonicalCompetition, isCanonicalCompetitionId } from '../canonicalCompetitions';
import { lookupTeamStrength } from '../teamDatabase';
import { displayName, getTeamAbbreviation } from '../../utils/formatText';
import type { Fixture, MatchStatus, Team } from '@/types';
import type { ExistingDbTeamRef, UnresolvedFixtureTeamEntry } from '../resultsIngestion';

export const OPENFOOTBALL_CC0_LICENCE = 'CC0-1.0 Public Domain Dedication (OpenFootball)';

export interface OpenFootballCandidateLeague {
  slug: string;
  seasonDir: string;
  compCode: string;
  label: string;
}

// Target leagues requested for OpenFootball CC0 fallback check for current seasons (2026-27 / 2026)
export const OPENFOOTBALL_FALLBACK_CANDIDATES: OpenFootballCandidateLeague[] = [
  { slug: 'en.3', seasonDir: '2026-27', compCode: 'E2', label: 'England 3 (League One)' },
  { slug: 'en.4', seasonDir: '2026-27', compCode: 'E3', label: 'England 4 (League Two)' },
  { slug: 'en.5', seasonDir: '2026-27', compCode: 'EC', label: 'England 5 (National League)' },
  { slug: 'es.2', seasonDir: '2026-27', compCode: 'SP2', label: 'Spain 2 (Segunda División)' },
  { slug: 'it.2', seasonDir: '2026-27', compCode: 'I2', label: 'Italy 2 (Serie B)' },
  { slug: 'de.2', seasonDir: '2026-27', compCode: 'D2', label: 'Germany 2 (2. Bundesliga)' },
  { slug: 'fr.2', seasonDir: '2026-27', compCode: 'F2', label: 'France 2 (Ligue 2)' },
  { slug: 'at.1', seasonDir: '2026-27', compCode: 'AUT', label: 'Austria (Bundesliga)' },
  { slug: 'be.1', seasonDir: '2026-27', compCode: 'B1', label: 'Belgium (Pro League)' },
  { slug: 'ch.1', seasonDir: '2026-27', compCode: 'SWZ', label: 'Switzerland (Super League)' },
  { slug: 'ar.1', seasonDir: '2026', compCode: 'ARG', label: 'Argentina (Liga Profesional)' },
  { slug: 'mx.1', seasonDir: '2026', compCode: 'MEX', label: 'Mexico (Liga MX)' },
  { slug: 'mx.1', seasonDir: '2026-27', compCode: 'MEX', label: 'Mexico (Liga MX)' },
];

export interface OpenFootballAvailabilityReport {
  checkedAt: string;
  availablePaths: Set<string>;
  availableCompCodes: Set<string>;
  seasonDirectories: Record<string, string[]>;
}

function normalizeTeamMatchKey(name: string): string {
  return String(name || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function resolveOpenFootballTeamStrictly(
  rawName: string,
  compCode: string,
  existingTeamsByKey?: Map<string, ExistingDbTeamRef>
): { id: string; name: string; shortName: string; tla: string; crestUrl: string; strength?: ReturnType<typeof lookupTeamStrength>['data'] } | null {
  const cleanName = String(rawName || '').trim();
  if (!cleanName) return null;

  const canon = lookupCanonicalTeam(cleanName, compCode);
  const strength = lookupTeamStrength(cleanName);
  if (canon) {
    return {
      id: canon.canonicalId,
      name: canon.canonicalName,
      shortName: canon.shortName,
      tla: canon.tla,
      crestUrl: canon.crestUrl || strength.data?.crestUrl || '',
      strength: strength.found ? strength.data : undefined,
    };
  }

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
      strength: strength.data,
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

  recordUnresolvedTeam(cleanName, `openfootball:${compCode}`);
  return null;
}

export class OpenFootballService {
  private lastSyncTime: string | null = null;
  private availabilityCache: { expiresAt: number; report: OpenFootballAvailabilityReport } | null = null;

  public async probeCurrentSeasonFiles(options?: { force?: boolean }): Promise<OpenFootballAvailabilityReport> {
    if (!options?.force && this.availabilityCache && this.availabilityCache.expiresAt > Date.now()) {
      return this.availabilityCache.report;
    }

    const seasonDirs = Array.from(new Set(OPENFOOTBALL_FALLBACK_CANDIDATES.map((c) => c.seasonDir)));
    const seasonDirectories: Record<string, string[]> = {};
    const availablePaths = new Set<string>();
    const availableCompCodes = new Set<string>();

    await Promise.all(
      seasonDirs.map(async (dir) => {
        try {
          const res = await fetch(`https://api.github.com/repos/openfootball/football.json/contents/${dir}`, {
            headers: {
              'User-Agent': 'Calibrall/2.0 (open non-commercial statistical modeling)',
              Accept: 'application/vnd.github+json',
            },
            signal: AbortSignal.timeout(6000),
          });
          if (res.ok) {
            const entries = await res.json();
            if (Array.isArray(entries)) {
              const names = entries.map((e: any) => String(e?.name || '')).filter(Boolean);
              seasonDirectories[dir] = names;
              for (const n of names) {
                availablePaths.add(`${dir}/${n}`);
              }
              return;
            }
          }
          seasonDirectories[dir] = [];
        } catch {
          seasonDirectories[dir] = [];
        }
      })
    );

    for (const candidate of OPENFOOTBALL_FALLBACK_CANDIDATES) {
      if (availablePaths.has(`${candidate.seasonDir}/${candidate.slug}.json`)) {
        availableCompCodes.add(candidate.compCode.toUpperCase());
      }
    }

    const report: OpenFootballAvailabilityReport = {
      checkedAt: new Date().toISOString(),
      availablePaths,
      availableCompCodes,
      seasonDirectories,
    };

    this.availabilityCache = {
      expiresAt: Date.now() + 30 * 60_000,
      report,
    };
    return report;
  }

  public async fetchSeason(leagueSlug = 'en.1', season = '2024-25'): Promise<{ count: number; error?: string }> {
    try {
      const url = `https://raw.githubusercontent.com/openfootball/football.json/master/${season}/${leagueSlug}.json`;
      const res = await fetch(url, {
        headers: { 'User-Agent': 'Calibrall/2.0 (open non-commercial statistical modeling)' },
      });
      if (!res.ok) {
        return { count: 0, error: `openfootball HTTP ${res.status}` };
      }
      const data = await res.json();
      const matches = data.matches || [];
      let count = 0;

      const matchedCand = OPENFOOTBALL_FALLBACK_CANDIDATES.find((c) => c.slug === leagueSlug);
      const compCode =
        matchedCand?.compCode ||
        (leagueSlug.startsWith('en.1') ? 'PL' : leagueSlug.startsWith('en.2') ? 'ELC' : 'PL');

      for (const m of matches) {
        const rawHome = m.team1;
        const rawAway = m.team2;
        if (!rawHome || !rawAway) continue;

        const homeCanon = resolveOpenFootballTeamStrictly(String(rawHome), compCode);
        const awayCanon = resolveOpenFootballTeamStrictly(String(rawAway), compCode);
        if (!homeCanon || !awayCanon) continue;

        const score1 = m.score?.ft?.[0] ?? null;
        const score2 = m.score?.ft?.[1] ?? null;

        const matchObj: Partial<CanonicalMatch> = {
          date: m.date,
          kickoffTime: m.time ? `${m.date}T${m.time}:00Z` : `${m.date}T00:00:00Z`,
          competitionCode: compCode,
          season,
          matchday: m.round ? parseInt(m.round.replace(/[^0-9]/g, ''), 10) || null : null,
          homeTeamId: homeCanon.id,
          awayTeamId: awayCanon.id,
          homeTeamName: homeCanon.name,
          awayTeamName: awayCanon.name,
          status: score1 !== null ? 'FINISHED' : m.time ? 'TIMED' : 'SCHEDULED',
          homeScore: score1,
          awayScore: score2,
        };

        const r = canonicalMatchStore.upsertMatch(matchObj, 'openfootball');
        if (r.success) count++;
      }

      this.lastSyncTime = new Date().toISOString();
      return { count };
    } catch (e: any) {
      return { count: 0, error: e?.message || 'Network error' };
    }
  }

  public async fetchUpcomingFixturesFallback(params: {
    dateFrom: string;
    dateTo: string;
    fetchTime: string;
    season?: string;
    excludeCompCodes?: Set<string>;
    existingTeamsByKey?: Map<string, ExistingDbTeamRef>;
  }): Promise<{
    fixtures: Fixture[];
    unresolvedTeams: UnresolvedFixtureTeamEntry[];
    checkedAvailableCompCodes: string[];
  }> {
    const availability = await this.probeCurrentSeasonFiles();
    const excludeUpper = new Set<string>(
      Array.from(params.excludeCompCodes || []).map((c) => c.trim().toUpperCase())
    );
    if (excludeUpper.has('T1')) excludeUpper.add('TSL');
    if (excludeUpper.has('TSL')) excludeUpper.add('T1');

    const activeCandidates = OPENFOOTBALL_FALLBACK_CANDIDATES.filter((cand) => {
      const codeUpper = cand.compCode.toUpperCase();
      if (excludeUpper.has(codeUpper)) return false;
      const targetSeason = params.season || cand.seasonDir;
      return availability.availablePaths.has(`${targetSeason}/${cand.slug}.json`);
    });

    if (activeCandidates.length === 0) {
      return {
        fixtures: [],
        unresolvedTeams: [],
        checkedAvailableCompCodes: Array.from(availability.availableCompCodes).sort(),
      };
    }

    const results: Fixture[] = [];
    const unresolvedTeams: UnresolvedFixtureTeamEntry[] = [];
    const unresolvedSeen = new Set<string>();

    const fetched = await Promise.all(
      activeCandidates.map(async ({ slug, seasonDir, compCode }) => {
        try {
          const targetSeason = params.season || seasonDir;
          const comp = getCanonicalCompetition(compCode);
          if (!comp || !isCanonicalCompetitionId(comp.id)) return [];
          const url = `https://raw.githubusercontent.com/openfootball/football.json/master/${targetSeason}/${slug}.json`;
          const res = await fetch(url, {
            headers: { 'User-Agent': 'Calibrall/2.0 (open non-commercial statistical modeling)' },
            signal: AbortSignal.timeout(8000),
          });
          if (!res.ok) return [];
          const data = await res.json();
          const rawMatches = Array.isArray(data?.matches) ? data.matches : [];
          const out: Fixture[] = [];

          for (const m of rawMatches) {
            const matchDate = String(m.date || '').slice(0, 10);
            if (!matchDate || matchDate < params.dateFrom || matchDate > params.dateTo) continue;

            const score1 = typeof m.score?.ft?.[0] === 'number' ? m.score.ft[0] : null;
            const score2 = typeof m.score?.ft?.[1] === 'number' ? m.score.ft[1] : null;
            if (score1 !== null && score2 !== null) continue;

            const rawHome = String(m.team1 || '').trim();
            const rawAway = String(m.team2 || '').trim();
            if (!rawHome || !rawAway) continue;

            const homeResolved = resolveOpenFootballTeamStrictly(
              rawHome,
              comp.code,
              params.existingTeamsByKey
            );
            const awayResolved = resolveOpenFootballTeamStrictly(
              rawAway,
              comp.code,
              params.existingTeamsByKey
            );

            if (!homeResolved) {
              const uk = `${comp.code}:${rawHome.toLowerCase()}`;
              if (!unresolvedSeen.has(uk)) {
                unresolvedSeen.add(uk);
                unresolvedTeams.push({ rawName: rawHome, league: comp.code, source: 'openfootball/football.json' });
              }
            }
            if (!awayResolved) {
              const uk = `${comp.code}:${rawAway.toLowerCase()}`;
              if (!unresolvedSeen.has(uk)) {
                unresolvedSeen.add(uk);
                unresolvedTeams.push({ rawName: rawAway, league: comp.code, source: 'openfootball/football.json' });
              }
            }
            if (!homeResolved || !awayResolved) continue;

            const homeTeam: Team = {
              id: homeResolved.id,
              name: homeResolved.name,
              shortName: displayName({ shortName: homeResolved.shortName, name: homeResolved.name }),
              tla: homeResolved.tla,
              crestUrl: homeResolved.crestUrl,
              competitionCode: comp.code,
              attackRating: homeResolved.strength?.attackRating,
              defenseRating: homeResolved.strength?.defenseRating,
              cornerAttackRating: homeResolved.strength?.cornerAttackRating,
              disciplineRating: homeResolved.strength?.disciplineRating,
              recentForm: homeResolved.strength?.recentForm,
              hasRealTeamStrength: true,
            };
            const awayTeam: Team = {
              id: awayResolved.id,
              name: awayResolved.name,
              shortName: displayName({ shortName: awayResolved.shortName, name: awayResolved.name }),
              tla: awayResolved.tla,
              crestUrl: awayResolved.crestUrl,
              competitionCode: comp.code,
              attackRating: awayResolved.strength?.attackRating,
              defenseRating: awayResolved.strength?.defenseRating,
              cornerAttackRating: awayResolved.strength?.cornerAttackRating,
              disciplineRating: awayResolved.strength?.disciplineRating,
              recentForm: awayResolved.strength?.recentForm,
              hasRealTeamStrength: true,
            };

            const ht1 = typeof m.score?.ht?.[0] === 'number' ? m.score.ht[0] : null;
            const ht2 = typeof m.score?.ht?.[1] === 'number' ? m.score.ht[1] : null;
            const rawTime = m.time ? String(m.time).trim() : '';
            const kickoffTime = rawTime ? `${matchDate}T${rawTime}:00Z` : `${matchDate}T00:00:00.000Z`;
            const status: MatchStatus = rawTime ? 'TIMED' : 'SCHEDULED';
            const matchday = m.round ? parseInt(String(m.round).replace(/[^0-9]/g, ''), 10) || 1 : 1;
            const pid = `of_${comp.code.toLowerCase()}_${matchDate}_${homeTeam.id}_${awayTeam.id}`;

            out.push({
              id: `fix_${pid}`,
              providerId: pid,
              providerName: 'OpenFootball CC0',
              fetchTime: params.fetchTime,
              source: 'provider:openfootball',
              licence: OPENFOOTBALL_CC0_LICENCE,
              competitionId: comp.id,
              competitionCode: comp.code,
              competitionName: comp.name,
              competition: comp,
              seasonYear: targetSeason.replace('-', '/'),
              homeTeam,
              awayTeam,
              kickoffTime,
              matchday,
              status,
              homeScore: null,
              awayScore: null,
              homeHalfTimeScore: ht1,
              awayHalfTimeScore: ht2,
              venue: 'Stadium',
              dataFreshness: params.fetchTime,
            });
          }
          return out;
        } catch {
          return [];
        }
      })
    );

    for (const batch of fetched) {
      results.push(...batch);
    }
    if (results.length > 0) {
      this.lastSyncTime = params.fetchTime;
    }
    return {
      fixtures: results,
      unresolvedTeams,
      checkedAvailableCompCodes: Array.from(availability.availableCompCodes).sort(),
    };
  }

  public getLastSync(): string | null {
    return this.lastSyncTime;
  }
}

export const openFootballService = new OpenFootballService();
