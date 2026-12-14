import type { SettlementStatus } from '@/types';

export function cleanDisplayText(raw: string | null | undefined): string {
  if (raw === null || raw === undefined) return '';
  let text = String(raw);
  if (!text) return '';
  // Replace underscores with spaces
  text = text.replace(/_/g, ' ');
  // Replace hyphens between words/letters/digits with spaces (preserve negative signs before digits at start or after space)
  text = text.replace(/([A-Za-z0-9])\s*[-–—]\s*([A-Za-z0-9])/g, '$1 $2');
  // Collapse whitespace
  text = text.replace(/\s+/g, ' ').trim();
  return text;
}

export function displayName(
  input:
    | string
    | {
        name?: string | null;
        shortName?: string | null;
        tla?: string | null;
      }
    | null
    | undefined
): string {
  if (!input) return '';
  if (typeof input === 'string') {
    return cleanDisplayText(input);
  }
  const candidate = input.shortName || input.name || input.tla || '';
  return cleanDisplayText(candidate);
}

export function getTeamAbbreviation(
  input:
    | string
    | {
        tla?: string | null;
        shortName?: string | null;
        name?: string | null;
      }
    | null
    | undefined
): string {
  if (!input) return 'TBD';
  if (typeof input !== 'string') {
    if (input.tla && input.tla.trim().length >= 2) {
      return input.tla.trim().toUpperCase().slice(0, 4);
    }
    const raw = input.shortName || input.name || '';
    if (!raw) return 'TBD';
    input = raw;
  }
  const cleaned = cleanDisplayText(input).replace(/[^A-Za-z0-9\s]/g, '').trim();
  if (!cleaned) return 'TBD';
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length >= 3) {
    return (words[0][0] + words[1][0] + words[2][0]).toUpperCase();
  }
  if (words.length === 2) {
    return (words[0].slice(0, 2) + words[1][0]).toUpperCase();
  }
  return cleaned.slice(0, 3).toUpperCase();
}

export function formatMatchTime(iso: string | null | undefined, timeZone?: string): string {
  if (!iso) return 'TBD';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return cleanDisplayText(iso);
  const d = new Date(ts);
  const now = new Date();
  const tzOpt = timeZone ? { timeZone } : {};
  const dayKey = (dt: Date) =>
    timeZone
      ? dt.toLocaleDateString('en-CA', { timeZone })
      : dt.toISOString().slice(0, 10);
  const timeStr = d.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    ...tzOpt,
  });
  if (dayKey(d) === dayKey(now)) return `Today ${timeStr}`;
  const tomorrow = new Date(now.getTime() + 86_400_000);
  if (dayKey(d) === dayKey(tomorrow)) return `Tomorrow ${timeStr}`;
  const dayStr = d.toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    ...tzOpt,
  });
  return cleanDisplayText(`${dayStr} ${timeStr}`);
}

export function formatLastCheckedLabel(isoOrLabel: string | null | undefined): string {
  if (!isoOrLabel) return '';
  const ts = Date.parse(isoOrLabel);
  if (!Number.isFinite(ts)) {
    return cleanDisplayText(isoOrLabel);
  }
  const diffMin = Math.max(0, Math.floor((Date.now() - ts) / 60_000));
  if (diffMin < 1) return 'Checked just now';
  if (diffMin < 60) return `Checked ${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `Checked ${diffHr}h ago`;
  return `Checked ${Math.floor(diffHr / 24)}d ago`;
}

export function formatFullTimeScoreLabel(
  homeScore: number | null | undefined,
  awayScore: number | null | undefined
): string {
  if (
    typeof homeScore !== 'number' ||
    typeof awayScore !== 'number' ||
    !Number.isFinite(homeScore) ||
    !Number.isFinite(awayScore)
  ) {
    return 'FT';
  }
  return `FT ${homeScore} to ${awayScore}`;
}

export function formatSettlementBadgeLabel(
  status: SettlementStatus | string | null | undefined
): string {
  const s = String(status || 'PENDING').toUpperCase();
  if (s === 'WON') return 'Won';
  if (s === 'HALF_WON') return 'Half won';
  if (s === 'LOST') return 'Lost';
  if (s === 'PUSH') return 'Push';
  if (s === 'VOID') return 'Void';
  return 'Pending';
}

export function formatBinRange(low: number, high: number): string {
  const loPct = Math.round(low * 100);
  const hiPct = Math.round(high * 100);
  return `${loPct}% to ${hiPct}%`;
}
