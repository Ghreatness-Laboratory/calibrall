export function cleanDisplayText(input: unknown): string {
  if (input === null || input === undefined) return '';
  return String(input)
    .replace(/[\u2010-\u2015\u2212]/g, ' ')
    .replace(/(\w)-(\w)/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim();
}

export function displayName(input: unknown): string {
  if (typeof input === 'object' && input !== null) {
    const obj = input as { name?: string; shortName?: string; displayName?: string };
    return cleanDisplayText(obj.shortName || obj.name || obj.displayName || '');
  }
  return cleanDisplayText(input);
}

export function getTeamAbbreviation(
  team: { name?: string; shortName?: string; tla?: string; abbreviation?: string } | string | null | undefined
): string {
  if (!team) return 'TBD';
  if (typeof team === 'string') {
    const cleaned = team.replace(/[^A-Za-z0-9\s]/g, '').trim();
    const parts = cleaned.split(/\s+/).filter(Boolean);
    if (parts.length >= 3) {
      return (parts[0][0] + parts[1][0] + parts[2][0]).toUpperCase();
    }
    if (parts.length === 2) {
      return (parts[0].slice(0, 2) + parts[1][0]).toUpperCase();
    }
    return cleaned.slice(0, 3).toUpperCase() || 'TBD';
  }
  if (team.tla && team.tla.trim().length >= 2) {
    return team.tla.trim().slice(0, 3).toUpperCase();
  }
  if (team.abbreviation && team.abbreviation.trim().length >= 2) {
    return team.abbreviation.trim().slice(0, 3).toUpperCase();
  }
  return getTeamAbbreviation(team.shortName || team.name || '');
}

export function formatMatchTime(iso: string | Date | null | undefined): string {
  if (!iso) return 'Scheduled';
  const d = iso instanceof Date ? iso : new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Scheduled';
  const now = new Date();
  const sameDay =
    d.getUTCFullYear() === now.getUTCFullYear() &&
    d.getUTCMonth() === now.getUTCMonth() &&
    d.getUTCDate() === now.getUTCDate();
  const tomorrow = new Date(now.getTime() + 86_400_000);
  const isTomorrow =
    d.getUTCFullYear() === tomorrow.getUTCFullYear() &&
    d.getUTCMonth() === tomorrow.getUTCMonth() &&
    d.getUTCDate() === tomorrow.getUTCDate();

  const time = d.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  if (sameDay) return `Today ${time}`;
  if (isTomorrow) return `Tomorrow ${time}`;
  const day = d.toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
  return `${day}, ${time}`;
}

export function formatLastCheckedLabel(input: string | Date | null | undefined): string {
  if (!input) return '';
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return cleanDisplayText(input);
  const diffMin = Math.max(0, Math.round((Date.now() - d.getTime()) / 60_000));
  if (diffMin < 1) return 'Checked just now';
  if (diffMin < 60) return `Checked ${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 48) return `Checked ${diffHr}h ago`;
  return `Checked ${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`;
}

export function formatFullTimeScoreLabel(
  homeScore: number | null | undefined,
  awayScore: number | null | undefined
): string {
  if (typeof homeScore === 'number' && typeof awayScore === 'number') {
    return `FT ${homeScore} : ${awayScore}`;
  }
  return 'Final';
}

export function formatSettlementBadgeLabel(status: string | null | undefined): string {
  const s = String(status || 'PENDING').toUpperCase();
  switch (s) {
    case 'WON':
    case 'HIT':
      return 'Won';
    case 'HALF_WON':
      return 'Half won';
    case 'LOST':
    case 'MISS':
      return 'Lost';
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
