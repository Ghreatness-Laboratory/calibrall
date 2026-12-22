export type DayFilterType =
  | 'ALL'
  | 'today'
  | 'tomorrow'
  | 'weekend'
  | 'yesterday'
  | 'next7'
  | 'upcoming'
  | (string & {});

function toIsoDate(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function sanitizeTimeZone(timeZone?: string | null): string {
  if (!timeZone || typeof timeZone !== 'string') return 'UTC';
  const candidate = timeZone.trim();
  if (!candidate) return 'UTC';
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: candidate }).format(new Date(0));
    return candidate;
  } catch {
    return 'UTC';
  }
}

export function getClientTimeZone(): string {
  if (typeof Intl === 'undefined' || typeof Intl.DateTimeFormat !== 'function') {
    return 'UTC';
  }
  try {
    return sanitizeTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
  } catch {
    return 'UTC';
  }
}

export function formatDateInTimeZone(date: Date, timeZone?: string): string {
  const tz = sanitizeTimeZone(timeZone);
  if (tz === 'UTC') return toIsoDate(date);
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // Fallback to UTC
  }
  return toIsoDate(date);
}

export function addDaysToIsoDate(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + days));
  return toIsoDate(dt);
}

export function getWeekdayInTimeZone(date: Date, timeZone?: string): number {
  const tz = sanitizeTimeZone(timeZone);
  if (tz === 'UTC') return date.getUTCDay();
  try {
    const wd = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      weekday: 'short',
    }).format(date);
    const map: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
    if (wd in map) return map[wd];
  } catch {
    // Fallback
  }
  return date.getUTCDay();
}

export function computeRequestDateWindow(
  daysAhead: number = 14,
  now: Date = new Date()
): { dateFrom: string; dateTo: string; datesList: string[] } {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const totalDays = Math.max(1, Math.min(60, Math.floor(daysAhead)));
  const datesList: string[] = [];
  for (let i = 0; i < totalDays; i++) {
    datesList.push(toIsoDate(new Date(start.getTime() + i * 86_400_000)));
  }
  const dateFrom = datesList[0];
  const dateTo = datesList[datesList.length - 1];
  return { dateFrom, dateTo, datesList };
}

export function matchesDayFilter(
  kickoffTime: string | Date | null | undefined,
  dayFilter: DayFilterType,
  now: Date = new Date(),
  timeZone?: string
): boolean {
  if (!dayFilter || String(dayFilter).toUpperCase() === 'ALL') return true;
  if (!kickoffTime) return false;
  const ts = typeof kickoffTime === 'string' ? Date.parse(kickoffTime) : kickoffTime.getTime();
  if (!Number.isFinite(ts)) return false;

  const tz = sanitizeTimeZone(timeZone);
  const d = new Date(ts);
  const dKey = formatDateInTimeZone(d, tz);
  const todayKey = formatDateInTimeZone(now, tz);
  const tomorrowKey = addDaysToIsoDate(todayKey, 1);
  const yesterdayKey = addDaysToIsoDate(todayKey, -1);
  const filter = String(dayFilter).toLowerCase().trim();

  if (filter === 'today') return dKey === todayKey;
  if (filter === 'tomorrow') return dKey === tomorrowKey;
  if (filter === 'yesterday') return dKey === yesterdayKey;
  if (filter === 'weekend') {
    const dow = getWeekdayInTimeZone(d, tz);
    const minDate = addDaysToIsoDate(todayKey, -1);
    const maxDate = addDaysToIsoDate(todayKey, 7);
    return dKey >= minDate && dKey <= maxDate && (dow === 0 || dow === 6 || dow === 5);
  }
  if (filter === 'next7' || filter === 'upcoming') {
    const maxDate = addDaysToIsoDate(todayKey, 7);
    return dKey >= todayKey && dKey <= maxDate;
  }
  // Support exact YYYY-MM-DD match
  if (/^\d{4}-\d{2}-\d{2}$/.test(filter)) {
    return dKey === filter;
  }
  return true;
}
