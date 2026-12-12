import { createHash } from 'node:crypto';
import { serverCache } from '@/lib/cache/serverCache';
import { cleanDisplayText } from '@/lib/utils/formatText';
import { settleGoalRunMarket } from '@/lib/prediction/settlementEngine';
import { loadStoredFootballPicksBatch } from '@/lib/prediction/footballPickPersistence';
import { loadAndBuildSlipCandidates } from './candidateBuilder';
import {
  buildDailyBestFromCandidates,
  dailyBestToRecordRow,
  loadAndBuildDailyBest,
} from './dailyBest';
import { searchSlips, searchSlipsWithStats } from './slipSearch';
import {
  SLIP_AB_BANDS,
  buildControlSlipForCandidatePool,
  buildSlipAbRecordId,
  classifySlipOddsBand,
  evaluateSlipAbComparison,
  getGateStatusForTargetOdds,
  type SlipAbStoredPairRow,
} from './slipAbEvaluation';
import {
  getBuiltSlipRecordById,
  getDailySlipsForDate,
  listAllSlipRecordRows,
  listBuiltSlipRecordRows,
  listSlipAbPairRows,
  loadSettlementScoresForMatchIds,
  saveBuiltSlipRecordRow,
  saveDailySlipRecordRows,
  saveSlipAbPairRow,
  SettlementMatchScore,
  updateDailySlipSettlement,
  updateSlipAbPairSettlement,
} from './storage';
import type {
  BuiltSlip,
  DailyBestResponse,
  DailySlipLegRecord,
  DailySlipRecordRow,
  SlipAbComparisonSummary,
  SlipBandRecordCard,
  SlipCalibrationOverTimePoint,
  SlipCandidateLeg,
  SlipOddsBasis,
  SlipRecordSummary,
} from './types';

export const DAILY_RECORD_TARGETS = [2.0, 3.0, 4.0] as const;
export const SMALL_SAMPLE_SLIP_THRESHOLD = 30;
export const DAILY_RECORD_SUMMARY_CACHE_PREFIX = 'daily_slip_record_summary:';

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

export function settleSingleLeg(
  leg: DailySlipLegRecord,
  score: SettlementMatchScore | undefined
): { legStatus: DailySlipLegRecord['legStatus']; settledScore: string | null } {
  if (!score) {
    return { legStatus: leg.legStatus, settledScore: leg.settledScore ?? null };
  }

  const st = String(score.status || '').toUpperCase();
  if (st === 'POSTPONED' || st === 'CANCELED' || st === 'CANCELLED' || st === 'SUSPENDED' || st === 'AWARDED') {
    return { legStatus: 'VOID', settledScore: cleanDisplayText(st) };
  }

  if (st !== 'FINISHED') {
    return { legStatus: 'PENDING', settledScore: null };
  }

  if (score.homeScore === null || score.awayScore === null) {
    return { legStatus: 'PENDING', settledScore: null };
  }

  const h = score.homeScore;
  const a = score.awayScore;
  const total = h + a;
  const scoreLabel = `${h}:${a}`;

  if (leg.sport === 'basketball') {
    const code = leg.marketCode.toUpperCase();
    const line = leg.line ?? 0;
    const isH1 = code.startsWith('H1_');
    let metric: number | null = total;
    if (code.startsWith('HOME_TOTAL')) metric = h;
    else if (code.startsWith('AWAY_TOTAL')) metric = a;
    else if (isH1) {
      if (score.homeH1Score === null || score.homeH1Score === undefined || score.awayH1Score === null || score.awayH1Score === undefined) {
        return { legStatus: 'VOID', settledScore: scoreLabel };
      }
      if (code.startsWith('H1_HOME_')) metric = score.homeH1Score;
      else if (code.startsWith('H1_AWAY_')) metric = score.awayH1Score;
      else metric = score.homeH1Score + score.awayH1Score;
    }

    if (metric === null) return { legStatus: 'PENDING', settledScore: scoreLabel };
    if (Math.abs(metric - line) < 1e-6) return { legStatus: 'PUSH', settledScore: scoreLabel };
    const isOver = code.endsWith('_OVER');
    return {
      legStatus: isOver ? (metric > line ? 'WON' : 'LOST') : metric < line ? 'WON' : 'LOST',
      settledScore: scoreLabel,
    };
  }

  // Football settlement
  const code = leg.marketCode.toUpperCase();
  if (code === '1X2_HOME') return { legStatus: h > a ? 'WON' : 'LOST', settledScore: scoreLabel };
  if (code === '1X2_DRAW') return { legStatus: h === a ? 'WON' : 'LOST', settledScore: scoreLabel };
  if (code === '1X2_AWAY') return { legStatus: a > h ? 'WON' : 'LOST', settledScore: scoreLabel };
  if (code === 'DC_1X') return { legStatus: h >= a ? 'WON' : 'LOST', settledScore: scoreLabel };
  if (code === 'DC_X2') return { legStatus: a >= h ? 'WON' : 'LOST', settledScore: scoreLabel };
  if (code === 'DC_12') return { legStatus: h !== a ? 'WON' : 'LOST', settledScore: scoreLabel };
  if (code === 'DNB_HOME') {
    return { legStatus: h > a ? 'WON' : h === a ? 'PUSH' : 'LOST', settledScore: scoreLabel };
  }
  if (code === 'DNB_AWAY') {
    return { legStatus: a > h ? 'WON' : h === a ? 'PUSH' : 'LOST', settledScore: scoreLabel };
  }
  if (code === 'BTTS_YES') return { legStatus: h >= 1 && a >= 1 ? 'WON' : 'LOST', settledScore: scoreLabel };
  if (code === 'BTTS_NO') return { legStatus: h === 0 || a === 0 ? 'WON' : 'LOST', settledScore: scoreLabel };

  if (code.startsWith('TOTAL_GOALS_O') || code.startsWith('TOTAL_GOALS_U')) {
    const line = leg.line ?? 2.5;
    if (Math.abs(total - line) < 1e-6) return { legStatus: 'PUSH', settledScore: scoreLabel };
    const isOver = code.startsWith('TOTAL_GOALS_O');
    return {
      legStatus: isOver ? (total > line ? 'WON' : 'LOST') : total < line ? 'WON' : 'LOST',
      settledScore: scoreLabel,
    };
  }

  if (code.startsWith('TEAM_GOALS_HOME_O') || code.startsWith('TEAM_GOALS_HOME_U')) {
    const line = leg.line ?? 1.5;
    if (Math.abs(h - line) < 1e-6) return { legStatus: 'PUSH', settledScore: scoreLabel };
    return {
      legStatus: code.includes('_O') ? (h > line ? 'WON' : 'LOST') : h < line ? 'WON' : 'LOST',
      settledScore: scoreLabel,
    };
  }

  if (code.startsWith('TEAM_GOALS_AWAY_O') || code.startsWith('TEAM_GOALS_AWAY_U')) {
    const line = leg.line ?? 1.5;
    if (Math.abs(a - line) < 1e-6) return { legStatus: 'PUSH', settledScore: scoreLabel };
    return {
      legStatus: code.includes('_O') ? (a > line ? 'WON' : 'LOST') : a < line ? 'WON' : 'LOST',
      settledScore: scoreLabel,
    };
  }

  if (code.startsWith('AH_HOME_') || code.startsWith('AH_AWAY_')) {
    const line = leg.line ?? 0;
    const isHome = code.startsWith('AH_HOME_');
    const diff = (isHome ? h - a : a - h) + line;
    if (Math.abs(diff) < 1e-6) return { legStatus: 'PUSH', settledScore: scoreLabel };
    if (Math.abs(diff - 0.25) < 1e-6 || Math.abs(diff + 0.25) < 1e-6) {
      return { legStatus: diff > 0 ? 'WON' : 'LOST', settledScore: scoreLabel };
    }
    return { legStatus: diff > 0 ? 'WON' : 'LOST', settledScore: scoreLabel };
  }

  if (code.startsWith('FH_GOALS_O') || code.startsWith('FH_GOALS_U')) {
    if (score.homeHtScore === null || score.homeHtScore === undefined || score.awayHtScore === null || score.awayHtScore === undefined) {
      return { legStatus: 'VOID', settledScore: scoreLabel };
    }
    const htTotal = score.homeHtScore + score.awayHtScore;
    const line = leg.line ?? 0.5;
    if (Math.abs(htTotal - line) < 1e-6) return { legStatus: 'PUSH', settledScore: scoreLabel };
    return {
      legStatus: code.startsWith('FH_GOALS_O') ? (htTotal > line ? 'WON' : 'LOST') : htTotal < line ? 'WON' : 'LOST',
      settledScore: scoreLabel,
    };
  }

  if (code.startsWith('CORNERS_')) {
    if (score.homeCorners === null || score.homeCorners === undefined || score.awayCorners === null || score.awayCorners === undefined) {
      return { legStatus: 'VOID', settledScore: scoreLabel };
    }
    const totalCorners = score.homeCorners + score.awayCorners;
    const line = leg.line ?? 9.5;
    if (Math.abs(totalCorners - line) < 1e-6) return { legStatus: 'PUSH', settledScore: scoreLabel };
    return {
      legStatus: code.startsWith('CORNERS_O') ? (totalCorners > line ? 'WON' : 'LOST') : totalCorners < line ? 'WON' : 'LOST',
      settledScore: scoreLabel,
    };
  }

  if (code.startsWith('CARDS_')) {
    if (
      score.homeYellowCards === null ||
      score.homeYellowCards === undefined ||
      score.awayYellowCards === null ||
      score.awayYellowCards === undefined
    ) {
      return { legStatus: 'VOID', settledScore: scoreLabel };
    }
    const totalCards =
      score.homeYellowCards +
      score.awayYellowCards +
      (score.homeRedCards || 0) * 2 +
      (score.awayRedCards || 0) * 2;
    const line = leg.line ?? 4.5;
    if (Math.abs(totalCards - line) < 1e-6) return { legStatus: 'PUSH', settledScore: scoreLabel };
    return {
      legStatus: code.startsWith('CARDS_O') ? (totalCards > line ? 'WON' : 'LOST') : totalCards < line ? 'WON' : 'LOST',
      settledScore: scoreLabel,
    };
  }

  if (code.startsWith('MULTI_GOALS_')) {
    const m = code.match(/MULTI_GOALS_(\d+)_(\d+)/);
    if (m) {
      const minG = Number(m[1]);
      const maxG = Number(m[2]);
      return { legStatus: total >= minG && total <= maxG ? 'WON' : 'LOST', settledScore: scoreLabel };
    }
  }

  if (code.startsWith('GOAL_RUN_')) {
    const runOutcome = settleGoalRunMarket({
      marketCode: code,
      status: 'FINISHED',
      homeScore: h,
      awayScore: a,
      goalEvents: score.goalEvents,
    });
    if (runOutcome.settlementStatus === 'WON') return { legStatus: 'WON', settledScore: scoreLabel };
    if (runOutcome.settlementStatus === 'LOST') return { legStatus: 'LOST', settledScore: scoreLabel };
    if (runOutcome.settlementStatus === 'VOID') return { legStatus: 'VOID', settledScore: scoreLabel };
    return { legStatus: 'PENDING', settledScore: 'Awaiting goal data' };
  }

  return { legStatus: 'VOID', settledScore: scoreLabel };
}

/**
 * Computes slip outcome from its settled leg statuses.
 * - Slip wins ONLY if all active (non-VOID/PUSH) legs win and at least 1 active leg remains.
 * - A VOID or PUSH leg is removed (factor 1.0) and settledOdds recalculates as product of remaining legs.
 * - If all legs are VOID/PUSH, the slip status is VOID (settledOdds = 1.0).
 */
export function computeSlipSettlementFromLegs(legs: DailySlipLegRecord[]): {
  status: 'PENDING' | 'WON' | 'LOST' | 'VOID';
  settledOdds: number | null;
  activeLegsCount: number;
  voidedLegsCount: number;
} {
  let hasPending = false;
  let hasLost = false;
  let activeLegsCount = 0;
  let voidedLegsCount = 0;
  let recalculatedOdds = 1.0;

  for (const leg of legs) {
    if (leg.legStatus === 'VOID' || leg.legStatus === 'PUSH') {
      voidedLegsCount++;
      continue;
    }
    activeLegsCount++;
    recalculatedOdds *= leg.decimalOdds;
    if (leg.legStatus === 'PENDING') {
      hasPending = true;
    } else if (leg.legStatus === 'LOST') {
      hasLost = true;
    }
  }

  if (activeLegsCount === 0) {
    return {
      status: 'VOID',
      settledOdds: 1.0,
      activeLegsCount: 0,
      voidedLegsCount,
    };
  }

  const settledOdds = round2(recalculatedOdds);

  if (hasLost) {
    return {
      status: 'LOST',
      settledOdds,
      activeLegsCount,
      voidedLegsCount,
    };
  }

  if (hasPending) {
    return {
      status: 'PENDING',
      settledOdds: null,
      activeLegsCount,
      voidedLegsCount,
    };
  }

  return {
    status: 'WON',
    settledOdds,
    activeLegsCount,
    voidedLegsCount,
  };
}

export function computeDailyBestSettlementFromLegs(legs: DailySlipLegRecord[]): {
  status: 'PENDING' | 'WON' | 'LOST' | 'VOID';
  settledOdds: number | null;
  activeLegsCount: number;
  voidedLegsCount: number;
} {
  let hasPending = false;
  let wonCount = 0;
  let lostCount = 0;
  let activeLegsCount = 0;
  let voidedLegsCount = 0;

  for (const leg of legs) {
    if (leg.legStatus === 'VOID' || leg.legStatus === 'PUSH') {
      voidedLegsCount++;
      continue;
    }
    activeLegsCount++;
    if (leg.legStatus === 'PENDING') {
      hasPending = true;
    } else if (leg.legStatus === 'WON') {
      wonCount++;
    } else if (leg.legStatus === 'LOST') {
      lostCount++;
    }
  }

  if (activeLegsCount === 0) {
    return { status: 'VOID', settledOdds: 1.0, activeLegsCount: 0, voidedLegsCount };
  }
  if (hasPending) {
    return { status: 'PENDING', settledOdds: null, activeLegsCount, voidedLegsCount };
  }

  const settledHitPct = round2((wonCount / activeLegsCount) * 100);
  return {
    status: wonCount >= lostCount ? 'WON' : 'LOST',
    settledOdds: settledHitPct,
    activeLegsCount,
    voidedLegsCount,
  };
}

function builtSlipToRecordRow(
  slip: BuiltSlip,
  recordDate: string,
  targetOdds: number,
  oddsBasis: SlipOddsBasis,
  createdAt: string,
  recordSource: 'daily_preset' | 'built_slip' = 'daily_preset',
  rankIndex: number = 1
): DailySlipRecordRow {
  const legs: DailySlipLegRecord[] = slip.legs.map((l) => ({
    matchId: l.matchId,
    sport: l.sport,
    matchLabel: l.matchLabel,
    competitionId: l.competitionId,
    competitionCode: l.competitionCode,
    competitionName: l.competitionName,
    kickoffTime: l.kickoffTime,
    marketCode: l.marketCode,
    marketScope: l.marketScope,
    marketName: l.marketName,
    selection: l.selection,
    line: l.line,
    decimalOdds: l.decimalOdds,
    oddsSourceType: l.oddsSourceType,
    oddsSourceLabel: l.oddsSourceLabel ?? (l.oddsSourceType === 'model_fair' ? 'Fair odds (no live price)' : 'Bookmaker price'),
    minimumRequiredOdds: l.minimumRequiredOdds ?? null,
    derivedFrom1X2: Boolean(l.derivedFrom1X2),
    isStalePrice: Boolean(l.isStalePrice),
    bookmakerName: l.bookmakerName,
    priceAgeLabel: l.priceAgeLabel,
    calibratedProbability: l.calibratedProbability,
    probabilitySourceLabel: l.probabilitySourceLabel,
    confidenceTier: l.confidenceTier,
    isTopPick: l.isTopPick,
    isAlternate: l.isAlternate,
    alternateReason: l.alternateReason ?? null,
    isSpeculative: l.isSpeculative,
    isExperimental: l.isExperimental,
    passedBacktest: l.passedBacktest,
    fixturesPickRef: l.fixturesPickRef ?? null,
    targetOdds,
    oneLineWhy: l.oneLineWhy,
    legStatus: 'PENDING',
    settledScore: null,
  }));

  const firstKickoffMs = Math.min(
    ...legs.map((l) => Date.parse(l.kickoffTime)).filter((ms) => Number.isFinite(ms))
  );
  const firstKickoffUtc = Number.isFinite(firstKickoffMs)
    ? new Date(firstKickoffMs).toISOString()
    : createdAt;

  let id =
    Math.abs(targetOdds - 1.53) < 0.015 || rankIndex > 1
      ? `dailyslip_${recordDate}_${targetOdds.toFixed(2)}_r${rankIndex}`
      : `dailyslip_${recordDate}_${targetOdds.toFixed(1)}`;
  if (recordSource === 'built_slip') {
    const sortedSigLegs = [...legs]
      .map((l) => `${l.matchId}:${l.marketCode}`)
      .sort()
      .join(',');
    const sig = `${slip.style}|${oddsBasis}|${targetOdds.toFixed(2)}|${sortedSigLegs}`;
    const hash12 = createHash('sha256').update(sig).digest('hex').slice(0, 12);
    id = `builtslip_${recordDate}_${hash12}`;
  }

  return {
    id,
    recordSource,
    recordDate,
    targetOdds,
    rankIndex,
    bandId: Math.abs(targetOdds - 1.53) < 0.025 ? '1.50_to_1.55' : null,
    style: slip.style,
    oddsBasis,
    combinedOdds: slip.combinedOdds,
    combinedProbability: slip.combinedProbability,
    rawJointProbability: slip.rawJointProbability,
    totalMarginCostPct: slip.totalMarginCostPct,
    settledOdds: null,
    status: 'PENDING',
    legsCount: legs.length,
    activeLegsCount: legs.length,
    voidedLegsCount: 0,
    legs,
    createdAt,
    firstKickoffUtc,
    settledAt: null,
  };
}

function builtSlipLegsToLegRecords(slip: BuiltSlip): DailySlipLegRecord[] {
  return slip.legs.map((l) => ({
    matchId: l.matchId,
    sport: l.sport,
    matchLabel: l.matchLabel,
    competitionId: l.competitionId,
    competitionCode: l.competitionCode,
    competitionName: l.competitionName,
    kickoffTime: l.kickoffTime,
    marketCode: l.marketCode,
    marketScope: l.marketScope,
    marketName: l.marketName,
    selection: l.selection,
    line: l.line,
    decimalOdds: l.decimalOdds,
    oddsSourceType: l.oddsSourceType,
    bookmakerName: l.bookmakerName,
    priceAgeLabel: l.priceAgeLabel,
    calibratedProbability: l.calibratedProbability,
    probabilitySourceLabel: l.probabilitySourceLabel,
    confidenceTier: l.confidenceTier,
    isTopPick: l.isTopPick,
    isAlternate: l.isAlternate,
    alternateReason: l.alternateReason ?? null,
    isSpeculative: l.isSpeculative,
    isExperimental: l.isExperimental,
    passedBacktest: l.passedBacktest,
    fixturesPickRef: l.fixturesPickRef ?? null,
    targetOdds: slip.targetOdds,
    oneLineWhy: l.oneLineWhy,
    legStatus: 'PENDING',
    settledScore: null,
  }));
}

export async function recordSlipAbPair(params: {
  parentId: string;
  parentSource: 'built_slip' | 'daily_preset';
  builderSlip: BuiltSlip;
  controlSlip: BuiltSlip | null;
  targetOdds: number;
  oddsBasis: SlipOddsBasis;
  servedVariant: 'builder' | 'control';
  now?: Date;
}): Promise<SlipAbStoredPairRow | null> {
  const { builderSlip, controlSlip, targetOdds, oddsBasis, servedVariant } = params;
  if (!builderSlip || builderSlip.legs.length === 0) return null;

  const effectiveControl = controlSlip && controlSlip.legs.length > 0 ? controlSlip : builderSlip;
  const now = params.now ?? new Date();
  const nowIso = now.toISOString();
  const recordDate = nowIso.slice(0, 10);
  const bandMeta = classifySlipOddsBand(targetOdds);
  const id = buildSlipAbRecordId(params.parentId, recordDate, targetOdds);

  const pairRow: SlipAbStoredPairRow = {
    id,
    parentSource: params.parentSource,
    recordDate,
    oddsBand: bandMeta.bandId,
    targetOdds,
    riskLevel: builderSlip.riskLevel,
    oddsBasis,
    servedVariant,
    builderCombinedOdds: builderSlip.combinedOdds,
    builderCombinedProbability: builderSlip.combinedProbability,
    builderLegs: builtSlipLegsToLegRecords(builderSlip),
    builderStatus: 'PENDING',
    builderSettledOdds: null,
    controlCombinedOdds: effectiveControl.combinedOdds,
    controlCombinedProbability: effectiveControl.combinedProbability,
    controlLegs: builtSlipLegsToLegRecords(effectiveControl),
    controlStatus: 'PENDING',
    controlSettledOdds: null,
    createdAt: nowIso,
    settledAt: null,
  };

  const saved = await saveSlipAbPairRow(pairRow);
  return saved ? pairRow : null;
}

/**
 * Records any slip built via the Slip Builder so every built slip is tracked through settlement.
 */
function isSlipBookableWithRealPrices(slip: BuiltSlip | null | undefined): boolean {
  if (!slip || !Array.isArray(slip.legs) || slip.legs.length === 0) return false;
  if (slip.includesModelFairOdds || slip.isBookable === false) return false;
  return slip.legs.every((l) => l.oddsSourceType === 'real_bookmaker');
}

export async function recordBuiltSlip(
  slip: BuiltSlip,
  oddsBasis: SlipOddsBasis,
  now: Date = new Date(),
  abOptions?: {
    builderSlip?: BuiltSlip | null;
    controlSlip?: BuiltSlip | null;
    servedVariant?: 'builder' | 'control';
  }
): Promise<DailySlipRecordRow | null> {
  if (!isSlipBookableWithRealPrices(slip)) {
    return null;
  }
  const nowIso = now.toISOString();
  const recordDate = nowIso.slice(0, 10);
  const row = builtSlipToRecordRow(
    slip,
    recordDate,
    slip.targetOdds,
    oddsBasis,
    nowIso,
    'built_slip'
  );
  const saved = await saveBuiltSlipRecordRow(row);

  if (abOptions && abOptions.builderSlip) {
    try {
      await recordSlipAbPair({
        parentId: row.id,
        parentSource: 'built_slip',
        builderSlip: abOptions.builderSlip,
        controlSlip: abOptions.controlSlip ?? null,
        targetOdds: slip.targetOdds,
        oddsBasis,
        servedVariant: abOptions.servedVariant ?? 'control',
        now,
      });
    } catch {
      // Non-fatal
    }
  }

  return saved ? row : null;
}

function slipLegSignature(
  legs: Array<{ matchId: string; marketCode: string }>,
  oddsBasis: SlipOddsBasis
): string {
  const legKey = [...legs]
    .map((l) => `${l.matchId}:${l.marketCode}`)
    .sort()
    .join('|');
  return `${oddsBasis}::${legKey}`;
}

/**
 * Explicitly saves a slip to built_slip_records when the user taps "Track this slip".
 * Idempotent: prevents duplicate rows if tapped twice or already tracked on the same slate.
 */
export async function trackSlipInRecord(
  slip: BuiltSlip,
  oddsBasis: SlipOddsBasis,
  now: Date = new Date()
): Promise<{
  tracked: boolean;
  alreadyTracked: boolean;
  record: DailySlipRecordRow | null;
}> {
  if (!isSlipBookableWithRealPrices(slip)) {
    return { tracked: false, alreadyTracked: false, record: null };
  }

  const nowIso = now.toISOString();
  const recordDate = nowIso.slice(0, 10);
  const candidateRow = builtSlipToRecordRow(
    slip,
    recordDate,
    slip.targetOdds,
    oddsBasis,
    nowIso,
    'built_slip'
  );

  const existingById = await getBuiltSlipRecordById(candidateRow.id);
  if (existingById) {
    return { tracked: true, alreadyTracked: true, record: existingById };
  }

  const targetSig = slipLegSignature(slip.legs, oddsBasis);
  const recentBuilt = await listBuiltSlipRecordRows(120);
  const existingSameLegs = recentBuilt.find(
    (r) => r.recordDate === recordDate && slipLegSignature(r.legs, r.oddsBasis) === targetSig
  );
  if (existingSameLegs) {
    return { tracked: true, alreadyTracked: true, record: existingSameLegs };
  }

  const saved = await saveBuiltSlipRecordRow(candidateRow);
  if (!saved) {
    return { tracked: false, alreadyTracked: false, record: null };
  }

  // Opportunistically settle if any fixtures already finished
  try {
    const settleRes = await settleDailyRecordSlips(now);
    if (settleRes.settledCount > 0) {
      const refreshed = await getBuiltSlipRecordById(candidateRow.id);
      return { tracked: true, alreadyTracked: false, record: refreshed ?? candidateRow };
    }
  } catch {
    // Non-fatal
  }

  return { tracked: true, alreadyTracked: false, record: candidateRow };
}

export async function ensureDailyBestListSaved(params: {
  dailyBest: DailyBestResponse;
  candidates: SlipCandidateLeg[];
  now?: Date;
}): Promise<string | null> {
  const { dailyBest, candidates } = params;
  if (!dailyBest || dailyBest.picks.length === 0) return null;
  const now = params.now ?? new Date();
  const dateIso = dailyBest.recordDate || now.toISOString().slice(0, 10);
  const existing = await getDailySlipsForDate(dateIso);
  const targetId = `dailybest_${dateIso}_top${dailyBest.selectedN}`;
  const found = existing.find(
    (r) =>
      r.id === targetId ||
      (r.style === 'daily_best' && r.legsCount === dailyBest.picks.length)
  );
  if (found) return found.id;

  const row = dailyBestToRecordRow(dailyBest, candidates, now.toISOString());
  if (!row) return null;
  const existingDailyBestCount = existing.filter((r) => r.style === 'daily_best').length;
  row.rankIndex = existingDailyBestCount + 1;
  const saved = await saveDailySlipRecordRows([row]);
  if (saved > 0) {
    await serverCache.bust(DAILY_RECORD_SUMMARY_CACHE_PREFIX);
    return row.id;
  }
  return null;
}

export async function saveBand150SlipsToRecord(
  slips: BuiltSlip[],
  now: Date = new Date()
): Promise<number> {
  if (!slips || slips.length === 0) return 0;
  const dateIso = now.toISOString().slice(0, 10);
  const existingDaily = await getDailySlipsForDate(dateIso);
  const existingDailyBandSigs = new Set(
    existingDaily
      .filter((r) => r.bandId === '1.50_to_1.55' || (r.targetOdds >= 1.49 && r.targetOdds <= 1.56 && r.style !== 'daily_best'))
      .map((r) => slipLegSignature(r.legs, r.oddsBasis))
  );

  let savedCount = 0;
  for (const slip of slips) {
    if (!isSlipBookableWithRealPrices(slip)) continue;
    const normalizedSlip: BuiltSlip = {
      ...slip,
      targetOdds: 1.53,
    };
    const sig = slipLegSignature(normalizedSlip.legs, 'real');
    if (existingDailyBandSigs.has(sig)) continue;
    const res = await trackSlipInRecord(normalizedSlip, 'real', now);
    if (res.tracked && !res.alreadyTracked) {
      savedCount++;
    }
  }
  if (savedCount > 0) {
    await serverCache.bust(DAILY_RECORD_SUMMARY_CACHE_PREFIX);
  }
  return savedCount;
}

/**
 * Generates and stores the fixed public daily slip set (Daily best list, 1.50 to 1.55 slips,
 * and targets 2.0, 3.0, 4.0 Lower risk) once per UTC day before kickoff.
 * Strictly real bookmaker prices only for priced slips (never invents odds or relaxes gates).
 */
export async function ensureDailyRecordSlips(now: Date = new Date()): Promise<{
  createdCount: number;
  existingCount: number;
  skippedReason?: string;
}> {
  const dateIso = now.toISOString().slice(0, 10);
  const existing = await getDailySlipsForDate(dateIso);
  const hasDailyBest = existing.some((r) => r.style === 'daily_best');
  const has150Band = existing.some(
    (r) => r.style !== 'daily_best' && r.targetOdds >= 1.49 && r.targetOdds <= 1.56
  );
  const has234Targets = existing.some((r) => r.style !== 'daily_best' && r.targetOdds >= 1.99);

  if (hasDailyBest && has150Band && has234Targets) {
    return { createdCount: 0, existingCount: existing.length };
  }

  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  const toSave: DailySlipRecordRow[] = [];
  const abPairsToSave: SlipAbStoredPairRow[] = [];

  if (!hasDailyBest) {
    try {
      const dbRes = await loadAndBuildDailyBest({ nowMs });
      if (dbRes.dailyBest.picks.length > 0) {
        const dbRow = dailyBestToRecordRow(dbRes.dailyBest, dbRes.candidates, nowIso);
        if (dbRow) {
          const firstKo = Date.parse(dbRow.firstKickoffUtc);
          if (!Number.isFinite(firstKo) || nowMs < firstKo) {
            toSave.push(dbRow);
          }
        }
      }
    } catch {
      // Non-fatal
    }
  }

  if (!has150Band || !has234Targets) {
    const buildOut = await loadAndBuildSlipCandidates({
      day: 'today',
      sport: 'all',
      competitionIds: [],
      markets: [],
      oddsBasis: 'real',
      bestPriceComparison: false,
      nowMs,
    });

    const existingPairs =
      (!has150Band || !has234Targets) ? await listSlipAbPairRows(1000) : [];
    const abSummary =
      (!has150Band || !has234Targets) ? evaluateSlipAbComparison(existingPairs, { now }) : null;

    if (!has150Band && buildOut.candidates.length >= 1) {
      const band150Gate = abSummary ? getGateStatusForTargetOdds(1.53, abSummary) : null;
      const band150Res = searchSlipsWithStats(buildOut.candidates, {
        targetOdds: 1.53,
        bandId: '1.50_to_1.55',
        minLegs: 1,
        maxLegs: 3,
        minCombinedOdds: 1.50,
        maxCombinedOdds: 1.55,
        style: 'safest',
        riskLevel: 'safe',
        maxResults: 3,
        allowClosestFallback: false,
        strictRealOnly: true,
        selectionScope: 'builder',
        nowIso,
      });
      const band150BuilderTop = band150Res.slips[0] ?? null;
      const band150ControlTop = band150BuilderTop
        ? buildControlSlipForCandidatePool({
            builderSlip: band150BuilderTop,
            candidates: buildOut.candidates,
            searchOptions: {
              targetOdds: 1.53,
              bandId: '1.50_to_1.55',
              minLegs: 1,
              maxLegs: 3,
              minCombinedOdds: 1.50,
              maxCombinedOdds: 1.55,
              style: 'safest',
              riskLevel: 'safe',
              nowIso,
            },
          })
        : null;
      const band150UseBuilder = (band150Gate?.servedVariant ?? 'builder') === 'builder';
      const band150List =
        !band150UseBuilder && band150ControlTop ? [band150ControlTop] : band150Res.slips;

      band150List.forEach((slip, idx) => {
        if (!isSlipBookableWithRealPrices(slip)) return;
        const firstKickoffMs = Math.min(
          ...slip.legs.map((l) => Date.parse(l.kickoffTime)).filter((ms) => Number.isFinite(ms))
        );
        if (Number.isFinite(firstKickoffMs) && nowMs < firstKickoffMs) {
          const recRow = builtSlipToRecordRow(
            slip,
            dateIso,
            1.53,
            'real',
            nowIso,
            'daily_preset',
            idx + 1
          );
          toSave.push(recRow);
          if (idx === 0 && band150BuilderTop) {
            const effCtrl = band150ControlTop ?? band150BuilderTop;
            abPairsToSave.push({
              id: buildSlipAbRecordId(recRow.id, dateIso, 1.53),
              parentSource: 'daily_preset',
              recordDate: dateIso,
              oddsBand: '1.50_to_1.55',
              targetOdds: 1.53,
              riskLevel: 'safe',
              oddsBasis: 'real',
              servedVariant: band150UseBuilder ? 'builder' : 'control',
              builderCombinedOdds: band150BuilderTop.combinedOdds,
              builderCombinedProbability: band150BuilderTop.combinedProbability,
              builderLegs: builtSlipLegsToLegRecords(band150BuilderTop),
              builderStatus: 'PENDING',
              builderSettledOdds: null,
              controlCombinedOdds: effCtrl.combinedOdds,
              controlCombinedProbability: effCtrl.combinedProbability,
              controlLegs: builtSlipLegsToLegRecords(effCtrl),
              controlStatus: 'PENDING',
              controlSettledOdds: null,
              createdAt: nowIso,
              settledAt: null,
            });
          }
        }
      });
    }

    if (!has234Targets && buildOut.candidates.length >= 2 && abSummary) {
      for (const targetOdds of DAILY_RECORD_TARGETS) {
        const builderRes = searchSlipsWithStats(buildOut.candidates, {
          targetOdds,
          maxLegs: 4,
          style: 'safest',
          maxResults: 1,
          allowClosestFallback: false,
          strictRealOnly: true,
          selectionScope: 'builder',
          nowIso,
        });
        const builderTop = builderRes.slips[0] ?? null;
        const controlTop = builderTop
          ? buildControlSlipForCandidatePool({
              builderSlip: builderTop,
              candidates: buildOut.candidates,
              searchOptions: {
                targetOdds,
                maxLegs: 4,
                style: 'safest',
                nowIso,
              },
            })
          : searchSlips(buildOut.candidates, {
              targetOdds,
              maxLegs: 4,
              style: 'safest',
              maxResults: 1,
              allowClosestFallback: false,
              selectionScope: 'fixtures_only',
              nowIso,
            })[0] ?? null;

        const gate = getGateStatusForTargetOdds(targetOdds, abSummary);
        const useBuilder = gate.servedVariant === 'builder';
        const served = useBuilder ? builderTop ?? controlTop : controlTop ?? builderTop;

        if (served) {
          const firstKickoffMs = Math.min(
            ...served.legs.map((l) => Date.parse(l.kickoffTime)).filter((ms) => Number.isFinite(ms))
          );
          if (Number.isFinite(firstKickoffMs) && nowMs < firstKickoffMs) {
            const recordRow = builtSlipToRecordRow(
              served,
              dateIso,
              targetOdds,
              'real',
              nowIso,
              'daily_preset',
              1
            );
            toSave.push(recordRow);

            if (builderTop) {
              const bandMeta = classifySlipOddsBand(targetOdds);
              const effCtrl = controlTop ?? builderTop;
              abPairsToSave.push({
                id: buildSlipAbRecordId(recordRow.id, dateIso, targetOdds),
                parentSource: 'daily_preset',
                recordDate: dateIso,
                oddsBand: bandMeta.bandId,
                targetOdds,
                riskLevel: 'safe',
                oddsBasis: 'real',
                servedVariant: useBuilder ? 'builder' : 'control',
                builderCombinedOdds: builderTop.combinedOdds,
                builderCombinedProbability: builderTop.combinedProbability,
                builderLegs: builtSlipLegsToLegRecords(builderTop),
                builderStatus: 'PENDING',
                builderSettledOdds: null,
                controlCombinedOdds: effCtrl.combinedOdds,
                controlCombinedProbability: effCtrl.combinedProbability,
                controlLegs: builtSlipLegsToLegRecords(effCtrl),
                controlStatus: 'PENDING',
                controlSettledOdds: null,
                createdAt: nowIso,
                settledAt: null,
              });
            }
          }
        }
      }
    }
  }

  if (toSave.length === 0) {
    return {
      createdCount: 0,
      existingCount: existing.length,
      skippedReason: 'No daily record target combinations qualified before kickoff',
    };
  }

  const saved = await saveDailySlipRecordRows(toSave);
  for (const ab of abPairsToSave) {
    await saveSlipAbPairRow(ab);
  }
  return { createdCount: saved, existingCount: existing.length };
}

function buildShadowControlLegsFromRow(
  row: DailySlipRecordRow,
  storedBundles: Map<string, any>
): DailySlipLegRecord[] {
  return row.legs.map((leg) => {
    if (leg.fixturesPickRef && leg.fixturesPickRef.marketCode) {
      const prob = Math.max(0.1, Math.min(0.98, leg.fixturesPickRef.calibratedProbability));
      const estOdds =
        leg.fixturesPickRef.marketCode === leg.marketCode
          ? leg.decimalOdds
          : Math.max(1.03, Math.round((1 / prob) * 100) / 100);
      return {
        ...leg,
        marketCode: leg.fixturesPickRef.marketCode,
        marketName: leg.fixturesPickRef.marketName,
        selection: leg.fixturesPickRef.selection,
        line: leg.fixturesPickRef.line,
        calibratedProbability: prob,
        confidenceTier: leg.fixturesPickRef.confidenceTier,
        decimalOdds: estOdds,
        oddsSourceType:
          leg.fixturesPickRef.marketCode === leg.marketCode ? leg.oddsSourceType : 'model_fair',
        bookmakerName:
          leg.fixturesPickRef.marketCode === leg.marketCode ? leg.bookmakerName : 'Fair odds (model)',
        isTopPick: true,
        isAlternate: false,
        alternateReason: null,
        legStatus: 'PENDING',
        settledScore: null,
      };
    }

    const bundle = leg.sport !== 'basketball' ? storedBundles.get(leg.matchId) : undefined;
    const topPick = bundle?.writtenExplanation?.reasoning?.topPick;
    if (topPick && topPick.marketCode) {
      const prob = Math.max(
        0.1,
        Math.min(0.98, Number(topPick.calibratedProbability ?? leg.calibratedProbability))
      );
      const sameMarket = topPick.marketCode === leg.marketCode;
      return {
        ...leg,
        marketCode: topPick.marketCode,
        marketName: cleanDisplayText(topPick.marketName || leg.marketName),
        selection: cleanDisplayText(topPick.selection || leg.selection),
        line: typeof topPick.line === 'number' ? topPick.line : null,
        calibratedProbability: prob,
        confidenceTier: topPick.confidenceTier || leg.confidenceTier,
        decimalOdds: sameMarket
          ? leg.decimalOdds
          : Math.max(1.03, Math.round((1 / prob) * 100) / 100),
        oddsSourceType: sameMarket ? leg.oddsSourceType : 'model_fair',
        bookmakerName: sameMarket ? leg.bookmakerName : 'Fair odds (model)',
        isTopPick: true,
        isAlternate: false,
        alternateReason: null,
        legStatus: 'PENDING',
        settledScore: null,
      };
    }

    return {
      ...leg,
      isTopPick: true,
      isAlternate: false,
      alternateReason: null,
      legStatus: 'PENDING',
      settledScore: null,
    };
  });
}

/**
 * Settles all PENDING slips (both built slips and daily presets) and paired A/B shadow slips
 * once matches finish, recalculating odds when a leg voids/pushes.
 */
export async function settleDailyRecordSlips(now: Date = new Date()): Promise<{
  checkedCount: number;
  settledCount: number;
}> {
  const [rows, abRows] = await Promise.all([
    listAllSlipRecordRows(1000),
    listSlipAbPairRows(1000),
  ]);
  const pendingRows = rows.filter((r) => r.status === 'PENDING');
  const pendingAbRows = abRows.filter(
    (r) => r.builderStatus === 'PENDING' || r.controlStatus === 'PENDING'
  );
  const existingAbIds = new Set(abRows.map((a) => a.id));
  const settledRowsMissingAb = rows.filter(
    (r) =>
      r.style !== 'daily_best' &&
      (r.status === 'WON' || r.status === 'LOST') &&
      !existingAbIds.has(buildSlipAbRecordId(r.id, r.recordDate, r.targetOdds))
  );

  if (pendingRows.length === 0 && pendingAbRows.length === 0 && settledRowsMissingAb.length === 0) {
    return { checkedCount: 0, settledCount: 0 };
  }

  const footballIds: string[] = [];
  const basketballIds: string[] = [];
  const collectLegs = (legs: DailySlipLegRecord[]) => {
    for (const leg of legs) {
      if (leg.sport === 'basketball') basketballIds.push(leg.matchId);
      else footballIds.push(leg.matchId);
    }
  };
  for (const row of pendingRows) collectLegs(row.legs);
  for (const ab of pendingAbRows) {
    collectLegs(ab.builderLegs);
    collectLegs(ab.controlLegs);
  }
  for (const sr of settledRowsMissingAb) collectLegs(sr.legs);

  const scoreMap = await loadSettlementScoresForMatchIds(footballIds, basketballIds);
  let settledCount = 0;
  const nowIso = now.toISOString();

  for (const row of pendingRows) {
    let anyChanged = false;
    const updatedLegs = row.legs.map((leg) => {
      const score = scoreMap.get(leg.matchId);
      const outcome = settleSingleLeg(leg, score);
      if (
        outcome.legStatus !== leg.legStatus ||
        outcome.settledScore !== (leg.settledScore ?? null)
      ) {
        anyChanged = true;
      }
      return {
        ...leg,
        legStatus: outcome.legStatus,
        settledScore: outcome.settledScore,
      };
    });

    const summary =
      row.style === 'daily_best'
        ? computeDailyBestSettlementFromLegs(updatedLegs)
        : computeSlipSettlementFromLegs(updatedLegs);
    if (anyChanged || summary.status !== row.status) {
      await updateDailySlipSettlement({
        id: row.id,
        recordSource: row.recordSource ?? 'daily_preset',
        status: summary.status,
        settledOdds: summary.settledOdds,
        activeLegsCount: summary.activeLegsCount,
        voidedLegsCount: summary.voidedLegsCount,
        legs: updatedLegs,
        settledAt: summary.status === 'PENDING' ? null : nowIso,
      });
      if (summary.status !== 'PENDING') {
        settledCount++;
        if (
          row.style !== 'daily_best' &&
          (summary.status === 'WON' || summary.status === 'LOST') &&
          !existingAbIds.has(buildSlipAbRecordId(row.id, row.recordDate, row.targetOdds))
        ) {
          settledRowsMissingAb.push({
            ...row,
            status: summary.status,
            settledOdds: summary.settledOdds,
            legs: updatedLegs,
            settledAt: nowIso,
          });
        }
      }
    }
  }

  // Settle any pending A/B shadow rows
  for (const ab of pendingAbRows) {
    let changed = false;
    const nextBuilderLegs = ab.builderLegs.map((leg) => {
      const outcome = settleSingleLeg(leg, scoreMap.get(leg.matchId));
      if (outcome.legStatus !== leg.legStatus || outcome.settledScore !== (leg.settledScore ?? null)) {
        changed = true;
      }
      return { ...leg, legStatus: outcome.legStatus, settledScore: outcome.settledScore };
    });
    const nextControlLegs = ab.controlLegs.map((leg) => {
      const outcome = settleSingleLeg(leg, scoreMap.get(leg.matchId));
      if (outcome.legStatus !== leg.legStatus || outcome.settledScore !== (leg.settledScore ?? null)) {
        changed = true;
      }
      return { ...leg, legStatus: outcome.legStatus, settledScore: outcome.settledScore };
    });

    const bSummary = computeSlipSettlementFromLegs(nextBuilderLegs);
    const cSummary = computeSlipSettlementFromLegs(nextControlLegs);
    if (changed || bSummary.status !== ab.builderStatus || cSummary.status !== ab.controlStatus) {
      const bothSettled = bSummary.status !== 'PENDING' && cSummary.status !== 'PENDING';
      await updateSlipAbPairSettlement({
        id: ab.id,
        builderLegs: nextBuilderLegs,
        builderStatus: bSummary.status,
        builderSettledOdds: bSummary.settledOdds,
        controlLegs: nextControlLegs,
        controlStatus: cSummary.status,
        controlSettledOdds: cSummary.settledOdds,
        settledAt: bothSettled ? nowIso : null,
      });
    }
  }

  // Backfill shadow A/B control comparison for any settled slip that lacks a paired A/B row
  if (settledRowsMissingAb.length > 0) {
    const missingFootIds = Array.from(
      new Set(
        settledRowsMissingAb
          .flatMap((r) => r.legs)
          .filter((l) => l.sport !== 'basketball' && !l.fixturesPickRef)
          .map((l) => l.matchId)
      )
    );
    const storedBundles =
      missingFootIds.length > 0
        ? await loadStoredFootballPicksBatch(missingFootIds).catch(() => new Map())
        : new Map();

    for (const sr of settledRowsMissingAb) {
      const pairId = buildSlipAbRecordId(sr.id, sr.recordDate, sr.targetOdds);
      if (existingAbIds.has(pairId)) continue;
      existingAbIds.add(pairId);

      const rawCtrlLegs = buildShadowControlLegsFromRow(sr, storedBundles);
      const settledCtrlLegs = rawCtrlLegs.map((leg) => {
        const outcome = settleSingleLeg(leg, scoreMap.get(leg.matchId));
        return {
          ...leg,
          legStatus: outcome.legStatus,
          settledScore: outcome.settledScore,
        };
      });
      const ctrlSummary = computeSlipSettlementFromLegs(settledCtrlLegs);
      const ctrlCombinedOdds = round2(settledCtrlLegs.reduce((acc, l) => acc * l.decimalOdds, 1));
      const ctrlCombinedProb = Math.max(
        0.0001,
        Math.min(0.99, settledCtrlLegs.reduce((acc, l) => acc * l.calibratedProbability, 1))
      );
      const bandMeta = classifySlipOddsBand(sr.targetOdds);

      await saveSlipAbPairRow({
        id: pairId,
        parentSource: sr.recordSource === 'daily_preset' ? 'daily_preset' : 'built_slip',
        recordDate: sr.recordDate,
        oddsBand: bandMeta.bandId,
        targetOdds: sr.targetOdds,
        riskLevel: sr.style === 'balanced' || sr.style === 'bold' ? sr.style : 'safe',
        oddsBasis: sr.oddsBasis,
        servedVariant: sr.legs.some((l) => l.isAlternate) ? 'builder' : 'control',
        builderCombinedOdds: sr.combinedOdds,
        builderCombinedProbability: sr.combinedProbability,
        builderLegs: sr.legs,
        builderStatus: sr.status,
        builderSettledOdds: sr.settledOdds,
        controlCombinedOdds: ctrlCombinedOdds,
        controlCombinedProbability: ctrlCombinedProb,
        controlLegs: settledCtrlLegs,
        controlStatus: ctrlSummary.status,
        controlSettledOdds: ctrlSummary.settledOdds,
        createdAt: sr.createdAt,
        settledAt: sr.settledAt ?? nowIso,
      });
    }
  }

  return { checkedCount: pendingRows.length + pendingAbRows.length, settledCount };
}

export async function getSlipAbComparisonSummary(now: Date = new Date()): Promise<SlipAbComparisonSummary> {
  const abRows = await listSlipAbPairRows(1000);
  return evaluateSlipAbComparison(abRows, { now });
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function wilson90Interval(hits: number, n: number): [number | null, number | null] {
  if (n <= 0) return [null, null];
  const z = 1.6448536269514722;
  const p = hits / n;
  const denom = 1 + (z * z) / n;
  const center = (p + (z * z) / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / denom;
  return [
    round1(Math.max(0, center - half) * 100),
    round1(Math.min(1, center + half) * 100),
  ];
}

export function buildSlipBandRecordCards(records: DailySlipRecordRow[]): SlipBandRecordCard[] {
  const buckets = new Map<string, { label: string; rows: DailySlipRecordRow[] }>();
  buckets.set('daily_best', { label: 'Daily best', rows: [] });
  for (const band of SLIP_AB_BANDS) {
    buckets.set(band.bandId, { label: band.bandLabel, rows: [] });
  }

  for (const r of records) {
    if (r.style === 'daily_best') {
      buckets.get('daily_best')!.rows.push(r);
      continue;
    }
    const bandId =
      r.bandId && buckets.has(r.bandId)
        ? r.bandId
        : classifySlipOddsBand(r.targetOdds).bandId;
    buckets.get(bandId)?.rows.push(r);
  }

  const cards: SlipBandRecordCard[] = [];
  for (const [bandId, { label, rows }] of buckets.entries()) {
    const slips = rows.length;
    const settledRows = rows.filter((r) => r.status === 'WON' || r.status === 'LOST');
    const settledSlips = settledRows.length;
    const hits = settledRows.filter((r) => r.status === 'WON').length;
    const hitRatePct = settledSlips > 0 ? round1((hits / settledSlips) * 100) : null;
    const [ci90LowerPct, ci90UpperPct] = wilson90Interval(hits, settledSlips);
    cards.push({
      bandId,
      bandLabel: label,
      slips,
      settledSlips,
      hits,
      hitRatePct,
      sampleSize: settledSlips,
      ci90LowerPct,
      ci90UpperPct,
      hiddenSmallSample: settledSlips < SMALL_SAMPLE_SLIP_THRESHOLD,
    });
  }
  return cards;
}

export async function getDailySlipRecordSummary(): Promise<SlipRecordSummary> {
  const allRecords = await listAllSlipRecordRows(1000);
  const bandRecords = buildSlipBandRecordCards(allRecords);
  const records = allRecords.slice(0, 150);

  // Flag pending/upcoming legs whose underlying Fixtures pick changed after the slip was saved/built.
  const pendingFootballIds = Array.from(
    new Set(
      records
        .filter((r) => r.status === 'PENDING')
        .flatMap((r) => r.legs)
        .filter((l) => l.sport !== 'basketball' && l.legStatus === 'PENDING')
        .map((l) => l.matchId)
    )
  );
  if (pendingFootballIds.length > 0) {
    try {
      const currentBundles = await loadStoredFootballPicksBatch(pendingFootballIds);
      for (const r of records) {
        if (r.status !== 'PENDING') continue;
        for (const leg of r.legs) {
          if (leg.sport === 'basketball' || leg.legStatus !== 'PENDING') continue;
          const b = currentBundles.get(leg.matchId);
          const expl = b?.writtenExplanation;
          if (!expl) continue;
          const board = Array.isArray(expl.marketBoard) ? expl.marketBoard : [];
          const currentBoardMatch = board.find((e) => e.marketCode === leg.marketCode);
          const headCode = expl.activePickMarketCode || expl.reasoning?.topPick?.marketCode;
          const headSel = expl.reasoning?.topPick?.selection || null;
          const headProb =
            typeof expl.reasoning?.topPick?.calibratedProbability === 'number'
              ? expl.reasoning.topPick.calibratedProbability
              : null;
          if (
            b.isHidden ||
            b.voidedReason ||
            expl.reasoning?.status === 'abstain' ||
            expl.reasoning?.status === 'thin_history' ||
            (leg.isTopPick !== false && headCode && headCode !== leg.marketCode) ||
            (currentBoardMatch && !currentBoardMatch.recommended && !leg.isSpeculative)
          ) {
            leg.pickUpdated = true;
            leg.fixturesCurrentSelection = headSel ? cleanDisplayText(headSel) : 'Fixtures pick updated';
            leg.fixturesCurrentProb = headProb;
          }
        }
      }
    } catch {
      // Non-fatal: pick-update annotations are best-effort
    }
  }

  let wonSlips = 0;
  let lostSlips = 0;
  let voidSlips = 0;
  let pendingSlips = 0;
  let builtSlipsCount = 0;
  let dailyPresetCount = 0;
  let predSumAll = 0;
  let predSumSettled = 0;

  for (const r of records) {
    if (r.recordSource === 'built_slip') builtSlipsCount++;
    else dailyPresetCount++;
    predSumAll += Number(r.combinedProbability) || 0;

    if (r.status === 'WON') {
      wonSlips++;
      predSumSettled += Number(r.combinedProbability) || 0;
    } else if (r.status === 'LOST') {
      lostSlips++;
      predSumSettled += Number(r.combinedProbability) || 0;
    } else if (r.status === 'VOID') {
      voidSlips++;
    } else {
      pendingSlips++;
    }
  }

  const settledDecisions = wonSlips + lostSlips;
  const hitRatePct =
    settledDecisions > 0 ? round1((wonSlips / settledDecisions) * 100) : null;
  const predictedAvgHitRatePct =
    records.length > 0 ? round1((predSumAll / records.length) * 100) : null;
  const settledPredictedAvgHitRatePct =
    settledDecisions > 0 ? round1((predSumSettled / settledDecisions) * 100) : null;

  // Build chronological realised vs predicted calibration series over time
  const byDate = new Map<string, DailySlipRecordRow[]>();
  for (const r of records) {
    const dk = String(r.recordDate || r.createdAt || '').slice(0, 10) || 'unknown';
    let list = byDate.get(dk);
    if (!list) {
      list = [];
      byDate.set(dk, list);
    }
    list.push(r);
  }
  const sortedDates = Array.from(byDate.keys()).sort((a, b) => a.localeCompare(b));
  const realisedVsPredictedOverTime: SlipCalibrationOverTimePoint[] = [];
  let cumTotal = 0;
  let cumPredAll = 0;
  let cumSettled = 0;
  let cumWon = 0;
  let cumPredSettled = 0;

  for (const date of sortedDates) {
    const dayRows = byDate.get(date) || [];
    let dayPredSum = 0;
    let daySettled = 0;
    let dayWon = 0;
    for (const r of dayRows) {
      const p = Number(r.combinedProbability) || 0;
      dayPredSum += p;
      cumTotal++;
      cumPredAll += p;
      if (r.status === 'WON' || r.status === 'LOST') {
        daySettled++;
        cumSettled++;
        cumPredSettled += p;
        if (r.status === 'WON') {
          dayWon++;
          cumWon++;
        }
      }
    }

    realisedVsPredictedOverTime.push({
      date,
      totalSlips: dayRows.length,
      settledSlips: daySettled,
      wonSlips: dayWon,
      predictedHitRatePct: round1((dayPredSum / Math.max(1, dayRows.length)) * 100),
      realisedHitRatePct: daySettled > 0 ? round1((dayWon / daySettled) * 100) : null,
      cumPredictedHitRatePct:
        cumSettled > 0
          ? round1((cumPredSettled / cumSettled) * 100)
          : round1((cumPredAll / Math.max(1, cumTotal)) * 100),
      cumRealisedHitRatePct: cumSettled > 0 ? round1((cumWon / cumSettled) * 100) : null,
    });
  }

  const isSmallSample = settledDecisions < SMALL_SAMPLE_SLIP_THRESHOLD;

  const smallSampleCaveat = cleanDisplayText(
    records.length === 0
      ? 'No tracked slips yet. Every built slip and daily pre kickoff snapshot is recorded with its predicted hit chance and tracked through settlement.'
      : settledDecisions === 0
      ? `Tracking ${records.length} pending ${records.length === 1 ? 'slip' : 'slips'} (${builtSlipsCount} built, ${dailyPresetCount} daily preset). Realised vs predicted accuracy updates once matches finish.`
      : isSmallSample
      ? `Small sample note (${settledDecisions} settled slips out of ${SMALL_SAMPLE_SLIP_THRESHOLD} minimum): early realised (${hitRatePct?.toFixed(1)}%) vs predicted (${settledPredictedAvgHitRatePct?.toFixed(1)}%) hit rates carry wide variance.`
      : `Slip calibration across ${settledDecisions} settled slips (${builtSlipsCount} built, ${dailyPresetCount} daily preset): realised ${hitRatePct?.toFixed(1)}% vs predicted ${settledPredictedAvgHitRatePct?.toFixed(1)}%.`
  );

  const abPairs = await listSlipAbPairRows(1000);
  const abComparison = evaluateSlipAbComparison(abPairs);

  return {
    totalSlips: records.length,
    builtSlipsCount,
    dailyPresetCount,
    settledSlips: settledDecisions + voidSlips,
    wonSlips,
    lostSlips,
    voidSlips,
    pendingSlips,
    hitRatePct,
    predictedAvgHitRatePct,
    settledPredictedAvgHitRatePct,
    realisedVsPredictedOverTime,
    smallSampleThreshold: SMALL_SAMPLE_SLIP_THRESHOLD,
    isSmallSample,
    smallSampleCaveat,
    records,
    bandRecords,
    abComparison,
    generatedAt: new Date().toISOString(),
  };
}

