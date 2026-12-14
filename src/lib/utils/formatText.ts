export function cleanDisplayText(raw: string | null | undefined): string {
  if (!raw) return '';
  return String(raw)
    .replace(/[\u2010-\u2015\u2212\u00AD]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function displayName(
  team:
    | string
    | {
        name?: string | null;
        shortName?: string | null;
        tla?: string | null;
      }
    | null
    | undefined
): string {
  if (!team) return '';
  if (typeof team === 'string') return cleanDisplayText(team);
  return cleanDisplayText(team.shortName || team.name || team.tla || '');
}

export function getTeamAbbreviation(
  team:
    | string
    | {
        name?: string | null;
        shortName?: string | null;
        tla?: string | null;
      }
    | null
    | undefined
): string {
  if (!team) return 'TBD';
  if (typeof team !== 'string') {
    if (team.tla && team.tla.trim()) {
      return team.tla.trim().toUpperCase().slice(0, 4);
    }
  }
  const raw = typeof team === 'string' ? team : team.shortName || team.name || '';
  const cleaned = cleanDisplayText(raw).replace(/[^A-Za-z0-9 ]/g, ' ').trim();
  if (!cleaned) return 'TBD';
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length >= 3) {
    return words
      .slice(0, 3)
      .map((w) => w[0])
      .join('')
      .toUpperCase();
  }
  if (words.length === 2) {
    return `${words[0].slice(0, 2)}${words[1][0]}`.toUpperCase();
  }
  return words[0].slice(0, 3).toUpperCase();
}

export function formatMatchTime(iso: string | null | undefined): string {
  if (!iso) return 'TBD';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return 'TBD';
  const d = new Date(ts);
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
  const dateStr = d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
  });
  return `${dateStr}, ${timeStr}`;
}

export function formatBinRange(low: number, high: number): string {
  const loPct = Math.round(low * 100);
  const hiPct = Math.round(high * 100);
  return `${loPct}% to ${hiPct}%`;
}

export function formatFullTimeScoreLabel(
  homeScore: number | null | undefined,
  awayScore: number | null | undefined
): string {
  if (typeof homeScore !== 'number' || typeof awayScore !== 'number') {
    return 'FT';
  }
  return `FT ${homeScore} : ${awayScore}`;
}

export function formatLastCheckedLabel(raw: string | null | undefined): string {
  if (!raw) return '';
  const ts = Date.parse(raw);
  if (!Number.isFinite(ts)) return cleanDisplayText(raw);
  const d = new Date(ts);
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `Updated ${hh}:${mm} UTC`;
}

export function formatSettlementBadgeLabel(status: string | null | undefined): string {
  const up = String(status || 'PENDING').toUpperCase();
  if (up === 'WON') return 'Won';
  if (up === 'HALF_WON') return 'Half won';
  if (up === 'LOST') return 'Lost';
  if (up === 'PUSH') return 'Push';
  if (up === 'VOID') return 'Void';
  return 'Pending';
}
