export type DayFilterType = 'ALL' | 'today' | 'tomorrow' | 'weekend';

function getLocalDayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function matchesDayFilter(
  kickoffIso: string | Date | null | undefined,
  dayFilter: DayFilterType | string | null | undefined,
  now: Date = new Date()
): boolean {
  if (!dayFilter) return true;
  const normalized = String(dayFilter).trim();
  if (!normalized || normalized.toUpperCase() === 'ALL') return true;

  if (!kickoffIso) return false;
  const kickoff = kickoffIso instanceof Date ? kickoffIso : new Date(kickoffIso);
  if (Number.isNaN(kickoff.getTime())) return false;

  const filterLower = normalized.toLowerCase();
  const kickoffKey = getLocalDayKey(kickoff);

  if (filterLower === 'today') {
    return kickoffKey === getLocalDayKey(now);
  }

  if (filterLower === 'tomorrow') {
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    return kickoffKey === getLocalDayKey(tomorrow);
  }

  if (filterLower === 'yesterday') {
    const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    return kickoffKey === getLocalDayKey(yesterday);
  }

  if (filterLower === 'next7') {
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const endOfWindow = startOfToday + 8 * 86_400_000;
    const t = kickoff.getTime();
    return t >= startOfToday && t < endOfWindow;
  }

  if (filterLower === 'weekend') {
    const dayOfWeek = now.getDay(); // 0=Sun, 5=Fri, 6=Sat
    let friOffset: number;
    if (dayOfWeek === 0) {
      // Sunday: current Fri-Sun weekend started -2 days ago
      friOffset = -2;
    } else if (dayOfWeek === 6) {
      // Saturday: current Fri-Sun weekend started -1 day ago
      friOffset = -1;
    } else {
      // Mon..Fri: upcoming Fri..Sun
      friOffset = 5 - dayOfWeek;
    }
    const fri = new Date(now.getFullYear(), now.getMonth(), now.getDate() + friOffset);
    const sat = new Date(now.getFullYear(), now.getMonth(), now.getDate() + friOffset + 1);
    const sun = new Date(now.getFullYear(), now.getMonth(), now.getDate() + friOffset + 2);
    const weekendKeys = new Set([
      getLocalDayKey(fri),
      getLocalDayKey(sat),
      getLocalDayKey(sun),
    ]);
    return weekendKeys.has(kickoffKey);
  }

  return true;
}

export function computeRequestDateWindow(
  daysAhead: number = 14,
  now: Date = new Date()
): {
  dateFrom: string;
  dateTo: string;
  datesList: string[];
} {
  const safeDays = Math.max(0, Math.floor(Number(daysAhead) || 0));
  const startUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const datesList: string[] = [];
  for (let i = 0; i <= safeDays; i++) {
    datesList.push(new Date(startUtc + i * 86_400_000).toISOString().slice(0, 10));
  }
  return {
    dateFrom: datesList[0],
    dateTo: datesList[datesList.length - 1],
    datesList,
  };
}
