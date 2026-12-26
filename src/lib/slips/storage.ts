import type { BuiltSlip, DailySlipRecordRow, SlipCandidateLeg } from './types';

export interface SettlementMatchScore {
  matchId: string;
  status: string;
  homeScore: number | null;
  awayScore: number | null;
  homeHalfTimeScore?: number | null;
  awayHalfTimeScore?: number | null;
  cornersHome?: number | null;
  cornersAway?: number | null;
  cardsHome?: number | null;
  cardsAway?: number | null;
  [key: string]: any;
}

const memBuiltSlips = new Map<string, BuiltSlip & Record<string, any>>();
const memDailySlips = new Map<string, DailySlipRecordRow[]>();
const memDailyCandidates = new Map<string, SlipCandidateLeg[]>();
const memAbPairs = new Map<string, any>();
const memUsage = new Map<string, number>();

export async function getBuiltSlipRecordById(id: string): Promise<any | null> {
  return memBuiltSlips.get(id) ?? null;
}

export async function saveBuiltSlipRecordRow(row: any): Promise<any> {
  const id = String(row?.slipId || row?.id || `slip_${Date.now()}`);
  memBuiltSlips.set(id, { ...row, id });
  return memBuiltSlips.get(id);
}

export async function listBuiltSlipRecordRows(_options?: any): Promise<any[]> {
  return Array.from(memBuiltSlips.values());
}

export async function getDailySlipsForDate(date: string): Promise<DailySlipRecordRow[]> {
  return memDailySlips.get(date) ?? [];
}

export async function saveDailySlipRecordRows(date: string, rows: DailySlipRecordRow[]): Promise<void> {
  memDailySlips.set(date, Array.isArray(rows) ? rows : []);
}

export async function listAllSlipRecordRows(_options?: any): Promise<DailySlipRecordRow[]> {
  const all: DailySlipRecordRow[] = [];
  for (const list of memDailySlips.values()) all.push(...list);
  return all;
}

export async function updateDailySlipSettlement(id: string, update: Record<string, any>): Promise<void> {
  for (const [date, list] of memDailySlips.entries()) {
    const idx = list.findIndex((r) => r.id === id);
    if (idx !== -1) {
      list[idx] = { ...list[idx], ...update };
      memDailySlips.set(date, list);
      return;
    }
  }
}

export async function readDailySlipCandidates(key: string): Promise<SlipCandidateLeg[]> {
  return memDailyCandidates.get(key) ?? [];
}

export async function upsertDailySlipCandidates(key: string, rows: SlipCandidateLeg[]): Promise<void> {
  memDailyCandidates.set(key, Array.isArray(rows) ? rows : []);
}

export async function saveSlipAbPairRow(row: any): Promise<void> {
  const id = String(row?.id || `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
  memAbPairs.set(id, { ...row, id });
}

export async function listSlipAbPairRows(_options?: any): Promise<any[]> {
  return Array.from(memAbPairs.values());
}

export async function updateSlipAbPairSettlement(id: string, update: Record<string, any>): Promise<void> {
  const existing = memAbPairs.get(id);
  if (existing) memAbPairs.set(id, { ...existing, ...update });
}

export async function getSlipBuildUsageToday(userId: string): Promise<number> {
  const key = `${userId}:${new Date().toISOString().slice(0, 10)}`;
  return memUsage.get(key) ?? 0;
}

export async function incrementSlipBuildUsageToday(userId: string): Promise<number> {
  const key = `${userId}:${new Date().toISOString().slice(0, 10)}`;
  const next = (memUsage.get(key) ?? 0) + 1;
  memUsage.set(key, next);
  return next;
}

export async function getFlaggedExplanationFixtureIds(): Promise<Set<string>> {
  return new Set();
}

export async function loadSettlementScoresForMatchIds(_matchIds: string[]): Promise<Map<string, SettlementMatchScore>> {
  return new Map();
}
