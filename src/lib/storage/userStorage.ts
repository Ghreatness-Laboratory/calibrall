import type { ConfidenceTier, UserPreferences } from '@/types';
import { bustClientFetchCache } from '@/lib/utils/clientFetchCache';

const SAVED_FIXTURES_KEY = 'calibrall_saved_fixtures_v1';
const SAVED_SLIPS_KEY = 'calibrall_saved_slips_v1';
const MANUAL_SLIP_LEGS_KEY = 'calibrall_manual_slip_legs_v1';
const USER_PREFS_KEY = 'calibrall_user_prefs_v1';

export interface StoredSavedSlipLeg {
  matchId: string;
  sport: 'football' | 'basketball';
  matchLabel: string;
  competitionName: string;
  kickoffTime: string;
  marketCode: string;
  marketName: string;
  line?: number | null;
  selection: string;
  decimalOdds: number;
  oddsSourceType: 'real_bookmaker' | 'model_fair';
  bookmakerName: string;
  priceAgeLabel: string;
  calibratedProbability: number;
  confidenceTier: ConfidenceTier;
  isTopPick?: boolean;
  isAlternate?: boolean;
  alternateReason?: string | null;
  isSpeculative?: boolean;
  isExperimental?: boolean;
  passedBacktest?: boolean;
  oneLineWhy?: string;
}

export interface StoredSavedSlip {
  slipId: string;
  savedAt: string;
  targetOdds: number;
  style: string;
  combinedOdds: number;
  combinedProbability: number;
  estimatedHitChancePct: number;
  includesModelFairOdds: boolean;
  honestNotice: string;
  legs: StoredSavedSlipLeg[];
}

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
  confidenceTier: ConfidenceTier;
  decimalOdds: number | null;
  bookmakerName: string | null;
  priceAgeLabel: string | null;
  oneLineWhy?: string;
  addedAt: string;
}

const DEFAULT_PREFERENCES: UserPreferences = {
  defaultSport: 'all',
  defaultConfidenceFilter: 'ALL',
  compactCards: false,
  hideInsufficientData: false,
  showModelDrivers: true,
  oddsFormat: 'decimal',
  minConfidenceTier: 'MEDIUM',
  favoriteLeagues: [],
  favoriteTeams: [],
  showExperimentalMarkets: false,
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
  const arr = readJson<unknown>(SAVED_FIXTURES_KEY, []);
  return Array.isArray(arr) ? arr.map(String) : [];
}

export function toggleStoredSavedFixture(fixtureId: string): boolean {
  const current = getStoredSavedFixtures();
  const exists = current.includes(fixtureId);
  const next = exists ? current.filter((id) => id !== fixtureId) : [...current, fixtureId];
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
  const arr = readJson<unknown>(SAVED_SLIPS_KEY, []);
  return Array.isArray(arr) ? (arr as StoredSavedSlip[]) : [];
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
  const arr = readJson<unknown>(MANUAL_SLIP_LEGS_KEY, []);
  return Array.isArray(arr) ? (arr as StoredManualSlipLeg[]) : [];
}

export function addManualSlipLeg(leg: StoredManualSlipLeg): StoredManualSlipLeg[] {
  const current = getStoredManualSlipLegs().filter(
    (l) => !(l.matchId === leg.matchId && l.marketCode === leg.marketCode)
  );
  const next = [leg, ...current].slice(0, 30);
  writeJson(MANUAL_SLIP_LEGS_KEY, next);
  return next;
}

export function removeManualSlipLeg(
  matchId: string,
  marketCode: string
): StoredManualSlipLeg[] {
  const next = getStoredManualSlipLegs().filter(
    (l) => !(l.matchId === matchId && l.marketCode === marketCode)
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
  const raw = readJson<Partial<UserPreferences>>(USER_PREFS_KEY, {});
  return {
    ...DEFAULT_PREFERENCES,
    ...(raw && typeof raw === 'object' ? raw : {}),
  };
}

export function setStoredPreferences(prefs: UserPreferences): void {
  writeJson(USER_PREFS_KEY, prefs);
}

export async function clearAllClientUserCaches(): Promise<void> {
  bustClientFetchCache();
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage?.clear();
  } catch {}
}
