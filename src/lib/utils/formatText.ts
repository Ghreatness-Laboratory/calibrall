import {
  formatMatchLabelDisplayNames,
  isInternalBasketballTeamId,
  resolveBasketballTeamDisplayName,
} from '@/lib/basketball/teamDisplay';

export interface NamedTeamLike {
  id?: string | null;
  name?: string | null;
  shortName?: string | null;
  tla?: string | null;
  displayName?: string | null;
  abbreviation?: string | null;
}

export function cleanDisplayText(input: string | null | undefined): string {
  if (!input) return '';
  return formatMatchLabelDisplayNames(
    String(input)
      .replace(/[\u2013\u2014]/g, '-')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

export function displayName(team: NamedTeamLike | string | null | undefined): string {
  if (!team) return '';
  if (typeof team === 'string') {
    const cleaned = cleanDisplayText(team);
    return isInternalBasketballTeamId(cleaned)
      ? resolveBasketballTeamDisplayName(cleaned)
      : cleaned;
  }
  if (isInternalBasketballTeamId(team.id)) {
    return resolveBasketballTeamDisplayName(team);
  }
  const candidate = team.shortName || team.displayName || team.name || team.tla || '';
  if (isInternalBasketballTeamId(candidate)) {
    return resolveBasketballTeamDisplayName({ ...team, name: candidate });
  }
  return cleanDisplayText(candidate);
}

export function getTeamAbbreviation(team: NamedTeamLike | string | null | undefined): string {
  if (!team) return '';
  if (typeof team !== 'string') {
    const explicit = team.tla || team.abbreviation;
    if (explicit && String(explicit).trim()) {
      return String(explicit).trim().toUpperCase().slice(0, 4);
    }
  }
  const name = displayName(team);
  if (!name) return '';
  const words = name
    .replace(/[^A-Za-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  if (words.length >= 3) {
    return words
      .slice(0, 3)
      .map((w) => w[0])
      .join('')
      .toUpperCase();
  }
  if (words.length === 2) {
    return (words[0].slice(0, 2) + words[1][0]).toUpperCase();
  }
  return name.slice(0, 3).toUpperCase();
}

export function formatMatchTime(kickoffTime: string | Date | null | undefined): string {
  if (!kickoffTime) return 'TBD';
  const d = typeof kickoffTime === 'string' ? new Date(kickoffTime) : kickoffTime;
  if (Number.isNaN(d.getTime())) return 'TBD';
  const now = new Date();
  const isToday =
    d.getUTCFullYear() === now.getUTCFullYear() &&
    d.getUTCMonth() === now.getUTCMonth() &&
    d.getUTCDate() === now.getUTCDate();
  const tomorrow = new Date(now.getTime() + 86_400_000);
  const isTomorrow =
    d.getUTCFullYear() === tomorrow.getUTCFullYear() &&
    d.getUTCMonth() === tomorrow.getUTCMonth() &&
    d.getUTCDate() === tomorrow.getUTCDate();
  const timeStr = d.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  if (isToday) return `Today ${timeStr}`;
  if (isTomorrow) return `Tomorrow ${timeStr}`;
  const dayStr = d.toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
  return cleanDisplayText(`${dayStr}, ${timeStr}`);
}

export function formatLastCheckedLabel(value: string | number | Date | null | undefined): string {
  if (!value) return '';
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return '';
    const parsed = Date.parse(trimmed);
    if (!Number.isFinite(parsed)) {
      return cleanDisplayText(trimmed);
    }
    value = parsed;
  }
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const diffMin = Math.floor((Date.now() - d.getTime()) / 60_000);
  if (diffMin < 1) return 'Checked just now';
  if (diffMin < 60) return `Checked ${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 48) return `Checked ${diffHr}h ago`;
  return `Checked ${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`;
}

export function formatFullTimeScoreLabel(
  homeScore: number | null | undefined,
  awayScore: number | null | undefined
): string {
  if (homeScore === null || homeScore === undefined || awayScore === null || awayScore === undefined) {
    return 'FT';
  }
  return `FT ${homeScore} - ${awayScore}`;
}

export function formatSettlementBadgeLabel(status: string | null | undefined): string {
  const s = String(status || '').toUpperCase().trim();
  if (s === 'WON') return 'Won';
  if (s === 'HALF_WON') return 'Half won';
  if (s === 'LOST') return 'Lost';
  if (s === 'HALF_LOST') return 'Half lost';
  if (s === 'PUSH') return 'Push';
  if (s === 'VOID') return 'Void';
  return 'Pending';
}

export function formatBinRange(low: number, high: number): string {
  const lo = Math.round(low * 100);
  const hi = Math.round(high * 100);
  return `${lo}% to ${hi}%`;
}
