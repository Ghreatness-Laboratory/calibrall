export function cleanDisplayText(input: string | null | undefined): string {
  if (!input) return '';
  return String(input)
    .replace(/[\u2013\u2014\u2212]/g, '-')
    .replace(/\s+-\s+/g, ' · ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function displayName(
  input: string | { name?: string | null; shortName?: string | null; displayName?: string | null } | null | undefined
): string {
  if (!input) return '';
  const raw =
    typeof input === 'string'
      ? input
      : input.displayName || input.name || input.shortName || '';
  return String(raw)
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function getTeamAbbreviation(
  name: string | { name?: string | null; shortName?: string | null; tla?: string | null; displayName?: string | null } | null | undefined,
  maxLen: number = 3
): string {
  if (name && typeof name === 'object' && name.tla) {
    return String(name.tla).trim().slice(0, maxLen).toUpperCase();
  }
  const cleaned = displayName(name);
  if (!cleaned) return 'TBD';
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length === 1) {
    return words[0].slice(0, maxLen).toUpperCase();
  }
  const initials = words.map((w) => w[0]).join('').toUpperCase();
  return initials.slice(0, maxLen);
}

export function formatMatchTime(iso: string | null | undefined): string {
  if (!iso) return 'TBD';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'TBD';
  return d.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function formatBinRange(low: number, high: number): string {
  const loPct = Math.round(low * 100);
  const hiPct = Math.round(high * 100);
  return `${loPct}% to ${hiPct}%`;
}

export function formatLastCheckedLabel(timestamp: string | null | undefined): string {
  if (!timestamp) return '';
  const d = new Date(timestamp);
  if (Number.isNaN(d.getTime())) return String(timestamp);
  const diffMs = Date.now() - d.getTime();
  if (diffMs < 60_000) return 'Checked just now';
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 60) return `Checked ${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `Checked ${hrs}h ago`;
  return `Checked ${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`;
}

export function formatFullTimeScoreLabel(
  homeScore: number | null | undefined,
  awayScore: number | null | undefined
): string {
  if (homeScore === null || homeScore === undefined || awayScore === null || awayScore === undefined) {
    return 'FT';
  }
  return `FT ${homeScore} : ${awayScore}`;
}

export function formatSettlementBadgeLabel(status: string | null | undefined): string {
  const up = String(status || 'PENDING').toUpperCase();
  if (up === 'WON') return 'Won';
  if (up === 'HALF_WON') return 'Half won';
  if (up === 'LOST') return 'Lost';
  if (up === 'HALF_LOST') return 'Half lost';
  if (up === 'PUSH') return 'Push';
  if (up === 'VOID') return 'Void';
  return 'Pending';
}
