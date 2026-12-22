// Shared Basketball Fixture Filter & League Count Helper
// Single source of truth used identically by:
//   - /api/v1/competitions (getBasketballCompetitionsSummary)
//   - /api/v1/fixtures (getBasketballFixturesAndEvaluations)
//   - MatchesPage client list & league chip counts
// Never hides games based on whether they have a pick or passed evidence gates.

import { matchesDayFilter, type DayFilterType } from '@/lib/utils/dateWindow';

export interface BasketballFilterableItem {
  id: string;
  competitionId: string; // canonical id: comp_nba | comp_ncaab | comp_euroleague
  kickoffTime: string | null | undefined;
  status: string | null | undefined;
  searchTerms?: string[];
}

export interface BasketballFilterCriteria {
  competitionIds?: string[] | null;
  day?: DayFilterType;
  status?: string;
  view?: 'main' | 'results' | 'all';
  searchQuery?: string;
  timeZone?: string;
  now?: Date;
}

export function normalizeBasketballLeagueToCompId(raw: string | null | undefined): string {
  const clean = String(raw || '').trim().toLowerCase();
  if (!clean) return '';
  if (clean === 'nba' || clean === 'comp_nba') return 'comp_nba';
  if (clean === 'ncaab' || clean === 'comp_ncaab' || clean === 'ncaa') return 'comp_ncaab';
  if (clean === 'euroleague' || clean === 'comp_euroleague' || clean === 'el') return 'comp_euroleague';
  return clean;
}

export function matchesBasketballStatus(
  itemStatus: string | null | undefined,
  filterStatus: string | null | undefined
): boolean {
  const normFilter = String(filterStatus || 'ALL').trim().toUpperCase();
  if (!normFilter || normFilter === 'ALL') return true;
  const normItem = String(itemStatus || 'SCHEDULED').trim().toUpperCase();
  if (normFilter === 'TIMED' || normFilter === 'SCHEDULED') {
    return normItem === 'TIMED' || normItem === 'SCHEDULED';
  }
  if (normFilter === 'IN_PLAY') {
    return normItem === 'IN_PLAY' || normItem === 'PAUSED';
  }
  return normItem === normFilter;
}

export function matchesBasketballView(
  kickoffTime: string | null | undefined,
  view: 'main' | 'results' | 'all' | undefined,
  now: Date
): boolean {
  if (!view || view === 'all') return true;
  if (!kickoffTime) return false;
  const ts = Date.parse(kickoffTime);
  if (!Number.isFinite(ts)) return false;
  const cutoffMs = now.getTime() - 86_400_000;
  if (view === 'main') return ts >= cutoffMs;
  if (view === 'results') return ts < cutoffMs;
  return true;
}

export function matchesBasketballFilters(
  item: BasketballFilterableItem,
  criteria: BasketballFilterCriteria
): boolean {
  const now = criteria.now || new Date();

  if (criteria.competitionIds && criteria.competitionIds.length > 0) {
    const allowed = new Set(criteria.competitionIds.map((c) => normalizeBasketballLeagueToCompId(c)));
    const itemComp = normalizeBasketballLeagueToCompId(item.competitionId);
    if (!allowed.has(itemComp)) return false;
  }

  if (!matchesBasketballView(item.kickoffTime, criteria.view, now)) {
    return false;
  }

  if (criteria.day && String(criteria.day).toUpperCase() !== 'ALL') {
    if (!matchesDayFilter(item.kickoffTime, criteria.day, now, criteria.timeZone)) {
      return false;
    }
  }

  if (!matchesBasketballStatus(item.status, criteria.status)) {
    return false;
  }

  const q = String(criteria.searchQuery || '').trim().toLowerCase();
  if (q) {
    const haystack = (item.searchTerms || []).join(' ').toLowerCase();
    if (!haystack.includes(q)) return false;
  }

  return true;
}

export function countBasketballByLeague(
  items: BasketballFilterableItem[],
  criteria: Omit<BasketballFilterCriteria, 'competitionIds'>
): Record<string, number> {
  const counts: Record<string, number> = {
    comp_nba: 0,
    comp_ncaab: 0,
    comp_euroleague: 0,
  };
  for (const item of items) {
    if (!matchesBasketballFilters(item, { ...criteria, competitionIds: null })) {
      continue;
    }
    const compId = normalizeBasketballLeagueToCompId(item.competitionId);
    if (!compId) continue;
    counts[compId] = (counts[compId] || 0) + 1;
  }
  return counts;
}
