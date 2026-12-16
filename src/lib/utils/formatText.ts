// CALIBRALL: Global display text formatting & team/time helpers.
// Enforces the Global Text Rule: clean readable text with zero raw hyphens or underscores in copy.

export function cleanDisplayText(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  let str = String(raw);
  if (!str) return '';

  // Normalize underscores and ASCII hyphens/dashes into clean spaces or typographic minus
  str = str
    .replace(/_/g, ' ')
    // Negative numbers like -1.5 -> unicode minus \u2212 1.5
    .replace(/(^|[\s(])-(\d)/g, '$1\u2212$2')
    // Remaining ASCII hyphens/dashes -> space
    .replace(/[-–—]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return str;
}

export function displayName(
  team:
    | { shortName?: string | null; name?: string | null; tla?: string | null }
    | string
    | null
    | undefined
): string {
  if (!team) return '';
  if (typeof team === 'string') {
    return cleanDisplayText(team);
  }
  const candidate = team.shortName || team.name || team.tla || '';
  return cleanDisplayText(candidate);
}

export function getTeamAbbreviation(
  team:
    | { tla?: string | null; shortName?: string | null; name?: string | null }
    | string
    | null
    | undefined
): string {
  if (!team) return 'TBD';
  if (typeof team === 'object') {
    if (team.tla && team.tla.trim().length >= 2) {
      return team.tla.trim().slice(0, 3).toUpperCase();
    }
    const base = (team.shortName || team.name || '').trim();
    if (!base) return 'TBD';
    const words = base.split(/\s+/).filter(Boolean);
    if (words.length >= 2) {
      return (words[0][0] + words[1].slice(0, 2)).toUpperCase();
    }
    return base.slice(0, 3).toUpperCase();
  }
  const clean = team.trim();
  if (!clean) return 'TBD';
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return (words[0][0] + words[1].slice(0, 2)).toUpperCase();
  }
  return clean.slice(0, 3).toUpperCase();
}

export function formatMatchTime(
  isoOrDate: string | Date | null | undefined,
  timeZone?: string
): string {
  if (!isoOrDate) return 'TBD';
  const dt = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (Number.isNaN(dt.getTime())) return 'TBD';
  try {
    return dt.toLocaleTimeString(undefined, {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      ...(timeZone ? { timeZone } : {}),
    });
  } catch {
    return dt.toISOString().slice(11, 16);
  }
}

export function formatLastCheckedLabel(iso: string | null | undefined): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const diffMin = Math.max(0, Math.floor((Date.now() - ts) / 60_000));
  if (diffMin < 1) return 'Checked just now';
  if (diffMin < 60) return `Checked ${diffMin}m ago`;
  const diffHrs = Math.floor(diffMin / 60);
  if (diffHrs < 24) return `Checked ${diffHrs}h ago`;
  const diffDays = Math.floor(diffHrs / 24);
  return `Checked ${diffDays}d ago`;
}

export function formatFullTimeScoreLabel(
  homeScore: number | null | undefined,
  awayScore: number | null | undefined
): string {
  if (homeScore === null || homeScore === undefined || awayScore === null || awayScore === undefined) {
    return 'Full time';
  }
  return `FT ${homeScore} to ${awayScore}`;
}

export function formatSettlementBadgeLabel(status: string | null | undefined): string {
  const s = String(status || '').toUpperCase();
  switch (s) {
    case 'WON':
      return 'Won';
    case 'HALF_WON':
      return 'Half won';
    case 'LOST':
      return 'Lost';
    case 'HALF_LOST':
      return 'Half lost';
    case 'PUSH':
      return 'Push';
    case 'VOID':
      return 'Void';
    case 'AWAITING_GOAL_DATA':
      return 'Awaiting data';
    default:
      return 'Pending';
  }
}

export function formatBinRange(low: number, high: number): string {
  const loPct = Math.round(low * 100);
  const hiPct = Math.round(high * 100);
  return `${loPct}% to ${hiPct}%`;
}
