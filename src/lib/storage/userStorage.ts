import type { UserPreferences } from '@/types';

const SAVED_FIXTURES_KEY = 'calibrall_saved_fixtures_v1';
const SAVED_SLIPS_KEY = 'calibrall_saved_slips_v1';
const MANUAL_SLIP_LEGS_KEY = 'calibrall_manual_slip_legs_v1';
const PREFERENCES_KEY = 'calibrall_preferences_v1';

export interface StoredManualSlipLeg {
  matchId: string;
  matchLabel: string;
  marketCode: string;
  selection: string;
  decimalOdds?: number | null;
  probability?: number | null;
  league?: string | null;
  addedAt: string;
  [key: string]: any;
}

export interface StoredSavedSlip {
  slipId: string;
  style: string;
  combinedOdds: number;
  estimatedHitChancePct: number;
  legs: Array<{
    matchId?: string;
    matchLabel: string;
    selection: string;
    decimalOdds: number;
    bookmakerName: string;
    [key: string]: any;
  }>;
  honestNotice: string;
  savedAt: string;
  [key: string]: any;
}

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

function writeJson(key: string, value: any): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota errors
  }
}

export function getStoredSavedFixtures(): string[] {
  const arr = readJson<string[]>(SAVED_FIXTURES_KEY, []);
  return Array.isArray(arr) ? arr : [];
}

export function toggleStoredSavedFixture(fixtureId: string): string[] {
  const current = getStoredSavedFixtures();
  const exists = current.includes(fixtureId);
  const next = exists ? current.filter((id) => id !== fixtureId) : [fixtureId, ...current];
  writeJson(SAVED_FIXTURES_KEY, next);
  return next;
}

export function clearStoredSavedFixtures(): void {
  writeJson(SAVED_FIXTURES_KEY, []);
}

export function getStoredSavedSlips(): StoredSavedSlip[] {
  const arr = readJson<StoredSavedSlip[]>(SAVED_SLIPS_KEY, []);
  return Array.isArray(arr) ? arr : [];
}

export function saveSlipToStorage(slip: StoredSavedSlip): StoredSavedSlip[] {
  const current = getStoredSavedSlips();
  const next = [slip, ...current.filter((s) => s.slipId !== slip.slipId)];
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
  const arr = readJson<StoredManualSlipLeg[]>(MANUAL_SLIP_LEGS_KEY, []);
  return Array.isArray(arr) ? arr : [];
}

export function addManualSlipLeg(leg: Omit<StoredManualSlipLeg, 'addedAt'> & { addedAt?: string }): StoredManualSlipLeg[] {
  const current = getStoredManualSlipLegs();
  const exists = current.some((l) => l.matchId === leg.matchId && l.marketCode === leg.marketCode);
  if (exists) return current;
  const next = [...current, { ...leg, addedAt: leg.addedAt || new Date().toISOString() }];
  writeJson(MANUAL_SLIP_LEGS_KEY, next);
  return next;
}

export function removeManualSlipLeg(matchId: string, marketCode: string): StoredManualSlipLeg[] {
  const next = getStoredManualSlipLegs().filter(
    (l) => !(l.matchId === matchId && l.marketCode === marketCode)
  );
  writeJson(MANUAL_SLIP_LEGS_KEY, next);
  return next;
}

export function clearManualSlipLegs(): void {
  writeJson(MANUAL_SLIP_LEGS_KEY, []);
}

export const DEFAULT_PREFERENCES = {
  minProbabilityThreshold: 0.55,
  preferredCompetitions: [] as string[],
};

export function getStoredPreferences(): UserPreferences {
  const raw = readJson<Partial<UserPreferences> | null>(PREFERENCES_KEY, null);
  const base: Partial<UserPreferences> = raw && typeof raw === 'object' ? raw : {};
  const minProb =
    typeof base.minProbabilityThreshold === 'number' && Number.isFinite(base.minProbabilityThreshold)
      ? Math.min(0.8, Math.max(0.4, base.minProbabilityThreshold))
      : DEFAULT_PREFERENCES.minProbabilityThreshold;
  const preferredCompetitions = Array.isArray(base.preferredCompetitions)
    ? base.preferredCompetitions.filter((c): c is string => typeof c === 'string')
    : [];
  return { ...base, minProbabilityThreshold: minProb, preferredCompetitions };
}

export function setStoredPreferences(prefs: UserPreferences): UserPreferences {
  const next = { ...getStoredPreferences(), ...prefs };
  writeJson(PREFERENCES_KEY, next);
  return next;
}

export function clearAllClientUserCaches(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(SAVED_FIXTURES_KEY);
    window.localStorage.removeItem(SAVED_SLIPS_KEY);
    window.localStorage.removeItem(MANUAL_SLIP_LEGS_KEY);
  } catch {
    // ignore
  }
}
