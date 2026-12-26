export function containsObjectObject(text: unknown): boolean {
  return typeof text === 'string' && text.includes('[object Object]');
}

export function repairObjectObjectText(text: unknown, fallback = ''): string {
  if (typeof text !== 'string') return fallback;
  const repaired = text.replace(/\[object Object\]/g, '').replace(/\s{2,}/g, ' ').trim();
  return repaired || fallback;
}

export function cleanDisplayText(text: unknown, fallback = ''): string {
  if (text === null || text === undefined) return fallback;
  const str = typeof text === 'string' ? text : String(text);
  if (!str || str === '[object Object]') return fallback;
  return str
    .replace(/\[object Object\]/g, '')
    .replace(/\u2014|\u2013/g, ' - ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function getTeamName(team: any, fallback = 'TBD'): string {
  if (!team) return fallback;
  if (typeof team === 'string') return cleanDisplayText(team, fallback);
  return cleanDisplayText(team.shortName || team.name || team.code || team.tla, fallback);
}

export function displayName(teamOrLabel: any, fallback = 'TBD'): string {
  return getTeamName(teamOrLabel, fallback);
}

export function getTeamAbbreviation(team: any, fallback = 'TBD'): string {
  if (!team) return fallback;
  if (typeof team === 'object') {
    const code = team.tla || team.code || team.shortCode;
    if (typeof code === 'string' && code.trim()) return code.trim().toUpperCase().slice(0, 4);
  }
  const name = getTeamName(team, fallback);
  const words = name.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return words.slice(0, 3).map((w) => w[0]).join('').toUpperCase();
  }
  return name.slice(0, 3).toUpperCase();
}

export function formatMatchTime(iso?: string | null): string {
  if (!iso) return 'TBD';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'TBD';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
}

export function formatBinRange(lo: number, hi: number): string {
  const a = Number.isFinite(lo) ? Math.round(lo * 100) : 0;
  const b = Number.isFinite(hi) ? Math.round(hi * 100) : 100;
  return `${a}% to ${b}%`;
}

export function formatLastCheckedLabel(iso?: string | null): string {
  if (!iso) return 'Not checked yet';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function formatFullTimeScoreLabel(home?: number | null, away?: number | null): string {
  if (home === null || home === undefined || away === null || away === undefined) return 'FT pending';
  return `FT ${home} - ${away}`;
}

export function formatSettlementBadgeLabel(status?: string | null): string {
  const up = String(status || 'PENDING').toUpperCase();
  if (up === 'WON') return 'Won';
  if (up === 'HALF_WON') return 'Half won';
  if (up === 'LOST') return 'Lost';
  if (up === 'PUSH') return 'Push';
  if (up === 'VOID') return 'Void';
  return 'Pending';
}
