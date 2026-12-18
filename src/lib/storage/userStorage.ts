import type { UserPreferences } from '@/types';

const SAVED_FIXTURES_KEY = 'calibrall_saved_fixtures_v1';
const SAVED_SLIPS_KEY = 'calibrall_saved_slips_v1';
const MANUAL_SLIP_LEGS_KEY = 'calibrall_manual_slip_legs_v1';
const PREFERENCES_KEY = 'calibrall_user_preferences_v1';
const MONOCHROME_KEY = 'calibrall_monochrome_mode';

export interface StoredManualSlipLeg {
  matchId: string;
  sport: 'football' | 'basketball';
  homeTeamName: string;
  awayTeamName: string;
  matchLabel: string;
  competitionName: string;
  kickoffTime: string;
  marketCode: string;
  marketName: string;
  selection: string;
  calibratedProbability: number;
  confidenceTier: string;
  decimalOdds: number | null;
  bookmakerName: string | null;
  priceAgeLabel: string | null;
  oneLineWhy: string;
  addedAt: string;
}

export interface StoredSavedSlip {
  slipId: string;
  savedAt?: string;
  targetOdds?: number;
  style: string;
  createdAt?: string;
  combinedOdds: number;
  combinedProbability?: number;
  estimatedHitChancePct: number;
  includesModelFairOdds?: boolean;
  honestNotice: string;
  legs: Array<{
    matchId: string;
    sport?: 'football' | 'basketball';
    matchLabel: string;
    competitionName: string;
    kickoffTime: string;
    marketCode: string;
    marketName: string;
    line?: number | null;
    selection: string;
    decimalOdds: number;
    oddsSourceType?: string;
    bookmakerName: string;
    priceAgeLabel?: string;
    calibratedProbability: number;
    confidenceTier: string;
    isTopPick?: boolean;
    isAlternate?: boolean;
    alternateReason?: string | null;
    isSpeculative?: boolean;
    isExperimental?: boolean;
    passedBacktest?: boolean;
    oneLineWhy?: string;
  }>;
}

const DEFAULT_PREFERENCES: UserPreferences = {
  monochromeMode: false,
  defaultSport: 'football',
  favoriteCompetitions: [],
  preferredCompetitions: [],
  minProbabilityThreshold: 0.55,
  compactCards: false,
  showDecimalOdds: true,
};

function canUseStorage(): boolean {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
}

function readJson<T>(key: string, fallback: T): T {
  if (!canUseStorage()) return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T): void {
  if (!canUseStorage()) return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota errors
  }
}

export function getStoredSavedFixtures(): string[] {
  const list = readJson<string[]>(SAVED_FIXTURES_KEY, []);
  return Array.isArray(list) ? list : [];
}

export function toggleStoredSavedFixture(fixtureId: string): boolean {
  const current = getStoredSavedFixtures();
  const exists = current.includes(fixtureId);
  const next = exists ? current.filter((id) => id !== fixtureId) : [fixtureId, ...current];
  writeJson(SAVED_FIXTURES_KEY, next);
  return !exists;
}

export function clearStoredSavedFixtures(): void {
  if (!canUseStorage()) return;
  try {
    window.localStorage.removeItem(SAVED_FIXTURES_KEY);
  } catch {}
}

export function getStoredSavedSlips(): StoredSavedSlip[] {
  const list = readJson<StoredSavedSlip[]>(SAVED_SLIPS_KEY, []);
  return Array.isArray(list) ? list : [];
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
  if (!canUseStorage()) return;
  try {
    window.localStorage.removeItem(SAVED_SLIPS_KEY);
  } catch {}
}

export function getStoredManualSlipLegs(): StoredManualSlipLeg[] {
  const list = readJson<StoredManualSlipLeg[]>(MANUAL_SLIP_LEGS_KEY, []);
  return Array.isArray(list) ? list : [];
}

export function addManualSlipLeg(leg: StoredManualSlipLeg): StoredManualSlipLeg[] {
  const current = getStoredManualSlipLegs().filter(
    (l) => !(l.matchId === leg.matchId && l.marketCode === leg.marketCode)
  );
  const next = [leg, ...current].slice(0, 30);
  writeJson(MANUAL_SLIP_LEGS_KEY, next);
  return next;
}

export function removeManualSlipLeg(matchId: string, marketCode?: string): StoredManualSlipLeg[] {
  const next = getStoredManualSlipLegs().filter((l) =>
    marketCode ? !(l.matchId === matchId && l.marketCode === marketCode) : l.matchId !== matchId
  );
  writeJson(MANUAL_SLIP_LEGS_KEY, next);
  return next;
}

export function clearManualSlipLegs(): void {
  if (!canUseStorage()) return;
  try {
    window.localStorage.removeItem(MANUAL_SLIP_LEGS_KEY);
  } catch {}
}

export function getStoredPreferences(): UserPreferences {
  const stored = readJson<Partial<UserPreferences>>(PREFERENCES_KEY, {});
  return {
    ...DEFAULT_PREFERENCES,
    ...(stored && typeof stored === 'object' ? stored : {}),
  };
}

export function setStoredPreferences(prefs: UserPreferences): void {
  writeJson(PREFERENCES_KEY, prefs);
  if (canUseStorage()) {
    try {
      window.localStorage.setItem(MONOCHROME_KEY, prefs.monochromeMode ? 'true' : 'false');
      if (typeof document !== 'undefined') {
        document.documentElement.classList.toggle('monochrome', Boolean(prefs.monochromeMode));
      }
    } catch {}
  }
}

export function clearAllClientUserCaches(): void {
  if (!canUseStorage()) return;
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
    if (typeof window.sessionStorage !== 'undefined') {
      const sessionKeys: string[] = [];
      for (let i = 0; i < window.sessionStorage.length; i++) {
        const k = window.sessionStorage.key(i);
        if (k && k.startsWith('calibrall_')) sessionKeys.push(k);
      }
      for (const k of sessionKeys) {
        window.sessionStorage.removeItem(k);
      }
    }
  } catch {}
}
