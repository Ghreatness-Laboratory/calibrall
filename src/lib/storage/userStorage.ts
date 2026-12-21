export interface StoredManualSlipLeg {
  matchId: string;
  matchLabel: string;
  league?: string;
  competitionName?: string;
  kickoffTime?: string;
  marketCode: string;
  marketLabel?: string;
  selection: string;
  decimalOdds?: number | null;
  bookmakerName?: string | null;
  priceAgeLabel?: string | null;
  probability?: number | null;
  calibratedProbability?: number | null;
  tier?: string | null;
  addedAt: string;
  [key: string]: any;
}

export interface StoredSavedSlipLeg {
  matchId: string;
  matchLabel: string;
  selection: string;
  marketCode: string;
  decimalOdds: number;
  bookmakerName: string;
  probability?: number;
  [key: string]: any;
}

export interface StoredSavedSlip {
  slipId: string;
  style: string;
  targetOdds?: number;
  combinedOdds: number;
  estimatedHitChancePct: number;
  legs: StoredSavedSlipLeg[];
  honestNotice: string;
  savedAt: string;
  [key: string]: any;
}

const SAVED_FIXTURES_KEY = 'calibrall_saved_fixtures_v1';
const SAVED_SLIPS_KEY = 'calibrall_saved_slips_v1';
const MANUAL_SLIP_LEGS_KEY = 'calibrall_manual_slip_legs_v1';
const PREFERENCES_KEY = 'calibrall_user_preferences_v1';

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

function writeJson<T>(key: string, value: T): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore quota errors
  }
}

export function getStoredSavedFixtures(): string[] {
  const data = readJson<string[]>(SAVED_FIXTURES_KEY, []);
  return Array.isArray(data) ? data : [];
}

export function toggleStoredSavedFixture(fixtureId: string): boolean {
  const current = getStoredSavedFixtures();
  const wasSaved = current.includes(fixtureId);
  const next = wasSaved
    ? current.filter((id) => id !== fixtureId)
    : [...current, fixtureId];
  writeJson(SAVED_FIXTURES_KEY, next);
  return !wasSaved;
}

export function clearStoredSavedFixtures(): void {
  writeJson(SAVED_FIXTURES_KEY, []);
}

export function getStoredSavedSlips(): StoredSavedSlip[] {
  const data = readJson<StoredSavedSlip[]>(SAVED_SLIPS_KEY, []);
  return Array.isArray(data) ? data : [];
}

export function saveSlipToStorage(slip: StoredSavedSlip): StoredSavedSlip[] {
  const current = getStoredSavedSlips().filter((s) => s.slipId !== slip.slipId);
  const next = [slip, ...current].slice(0, 50);
  writeJson(SAVED_SLIPS_KEY, next);
  return next;
}

export function removeSavedSlipFromStorage(slipId: string): StoredSavedSlip[] {
  const next = getStoredSavedSlips().filter((s) => s.slipId !== slipId);
  writeJson(SAVED_SLIPS_KEY, next);
  return next;
}

export function clearStoredSavedSlips(): void {
  writeJson(SAVED_SLIPS_KEY, []);
}

export function getStoredManualSlipLegs(): StoredManualSlipLeg[] {
  const data = readJson<StoredManualSlipLeg[]>(MANUAL_SLIP_LEGS_KEY, []);
  return Array.isArray(data) ? data : [];
}

export function addManualSlipLeg(leg: Omit<StoredManualSlipLeg, 'addedAt'> & { addedAt?: string }): StoredManualSlipLeg[] {
  const key = `${leg.matchId}::${leg.marketCode}`;
  const current = getStoredManualSlipLegs().filter(
    (l) => `${l.matchId}::${l.marketCode}` !== key
  );
  const entry: StoredManualSlipLeg = {
    ...(leg as StoredManualSlipLeg),
    addedAt: leg.addedAt || new Date().toISOString(),
  };
  const next: StoredManualSlipLeg[] = [...current, entry];
  writeJson(MANUAL_SLIP_LEGS_KEY, next);
  return next;
}

export function removeManualSlipLeg(matchId: string, marketCode: string): StoredManualSlipLeg[] {
  const key = `${matchId}::${marketCode}`;
  const next = getStoredManualSlipLegs().filter(
    (l) => `${l.matchId}::${l.marketCode}` !== key
  );
  writeJson(MANUAL_SLIP_LEGS_KEY, next);
  return next;
}

export function clearManualSlipLegs(): void {
  writeJson(MANUAL_SLIP_LEGS_KEY, []);
}

export const DEFAULT_PREFERENCES = {
  timezone: 'Africa/Lagos',
  preferredCompetitions: [] as string[],
  favoriteTeams: [] as string[],
  preferredMarkets: [] as string[],
  minProbabilityThreshold: 0.55,
  sport: 'all' as const,
  monochromeMode: false,
  defaultDayFilter: 'today',
  defaultMinTier: 'MEDIUM',
};

export function getStoredPreferences<T extends Record<string, any> = typeof DEFAULT_PREFERENCES>(): T {
  const stored = readJson<Partial<T>>(PREFERENCES_KEY, {});
  return { ...DEFAULT_PREFERENCES, ...(stored && typeof stored === 'object' ? stored : {}) } as unknown as T;
}

export function setStoredPreferences(prefs: Record<string, any>): void {
  const current = getStoredPreferences();
  writeJson(PREFERENCES_KEY, { ...current, ...prefs });
}

export function clearAllClientUserCaches(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(SAVED_FIXTURES_KEY);
    window.localStorage.removeItem(SAVED_SLIPS_KEY);
    window.localStorage.removeItem(MANUAL_SLIP_LEGS_KEY);
    window.localStorage.removeItem(PREFERENCES_KEY);
  } catch {
    // ignore
  }
}
