const OBJECT_STRING_TOKEN = '[object Object]';

const warnedMessages = new Set<string>();

function sanitizeNormalizedText(raw: string): string {
  return raw
    .replace(/\u2014/g, ', ')
    .replace(/\u2013/g, ' - ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function warnIfObjectObject(value: string, context: string = 'display'): void {
  if (
    process.env.NODE_ENV !== 'production' &&
    value.includes(OBJECT_STRING_TOKEN) &&
    warnedMessages.size < 50
  ) {
    const key = `${context}:${value.slice(0, 120)}`;
    if (!warnedMessages.has(key)) {
      warnedMessages.add(key);
      console.warn(`[team-name-guard] Detected "${OBJECT_STRING_TOKEN}" in ${context}:`, value);
    }
  }
}

function readCleanStringCandidate(value: unknown): string {
  if (typeof value !== 'string') return '';
  const cleaned = sanitizeNormalizedText(value);
  if (!cleaned || cleaned === OBJECT_STRING_TOKEN || cleaned.includes(OBJECT_STRING_TOKEN)) {
    return '';
  }
  return cleaned;
}

function extractNameFromObject(input: Record<string, unknown>, depth: number = 0): string {
  if (depth > 3) return '';
  const candidateKeys = [
    'shortName',
    'short_name',
    'displayName',
    'display_name',
    'canonicalName',
    'canonical_name',
    'name',
    'teamName',
    'team_name',
    'fullName',
    'full_name',
    'label',
    'tla',
  ];

  for (const key of candidateKeys) {
    const val = input[key];
    if (typeof val === 'string') {
      const cleaned = readCleanStringCandidate(val);
      if (cleaned) return cleaned;
    } else if (val && typeof val === 'object') {
      const nested = extractNameFromObject(val as Record<string, unknown>, depth + 1);
      if (nested) return nested;
    }
  }
  return '';
}

/**
 * Canonical single helper for turning any team value (string or Team object)
 * into a guaranteed display string. Never returns "[object Object]".
 */
export function getTeamName(team: unknown, fallback: string = 'Team'): string {
  if (team === null || team === undefined) return fallback;

  if (typeof team === 'string') {
    const raw = sanitizeNormalizedText(team);
    if (!raw) return fallback;
    if (raw.includes(OBJECT_STRING_TOKEN)) {
      warnIfObjectObject(raw, 'getTeamName');
      const stripped = raw.replace(/\[object Object\]/g, '').replace(/\s+/g, ' ').trim();
      return stripped || fallback;
    }
    return raw;
  }

  if (typeof team === 'object') {
    const extracted = extractNameFromObject(team as Record<string, unknown>);
    if (extracted) return extracted;
    warnIfObjectObject(OBJECT_STRING_TOKEN, 'getTeamName(object-without-name)');
    return fallback;
  }

  const primitive = sanitizeNormalizedText(String(team));
  return primitive && !primitive.includes(OBJECT_STRING_TOKEN) ? primitive : fallback;
}

export function cleanDisplayText(input: unknown): string {
  if (input === null || input === undefined) return '';
  if (typeof input === 'object') {
    const extracted = extractNameFromObject(input as Record<string, unknown>);
    if (!extracted) {
      warnIfObjectObject(OBJECT_STRING_TOKEN, 'cleanDisplayText(object)');
    }
    return extracted;
  }
  const cleaned = sanitizeNormalizedText(String(input));
  if (cleaned.includes(OBJECT_STRING_TOKEN)) {
    warnIfObjectObject(cleaned, 'cleanDisplayText');
  }
  return cleaned;
}

export function containsObjectObject(value: unknown): boolean {
  if (typeof value === 'string') return value.includes(OBJECT_STRING_TOKEN);
  if (value === null || value === undefined) return false;
  try {
    return JSON.stringify(value).includes(OBJECT_STRING_TOKEN);
  } catch {
    return false;
  }
}

export function repairObjectObjectText(
  text: string,
  homeTeam: unknown,
  awayTeam: unknown,
  preferSide?: 'home' | 'away'
): string {
  if (!text || !text.includes(OBJECT_STRING_TOKEN)) return cleanDisplayText(text);
  const home = getTeamName(homeTeam, 'Home');
  const away = getTeamName(awayTeam, 'Away');
  const fallbackTeam = preferSide === 'away' ? away : home;
  let repaired = text;
  // Handle "X vs Y" where one or both are poisoned
  if (/\[object Object\]\s+vs\s+\[object Object\]/i.test(repaired)) {
    repaired = repaired.replace(/\[object Object\]\s+vs\s+\[object Object\]/gi, `${home} vs ${away}`);
  } else {
    repaired = repaired
      .replace(/\[object Object\](\s+vs\s+)/gi, `${home}$1`)
      .replace(/(\s+vs\s+)\[object Object\]/gi, `$1${away}`);
  }
  return cleanDisplayText(repaired.replace(/\[object Object\]/g, fallbackTeam));
}

export function displayName(input: unknown, fallback: string = 'Team'): string {
  return getTeamName(input, fallback);
}

export function getTeamAbbreviation(name: unknown): string {
  const raw = getTeamName(name, '');
  if (!raw) return 'TBD';
  const words = raw.split(/\s+/).filter(Boolean);
  if (words.length === 1) {
    return words[0].slice(0, 3).toUpperCase();
  }
  return words
    .map((w) => w[0])
    .join('')
    .slice(0, 3)
    .toUpperCase();
}

export function formatMatchTime(iso?: string | null): string {
  if (!iso) return 'TBD';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'TBD';
  return d.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function formatFullTimeScoreLabel(
  homeScore?: number | null,
  awayScore?: number | null
): string {
  if (typeof homeScore !== 'number' || typeof awayScore !== 'number') {
    return 'FT';
  }
  return `FT ${homeScore} - ${awayScore}`;
}

export function formatLastCheckedLabel(input?: string | null): string | null {
  if (!input) return null;
  const raw = String(input).trim();
  if (!raw) return null;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return cleanDisplayText(raw);
  return d.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function formatSettlementBadgeLabel(status?: string | null): string {
  const up = String(status || 'PENDING').toUpperCase();
  if (up === 'WON') return 'Won';
  if (up === 'HALF_WON') return 'Half won';
  if (up === 'LOST') return 'Lost';
  if (up === 'HALF_LOST') return 'Half lost';
  if (up === 'PUSH') return 'Push';
  if (up === 'VOID') return 'Void';
  return 'Pending';
}

export function formatBinRange(low: number, high: number): string {
  const lo = Math.round(low * 100);
  const hi = Math.round(high * 100);
  return `${lo}% to ${hi}%`;
}
