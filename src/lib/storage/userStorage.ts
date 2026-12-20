import type { UserPreferences } from '@/types';
import { bustClientFetchCache } from '@/lib/utils/clientFetchCache';

const SAVED_FIXTURES_KEY = 'calibrall_saved_fixtures_v1';
const SAVED_SLIPS_KEY = 'calibrall_saved_slips_v1';
const MANUAL_SLIP_LEGS_KEY = 'calibrall_manual_slip_legs_v1';
const PREFERENCES_KEY = 'calibrall_user_preferences_v1';

export interface StoredSavedSlipLeg {
  matchId: string;
  matchLabel: string;
  marketCode: string;
  selection: string;
  decimalOdds: number;
  bookmakerName: string;
  calibratedProbability?: number;
  kickoffTime?: string;
  isTopPick?: boolean;
  isAlternate?: boolean;
  [key: string]: any;
}

export interface StoredSavedSlip {
  slipId: string;
  style: 'conservative' | 'balanced' | 'bold' | string;
  combinedOdds: number;
  estimatedHitChancePct: number;
  honestNotice: string;
  createdAt?: string;
  savedAt?: string;
  legs: StoredSavedSlipLeg[];
  [key: string]: any;
}

export interface StoredManualSlipLeg {
  matchId: string;
  matchLabel: string;
  marketCode: string;
  marketName?: string;
  selection: string;
  decimalOdds?: number | null;
  bookmakerName?: string | null;
  priceAgeLabel?: string | null;
  calibratedProbability?: number;
  kickoffTime?: string;
  competitionName?: string;
  addedAt: string;
  [key: string]: any;
}

function safeReadJson<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWriteJson(key: string, value: unknown): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota errors
  }
}

export function getStoredSavedFixtures(): string[] {
  const list = safeReadJson<string[]>(SAVED_FIXTURES_KEY, []);
  return Array.isArray(list) ? list.filter((x) => typeof x === 'string') : [];
}

export function toggleStoredSavedFixture(fixtureId: string): boolean {
  const current = getStoredSavedFixtures();
  const exists = current.includes(fixtureId);
  const next = exists ? current.filter((id) => id !== fixtureId) : [fixtureId, ...current];
  safeWriteJson(SAVED_FIXTURES_KEY, next);
  return !exists;
}

export function clearStoredSavedFixtures(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(SAVED_FIXTURES_KEY);
  } catch {
    // ignore
  }
}

export function getStoredSavedSlips(): StoredSavedSlip[] {
  const list = safeReadJson<StoredSavedSlip[]>(SAVED_SLIPS_KEY, []);
  return Array.isArray(list) ? list : [];
}

export function saveSlipToStorage(slip: StoredSavedSlip): StoredSavedSlip[] {
  const current = getStoredSavedSlips().filter((s) => s.slipId !== slip.slipId);
  const next = [slip, ...current].slice(0, 50);
  safeWriteJson(SAVED_SLIPS_KEY, next);
  return next;
}

export function removeSavedSlipFromStorage(slipId: string): StoredSavedSlip[] {
  const next = getStoredSavedSlips().filter((s) => s.slipId !== slipId);
  safeWriteJson(SAVED_SLIPS_KEY, next);
  return next;
}

export function clearStoredSavedSlips(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(SAVED_SLIPS_KEY);
  } catch {
    // ignore
  }
}

export function getStoredManualSlipLegs(): StoredManualSlipLeg[] {
  const list = safeReadJson<StoredManualSlipLeg[]>(MANUAL_SLIP_LEGS_KEY, []);
  return Array.isArray(list) ? list : [];
}

export function addManualSlipLeg(
  leg: Omit<StoredManualSlipLeg, 'addedAt'> & { addedAt?: string }
): StoredManualSlipLeg[] {
  const current = getStoredManualSlipLegs().filter(
    (l) => !(l.matchId === leg.matchId && l.marketCode === leg.marketCode)
  );
  const entry = {
    ...leg,
    addedAt: leg.addedAt || new Date().toISOString(),
  } as StoredManualSlipLeg;
  const next = [...current, entry].slice(-25);
  safeWriteJson(MANUAL_SLIP_LEGS_KEY, next);
  return next;
}

export function removeManualSlipLeg(matchId: string, marketCode?: string): StoredManualSlipLeg[] {
  const next = getStoredManualSlipLegs().filter((l) => {
    if (marketCode) {
      return !(l.matchId === matchId && l.marketCode === marketCode);
    }
    return l.matchId !== matchId;
  });
  safeWriteJson(MANUAL_SLIP_LEGS_KEY, next);
  return next;
}

export function clearManualSlipLegs(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(MANUAL_SLIP_LEGS_KEY);
  } catch {
    // ignore
  }
}

const DEFAULT_PREFERENCES = {
  oddsFormat: 'decimal',
  showImpliedProbability: true,
  defaultSport: 'football',
  monochromeMode: false,
  compactCards: false,
  minimumConfidence: 'MEDIUM',
  savedCompetitionIds: [] as string[],
  timezone: 'Africa/Lagos',
  preferredCompetitions: [] as string[],
  favoriteTeams: [] as string[],
  preferredMarkets: [] as string[],
  minProbabilityThreshold: 0.65,
} as unknown as UserPreferences;

export function getStoredPreferences(): UserPreferences {
  const stored = safeReadJson<Partial<UserPreferences>>(PREFERENCES_KEY, {});
  const merged = { ...DEFAULT_PREFERENCES, ...stored } as UserPreferences & Record<string, any>;
  if (!Array.isArray(merged.preferredCompetitions)) {
    merged.preferredCompetitions = [];
  }
  if (!Array.isArray(merged.favoriteTeams)) {
    merged.favoriteTeams = [];
  }
  if (!Array.isArray(merged.preferredMarkets)) {
    merged.preferredMarkets = [];
  }
  if (typeof merged.minProbabilityThreshold !== 'number' || !Number.isFinite(merged.minProbabilityThreshold)) {
    merged.minProbabilityThreshold = 0.65;
  }
  return merged;
}

export function setStoredPreferences(patch: Partial<UserPreferences>): UserPreferences {
  const next: UserPreferences = { ...getStoredPreferences(), ...patch };
  safeWriteJson(PREFERENCES_KEY, next);
  return next;
}

export function clearAllClientUserCaches(): void {
  bustClientFetchCache();
  clearStoredSavedFixtures();
  clearStoredSavedSlips();
  clearManualSlipLegs();
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(PREFERENCES_KEY);
      window.sessionStorage.clear();
    } catch {
      // ignore
    }
  }
}
