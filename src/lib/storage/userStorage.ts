import type { UserPreferences } from '@/types';

export interface StoredManualSlipLeg {
  matchId: string;
  matchLabel: string;
  marketCode: string;
  selection: string;
  decimalOdds?: number;
  odds?: number;
  bookmakerName?: string;
  league?: string;
  kickoffTime?: string;
  calibratedProbability?: number;
  [key: string]: any;
}

export interface StoredSavedSlip {
  slipId: string;
  style: string;
  combinedOdds: number;
  estimatedHitChancePct: number;
  honestNotice: string;
  createdAt?: string;
  legs: Array<{
    matchId?: string;
    matchLabel: string;
    marketCode?: string;
    selection: string;
    decimalOdds: number;
    bookmakerName: string;
    [key: string]: any;
  }>;
  [key: string]: any;
}

const SAVED_FIXTURES_KEY = 'calibrall_saved_fixtures_v1';
const SAVED_SLIPS_KEY = 'calibrall_saved_slips_v1';
const MANUAL_SLIP_LEGS_KEY = 'calibrall_manual_slip_legs_v1';
const PREFERENCES_KEY = 'calibrall_preferences_v1';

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
    // ignore storage failures
  }
}

export function getStoredSavedFixtures(): string[] {
  const list = readJson<unknown>(SAVED_FIXTURES_KEY, []);
  return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
}

export function toggleStoredSavedFixture(id: string): boolean {
  const current = new Set(getStoredSavedFixtures());
  let saved: boolean;
  if (current.has(id)) {
    current.delete(id);
    saved = false;
  } else {
    current.add(id);
    saved = true;
  }
  writeJson(SAVED_FIXTURES_KEY, Array.from(current));
  return saved;
}

export function clearStoredSavedFixtures(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(SAVED_FIXTURES_KEY);
  } catch {}
}

export function getStoredSavedSlips(): StoredSavedSlip[] {
  const list = readJson<unknown>(SAVED_SLIPS_KEY, []);
  return Array.isArray(list) ? (list as StoredSavedSlip[]) : [];
}

export function saveSlipToStorage(slip: StoredSavedSlip): StoredSavedSlip[] {
  const existing = getStoredSavedSlips().filter((s) => s.slipId !== slip.slipId);
  const next = [slip, ...existing].slice(0, 50);
  writeJson(SAVED_SLIPS_KEY, next);
  return next;
}

export function removeSavedSlipFromStorage(slipId: string): StoredSavedSlip[] {
  const next = getStoredSavedSlips().filter((s) => s.slipId !== slipId);
  writeJson(SAVED_SLIPS_KEY, next);
  return next;
}

export function clearStoredSavedSlips(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(SAVED_SLIPS_KEY);
  } catch {}
}

export function getStoredManualSlipLegs(): StoredManualSlipLeg[] {
  const list = readJson<unknown>(MANUAL_SLIP_LEGS_KEY, []);
  return Array.isArray(list) ? (list as StoredManualSlipLeg[]) : [];
}

export function addManualSlipLeg(leg: StoredManualSlipLeg): StoredManualSlipLeg[] {
  const key = `${leg.matchId}::${leg.marketCode}`;
  const existing = getStoredManualSlipLegs().filter(
    (l) => `${l.matchId}::${l.marketCode}` !== key
  );
  const next = [...existing, leg].slice(0, 20);
  writeJson(MANUAL_SLIP_LEGS_KEY, next);
  return next;
}

export function removeManualSlipLeg(matchId: string, marketCode?: string): StoredManualSlipLeg[] {
  const next = getStoredManualSlipLegs().filter((l) => {
    if (marketCode) {
      return !(l.matchId === matchId && l.marketCode === marketCode);
    }
    return l.matchId !== matchId;
  });
  writeJson(MANUAL_SLIP_LEGS_KEY, next);
  return next;
}

export function clearManualSlipLegs(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(MANUAL_SLIP_LEGS_KEY);
  } catch {}
}

export const DEFAULT_PREFERENCES: UserPreferences = {
  minProbabilityThreshold: 0.55,
  preferredCompetitions: [],
};

export function getStoredPreferences(): UserPreferences {
  const raw = readJson<Partial<UserPreferences> | null>(PREFERENCES_KEY, null);
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_PREFERENCES, preferredCompetitions: [] };
  }
  const minProb =
    typeof raw.minProbabilityThreshold === 'number' && Number.isFinite(raw.minProbabilityThreshold)
      ? Math.min(0.8, Math.max(0.4, raw.minProbabilityThreshold))
      : DEFAULT_PREFERENCES.minProbabilityThreshold;
  const preferredCompetitions = Array.isArray(raw.preferredCompetitions)
    ? raw.preferredCompetitions.filter((c): c is string => typeof c === 'string')
    : [];
  return {
    ...DEFAULT_PREFERENCES,
    ...raw,
    minProbabilityThreshold: minProb,
    preferredCompetitions,
  };
}

export function setStoredPreferences(prefs: UserPreferences): void {
  writeJson(PREFERENCES_KEY, prefs);
}

export async function clearAllClientUserCaches(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && (k.startsWith('calibrall_') || k.startsWith('sb-'))) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      window.localStorage.removeItem(k);
    }
  } catch {}
  try {
    window.sessionStorage.clear();
  } catch {}
}
