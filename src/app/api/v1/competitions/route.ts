// CALIBRALL: Dynamic Database-Driven Competitions API Route
// Supports football, basketball, and unified all-sports competition discovery with day-range fixture counts & unmapped reporting.

import { NextRequest, NextResponse } from 'next/server';
import { getCompetitionsFromDatabase } from '@/lib/data/canonicalCompetitions';
import { getBasketballCompetitionsSummary } from '@/lib/basketball/readService';
import { requireApiUser } from '@/lib/supabase/serverAuth';
import { serverCache } from '@/lib/cache/serverCache';
import { Sport } from '@/types';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  const auth = await requireApiUser(request);
  if (!auth.authorized) {
    return auth.errorResponse;
  }

  const { searchParams } = new URL(request.url);
  const rawSport = (searchParams.get('sport') || 'football').toLowerCase();
  const sport: Sport | 'all' =
    rawSport === 'basketball' ? 'basketball' : rawSport === 'all' ? 'all' : 'football';
  const day = searchParams.get('day') || undefined;
  const tz = searchParams.get('tz') || undefined;
  const status = searchParams.get('status') || undefined;
  const rawView = (searchParams.get('view') || '').toLowerCase();
  const view: 'main' | 'results' | 'all' =
    rawView === 'main' || rawView === 'results' ? rawView : 'all';
  const searchQuery = searchParams.get('q') || undefined;
  const rawLeague = searchParams.get('league') || searchParams.get('competition_id') || '';
  const selectedCompetitionIds = rawLeague
    ? rawLeague
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter((s) => Boolean(s) && s !== 'all')
        .sort()
    : [];
  const includeEmptyParam = searchParams.get('include_empty');
  const includeEmpty = includeEmptyParam === null ? true : includeEmptyParam === 'true';

  const cacheKey = `competitions:v2:${sport}:${day || 'ALL'}:${status || 'ALL'}:${view}:${tz || 'UTC'}:${searchQuery || ''}:${selectedCompetitionIds.join(',')}:${includeEmpty}`;
  const cached = await serverCache.get<Record<string, any>>(cacheKey);
  if (cached) {
    return NextResponse.json(cached, {
      headers: {
        'Cache-Control': 'private, max-age=120',
      },
    });
  }

  if (sport === 'basketball') {
    const bb = await getBasketballCompetitionsSummary(day, {
      includeEmpty,
      status,
      view,
      timeZone: tz,
      searchQuery,
      selectedCompetitionIds,
    });
    const payload = {
      data: bb.competitions,
      groupedByCountry: bb.groupedByCountry,
      total: bb.total,
      totalFixtures: bb.totalFixtures,
      countsByDate: bb.countsByDate,
      unmappedFixtures: bb.unmappedFixtures,
      sport: 'basketball',
      day: day || 'ALL',
      timeZone: tz || 'UTC',
      source: 'database:bb_games',
      timestamp: new Date().toISOString(),
    };
    await serverCache.set(cacheKey, payload, 120);
    return NextResponse.json(payload, {
      headers: {
        'Cache-Control': 'private, max-age=120',
      },
    });
  }

  const { competitions, groupedByCountry, total, totalFixtures, countsByDate, unmappedFixtures } =
    await getCompetitionsFromDatabase(sport, {
      day,
      includeEmpty,
      status,
      view,
      timeZone: tz,
      searchQuery,
      selectedCompetitionIds,
    });

  // In 'all' mode, also merge evaluated basketball window fallback counts identically scoped
  if (sport === 'all') {
    const bb = await getBasketballCompetitionsSummary(day, {
      includeEmpty: true,
      status,
      view,
      timeZone: tz,
      searchQuery,
      selectedCompetitionIds,
    });
    const bbCountById = new Map(bb.competitions.map((c) => [c.id, c]));
    let adjustedTotalFixtures = totalFixtures;

    const mergedCountsByDate: Record<string, number> = { ...countsByDate };
    for (const [isoDate, cnt] of Object.entries(bb.countsByDate || {})) {
      if ((mergedCountsByDate[isoDate] || 0) < cnt) {
        mergedCountsByDate[isoDate] = cnt;
      }
    }

    const mergedById = new Map(competitions.map((c) => [c.id, { ...c }]));
    for (const [id, bbComp] of bbCountById.entries()) {
      const existing = mergedById.get(id);
      if (existing) {
        const diff = Math.max(0, bbComp.fixtureCount - existing.fixtureCount);
        if (diff > 0) {
          existing.fixtureCount = bbComp.fixtureCount;
          adjustedTotalFixtures += diff;
        }
        if ((bbComp.storedMatchCount ?? 0) > (existing.storedMatchCount ?? 0)) {
          existing.storedMatchCount = bbComp.storedMatchCount;
        }
      } else if (includeEmpty || bbComp.fixtureCount > 0) {
        mergedById.set(id, bbComp);
        adjustedTotalFixtures += bbComp.fixtureCount;
      }
    }

    const mergedList = Array.from(mergedById.values())
      .filter((c) => includeEmpty || c.fixtureCount > 0)
      .sort((a, b) => {
        if ((a.fixtureCount > 0) !== (b.fixtureCount > 0)) {
          return a.fixtureCount > 0 ? -1 : 1;
        }
        return (a.sortOrder ?? 100) - (b.sortOrder ?? 100) || a.tier - b.tier || a.name.localeCompare(b.name);
      });

    const countryMap = new Map<string, typeof mergedList>();
    for (const comp of mergedList) {
      const arr = countryMap.get(comp.country) || [];
      arr.push(comp);
      countryMap.set(comp.country, arr);
    }
    const mergedGrouped = Array.from(countryMap.entries())
      .map(([country, list]) => ({
        country,
        competitions: list.sort(
          (a, b) =>
            ((b.fixtureCount > 0 ? 1 : 0) - (a.fixtureCount > 0 ? 1 : 0)) ||
            (a.sortOrder ?? 100) - (b.sortOrder ?? 100) ||
            a.name.localeCompare(b.name)
        ),
      }))
      .sort((a, b) => {
        const aActive = a.competitions.some((c) => c.fixtureCount > 0) ? 0 : 1;
        const bActive = b.competitions.some((c) => c.fixtureCount > 0) ? 0 : 1;
        if (aActive !== bActive) return aActive - bActive;
        const minA = Math.min(...a.competitions.map((c) => c.sortOrder ?? 100));
        const minB = Math.min(...b.competitions.map((c) => c.sortOrder ?? 100));
        if (minA !== minB) return minA - minB;
        return a.country.localeCompare(b.country);
      });

    const mergedUnmapped = [...unmappedFixtures];
    const seenUnmapped = new Set(mergedUnmapped.map((u) => u.id));
    for (const u of bb.unmappedFixtures) {
      if (!seenUnmapped.has(u.id)) {
        mergedUnmapped.push(u);
      }
    }

    const payload = {
      data: mergedList,
      groupedByCountry: mergedGrouped,
      total: mergedList.length,
      totalFixtures: adjustedTotalFixtures,
      countsByDate: mergedCountsByDate,
      unmappedFixtures: mergedUnmapped,
      sport,
      day: day || 'ALL',
      timeZone: tz || 'UTC',
      source: 'database:fixtures+bb_games',
      timestamp: new Date().toISOString(),
    };
    await serverCache.set(cacheKey, payload, 120);

    return NextResponse.json(payload, {
      headers: {
        'Cache-Control': 'private, max-age=120',
      },
    });
  }

  const payload = {
    data: competitions,
    groupedByCountry,
    total,
    totalFixtures,
    countsByDate,
    unmappedFixtures,
    sport,
    day: day || 'ALL',
    timeZone: tz || 'UTC',
    source: 'database:fixtures',
    timestamp: new Date().toISOString(),
  };
  await serverCache.set(cacheKey, payload, 120);

  return NextResponse.json(payload, {
    headers: {
      'Cache-Control': 'private, max-age=120',
    },
  });
}
