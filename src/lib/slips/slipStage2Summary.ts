import { SLIP_BUILDER_GLOBAL_BOUNDS, SLIP_SCANNER_STAGE2_CONFIG } from '@/lib/tiers';
import { cleanDisplayText, getTeamName } from '@/lib/utils/formatText';
import {
  buildMarketAwareSlipLegVerdict,
  demarginOdds,
} from '@/lib/prediction/marketPrimaryProbability';
import { computeCalibratedSlipProbabilityFromRows, roundOdds } from './slipProbability';
import type {
  ConfirmedScannedSlipLeg,
  ModelHitTone,
  SlipLegVerdict,
  Stage2AnalysisCounts,
  Stage2AlternativeSuggestion,
  Stage2CalibrationRowCompact,
  Stage2LegAnalysis,
  Stage2SlipSummaryMetrics,
  Stage2SuggestionToggleMap,
  Stage2SwapSelectionMap,
  Stage2WeakestLegInfo,
} from './scannerTypes';
import type { SlipCandidateLeg } from './types';

export const HONEST_SLIP_NOTICE = 'Every slip carries loss risk';
export const RESPONSIBLE_GAMBLING_LINE = '18+ · Gamble responsibly · Outcomes are uncertain';

export function computeBreakEvenPct(odds: number | null | undefined): number | null {
  if (typeof odds !== 'number' || !Number.isFinite(odds) || odds <= 1) return null;
  return Math.round((1 / odds) * 1000) / 10;
}

export function getModelHitTone(
  modelHitPct: number | null | undefined,
  breakEvenPct: number | null | undefined
): ModelHitTone {
  if (
    typeof modelHitPct !== 'number' ||
    !Number.isFinite(modelHitPct) ||
    typeof breakEvenPct !== 'number' ||
    !Number.isFinite(breakEvenPct)
  ) {
    return 'neutral';
  }
  const modelRounded = Number(modelHitPct.toFixed(1));
  const beRounded = Number(breakEvenPct.toFixed(1));
  if (modelRounded > beRounded) return 'green';
  if (beRounded - modelRounded <= 3.0) return 'amber';
  return 'red';
}

export function getSafeBuilderTargetOdds(params: {
  combinedOdds?: number | null;
  totalOddsRead?: number | null;
}): number {
  const candidate =
    typeof params.combinedOdds === 'number' && Number.isFinite(params.combinedOdds) && params.combinedOdds > 1
      ? params.combinedOdds
      : typeof params.totalOddsRead === 'number' && Number.isFinite(params.totalOddsRead) && params.totalOddsRead > 1
      ? params.totalOddsRead
      : 2.0;
  const clamped = Math.max(
    SLIP_BUILDER_GLOBAL_BOUNDS.minTargetOdds,
    Math.min(SLIP_BUILDER_GLOBAL_BOUNDS.maxTargetOdds, candidate)
  );
  return roundOdds(clamped);
}

export function computeProductOdds(oddsList: Array<number | null | undefined>): number | null {
  if (oddsList.length === 0) return null;
  let product = 1;
  for (const raw of oddsList) {
    if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 1) {
      return null;
    }
    product *= raw;
  }
  return roundOdds(product);
}

export function buildDefaultToggles(
  legs: Stage2LegAnalysis[],
  preset: 'safer' | 'balanced'
): Stage2SuggestionToggleMap {
  const map: Stage2SuggestionToggleMap = {};
  for (const leg of legs) {
    if (leg.verdict === 'REMOVE') {
      map[leg.legId] = true;
    } else if (leg.verdict === 'CHANGE' && leg.alternative && leg.alternative.hasRealPrice) {
      map[leg.legId] = preset === 'balanced';
    }
  }
  return map;
}

function parseSuffixNumericLine(raw: string): number | null {
  const cleaned = raw.replace(/[^0-9_]/g, '').replace(/_/g, '.');
  if (!cleaned) return null;
  if (cleaned.includes('.')) {
    const val = Number(cleaned);
    return Number.isFinite(val) ? val : null;
  }
  if (cleaned.length >= 2 && (cleaned.endsWith('5') || cleaned.endsWith('0'))) {
    const val = Number(`${cleaned.slice(0, -1)}.${cleaned.slice(-1)}`);
    return Number.isFinite(val) ? val : null;
  }
  const val = Number(cleaned);
  return Number.isFinite(val) ? val : null;
}

interface MarketSemanticConstraint {
  outcomes?: Set<string>;
  totalGoals?: [number, number];
  homeGoals?: [number, number];
  awayGoals?: [number, number];
  fhGoals?: [number, number];
  corners?: [number, number];
  homeCorners?: [number, number];
  awayCorners?: [number, number];
  cards?: [number, number];
  btts?: 'YES' | 'NO';
  hsh?: '1ST' | '2ND' | 'EQUAL';
  secondHalfResult?: '1' | 'X' | '2';
}

function parseMarketSemanticConstraint(rawCode: string | null | undefined): MarketSemanticConstraint {
  if (!rawCode) return {};
  const code = rawCode.trim().toUpperCase();
  const c: MarketSemanticConstraint = {};

  if (code === '1X2_HOME' || code === 'EH_HOME_M1' || code === 'EH_HOME_M2') {
    c.outcomes = new Set(['1']);
    c.homeGoals = [1, 99];
    c.totalGoals = [1, 99];
  } else if (code === '1X2_DRAW') {
    c.outcomes = new Set(['X']);
  } else if (code === '1X2_AWAY' || code === 'EH_AWAY_M1' || code === 'EH_AWAY_M2') {
    c.outcomes = new Set(['2']);
    c.awayGoals = [1, 99];
    c.totalGoals = [1, 99];
  } else if (code === 'DC_1X' || code === 'AH_HOME_P0_5') {
    c.outcomes = new Set(['1', 'X']);
  } else if (code === 'DC_X2' || code === 'AH_AWAY_P0_5') {
    c.outcomes = new Set(['X', '2']);
  } else if (code === 'DC_12') {
    c.outcomes = new Set(['1', '2']);
    c.totalGoals = [1, 99];
  } else if (code === 'DNB_HOME' || code === 'AH_HOME_P0' || code === 'AH_HOME_M0') {
    c.outcomes = new Set(['1', 'X']);
  } else if (code === 'DNB_AWAY' || code === 'AH_AWAY_P0' || code === 'AH_AWAY_M0') {
    c.outcomes = new Set(['X', '2']);
  } else if (code.startsWith('AH_HOME_M')) {
    const val = parseSuffixNumericLine(code.replace('AH_HOME_M', '')) ?? 0.5;
    if (val >= 0.5) {
      c.outcomes = new Set(['1']);
      c.homeGoals = [1, 99];
      c.totalGoals = [1, 99];
    } else {
      c.outcomes = new Set(['1', 'X']);
    }
  } else if (code.startsWith('AH_AWAY_M')) {
    const val = parseSuffixNumericLine(code.replace('AH_AWAY_M', '')) ?? 0.5;
    if (val >= 0.5) {
      c.outcomes = new Set(['2']);
      c.awayGoals = [1, 99];
      c.totalGoals = [1, 99];
    } else {
      c.outcomes = new Set(['X', '2']);
    }
  } else if (code === 'BTTS_YES') {
    c.btts = 'YES';
    c.homeGoals = [1, 99];
    c.awayGoals = [1, 99];
    c.totalGoals = [2, 99];
  } else if (code === 'BTTS_NO') {
    c.btts = 'NO';
  } else if (code === 'HSH_1ST') {
    c.hsh = '1ST';
  } else if (code === 'HSH_2ND') {
    c.hsh = '2ND';
  } else if (code === 'HSH_EQUAL') {
    c.hsh = 'EQUAL';
  } else if (code === '2H_RESULT_HOME') {
    c.secondHalfResult = '1';
  } else if (code === '2H_RESULT_DRAW') {
    c.secondHalfResult = 'X';
  } else if (code === '2H_RESULT_AWAY') {
    c.secondHalfResult = '2';
  } else if (code.startsWith('TOTAL_GOALS_O')) {
    const line = parseSuffixNumericLine(code.replace('TOTAL_GOALS_O', '').replace('_PUSH', '')) ?? 2.5;
    c.totalGoals = [Math.floor(line) + 1, 99];
  } else if (code.startsWith('TOTAL_GOALS_U')) {
    const line = parseSuffixNumericLine(code.replace('TOTAL_GOALS_U', '').replace('_PUSH', '')) ?? 2.5;
    c.totalGoals = [0, Math.floor(line)];
  } else if (code.startsWith('MULTI_GOALS_')) {
    const m = code.match(/^MULTI_GOALS_(\d+)_(\d+)$/);
    if (m) c.totalGoals = [Number(m[1]), Number(m[2])];
  } else if (code.startsWith('TEAM_GOALS_HOME_O')) {
    const line = parseSuffixNumericLine(code.replace('TEAM_GOALS_HOME_O', '')) ?? 0.5;
    const min = Math.floor(line) + 1;
    c.homeGoals = [min, 99];
    c.totalGoals = [min, 99];
  } else if (code.startsWith('TEAM_GOALS_HOME_U')) {
    const line = parseSuffixNumericLine(code.replace('TEAM_GOALS_HOME_U', '')) ?? 1.5;
    c.homeGoals = [0, Math.floor(line)];
  } else if (code.startsWith('TEAM_GOALS_AWAY_O')) {
    const line = parseSuffixNumericLine(code.replace('TEAM_GOALS_AWAY_O', '')) ?? 0.5;
    const min = Math.floor(line) + 1;
    c.awayGoals = [min, 99];
    c.totalGoals = [min, 99];
  } else if (code.startsWith('TEAM_GOALS_AWAY_U')) {
    const line = parseSuffixNumericLine(code.replace('TEAM_GOALS_AWAY_U', '')) ?? 1.5;
    c.awayGoals = [0, Math.floor(line)];
  } else if (code.startsWith('TEAM_MULTI_GOALS_HOME_')) {
    const m = code.match(/^TEAM_MULTI_GOALS_HOME_(\d+)_(\d+)$/);
    if (m) c.homeGoals = [Number(m[1]), Number(m[2])];
  } else if (code.startsWith('TEAM_MULTI_GOALS_AWAY_')) {
    const m = code.match(/^TEAM_MULTI_GOALS_AWAY_(\d+)_(\d+)$/);
    if (m) c.awayGoals = [Number(m[1]), Number(m[2])];
  } else if (code.startsWith('FH_GOALS_O')) {
    const line = parseSuffixNumericLine(code.replace('FH_GOALS_O', '')) ?? 0.5;
    const min = Math.floor(line) + 1;
    c.fhGoals = [min, 99];
    c.totalGoals = [min, 99];
  } else if (code.startsWith('FH_GOALS_U')) {
    const line = parseSuffixNumericLine(code.replace('FH_GOALS_U', '')) ?? 1.5;
    c.fhGoals = [0, Math.floor(line)];
  } else if (code.startsWith('FH_MULTI_GOALS_')) {
    const m = code.match(/^FH_MULTI_GOALS_(\d+)_(\d+)$/);
    if (m) c.fhGoals = [Number(m[1]), Number(m[2])];
  } else if (code.startsWith('CORNERS_O') || code.startsWith('TOTAL_CORNERS_O')) {
    const line = parseSuffixNumericLine(code.replace(/^(?:TOTAL_)?CORNERS_O/, '')) ?? 9.5;
    c.corners = [Math.floor(line) + 1, 99];
  } else if (code.startsWith('CORNERS_U') || code.startsWith('TOTAL_CORNERS_U')) {
    const line = parseSuffixNumericLine(code.replace(/^(?:TOTAL_)?CORNERS_U/, '')) ?? 9.5;
    c.corners = [0, Math.floor(line)];
  } else if (code.startsWith('TEAM_CORNERS_HOME_O')) {
    const line = parseSuffixNumericLine(code.replace('TEAM_CORNERS_HOME_O', '')) ?? 3.5;
    c.homeCorners = [Math.floor(line) + 1, 99];
  } else if (code.startsWith('TEAM_CORNERS_HOME_U')) {
    const line = parseSuffixNumericLine(code.replace('TEAM_CORNERS_HOME_U', '')) ?? 4.5;
    c.homeCorners = [0, Math.floor(line)];
  } else if (code.startsWith('TEAM_CORNERS_AWAY_O')) {
    const line = parseSuffixNumericLine(code.replace('TEAM_CORNERS_AWAY_O', '')) ?? 3.5;
    c.awayCorners = [Math.floor(line) + 1, 99];
  } else if (code.startsWith('TEAM_CORNERS_AWAY_U')) {
    const line = parseSuffixNumericLine(code.replace('TEAM_CORNERS_AWAY_U', '')) ?? 4.5;
    c.awayCorners = [0, Math.floor(line)];
  } else if (code.startsWith('CARDS_O')) {
    const line = parseSuffixNumericLine(code.replace('CARDS_O', '')) ?? 4.5;
    c.cards = [Math.floor(line) + 1, 99];
  } else if (code.startsWith('CARDS_U')) {
    const line = parseSuffixNumericLine(code.replace('CARDS_U', '')) ?? 4.5;
    c.cards = [0, Math.floor(line)];
  }

  return c;
}

function rangesDisjoint(a?: [number, number], b?: [number, number]): boolean {
  if (!a || !b) return false;
  return a[0] > b[1] || b[0] > a[1];
}

export function marketsContradictOnSameMatch(
  codeA: string | null | undefined,
  codeB: string | null | undefined
): boolean {
  if (!codeA || !codeB) return false;
  const normA = codeA.trim().toUpperCase();
  const normB = codeB.trim().toUpperCase();
  if (normA === normB) return false;

  // Draw no bet vs opposite win/draw
  if ((normA === 'DNB_HOME' || normA === 'AH_HOME_P0') && normB === '1X2_DRAW') return true;
  if ((normB === 'DNB_HOME' || normB === 'AH_HOME_P0') && normA === '1X2_DRAW') return true;
  if ((normA === 'DNB_AWAY' || normA === 'AH_AWAY_P0') && normB === '1X2_DRAW') return true;
  if ((normB === 'DNB_AWAY' || normB === 'AH_AWAY_P0') && normA === '1X2_DRAW') return true;

  const a = parseMarketSemanticConstraint(normA);
  const b = parseMarketSemanticConstraint(normB);

  if (a.outcomes && b.outcomes) {
    let overlap = false;
    for (const o of a.outcomes) {
      if (b.outcomes.has(o)) {
        overlap = true;
        break;
      }
    }
    if (!overlap) return true;
  }
  if (a.btts && b.btts && a.btts !== b.btts) return true;
  if (a.hsh && b.hsh && a.hsh !== b.hsh) return true;
  if (a.secondHalfResult && b.secondHalfResult && a.secondHalfResult !== b.secondHalfResult) return true;

  if (rangesDisjoint(a.totalGoals, b.totalGoals)) return true;
  if (rangesDisjoint(a.homeGoals, b.homeGoals)) return true;
  if (rangesDisjoint(a.awayGoals, b.awayGoals)) return true;
  if (rangesDisjoint(a.fhGoals, b.fhGoals)) return true;
  if (rangesDisjoint(a.corners, b.corners)) return true;
  if (rangesDisjoint(a.homeCorners, b.homeCorners)) return true;
  if (rangesDisjoint(a.awayCorners, b.awayCorners)) return true;
  if (rangesDisjoint(a.cards, b.cards)) return true;

  // BTTS Yes vs Draw+0 goals or team 0 goals
  if (a.btts === 'YES' && b.totalGoals && b.totalGoals[1] < 2) return true;
  if (b.btts === 'YES' && a.totalGoals && a.totalGoals[1] < 2) return true;

  return false;
}

export interface EffectiveLegView {
  legId: string;
  isSwapped: boolean;
  isRemoved: boolean;
  active: boolean;
  swappedAlt: Stage2AlternativeSuggestion | null;
  fixtureId: string | null;
  homeTeam: string;
  awayTeam: string;
  matchLabel: string;
  league: string;
  competitionId: string | null;
  competitionCode: string | null;
  kickoffTime: string | null;
  marketCode: string | null;
  marketFamily: string;
  canonicalLabel: string;
  selection: string;
  line: number | null;
  odds: number | null;
  hasRealPrice: boolean;
  priceLabel: string;
  calibratedProbability: number | null;
  baseRate: number | null;
  lift: number | null;
  tier: 'HIGH' | 'MEDIUM' | 'LOW' | null;
  breakEvenOdds: number | null;
  breakEvenProbability: number | null;
  ev: number | null;
  verdict: SlipLegVerdict;
  verdictLabel: string;
  reason: string;
}

function getLegacyToggleAlternative(
  leg: Stage2LegAnalysis,
  toggles: Stage2SuggestionToggleMap,
  swapsByLegId?: Stage2SwapSelectionMap,
  explicitSwapsOnly = false
): Stage2AlternativeSuggestion | null {
  if (swapsByLegId && swapsByLegId[leg.legId]) {
    return swapsByLegId[leg.legId];
  }
  if (explicitSwapsOnly) {
    return null;
  }
  const toggleOn = Boolean(toggles[leg.legId]);
  if (leg.verdict === 'CHANGE' && leg.alternative && leg.alternative.hasRealPrice && toggleOn) {
    return leg.alternative;
  }
  return null;
}

export function computeEffectiveLegStates(params: {
  legs: Stage2LegAnalysis[];
  toggles: Stage2SuggestionToggleMap;
  swapsByLegId?: Stage2SwapSelectionMap;
  explicitSwapsOnly?: boolean;
}): {
  items: EffectiveLegView[];
  counts: Stage2AnalysisCounts;
} {
  const { legs, toggles, swapsByLegId, explicitSwapsOnly = false } = params;
  const cfg = SLIP_SCANNER_STAGE2_CONFIG;

  const baseItems: EffectiveLegView[] = legs.map((leg) => {
    const swappedAlt = getLegacyToggleAlternative(leg, toggles, swapsByLegId, explicitSwapsOnly);
    const toggleOn = Boolean(toggles[leg.legId]);
    const isRemoved =
      !swappedAlt &&
      leg.verdict !== 'CANT_ANALYSE' &&
      (explicitSwapsOnly || !(leg.verdict === 'CHANGE' && leg.alternative && leg.alternative.hasRealPrice)) &&
      toggleOn;

    if (swappedAlt) {
      const prob = swappedAlt.calibratedProbability;
      const odds = swappedAlt.hasRealPrice ? swappedAlt.odds : null;
      const beProb =
        odds !== null && odds > 1 ? Number((1 / odds).toFixed(4)) : null;
      const beOdds = roundOdds(1 / Math.max(0.05, prob));
      const swapAware = buildMarketAwareSlipLegVerdict({
        slipOdds: swappedAlt.hasRealPrice ? odds : null,
        modelProbability: prob,
        totalSlipLegs: legs.length,
      });
      const verdict: SlipLegVerdict =
        !swappedAlt.hasRealPrice
          ? prob < cfg.minProbability
            ? 'REMOVE'
            : prob >= cfg.keepMinProbability && swappedAlt.lift >= cfg.keepMinLift
            ? 'KEEP'
            : 'CHANGE'
          : swapAware.verdict;
      const reason = cleanDisplayText(swapAware.shortReason);

      return {
        legId: leg.legId,
        isSwapped: true,
        isRemoved: false,
        active: true,
        swappedAlt,
        fixtureId: swappedAlt.fixtureId || null,
        homeTeam: getTeamName(swappedAlt.homeTeam, ''),
        awayTeam: getTeamName(swappedAlt.awayTeam, ''),
        matchLabel: cleanDisplayText(swappedAlt.matchLabel),
        league: cleanDisplayText(swappedAlt.league),
        competitionId: swappedAlt.competitionId,
        competitionCode: swappedAlt.competitionCode,
        kickoffTime: swappedAlt.kickoffTime,
        marketCode: swappedAlt.marketCode,
        marketFamily: swappedAlt.marketFamily,
        canonicalLabel: cleanDisplayText(swappedAlt.marketName),
        selection: cleanDisplayText(swappedAlt.selection),
        line: swappedAlt.line,
        odds,
        hasRealPrice: swappedAlt.hasRealPrice,
        priceLabel: cleanDisplayText(swappedAlt.priceLabel),
        calibratedProbability: prob,
        baseRate: swappedAlt.baseRate,
        lift: swappedAlt.lift,
        tier: swappedAlt.tier,
        breakEvenOdds: swappedAlt.hasRealPrice ? beOdds : null,
        breakEvenProbability: beProb,
        ev: swappedAlt.ev,
        verdict,
        verdictLabel: verdict === 'KEEP' ? 'Keep' : verdict === 'REMOVE' ? 'Remove' : 'Risky',
        reason,
      };
    }

    return {
      legId: leg.legId,
      isSwapped: false,
      isRemoved,
      active: !isRemoved,
      swappedAlt: null,
      fixtureId: leg.fixtureId ?? null,
      homeTeam: getTeamName(leg.homeTeam, ''),
      awayTeam: getTeamName(leg.awayTeam, ''),
      matchLabel: cleanDisplayText(`${getTeamName(leg.homeTeam)} vs ${getTeamName(leg.awayTeam)}`),
      league: cleanDisplayText(leg.league),
      competitionId: leg.competitionId,
      competitionCode: leg.competitionCode,
      kickoffTime: leg.kickoffTime,
      marketCode: leg.marketCode,
      marketFamily: leg.marketFamily,
      canonicalLabel: cleanDisplayText(leg.canonicalLabel),
      selection: cleanDisplayText(leg.selection),
      line: leg.line,
      odds: leg.slipOdds,
      hasRealPrice: leg.slipOdds !== null,
      priceLabel: leg.slipOdds !== null ? 'Slip odds' : 'No price',
      calibratedProbability: leg.calibratedProbability,
      baseRate: leg.baseRate,
      lift: leg.lift,
      tier: leg.tier,
      breakEvenOdds: leg.breakEvenOdds,
      breakEvenProbability: leg.breakEvenProbability ?? null,
      ev: leg.ev,
      verdict: leg.verdict,
      verdictLabel: leg.verdictLabel,
      reason: cleanDisplayText(leg.reason),
    };
  });

  // Re-check same-match conflicts across active swapped items (if two active legs share matchLabel + kickoffTime)
  for (let i = 0; i < baseItems.length; i++) {
    const item = baseItems[i];
    if (!item.active || !item.isSwapped || !item.marketCode) continue;
    for (let j = 0; j < baseItems.length; j++) {
      if (i === j) continue;
      const other = baseItems[j];
      if (!other.active || !other.marketCode) continue;
      const sameFixture =
        (item.fixtureId && other.fixtureId && item.fixtureId === other.fixtureId) ||
        (item.matchLabel.toLowerCase() === other.matchLabel.toLowerCase() &&
          String(item.kickoffTime || '').slice(0, 10) === String(other.kickoffTime || '').slice(0, 10));
      if (!sameFixture) continue;
      if (marketsContradictOnSameMatch(item.marketCode, other.marketCode)) {
        item.verdict = 'REMOVE';
        item.verdictLabel = 'Remove';
        item.reason = cleanDisplayText(
          `Conflicts with ${other.selection} on the same match.`
        );
        break;
      }
    }
  }

  const counts: Stage2AnalysisCounts = {
    total: baseItems.length,
    analysed: baseItems.filter((l) => l.calibratedProbability !== null).length,
    keep: baseItems.filter((l) => l.verdict === 'KEEP').length,
    remove: baseItems.filter((l) => l.verdict === 'REMOVE').length,
    change: baseItems.filter((l) => l.verdict === 'CHANGE').length,
    cantAnalyse: baseItems.filter((l) => l.verdict === 'CANT_ANALYSE').length,
    abstained: legs.filter((l, idx) => !baseItems[idx]?.isSwapped && l.abstained).length,
  };

  return { items: baseItems, counts };
}

export function buildImprovedSlipDiffLines(params: {
  legs: Stage2LegAnalysis[];
  toggles: Stage2SuggestionToggleMap;
  swapsByLegId?: Stage2SwapSelectionMap;
  explicitSwapsOnly?: boolean;
}): string[] {
  const { legs, toggles, swapsByLegId, explicitSwapsOnly = false } = params;
  const diffs: string[] = [];

  for (const leg of legs) {
    const swappedAlt = getLegacyToggleAlternative(leg, toggles, swapsByLegId, explicitSwapsOnly);
    const toggleOn = Boolean(toggles[leg.legId]);
    if (swappedAlt) {
      const oldSel = cleanDisplayText(leg.selection);
      const newSel = cleanDisplayText(swappedAlt.selection);
      const matchChanged =
        cleanDisplayText(`${leg.homeTeam} vs ${leg.awayTeam}`).toLowerCase() !==
        cleanDisplayText(swappedAlt.matchLabel).toLowerCase();
      const targetText = matchChanged
        ? `${newSel} (${cleanDisplayText(swappedAlt.matchLabel)})`
        : newSel;
      if (swappedAlt.hasRealPrice && swappedAlt.odds !== null) {
        const oldOddsStr = leg.slipOdds !== null ? leg.slipOdds.toFixed(2) : 'N/A';
        diffs.push(
          cleanDisplayText(
            `Replaced ${oldSel} with ${targetText}, odds ${oldOddsStr} to ${swappedAlt.odds.toFixed(2)}`
          )
        );
      } else {
        diffs.push(
          cleanDisplayText(`Replaced ${oldSel} with ${targetText} (probability only, no price)`)
        );
      }
      continue;
    }

    const isRemoved =
      leg.verdict !== 'CANT_ANALYSE' &&
      (explicitSwapsOnly || !(leg.verdict === 'CHANGE' && leg.alternative && leg.alternative.hasRealPrice)) &&
      toggleOn;
    if (isRemoved) {
      diffs.push(cleanDisplayText(`Removed ${leg.selection}`));
    }
  }

  return diffs;
}

export function differsFromCurrentSlip(
  candidate: Stage2SlipSummaryMetrics,
  current: Stage2SlipSummaryMetrics,
  swapsByLegId?: Stage2SwapSelectionMap
): boolean {
  if (swapsByLegId && Object.keys(swapsByLegId).length > 0) {
    return true;
  }
  if (candidate.droppedLegIds.length > 0 || candidate.swappedLegIds.length > 0) {
    return true;
  }
  if (candidate.legsCount !== current.legsCount) return true;
  return candidate.includedLegIds.join(',') !== current.includedLegIds.join(',');
}

interface EffectiveLegEntry {
  leg: Stage2LegAnalysis;
  useAlternative: boolean;
  swappedAlt: Stage2AlternativeSuggestion | null;
  odds: number | null;
  hasRealPrice: boolean;
  calibratedProbability: number | null;
  selectionLabel: string;
  matchLabel: string;
  homeTeam: string;
  awayTeam: string;
  competitionId: string;
  competitionCode: string;
  league: string;
  kickoffTime: string;
  marketCode: string;
  tier: 'HIGH' | 'MEDIUM';
  isThinHistory: boolean;
  sampleMatchesCount: number;
  teamNewsPending: boolean;
}

function toCalibrationCandidateLeg(entry: EffectiveLegEntry): SlipCandidateLeg | null {
  if (entry.calibratedProbability === null || !Number.isFinite(entry.calibratedProbability)) {
    return null;
  }
  return {
    matchId: `${entry.homeTeam}_${entry.awayTeam}_${entry.kickoffTime || entry.leg.legId}`,
    sport: 'football',
    matchLabel: entry.matchLabel,
    homeTeamId: entry.homeTeam.toLowerCase(),
    awayTeamId: entry.awayTeam.toLowerCase(),
    homeTeamName: entry.homeTeam,
    awayTeamName: entry.awayTeam,
    competitionId: entry.competitionId || entry.competitionCode || entry.league || 'football',
    competitionCode: entry.competitionCode || entry.league || 'FB',
    competitionName: entry.league || entry.competitionCode || 'Football',
    kickoffTime: entry.kickoffTime || '',
    marketCode: entry.marketCode,
    marketGroup: 'total_goals',
    marketScope: 'Full match',
    marketName: entry.leg.canonicalLabel || entry.leg.rawMarketText || 'Market',
    selection: entry.selectionLabel,
    line: entry.swappedAlt ? entry.swappedAlt.line : entry.leg.line,
    decimalOdds: entry.odds ?? 0,
    oddsSourceType: entry.hasRealPrice ? 'real_bookmaker' : 'model_fair',
    bookmakerName: entry.swappedAlt ? entry.swappedAlt.priceLabel : 'Slip odds',
    observedAt: null,
    priceAgeMinutes: null,
    priceAgeLabel: entry.hasRealPrice ? 'User slip odds' : 'probability only, no price',
    calibratedProbability: entry.calibratedProbability,
    impliedProbability: null,
    marketEdge: null,
    expectedValue: null,
    confidenceTier: entry.tier,
    isTopPick: false,
    isExperimental: false,
    isBold: entry.calibratedProbability < 0.6,
    sampleMatchesCount: entry.sampleMatchesCount,
    isThinHistory: entry.isThinHistory,
    highUncertainty: entry.leg.dataQualityScore !== null ? entry.leg.dataQualityScore < 0.72 : false,
    teamNewsLowered: entry.teamNewsPending,
    teamNewsNote: entry.teamNewsPending ? 'Team news pending' : null,
    oneLineWhy: '',
    bookmakerQuotes: [],
    bestQuoteApplied: false,
  };
}

export function recomputeSlipSummaryFromToggles(params: {
  variant: 'current' | 'safer' | 'balanced' | 'custom';
  title: string;
  subtitle: string;
  legs: Stage2LegAnalysis[];
  toggles: Stage2SuggestionToggleMap;
  swapsByLegId?: Stage2SwapSelectionMap;
  explicitSwapsOnly?: boolean;
  calibrationRows: Stage2CalibrationRowCompact[];
  baselineHitChancePct?: number | null;
}): Stage2SlipSummaryMetrics {
  const {
    variant,
    title,
    subtitle,
    legs,
    toggles,
    swapsByLegId,
    explicitSwapsOnly = false,
    calibrationRows,
    baselineHitChancePct,
  } = params;

  const includedEntries: EffectiveLegEntry[] = [];
  const includedLegIds: string[] = [];
  const droppedLegIds: string[] = [];
  const swappedLegIds: string[] = [];

  for (const leg of legs) {
    const swappedAlt = getLegacyToggleAlternative(leg, toggles, swapsByLegId, explicitSwapsOnly);
    const toggleOn = Boolean(toggles[leg.legId]);

    if (swappedAlt) {
      swappedLegIds.push(leg.legId);
      includedLegIds.push(leg.legId);
      includedEntries.push({
        leg,
        useAlternative: true,
        swappedAlt,
        odds: swappedAlt.hasRealPrice ? swappedAlt.odds : null,
        hasRealPrice: swappedAlt.hasRealPrice,
        calibratedProbability: swappedAlt.calibratedProbability,
        selectionLabel: swappedAlt.selection,
        matchLabel: cleanDisplayText(swappedAlt.matchLabel),
        homeTeam: getTeamName(swappedAlt.homeTeam, ''),
        awayTeam: getTeamName(swappedAlt.awayTeam, ''),
        competitionId: swappedAlt.competitionId || swappedAlt.competitionCode || swappedAlt.league,
        competitionCode: swappedAlt.competitionCode || leg.competitionCode || 'FB',
        league: cleanDisplayText(swappedAlt.league),
        kickoffTime: swappedAlt.kickoffTime || leg.kickoffTime || '',
        marketCode: swappedAlt.marketCode,
        tier: swappedAlt.tier === 'HIGH' ? 'HIGH' : 'MEDIUM',
        isThinHistory: swappedAlt.kind === 'same_match' ? leg.isThinHistory : false,
        sampleMatchesCount: swappedAlt.kind === 'same_match' ? leg.sampleMatchesCount ?? 15 : 15,
        teamNewsPending: swappedAlt.kind === 'same_match' ? leg.teamNewsPending : false,
      });
      continue;
    }

    if (
      leg.verdict !== 'CANT_ANALYSE' &&
      (explicitSwapsOnly || !(leg.verdict === 'CHANGE' && leg.alternative && leg.alternative.hasRealPrice)) &&
      toggleOn
    ) {
      droppedLegIds.push(leg.legId);
      continue;
    }

    includedLegIds.push(leg.legId);
    includedEntries.push({
      leg,
      useAlternative: false,
      swappedAlt: null,
      odds: leg.slipOdds,
      hasRealPrice: leg.slipOdds !== null,
      calibratedProbability: leg.calibratedProbability,
      selectionLabel: leg.selection,
      matchLabel: cleanDisplayText(`${getTeamName(leg.homeTeam)} vs ${getTeamName(leg.awayTeam)}`),
      homeTeam: getTeamName(leg.homeTeam, ''),
      awayTeam: getTeamName(leg.awayTeam, ''),
      competitionId: leg.competitionId || leg.competitionCode || leg.league || 'football',
      competitionCode: leg.competitionCode || leg.league || 'FB',
      league: cleanDisplayText(leg.league),
      kickoffTime: leg.kickoffTime || '',
      marketCode: leg.marketCode || 'UNKNOWN',
      tier: leg.tier === 'HIGH' ? 'HIGH' : 'MEDIUM',
      isThinHistory: leg.isThinHistory,
      sampleMatchesCount: leg.sampleMatchesCount ?? 15,
      teamNewsPending: leg.teamNewsPending,
    });
  }

  const unpricedLegsCount = includedEntries.filter((e) => e.odds === null).length;
  const combinedOdds =
    unpricedLegsCount > 0 ? null : computeProductOdds(includedEntries.map((e) => e.odds));
  const modelFairLegsCount = 0;
  const combinedOddsIsEstimate = false;

  const candidateLegs = includedEntries
    .map(toCalibrationCandidateLeg)
    .filter((c): c is SlipCandidateLeg => c !== null);

  const unanalysedLegsCount = includedEntries.filter(
    (e) => e.calibratedProbability === null
  ).length;

  let rawJointProbability: number | null = null;
  let rawJointPct: number | null = null;
  let estimatedHitChance: number | null = null;
  let estimatedHitChancePct: number | null = null;
  let calibrationStatus: 'calibrated' | 'uncalibrated_small_sample' = 'uncalibrated_small_sample';
  let calibrationFactor = 1.0;
  let penaltiesApplied: string[] = [];

  if (candidateLegs.length > 0) {
    const cal = computeCalibratedSlipProbabilityFromRows(candidateLegs, calibrationRows);
    rawJointProbability = cal.rawJointProbability;
    rawJointPct = Math.round(cal.rawJointProbability * 1000) / 10;
    estimatedHitChance = cal.calibratedProbability;
    estimatedHitChancePct = Math.round(cal.calibratedProbability * 1000) / 10;
    calibrationStatus = cal.calibrationStatus === 'calibrated' ? 'calibrated' : 'uncalibrated_small_sample';
    calibrationFactor = cal.calibrationFactor;
    penaltiesApplied = cal.penaltiesApplied.map((p) => cleanDisplayText(p));
  }

  const pricedEntries = includedEntries.filter(
    (e) => typeof e.odds === 'number' && Number.isFinite(e.odds) && e.odds > 1.01
  );
  let marketJointHitChancePct: number | null = null;
  let marketRawHitChancePct: number | null = null;
  if (includedEntries.length > 0 && pricedEntries.length === includedEntries.length) {
    let prodDemargined = 1;
    let prodRaw = 1;
    for (const e of pricedEntries) {
      const dv = demarginOdds(e.odds as number);
      prodDemargined *= dv.demargined;
      prodRaw *= dv.rawImplied;
    }
    marketJointHitChancePct = Math.round(prodDemargined * 1000) / 10;
    marketRawHitChancePct = Math.round(prodRaw * 1000) / 10;
  }

  const breakEvenPct = computeBreakEvenPct(combinedOdds);
  const modelHitTone = getModelHitTone(
    marketJointHitChancePct ?? estimatedHitChancePct,
    breakEvenPct
  );
  const adjustmentNote =
    rawJointPct !== null &&
    estimatedHitChancePct !== null &&
    Math.abs(rawJointPct - estimatedHitChancePct) >= 0.1
      ? 'Adjusted for correlation and uncertainty'
      : null;

  const hitChanceDeltaPctPoints =
    typeof baselineHitChancePct === 'number' &&
    Number.isFinite(baselineHitChancePct) &&
    estimatedHitChancePct !== null
      ? Math.round((estimatedHitChancePct - baselineHitChancePct) * 10) / 10
      : null;

  const weakestLegs: Stage2WeakestLegInfo[] = includedEntries
    .filter((e) => e.calibratedProbability !== null)
    .sort((a, b) => (a.calibratedProbability ?? 1) - (b.calibratedProbability ?? 1))
    .slice(0, candidateLegs.length >= 3 ? 2 : 1)
    .map((e) => ({
      legId: e.leg.legId,
      matchLabel: e.matchLabel,
      selection: cleanDisplayText(e.selectionLabel),
      calibratedProbability: e.calibratedProbability as number,
    }));

  const resolvedSubtitle =
    unanalysedLegsCount > 0 && candidateLegs.length > 0
      ? cleanDisplayText(
          `${subtitle} · Hit chance covers ${candidateLegs.length} analysed ${
            candidateLegs.length === 1 ? 'leg' : 'legs'
          }; ${unanalysedLegsCount} ${unanalysedLegsCount === 1 ? 'leg' : 'legs'} could not be analysed`
        )
      : cleanDisplayText(subtitle);

  return {
    variant,
    title: cleanDisplayText(title),
    subtitle: resolvedSubtitle,
    legsCount: includedEntries.length,
    analysedLegsCount: candidateLegs.length,
    unanalysedLegsCount,
    includedLegIds,
    droppedLegIds,
    swappedLegIds,
    combinedOdds,
    combinedOddsIsEstimate,
    modelFairLegsCount,
    unpricedLegsCount,
    rawJointProbability,
    rawJointPct,
    estimatedHitChance,
    estimatedHitChancePct,
    marketJointHitChancePct,
    marketRawHitChancePct,
    breakEvenPct,
    modelHitTone,
    adjustmentNote,
    hitChanceDeltaPctPoints,
    calibrationStatus,
    calibrationFactor,
    penaltiesApplied,
    weakestLegs,
    honestNotice: HONEST_SLIP_NOTICE,
    responsibleFooter: RESPONSIBLE_GAMBLING_LINE,
  };
}

export function buildConfirmedLegsFromToggles(
  analysis: {
    legs: Stage2LegAnalysis[];
  },
  confirmedLegsById: Map<string, ConfirmedScannedSlipLeg>,
  toggles: Stage2SuggestionToggleMap,
  swapsByLegId?: Stage2SwapSelectionMap,
  explicitSwapsOnly = false
): ConfirmedScannedSlipLeg[] {
  const out: ConfirmedScannedSlipLeg[] = [];
  for (const leg of analysis.legs) {
    const swappedAlt = getLegacyToggleAlternative(leg, toggles, swapsByLegId, explicitSwapsOnly);
    const toggleOn = Boolean(toggles[leg.legId]);
    const base = confirmedLegsById.get(leg.legId);

    if (swappedAlt) {
      out.push({
        id: leg.legId,
        homeTeam: swappedAlt.homeTeam,
        awayTeam: swappedAlt.awayTeam,
        league: swappedAlt.league,
        kickoffDateTime: swappedAlt.kickoffTime || base?.kickoffDateTime || '',
        rawMarketText: swappedAlt.marketName,
        selection: swappedAlt.selection,
        line: swappedAlt.line,
        odds: swappedAlt.hasRealPrice ? swappedAlt.odds : null,
        marketCode: swappedAlt.marketCode,
        marketFamily: swappedAlt.marketFamily,
        canonicalLabel: swappedAlt.marketName,
        marketStatus: 'mapped',
        matchStatus: 'matched',
        matchConfidence: 1,
        matchedFixtureId: swappedAlt.fixtureId || base?.matchedFixtureId || null,
        matchedCompetitionCode: swappedAlt.competitionCode ?? leg.competitionCode,
        matchedKickoffTime: swappedAlt.kickoffTime ?? leg.kickoffTime,
      });
      continue;
    }

    if (
      leg.verdict !== 'CANT_ANALYSE' &&
      (explicitSwapsOnly || !(leg.verdict === 'CHANGE' && leg.alternative && leg.alternative.hasRealPrice)) &&
      toggleOn
    ) {
      continue;
    }
    if (base) {
      out.push(base);
    } else {
      out.push({
        id: leg.legId,
        homeTeam: leg.homeTeam,
        awayTeam: leg.awayTeam,
        league: leg.league,
        kickoffDateTime: leg.kickoffTime || '',
        rawMarketText: leg.rawMarketText,
        selection: leg.selection,
        line: leg.line,
        odds: leg.slipOdds,
        marketCode: leg.marketCode,
        marketFamily: leg.marketFamily,
        canonicalLabel: leg.canonicalLabel,
        marketStatus: leg.isUnsupportedOrUncovered ? 'unsupported' : 'mapped',
        matchStatus: leg.alreadyStarted ? 'already_started_or_finished' : 'matched',
        matchConfidence: 1,
        matchedFixtureId: null,
        matchedCompetitionCode: leg.competitionCode,
        matchedKickoffTime: leg.kickoffTime,
      });
    }
  }
  return out;
}

export function formatImprovedSlipAsText(params: {
  summary: Stage2SlipSummaryMetrics;
  legs: Stage2LegAnalysis[];
  toggles: Stage2SuggestionToggleMap;
  swapsByLegId?: Stage2SwapSelectionMap;
  explicitSwapsOnly?: boolean;
  bookmakerName?: string | null;
}): string {
  const { summary, legs, toggles, swapsByLegId, explicitSwapsOnly = false, bookmakerName } = params;
  const lines: string[] = [];
  const headerPrefix = bookmakerName ? `${cleanDisplayText(bookmakerName)} · ` : '';
  lines.push(`${headerPrefix}${summary.title}`);
  lines.push(
    `Legs: ${summary.legsCount} | Combined odds: ${
      summary.combinedOdds !== null ? summary.combinedOdds.toFixed(2) : 'N/A'
    } | Estimated hit chance: ${
      summary.estimatedHitChancePct !== null ? `${summary.estimatedHitChancePct.toFixed(1)}%` : 'N/A'
    }`
  );
  lines.push('');

  let legNum = 0;
  for (const leg of legs) {
    const swappedAlt = getLegacyToggleAlternative(leg, toggles, swapsByLegId, explicitSwapsOnly);
    const toggleOn = Boolean(toggles[leg.legId]);
    if (
      !swappedAlt &&
      leg.verdict !== 'CANT_ANALYSE' &&
      (explicitSwapsOnly || !(leg.verdict === 'CHANGE' && leg.alternative && leg.alternative.hasRealPrice)) &&
      toggleOn
    ) {
      continue;
    }

    legNum++;
    if (swappedAlt) {
      const priceText =
        swappedAlt.hasRealPrice && swappedAlt.odds !== null
          ? `${swappedAlt.odds.toFixed(2)} (${cleanDisplayText(swappedAlt.priceLabel)})`
          : 'probability only, no price';
      lines.push(
        `${legNum}. ${cleanDisplayText(swappedAlt.matchLabel)} | ${cleanDisplayText(
          swappedAlt.selection
        )} | ${(swappedAlt.calibratedProbability * 100).toFixed(1)}% | ${priceText}`
      );
    } else {
      const oddsStr = leg.slipOdds !== null ? leg.slipOdds.toFixed(2) : 'N/A';
      const probStr =
        leg.calibratedProbability !== null
          ? `${(leg.calibratedProbability * 100).toFixed(1)}%`
          : "Can't analyse";
      lines.push(
        `${legNum}. ${getTeamName(leg.homeTeam)} vs ${getTeamName(leg.awayTeam)} | ${cleanDisplayText(
          leg.selection
        )} | ${probStr} | ${oddsStr}`
      );
    }
  }

  lines.push('');
  lines.push(`${HONEST_SLIP_NOTICE}. ${RESPONSIBLE_GAMBLING_LINE}`);
  return lines.join('\n');
}
