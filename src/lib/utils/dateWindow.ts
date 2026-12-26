export type DayFilterType = 'ALL' | 'today' | 'tomorrow' | 'weekend' | 'next7' | string;

export const DEFAULT_DISPLAY_TIME_ZONE = 'UTC';

export function sanitizeTimeZone(tz?: string | null): string {
  const candidate = String(tz || '').trim();
  if (!candidate) return DEFAULT_DISPLAY_TIME_ZONE;
  try {
    Intl.DateTimeFormat(undefined, { timeZone: candidate });
    return candidate;
  } catch {
    return DEFAULT_DISPLAY_TIME_ZONE;
  }
}

export function getClientTimeZone(): string {
  if (typeof Intl === 'undefined') return DEFAULT_DISPLAY_TIME_ZONE;
  try {
    return sanitizeTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
  } catch {
    return DEFAULT_DISPLAY_TIME_ZONE;
  }
}

export function formatDateInTimeZone(date: Date | string | number, tz = DEFAULT_DISPLAY_TIME_ZONE): string {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return '';
  const safeTz = sanitizeTimeZone(tz);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: safeTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d);
  const y = parts.find((p) => p.type === 'year')?.value || '1970';
  const m = parts.find((p) => p.type === 'month')?.value || '01';
  const day = parts.find((p) => p.type === 'day')?.value || '01';
  return `${y}-${m}-${day}`;
}

export function addDaysToIsoDate(isoDate: string, days: number): string {
  const safeIso = typeof isoDate === 'string' ? isoDate : '';
  const d = new Date(`${safeIso.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return safeIso;
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function expandIsoDateRange(startIso: string, endIso: string, maxDays = 366): string[] {
  const out: string[] = [];
  if (!startIso || !endIso) return out;
  let curr = String(startIso).slice(0, 10);
  const end = String(endIso).slice(0, 10);
  const limit = Math.max(1, Math.min(366, maxDays));
  let guard = 0;
  while (curr <= end && guard < limit) {
    out.push(curr);
    curr = addDaysToIsoDate(curr, 1);
    guard += 1;
  }
  return out;
}

export function formatMatchDateTime(iso?: string | null, tz?: string): string {
  if (!iso) return 'TBD';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'TBD';
  const safeTz = sanitizeTimeZone(tz || getClientTimeZone());
  return d.toLocaleString(undefined, {
    timeZone: safeTz,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function resolveTodayIso(todayOrNow?: string | Date, tz?: string): string {
  const safeTz = sanitizeTimeZone(tz || getClientTimeZone());
  if (todayOrNow instanceof Date) {
    return formatDateInTimeZone(todayOrNow, safeTz);
  }
  if (typeof todayOrNow === 'string' && todayOrNow.trim()) {
    return todayOrNow.trim().slice(0, 10);
  }
  return formatDateInTimeZone(new Date(), safeTz);
}

export function formatStickyDateHeader(
  isoDate: string,
  todayOrNow?: string | Date,
  tz?: string
): string {
  const safeIso = typeof isoDate === 'string' ? isoDate.slice(0, 10) : '';
  const today = resolveTodayIso(todayOrNow, tz);
  if (safeIso === today) return 'Today';
  if (safeIso === addDaysToIsoDate(today, 1)) return 'Tomorrow';
  const d = new Date(`${safeIso}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return safeIso || String(isoDate ?? '');
  return d.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

export function getWeekendDates(now = new Date(), tz = DEFAULT_DISPLAY_TIME_ZONE): string[] {
  const todayIso = formatDateInTimeZone(now, tz);
  const d = new Date(`${todayIso}T12:00:00Z`);
  const dow = d.getUTCDay();
  if (dow === 6) return [todayIso, addDaysToIsoDate(todayIso, 1)];
  if (dow === 0) return [todayIso];
  const daysToSat = 6 - dow;
  return [addDaysToIsoDate(todayIso, daysToSat), addDaysToIsoDate(todayIso, daysToSat + 1)];
}

export function getDateChipOptions(now = new Date(), tz = DEFAULT_DISPLAY_TIME_ZONE, count = 7) {
  const todayIso = formatDateInTimeZone(now, tz);
  return Array.from({ length: count }, (_, idx) => {
    const iso = addDaysToIsoDate(todayIso, idx);
    const d = new Date(`${iso}T12:00:00Z`);
    const label =
      idx === 0
        ? 'Today'
        : idx === 1
        ? 'Tomorrow'
        : d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', timeZone: 'UTC' });
    return { iso, isoDate: iso, label, shortLabel: label, isToday: idx === 0, isTomorrow: idx === 1 };
  });
}

export function isPastIsoDate(
  isoDate: string,
  todayOrNow?: string | Date,
  tz?: string
): boolean {
  const today = resolveTodayIso(todayOrNow, tz || DEFAULT_DISPLAY_TIME_ZONE);
  const safeIso = typeof isoDate === 'string' ? isoDate.slice(0, 10) : '';
  return safeIso < today;
}

export function isSameDateSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const setB = new Set(b);
  return a.every((x) => setB.has(x));
}

export function formatDateSelectionParam(dates: string[]): string {
  const clean = Array.from(new Set(dates.map((d) => d.slice(0, 10)).filter(Boolean))).sort();
  return clean.join(',');
}

export function parseSelectedDatesParam(
  raw: string | null | undefined,
  tz = DEFAULT_DISPLAY_TIME_ZONE,
  now = new Date()
): string[] {
  const text = String(raw || '').trim().toLowerCase();
  if (!text || text === 'all') return [];
  const todayIso = formatDateInTimeZone(now, tz);
  if (text === 'today') return [todayIso];
  if (text === 'tomorrow') return [addDaysToIsoDate(todayIso, 1)];
  if (text === 'weekend') return getWeekendDates(now, tz);
  if (text === 'next7') {
    return Array.from({ length: 7 }, (_, i) => addDaysToIsoDate(todayIso, i));
  }
  return text
    .split(',')
    .map((s) => s.trim())
    .filter((s) => /^\d{4}-\d{2}-\d{2}$/.test(s));
}

export function formatSelectedDatesSummary(
  dates: string[],
  todayOrNow?: string | Date,
  tz?: string
): string {
  if (!dates.length) return 'All dates';
  const today = resolveTodayIso(todayOrNow, tz || DEFAULT_DISPLAY_TIME_ZONE);
  if (dates.length === 1) return formatStickyDateHeader(dates[0], today);
  return `${dates.length} dates`;
}

export function matchesAnyDate(
  isoTimestamp: string | null | undefined,
  dates: string[],
  tz = DEFAULT_DISPLAY_TIME_ZONE
): boolean {
  if (!dates.length) return true;
  if (!isoTimestamp) return false;
  const d = formatDateInTimeZone(isoTimestamp, tz);
  return dates.includes(d);
}

export function matchesDayFilter(
  isoTimestamp: string | null | undefined,
  dayFilter: DayFilterType,
  tzOrNow: string | Date = DEFAULT_DISPLAY_TIME_ZONE,
  tz?: string
): boolean {
  const token = String(dayFilter || 'ALL').trim().toLowerCase();
  if (!token || token === 'all') return true;
  const now = tzOrNow instanceof Date ? tzOrNow : new Date();
  const safeTz = sanitizeTimeZone(
    tzOrNow instanceof Date ? tz || DEFAULT_DISPLAY_TIME_ZONE : tzOrNow
  );
  const dates = parseSelectedDatesParam(token, safeTz, now);
  if (!dates.length) return true;
  return matchesAnyDate(isoTimestamp, dates, safeTz);
}

export function getPaddedUtcBoundsForDayFilter(
  dayFilter: DayFilterType,
  tz = DEFAULT_DISPLAY_TIME_ZONE,
  now = new Date()
): { fromUtc: string | null; toUtc: string | null; dates: string[] } {
  const dates = parseSelectedDatesParam(dayFilter, tz, now);
  if (!dates.length) return { fromUtc: null, toUtc: null, dates: [] };
  const sorted = [...dates].sort();
  const start = new Date(`${sorted[0]}T00:00:00Z`);
  start.setUTCHours(start.getUTCHours() - 14);
  const end = new Date(`${sorted[sorted.length - 1]}T23:59:59Z`);
  end.setUTCHours(end.getUTCHours() + 14);
  return {
    fromUtc: start.toISOString(),
    toUtc: end.toISOString(),
    dates: sorted,
  };
}

export function computeRequestDateWindow(
  dayFilter: DayFilterType,
  tz = DEFAULT_DISPLAY_TIME_ZONE,
  now = new Date()
) {
  return getPaddedUtcBoundsForDayFilter(dayFilter, tz, now);
}
