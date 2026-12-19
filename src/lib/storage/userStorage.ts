import type { UserPreferences } from '@/types';

export interface StoredManualSlipLeg {
  id?: string;
  matchId: string;
  sport: 'football' | 'basketball' | string;
  homeTeamName: string;
  awayTeamName: string;
  matchLabel: string;
  competitionName: string;
  kickoffTime: string;
  marketCode: string;
  marketName: string;
  selection: string;
  calibratedProbability: number;
  confidenceTier?: string;
  decimalOdds?: number | null;
  bookmakerName?: string | null;
  priceAgeLabel?: string | null;
  oneLineWhy?: string | null;
  addedAt?: string;
}

export interface StoredSavedSlipLeg {
  matchId: string;
  matchLabel: string;
  marketCode: string;
  selection: string;
  decimalOdds: number;
  bookmakerName: string;
  calibratedProbability?: number;
  isTopPick?: boolean;
  isAlternate?: boolean;
}

export interface StoredSavedSlip {
  slipId: string;
  style: 'safe' | 'balanced' | 'bold' | string;
  targetOdds?: number | null;
  combinedOdds: number;
  estimatedHitChancePct: number;
  honestNotice: string;
  legs: StoredSavedSlipLeg[];
  savedAt: string;
  [key: string]: any;
}

function getDefaultTimezone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return tz && typeof tz === 'string' ? tz : 'UTC';
  } catch {
    return 'UTC';
  }
}

export const DEFAULT_PREFERENCES: UserPreferences = {
  timezone: getDefaultTimezone(),
  preferredCompetitions: [],
  favoriteTeams: [],
  preferredMarkets: [],
  preferredOptionTypes: [],
  minProbabilityThreshold: 0.58,
  minEdgeThreshold: 0.035,
  emailNotificationsEnabled: false,
  monochromeMode: false,
  defaultSport: 'football',
  oddsFormat: 'decimal',
  compactCards: false,
  showDecimalOdds: true,
};

const KEY_SAVED_FIXTURES = 'calibrall_saved_fixtures_v1';
const KEY_SAVED_SLIPS = 'calibrall_saved_slips_v1';
const KEY_MANUAL_LEGS = 'calibrall_manual_slip_legs_v1';
const KEY_PREFERENCES = 'calibrall_user_preferences_v1';

function readJson<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota errors
  }
}

export function getStoredSavedFixtures(): string[] {
  const list = readJson<string[]>(KEY_SAVED_FIXTURES, []);
  return Array.isArray(list) ? list : [];
}

export function toggleStoredSavedFixture(fixtureId: string): boolean {
  const current = new Set(getStoredSavedFixtures());
  let saved = false;
  if (current.has(fixtureId)) {
    current.delete(fixtureId);
    saved = false;
  } else {
    current.add(fixtureId);
    saved = true;
  }
  writeJson(KEY_SAVED_FIXTURES, Array.from(current));
  return saved;
}

export function clearStoredSavedFixtures(): void {
  writeJson(KEY_SAVED_FIXTURES, []);
}

export function getStoredSavedSlips(): StoredSavedSlip[] {
  const list = readJson<StoredSavedSlip[]>(KEY_SAVED_SLIPS, []);
  return Array.isArray(list) ? list : [];
}

export function saveSlipToStorage(slip: StoredSavedSlip): StoredSavedSlip[] {
  const current = getStoredSavedSlips().filter((s) => s.slipId !== slip.slipId);
  const next = [{ ...slip, savedAt: slip.savedAt || new Date().toISOString() }, ...current].slice(0, 50);
  writeJson(KEY_SAVED_SLIPS, next);
  return next;
}

export function removeSavedSlipFromStorage(slipId: string): StoredSavedSlip[] {
  const next = getStoredSavedSlips().filter((s) => s.slipId !== slipId);
  writeJson(KEY_SAVED_SLIPS, next);
  return next;
}

export function clearStoredSavedSlips(): void {
  writeJson(KEY_SAVED_SLIPS, []);
}

export function getStoredManualSlipLegs(): StoredManualSlipLeg[] {
  const list = readJson<StoredManualSlipLeg[]>(KEY_MANUAL_LEGS, []);
  return Array.isArray(list) ? list : [];
}

export function addManualSlipLeg(leg: StoredManualSlipLeg): StoredManualSlipLeg[] {
  const key = `${leg.matchId}::${leg.marketCode}`;
  const current = getStoredManualSlipLegs().filter(
    (l) => `${l.matchId}::${l.marketCode}` !== key
  );
  const next: StoredManualSlipLeg[] = [
    ...current,
    {
      ...leg,
      id: leg.id || key,
      addedAt: leg.addedAt || new Date().toISOString(),
    },
  ];
  writeJson(KEY_MANUAL_LEGS, next);
  return next;
}

export function removeManualSlipLeg(matchIdOrId: string, marketCode?: string): StoredManualSlipLeg[] {
  const current = getStoredManualSlipLegs();
  const next = marketCode
    ? current.filter((l) => !(l.matchId === matchIdOrId && l.marketCode === marketCode))
    : current.filter((l) => l.id !== matchIdOrId && l.matchId !== matchIdOrId);
  writeJson(KEY_MANUAL_LEGS, next);
  return next;
}

export function clearManualSlipLegs(): void {
  writeJson(KEY_MANUAL_LEGS, []);
}

export function getStoredPreferences(): UserPreferences {
  const stored = readJson<Partial<UserPreferences>>(KEY_PREFERENCES, {});
  const base = {
    ...DEFAULT_PREFERENCES,
    timezone: getDefaultTimezone(),
  };
  if (!stored || typeof stored !== 'object') return base;
  return {
    ...base,
    ...stored,
    timezone:
      typeof stored.timezone === 'string' && stored.timezone.trim()
        ? stored.timezone
        : base.timezone,
    preferredCompetitions: Array.isArray(stored.preferredCompetitions)
      ? stored.preferredCompetitions
      : base.preferredCompetitions,
    favoriteTeams: Array.isArray(stored.favoriteTeams) ? stored.favoriteTeams : base.favoriteTeams,
    preferredMarkets: Array.isArray(stored.preferredMarkets)
      ? stored.preferredMarkets
      : base.preferredMarkets,
    preferredOptionTypes: Array.isArray(stored.preferredOptionTypes)
      ? stored.preferredOptionTypes
      : base.preferredOptionTypes,
    minProbabilityThreshold:
      typeof stored.minProbabilityThreshold === 'number'
        ? stored.minProbabilityThreshold
        : base.minProbabilityThreshold,
    minEdgeThreshold:
      typeof stored.minEdgeThreshold === 'number'
        ? stored.minEdgeThreshold
        : base.minEdgeThreshold,
    emailNotificationsEnabled:
      typeof stored.emailNotificationsEnabled === 'boolean'
        ? stored.emailNotificationsEnabled
        : base.emailNotificationsEnabled,
  };
}

export function setStoredPreferences(prefs: UserPreferences): void {
  writeJson(KEY_PREFERENCES, prefs);
}

export async function clearAllClientUserCaches(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith('calibrall_')) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      window.localStorage.removeItem(k);
    }
  } catch {
    // ignore storage errors
  }
}
