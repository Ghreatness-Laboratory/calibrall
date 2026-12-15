export function cleanDisplayText(input: unknown): string {
  if (input === null || input === undefined) return '';
  let str = String(input)
    .replace(/\uFFFD/g, '')
    .replace(/[\u2010\u2011\u2012\u2013\u2014]/g, ' ')
    .replace(/([A-Za-z])\-([A-Za-z])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim();
  return str;
}

export function displayName(teamOrName: unknown): string {
  if (!teamOrName) return 'Unknown';
  if (typeof teamOrName === 'string') {
    return cleanDisplayText(teamOrName) || 'Unknown';
  }
  if (typeof teamOrName === 'object') {
    const obj = teamOrName as Record<string, any>;
    const raw = obj.shortName || obj.name || obj.tla || obj.id || 'Unknown';
    return cleanDisplayText(raw) || 'Unknown';
  }
  return cleanDisplayText(String(teamOrName)) || 'Unknown';
}

export function getTeamAbbreviation(teamOrName: unknown): string {
  if (teamOrName && typeof teamOrName === 'object') {
    const obj = teamOrName as Record<string, any>;
    if (typeof obj.tla === 'string' && obj.tla.trim()) {
      return obj.tla.trim().toUpperCase().slice(0, 4);
    }
    const nm = String(obj.shortName || obj.name || '').trim();
    if (nm) return getTeamAbbreviation(nm);
  }
  const raw = cleanDisplayText(teamOrName).replace(/[^A-Za-z0-9\s]/g, '').trim();
  if (!raw) return 'TEA';
  const words = raw.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    const initials = words.map((w) => w[0]).join('').toUpperCase();
    if (initials.length >= 2 && initials.length <= 4) return initials;
  }
  return raw.replace(/\s+/g, '').toUpperCase().slice(0, 3);
}

export function formatMatchTime(iso: string | null | undefined): string {
  if (!iso) return 'Scheduled';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return 'Scheduled';
  const d = new Date(ts);
  const now = new Date();

  const sameUtcDay = (a: Date, b: Date) =>
    a.getUTCFullYear() === b.getUTCFullYear() &&
    a.getUTCMonth() === b.getUTCMonth() &&
    a.getUTCDate() === b.getUTCDate();

  const tomorrow = new Date(now.getTime() + 86_400_000);
  const timeStr = d.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  if (sameUtcDay(d, now)) return `Today ${timeStr}`;
  if (sameUtcDay(d, tomorrow)) return `Tomorrow ${timeStr}`;
  const dayStr = d.toLocaleDateString([], {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
  return `${dayStr}, ${timeStr}`;
}

export function formatLastCheckedLabel(iso: string | null | undefined): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const mins = Math.max(0, Math.floor((Date.now() - ts) / 60_000));
  if (mins < 1) return 'Checked just now';
  if (mins < 60) return `Checked ${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `Checked ${hrs}h ago`;
  return `Checked ${Math.floor(hrs / 24)}d ago`;
}

export function formatFullTimeScoreLabel(
  home: number | null | undefined,
  away: number | null | undefined
): string {
  if (typeof home === 'number' && typeof away === 'number' && Number.isFinite(home) && Number.isFinite(away)) {
    return `FT ${home} to ${away}`;
  }
  return 'FT pending';
}

export function formatSettlementBadgeLabel(status: string | null | undefined): string {
  const s = String(status || 'PENDING').toUpperCase();
  if (s === 'WON') return 'Won';
  if (s === 'HALF_WON') return 'Half won';
  if (s === 'LOST') return 'Lost';
  if (s === 'HALF_LOST') return 'Half lost';
  if (s === 'PUSH') return 'Push';
  if (s === 'VOID') return 'Void';
  return 'Pending';
}

export function formatBinRange(low: number, high: number): string {
  return `${Math.round(low * 100)}% to ${Math.round(high * 100)}%`;
}
