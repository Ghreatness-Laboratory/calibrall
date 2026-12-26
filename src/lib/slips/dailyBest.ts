import { isDisabledRecommendationMarket } from '@/lib/markets';
import { getMarketBaseline } from '@/lib/prediction/baselines';
import {
  isBothTeamsCardsMarketCode,
  isBothTeamsCardsPromoted,
} from '@/lib/prediction/bothTeamsCards';
import { SLIP_BUILDER_GLOBAL_BOUNDS } from '@/lib/tiers';
import { cleanDisplayText } from '@/lib/utils/formatText';
import backtestData from './dailyBestBacktest.json';
import { loadAndBuildSlipCandidates } from './candidateBuilder';
import type {
  DailyBestBacktestRow,
  DailyBestPick,
  DailyBestResponse,
  DailySlipLegRecord,
  DailySlipRecordRow,
  SlipCandidateLeg,
  SlipSportFilter,
} from './types';

export interface DailyBestBacktestSummary {
  generatedAt: string;
  oosStartDate: string;
  oosMatchdays: number;
  oosFixturesEvaluated: number;
  oosQualifiedFixtures: number;
  bestN: number;
  defaultN: number;
  rows: DailyBestBacktestRow[];
}

export const DAILY_BEST_ALLOWED_NS = [3, 4, 5, 6, 7, 8, 10] as const;

export function getDailyBestBacktestSummary(): DailyBestBacktestSummary {
  const raw = backtestData as unknown as DailyBestBacktestSummary;
  const rows: DailyBestBacktestRow[] = (raw.rows || []).map((r) => ({
    ...r,
    hiddenSmallSample: r.settledPicks < 30 || Boolean(r.hiddenSmallSample),
  }));
  const visible = rows.filter((r) => !r.hiddenSmallSample);
  const defaultN =
    visible.some((r) => r.n === raw.defaultN)
      ? raw.defaultN
      : visible[visible.length - 1]?.n ?? 10;

  return {
    generatedAt: raw.generatedAt,
    oosStartDate: raw.oosStartDate || '2024-08-01',
    oosMatchdays: raw.oosMatchdays || 0,
    oosFixturesEvaluated: raw.oosFixturesEvaluated || 0,
    oosQualifiedFixtures: raw.oosQualifiedFixtures || 0,
    bestN: raw.bestN || defaultN,
    defaultN,
    rows,
  };
}

export const DAILY_BEST_BACKTEST_SUMMARY = getDailyBestBacktestSummary();
export const DAILY_BEST_DEFAULT_N = DAILY_BEST_BACKTEST_SUMMARY.defaultN;

function computeLiftOverBaseRate(c: SlipCandidateLeg): number {
  if (typeof c.liftOverBaseRate === 'number' && Number.isFinite(c.liftOverBaseRate)) {
    return c.liftOverBaseRate;
  }
  if (c.sport === 'basketball') {
    return Math.round((c.calibratedProbability - 0.5) * 10000) / 10000;
  }
  const baseRate = getMarketBaseline(
    c.marketCode,
    c.competitionCode || c.competitionId,
    c.line ?? undefined
  ).baseRate;
  return Math.round((c.calibratedProbability - baseRate) * 10000) / 10000;
}

/**
 * Matches the slip builder's Medium/High candidate gates so Daily Best reads
 * the exact same upcoming candidate pool without excluding non-headline markets
 * or thin-history 10-11 match fixtures that the slip builder allows.
 */
export function isEligibleForDailyBest(c: SlipCandidateLeg, nowMs: number): boolean {
  if (isDisabledRecommendationMarket(c)) return false;
  if (isBothTeamsCardsMarketCode(c.marketCode) && !isBothTeamsCardsPromoted()) return false;
  const kickoffMs = Date.parse(c.kickoffTime);
  if (!Number.isFinite(kickoffMs) || kickoffMs <= nowMs) return false;
  if (c.confidenceTier !== 'HIGH' && c.confidenceTier !== 'MEDIUM') return false;
  if (c.isSpeculative === true) return false;
  if (c.isExperimental === true || c.marketGroup === 'goal_runs') return false;
  if (c.passedBacktest === false) return false;
  if (
    !Number.isFinite(c.decimalOdds) ||
    c.decimalOdds < SLIP_BUILDER_GLOBAL_BOUNDS.minLegOdds
  ) {
    return false;
  }
  if (typeof c.sampleMatchesCount === 'number' && c.sampleMatchesCount < 10) return false;
  if (
    !Number.isFinite(c.calibratedProbability) ||
    c.calibratedProbability < SLIP_BUILDER_GLOBAL_BOUNDS.minCalibratedProbability ||
    c.calibratedProbability > 0.99
  ) {
    return false;
  }
  return true;
}

export function normalizeDailyBestN(requestedN?: number | null): number {
  const summary = DAILY_BEST_BACKTEST_SUMMARY;
  const visibleNs = new Set(
    summary.rows.filter((r) => !r.hiddenSmallSample).map((r) => r.n)
  );
  if (typeof requestedN === 'number' && visibleNs.has(requestedN)) {
    return requestedN;
  }
  return summary.defaultN;
}

/**
 * Selects today's Daily best list from eligible candidate legs:
 * 1) One best market per fixture (calibrated hit prob desc, then lift over base rate desc)
 * 2) Ranked across fixtures by calibrated hit prob desc, then lift over base rate desc
 * 3) Top N only (never padded if fewer than N qualify)
 */
export function buildDailyBestFromCandidates(
  candidates: SlipCandidateLeg[],
  options?: {
    requestedN?: number | null;
    nowMs?: number;
    recordDate?: string;
    savedRecordId?: string | null;
    savedToRecord?: boolean;
    upcomingFixturesToday?: number;
  }
): DailyBestResponse {
  const nowMs = options?.nowMs ?? Date.now();
  const recordDate = options?.recordDate ?? new Date(nowMs).toISOString().slice(0, 10);
  const summary = DAILY_BEST_BACKTEST_SUMMARY;
  const selectedN = normalizeDailyBestN(options?.requestedN);

  const upcomingMatchIds = new Set<string>();
  const byMatch = new Map<string, Array<{ leg: SlipCandidateLeg; lift: number }>>();
  for (const leg of candidates) {
    const kickoffMs = Date.parse(leg.kickoffTime);
    if (Number.isFinite(kickoffMs) && kickoffMs > nowMs) {
      upcomingMatchIds.add(leg.matchId);
    }
    if (!isEligibleForDailyBest(leg, nowMs)) continue;
    const lift = computeLiftOverBaseRate(leg);
    let arr = byMatch.get(leg.matchId);
    if (!arr) {
      arr = [];
      byMatch.set(leg.matchId, arr);
    }
    arr.push({ leg, lift });
  }

  const bestPerFixture: Array<{ leg: SlipCandidateLeg; lift: number }> = [];
  for (const entries of byMatch.values()) {
    entries.sort((a, b) => {
      const probDiff = b.leg.calibratedProbability - a.leg.calibratedProbability;
      if (Math.abs(probDiff) > 1e-6) return probDiff;
      const liftDiff = b.lift - a.lift;
      if (Math.abs(liftDiff) > 1e-6) return liftDiff;
      if (a.leg.oddsSourceType !== b.leg.oddsSourceType) {
        return a.leg.oddsSourceType === 'real_bookmaker' ? -1 : 1;
      }
      return (b.leg.rankingScore ?? 0) - (a.leg.rankingScore ?? 0);
    });
    bestPerFixture.push(entries[0]);
  }

  bestPerFixture.sort((a, b) => {
    const probDiff = b.leg.calibratedProbability - a.leg.calibratedProbability;
    if (Math.abs(probDiff) > 1e-6) return probDiff;
    const liftDiff = b.lift - a.lift;
    if (Math.abs(liftDiff) > 1e-6) return liftDiff;
    return Date.parse(a.leg.kickoffTime) - Date.parse(b.leg.kickoffTime);
  });

  const MAX_IDENTICAL_PER_LEAGUE = 2;
  const leagueMarketCounts = new Map<string, number>();
  const featured: Array<{ leg: SlipCandidateLeg; lift: number }> = [];
  const skippedForVariety: Array<{
    matchId: string;
    matchLabel: string;
    competitionCode: string;
    marketCode: string;
    selection: string;
    note: string;
  }> = [];

  for (const entry of bestPerFixture) {
    const leagueKey = String(entry.leg.competitionCode || entry.leg.competitionId || '').trim().toUpperCase();
    const lmKey = `${leagueKey}::${entry.leg.marketCode}`;
    const currentCount = leagueMarketCounts.get(lmKey) || 0;
    if (leagueKey && currentCount >= MAX_IDENTICAL_PER_LEAGUE) {
      skippedForVariety.push({
        matchId: entry.leg.matchId,
        matchLabel: cleanDisplayText(entry.leg.matchLabel),
        competitionCode: cleanDisplayText(entry.leg.competitionCode),
        marketCode: entry.leg.marketCode,
        selection: cleanDisplayText(entry.leg.selection),
        note: 'also qualifies, not featured to keep variety',
      });
      continue;
    }
    featured.push(entry);
    if (leagueKey) {
      leagueMarketCounts.set(lmKey, currentCount + 1);
    }
    if (featured.length >= selectedN) break;
  }

  const totalQualifyingToday = bestPerFixture.length;
  const totalTodayPoolCount = Math.max(
    upcomingMatchIds.size,
    options?.upcomingFixturesToday ?? 0
  );
  const sliced = featured; // Never pad

  const picks: DailyBestPick[] = sliced.map(({ leg, lift }) => ({
    matchId: leg.matchId,
    sport: leg.sport,
    matchLabel: cleanDisplayText(leg.matchLabel),
    competitionId: leg.competitionId,
    competitionCode: cleanDisplayText(leg.competitionCode),
    competitionName: cleanDisplayText(leg.competitionName),
    kickoffTime: leg.kickoffTime,
    marketCode: leg.marketCode,
    marketGroup: leg.marketGroup,
    marketScope: leg.marketScope ? cleanDisplayText(leg.marketScope) : undefined,
    marketName: cleanDisplayText(leg.marketName),
    selection: cleanDisplayText(leg.selection),
    line: leg.line ?? null,
    calibratedProbability: leg.calibratedProbability,
    liftOverBaseRate: lift,
    confidenceTier: leg.confidenceTier === 'HIGH' ? 'HIGH' : 'MEDIUM',
    decimalOdds: leg.oddsSourceType === 'real_bookmaker' ? leg.decimalOdds : null,
    oddsSourceType: leg.oddsSourceType === 'real_bookmaker' ? 'real_bookmaker' : 'model_estimate',
    bookmakerName:
      leg.oddsSourceType === 'real_bookmaker' ? cleanDisplayText(leg.bookmakerName) : null,
    priceAgeLabel:
      leg.oddsSourceType === 'real_bookmaker' ? cleanDisplayText(leg.priceAgeLabel) : null,
    oneLineWhy: cleanDisplayText(leg.oneLineWhy),
  }));

  const visibleRows = summary.rows.filter((r) => !r.hiddenSmallSample);

  return {
    recordDate,
    defaultN: summary.defaultN,
    selectedN,
    bestN: summary.bestN,
    totalQualifyingToday,
    picks,
    skippedForVariety,
    varietyCapNote:
      skippedForVariety.length > 0
        ? `${skippedForVariety.length} more ${skippedForVariety.length === 1 ? 'pick' : 'picks'} also qualifies, not featured to keep variety.`
        : null,
    backtestRows: visibleRows,
    oosWindowLabel: `${summary.oosStartDate} onwards`,
    oosMatchdays: summary.oosMatchdays,
    savedRecordId: options?.savedRecordId ?? null,
    savedToRecord: Boolean(options?.savedToRecord),
    emptyMessage:
      picks.length === 0
        ? `${totalTodayPoolCount} ${
            totalTodayPoolCount === 1 ? 'pick' : 'picks'
          } today, 0 reached Medium or High after the evidence gates.`
        : null,
  };
}

export function dailyBestToRecordRow(
  dailyBest: DailyBestResponse,
  candidates: SlipCandidateLeg[],
  nowIso: string
): DailySlipRecordRow | null {
  if (!dailyBest || dailyBest.picks.length === 0) return null;

  const legByKey = new Map<string, SlipCandidateLeg>();
  for (const c of candidates) {
    legByKey.set(`${c.matchId}::${c.marketCode}`, c);
  }

  const legs: DailySlipLegRecord[] = dailyBest.picks.map((p) => {
    const src = legByKey.get(`${p.matchId}::${p.marketCode}`);
    return {
      matchId: p.matchId,
      sport: p.sport,
      matchLabel: p.matchLabel,
      competitionId: p.competitionId,
      competitionCode: p.competitionCode,
      competitionName: p.competitionName,
      kickoffTime: p.kickoffTime,
      marketCode: p.marketCode,
      marketScope: p.marketScope,
      marketName: p.marketName,
      selection: p.selection,
      line: p.line,
      decimalOdds: p.decimalOdds ?? 1.0,
      oddsSourceType: p.oddsSourceType === 'real_bookmaker' ? 'real_bookmaker' : 'model_fair',
      bookmakerName: p.bookmakerName ?? 'No live price',
      priceAgeLabel: p.priceAgeLabel ?? 'calibrated probability only',
      calibratedProbability: p.calibratedProbability,
      probabilitySourceLabel: src?.probabilitySourceLabel ?? 'same as fixtures',
      confidenceTier: p.confidenceTier,
      isTopPick: src?.isTopPick,
      isAlternate: src?.isAlternate,
      alternateReason: src?.alternateReason ?? null,
      isSpeculative: false,
      isExperimental: false,
      passedBacktest: true,
      fixturesPickRef: src?.fixturesPickRef ?? null,
      targetOdds: 0,
      oneLineWhy: p.oneLineWhy,
      legStatus: 'PENDING',
      settledScore: null,
    };
  });

  const avgProb =
    legs.reduce((s, l) => s + l.calibratedProbability, 0) / Math.max(1, legs.length);
  const pricedOdds = legs
    .filter((l) => l.oddsSourceType === 'real_bookmaker' && l.decimalOdds > 1.01)
    .map((l) => l.decimalOdds);
  const avgOdds =
    pricedOdds.length > 0
      ? Math.round((pricedOdds.reduce((s, o) => s + o, 0) / pricedOdds.length) * 100) / 100
      : 1.0;

  const firstKickoffMs = Math.min(
    ...legs.map((l) => Date.parse(l.kickoffTime)).filter((ms) => Number.isFinite(ms))
  );
  const firstKickoffUtc = Number.isFinite(firstKickoffMs)
    ? new Date(firstKickoffMs).toISOString()
    : nowIso;

  return {
    id: `dailybest_${dailyBest.recordDate}_top${dailyBest.selectedN}`,
    recordSource: 'daily_preset',
    recordDate: dailyBest.recordDate,
    targetOdds: 0,
    rankIndex: 1,
    bandId: 'daily_best',
    style: 'daily_best',
    oddsBasis: legs.every((l) => l.oddsSourceType === 'real_bookmaker') ? 'real' : 'model_fair',
    combinedOdds: avgOdds,
    combinedProbability: Math.round(avgProb * 10000) / 10000,
    rawJointProbability: null,
    totalMarginCostPct: null,
    settledOdds: null,
    status: 'PENDING',
    legsCount: legs.length,
    activeLegsCount: legs.length,
    voidedLegsCount: 0,
    legs,
    createdAt: nowIso,
    firstKickoffUtc,
    settledAt: null,
  };
}

export async function loadAndBuildDailyBest(params?: {
  requestedN?: number | null;
  sport?: SlipSportFilter;
  competitionIds?: string[];
  nowMs?: number;
  candidateDeadlineMs?: number;
}): Promise<{
  dailyBest: DailyBestResponse;
  candidates: SlipCandidateLeg[];
}> {
  const nowMs = params?.nowMs ?? Date.now();
  const buildOut = await loadAndBuildSlipCandidates({
    day: 'today',
    sport: params?.sport ?? 'all',
    competitionIds: params?.competitionIds ?? [],
    markets: [],
    oddsBasis: 'real',
    bestPriceComparison: true,
    nowMs,
    candidateDeadlineMs: params?.candidateDeadlineMs,
  });

  const dailyBest = buildDailyBestFromCandidates(buildOut.candidates, {
    requestedN: params?.requestedN,
    nowMs,
    upcomingFixturesToday: buildOut.diagnostics.upcomingFixtures,
  });

  return { dailyBest, candidates: buildOut.candidates };
}
