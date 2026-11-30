// CALIBRALL: TheSportsDB Metadata & Crest Client
// Sourced from TheSportsDB (https://www.thesportsdb.com)
// Used for verified team crests and stadium metadata ONLY.
// Respects rate limits, logs external calls, verifies club match (name + country + league).

import { CANONICAL_TEAMS, lookupCanonicalTeam } from '../canonicalTeams';
import { loggedProviderFetch } from '../providerCallLogger';
import { verifyTheSportsDbMatch } from '../teamLogosService';

export interface ClubMetadata {
  teamId: string;
  teamName: string;
  badgeUrl: string | null;
  stadiumName: string | null;
  stadiumCapacity?: number | null;
  yearFormed?: string | null;
}

export class TheSportsDbService {
  private cache: Map<string, ClubMetadata> = new Map();
  private lastCallTime = 0;
  private minIntervalMs = 1050; // Respect ~1 req/sec limit
  private clubsWithoutCrest: Set<string> = new Set();

  constructor() {
    this.seedDefaultMetadata();
  }

  private seedDefaultMetadata() {
    for (const team of Object.values(CANONICAL_TEAMS)) {
      this.cache.set(team.canonicalId, {
        teamId: team.canonicalId,
        teamName: team.canonicalName,
        badgeUrl: null,
        stadiumName: team.venueName || null,
      });
      if (!team.crestUrl) {
        this.clubsWithoutCrest.add(team.canonicalName);
      }
    }
  }

  public async fetchClubMetadata(teamNameOrId: string, competitionCode?: string): Promise<ClubMetadata | null> {
    const cached = this.cache.get(teamNameOrId);
    if (cached && cached.badgeUrl) return cached;

    const apiKey = process.env.THESPORTSDB_API_KEY?.trim() || '123';
    const canon = lookupCanonicalTeam(teamNameOrId, competitionCode);
    const searchQuery = canon?.canonicalName || teamNameOrId;

    const now = Date.now();
    const elapsed = now - this.lastCallTime;
    if (this.lastCallTime > 0 && elapsed < this.minIntervalMs) {
      await new Promise((r) => setTimeout(r, this.minIntervalMs - elapsed));
    }
    this.lastCallTime = Date.now();

    try {
      const url = `https://www.thesportsdb.com/api/v1/json/${apiKey}/searchteams.php?t=${encodeURIComponent(searchQuery)}`;
      const res = await loggedProviderFetch('thesportsdb', url, {
        leagueCode: canon?.competitionCode || competitionCode,
        syncMode: 'logos',
        timeoutMs: 10_000,
        headers: { 'User-Agent': 'Calibrall/2.0 (open non-commercial statistical modeling)' },
      });
      if (!res.ok) return null;

      const candidates: any[] = Array.isArray(res.json?.teams) ? res.json.teams : [];
      if (candidates.length === 0) {
        this.clubsWithoutCrest.add(teamNameOrId);
        return null;
      }

      let matchedClub: any = null;
      if (canon) {
        let bestScore = 0;
        for (const cand of candidates) {
          const v = verifyTheSportsDbMatch(canon, cand);
          if (v.matched && v.score > bestScore) {
            bestScore = v.score;
            matchedClub = cand;
          }
        }
      } else {
        matchedClub = candidates.find(
          (c) => String(c?.strSport || '').toLowerCase() === 'soccer' && c?.strBadge
        ) || null;
      }

      if (!matchedClub) {
        this.clubsWithoutCrest.add(teamNameOrId);
        return null;
      }

      const meta: ClubMetadata = {
        teamId: `thesportsdb_${matchedClub.idTeam}`,
        teamName: matchedClub.strTeam,
        badgeUrl: matchedClub.strBadge || null,
        stadiumName: matchedClub.strStadium || null,
        stadiumCapacity: matchedClub.intStadiumCapacity ? parseInt(matchedClub.intStadiumCapacity, 10) : null,
        yearFormed: matchedClub.intFormedYear || null,
      };

      this.cache.set(teamNameOrId, meta);
      if (!meta.badgeUrl) {
        this.clubsWithoutCrest.add(meta.teamName);
      }

      return meta;
    } catch {
      return null;
    }
  }

  public getClubsWithoutCrest(): string[] {
    return Array.from(this.clubsWithoutCrest).sort();
  }
}

export const theSportsDbService = new TheSportsDbService();

export function getMissingBadges(): string[] {
  return theSportsDbService.getClubsWithoutCrest();
}
