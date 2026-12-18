import type { SettlementStatus, Team } from '@/types';

/**
 * Normalizes model/DB display strings so users never see raw underscores or broken spacing.
 */
export function cleanDisplayText(input: unknown): string {
  if (input === null || input === undefined) return '';
  let text = String(input);
  // Replace underscores with spaces
  text = text.replace(/_/g, ' ');
  // Normalize hyphenated number ranges like 1-3 -> 1 to 3 or leave scores intact? Keep clean spacing.
  text = text.replace(/\s+/g, ' ').trim();
  return text;
}

export function displayName(input: unknown, fallback = 'Unknown'): string {
  if (input === null || input === undefined) return fallback;
  if (typeof input === 'object') {
    const obj = input as Partial<Team> & { short_name?: string; full_name?: string };
    const candidate = obj.name || obj.shortName || obj.short_name || obj.full_name || obj.tla;
    return cleanDisplayText(candidate || fallback) || fallback;
  }
  const cleaned = cleanDisplayText(input);
  return cleaned || fallback;
}

export function getTeamAbbreviation(input: unknown): string {
  if (!input) return 'TBD';
  if (typeof input === 'object') {
    const obj = input as Partial<Team> & { abbreviation?: string; short_name?: string };
    if (obj.tla && obj.tla.trim()) return obj.tla.trim().toUpperCase().slice(0, 4);
    if (obj.abbreviation && obj.abbreviation.trim()) return obj.abbreviation.trim().toUpperCase().slice(0, 4);
    const nameStr = displayName(obj.shortName || obj.short_name || obj.name, 'TBD');
    return getTeamAbbreviation(nameStr);
  }
  const raw = cleanDisplayText(input).toUpperCase();
  if (!raw) return 'TBD';
  const words = raw.split(/\s+/).filter((w) => w && !['FC', 'CF', 'SC', 'AC', 'AFC', 'THE', 'OF'].includes(w));
  if (words.length >= 2) {
    return words
      .slice(0, 3)
      .map((w) => w[0])
      .join('');
  }
  const single = words[0] || raw;
  return single.replace(/[^A-Z0-9]/g, '').slice(0, 3) || 'TBD';
}

export function formatMatchTime(iso: string | null | undefined): string {
  if (!iso) return 'Scheduled';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Scheduled';
  return d.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function formatLastCheckedLabel(raw: string | null | undefined): string {
  if (!raw) return '';
  const trimmed = String(raw).trim();
  if (!trimmed) return '';
  const parsed = Date.parse(trimmed);
  if (Number.isFinite(parsed)) {
    const d = new Date(parsed);
    const now = Date.now();
    const diffMins = Math.max(0, Math.round((now - parsed) / 60_000));
    if (diffMins < 2) return 'Checked just now';
    if (diffMins < 60) return `Checked ${diffMins}m ago`;
    const hhmm = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
    return `Checked ${hhmm}`;
  }
  return cleanDisplayText(trimmed);
}

export function formatFullTimeScoreLabel(
  homeScore: number | null | undefined,
  awayScore: number | null | undefined
): string {
  if (typeof homeScore === 'number' && typeof awayScore === 'number') {
    return `FT ${homeScore} : ${awayScore}`;
  }
  return 'FT';
}

export function formatSettlementBadgeLabel(status: SettlementStatus | string | null | undefined): string {
  const s = String(status || 'PENDING').toUpperCase();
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
    default:
      return 'Pending';
  }
}

export function formatBinRange(low: number, high: number): string {
  const lo = Math.round(low * 100);
  const hi = Math.round(high * 100);
  return `${lo}% to ${hi}%`;
}
