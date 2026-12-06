/**
 * PHASE 4 (Staged Promotion + Automatic Rollback):
 * Per-market-family promotion loop replacing the single 100-pick global switch.
 *
 * Promotion rule (per market family):
 *  (a) Out-of-sample backtest Brier gain > 0 with 95% bootstrap CI strictly above 0.
 *  (b) At least 40 settled paired shadow picks in that family with new engine Brier <= v2.5 Brier.
 *
 * Automatic rollback rule (per promoted LIVE family):
 *  Compare rolling 50 settled paired picks (new live engine vs v2.5 shadow).
 *  If new engine Brier is worse by > ROLLBACK_BRIER_MARGIN (0.005), revert that family
 *  to v2.5 automatically and emit an alert for /admin and /admin/model-audit.
 *
 * Zero fake data: backtest CIs come strictly from stackerArtifacts.json.
 */
import type { ConfidenceTier } from '@/types';
import { persistenceBackendInfo, supabase } from '@/lib/supabase/client';
import { serverCache } from '@/lib/cache/serverCache';
import artifacts from './stackerArtifacts.json';
import pooledRecal from './pooledRecalibration.json';

export const PROMOTION_MIN_SHADOW_SETTLED = 40;
export const ROLLBACK_WINDOW_SIZE = 50;
export const ROLLBACK_BRIER_MARGIN = 0.005;
export const SHADOW_RETENTION_DAYS = 120;
/** ~110 bytes row + ~90 bytes index overhead = ~200 bytes/row; 1,500 fixtures/mo x 2 engines = ~0.60 MB/mo */
export const ESTIMATED_SHADOW_BYTES_PER_ROW = 200;
export const ESTIMATED_SHADOW_MB_PER_MONTH = 0.6;

export type PromotionFamilyKey =
  | 'result'
  | 'double_chance'
  | 'handicap'
  | 'goals'
  | 'team_goals'
  | 'btts'
  | 'corners'
  | 'cards'
  | 'half_markets';

export type FamilyPromotionStatus = 'SHADOW' | 'LIVE' | 'ROLLED_BACK';

export interface FamilyBacktestGate {
  family: PromotionFamilyKey;
  label: string;
  markets: string[];
  n: number;
  brierGain: number;
  ciLo: number;
  ciHi: number;
  passesBacktestGate: boolean;
  note: string;
}

export interface FamilyPromotionState {
  family: PromotionFamilyKey;
  label: string;
  status: FamilyPromotionStatus;
  statusLabel: string;
  activeEngine: 'v2.5' | 'stacked';
  backtest: FamilyBacktestGate;
  shadowSettledCount: number;
  minShadowRequired: number;
  shadowCurrentBrier: number | null;
  shadowNewBrier: number | null;
  shadowBrierDiff: number | null; // positive => new engine is better (lower Brier)
  rollingWindowCount: number;
  rollingWindowSize: number;
  rollingOldBrier: number | null;
  rollingNewBrier: number | null;
  rollingBrierDegradation: number | null; // new - old; > ROLLBACK_BRIER_MARGIN triggers rollback
  promotedAt: string | null;
  rolledBackAt: string | null;
  rollbackReason: string | null;
}

export interface FamilyRollbackAlert {
  family: PromotionFamilyKey;
  label: string;
  rolledBackAt: string;
  rollingWindowCount: number;
  oldBrier: number;
  newBrier: number;
  degradation: number;
  margin: number;
  message: string;
}

export interface ShadowPickRecord {
  fixtureId: string;
  league: string;
  recordedAt: string;
  /** Optional explicit family override; inferred from shadowPick/currentPick marketCode if omitted */
  family?: PromotionFamilyKey;
  /** Which engine served the live user pick when logged */
  servedBy?: 'v2.5' | 'stacked';
  currentPick: {
    marketCode: string;
    probability: number;
    tier: ConfidenceTier;
    marketProbability?: number | null;
    price?: number | null;
  } | null;
  shadowPick: {
    marketCode: string;
    probability: number;
    tier: ConfidenceTier | 'ABSTAIN';
    checksPassed: number;
    marketProbability?: number | null;
    price?: number | null;
  } | null;
  settled?: {
    settledAt: string;
    currentOutcome?: number; // 1 = won, 0 = lost, 0.75/0.5/0.25 for AH
    shadowOutcome?: number;
  };
}

export interface LiveSegmentHealth {
  segmentKey: string; // MARKET|LEAGUE
  marketCode: string;
  league: string;
  n: number;
  meanPredicted: number;
  actualHitRate: number;
  gap: number; // predicted - actual
  status: 'HEALTHY' | 'DOWNGRADED';
  downgradeNote?: string;
}

export interface ImmediateGuardrailsStatus {
  underdogRecalibration: boolean;
  diversityCaps: boolean;
  abstainRule: boolean;
  checksPassedText: boolean;
  summary: string;
}

export interface ShadowComparisonSummary {
  mode: 'STAGED_LIVE' | 'SHADOW_ONLY';
  liveFamiliesCount: number;
  rolledBackFamiliesCount: number;
  totalFixturesLogged: number;
  settledPairs: number;
  currentEngine: {
    picks: number;
    hitRate: number | null;
    brier: number | null;
    tierMix: Record<string, number>;
  };
  shadowEngine: {
    picks: number;
    abstains: number;
    hitRate: number | null;
    brier: number | null;
    tierMix: Record<string, number>;
  };
  brierDiffCurrentMinusShadow: number | null;
  promotionRequirement: string;
  rollbackRule: string;
  families: FamilyPromotionState[];
  rollbackAlerts: FamilyRollbackAlert[];
  immediateGuardrails: ImmediateGuardrailsStatus;
  flaggedSegments: LiveSegmentHealth[];
  storageSource?: 'supabase' | 'memory';
  estimatedMbPerMonth?: number;
  recentRows?: Array<{
    fixture_id: string;
    market: string;
    engine_version: string;
    probability: number;
    is_pick: boolean;
    tier: string;
    checks_passed: number | null;
    market_probability: number | null;
    price: number | null;
    outcome: number | null;
    created_at: string;
  }>;
}

export const IMMEDIATE_GUARDRAILS: ImmediateGuardrailsStatus = {
  underdogRecalibration: true,
  diversityCaps: true,
  abstainRule: true,
  checksPassedText: true,
  summary:
    'Active now: underdog recalibration, slate diversity caps (max 30% single market, max 2 per league), abstain rule, and checks passed text.',
};

export function resolvePromotionFamily(marketCode: string): PromotionFamilyKey {
  const c = String(marketCode || '').toUpperCase();
  if (c.startsWith('CORNERS_')) return 'corners';
  if (c.startsWith('CARDS_') || c.startsWith('BOOKINGS_')) return 'cards';
  if (c.startsWith('BTTS_') || c.startsWith('COMBO_BTTS_')) return 'btts';
  if (c.startsWith('FH_') || c.startsWith('2H_') || c.startsWith('GIBH_') || c.startsWith('HSH_')) {
    return 'half_markets';
  }
  if (c.startsWith('TEAM_GOALS_') || c.startsWith('TEAM_HOME_') || c.startsWith('TEAM_AWAY_') || c.startsWith('ANY_TEAM_')) {
    return 'team_goals';
  }
  if (c.startsWith('AH_')) return 'handicap';
  if (c.startsWith('DC_')) return 'double_chance';
  if (c.startsWith('TOTAL_GOALS_') || c.startsWith('O15') || c.startsWith('O25') || c.startsWith('O35') || c.startsWith('U25')) {
    return 'goals';
  }
  return 'result';
}

const FAMILY_META: Array<{ family: PromotionFamilyKey; label: string; markets: string[] }> = [
  { family: 'result', label: 'Match result (1X2)', markets: ['1X2_HOME', '1X2_AWAY'] },
  { family: 'double_chance', label: 'Double chance', markets: ['DC_1X', 'DC_X2'] },
  { family: 'handicap', label: 'Asian handicap', markets: ['AH_HOME'] },
  { family: 'goals', label: 'Goals totals', markets: ['O25_GOALS'] },
  { family: 'team_goals', label: 'Team goals', markets: ['TEAM_HOME_O15'] },
  { family: 'btts', label: 'Both teams to score', markets: ['BTTS_YES'] },
  { family: 'corners', label: 'Corners', markets: ['CORNERS_O95', 'CORNERS_1X2_HOME'] },
  { family: 'cards', label: 'Cards and bookings', markets: ['CARDS_O35'] },
  { family: 'half_markets', label: 'Half markets', markets: ['FH_GOALS_O05', 'GIBH_YES'] },
];

type ComparisonRow = {
  market: string;
  n: number;
  current: { brier: number };
  stackNoMkt: { brier: number };
  stackBeatsCurCI?: number[];
};

function buildBacktestGates(): Record<PromotionFamilyKey, FamilyBacktestGate> {
  const rows = (artifacts.comparison as ComparisonRow[]) ?? [];
  const byMarket = new Map(rows.map((r) => [r.market.toUpperCase(), r]));
  const out = {} as Record<PromotionFamilyKey, FamilyBacktestGate>;

  for (const meta of FAMILY_META) {
    const matched = meta.markets
      .map((m) => byMarket.get(m))
      .filter((r): r is ComparisonRow => Boolean(r));
    if (matched.length === 0) {
      out[meta.family] = {
        family: meta.family,
        label: meta.label,
        markets: meta.markets,
        n: 0,
        brierGain: 0,
        ciLo: 0,
        ciHi: 0,
        passesBacktestGate: false,
        note: 'No backtest rows found',
      };
      continue;
    }

    const avgGain =
      matched.reduce((s, r) => s + (r.current.brier - r.stackNoMkt.brier), 0) / matched.length;
    // Conservative family gate: require EVERY representative market in the family to clear CI > 0
    const minCiLo = Math.min(...matched.map((r) => r.stackBeatsCurCI?.[0] ?? -1));
    const avgCiHi =
      matched.reduce((s, r) => s + (r.stackBeatsCurCI?.[1] ?? 0), 0) / matched.length;
    const minN = Math.min(...matched.map((r) => r.n));
    const passes = avgGain > 0 && minCiLo > 0;

    out[meta.family] = {
      family: meta.family,
      label: meta.label,
      markets: meta.markets,
      n: minN,
      brierGain: Number(avgGain.toFixed(4)),
      ciLo: Number(minCiLo.toFixed(4)),
      ciHi: Number(avgCiHi.toFixed(4)),
      passesBacktestGate: passes,
      note: passes
        ? 'Backtest 95% CI strictly above zero'
        : 'Backtest 95% CI crosses zero; kept in shadow',
    };
  }
  return out;
}

export const FAMILY_BACKTEST_GATES = buildBacktestGates();

interface MutableFamilyLifecycle {
  status: FamilyPromotionStatus;
  promotedAt: string | null;
  rolledBackAt: string | null;
  rollbackReason: string | null;
  livePairsSincePromotion: Array<{ settledAt: string; oldBrier: number; newBrier: number }>;
}

type PlattEntry = { a: number; b: number; active: boolean };
const PLATT_MAP = pooledRecal.platt as Record<string, PlattEntry>;

/**
 * Applies evidence-gated pooled Platt scaling (fitted across 6 leagues, OOS verified
 * on N=5,701 matches) for DC_1X, DC_X2, and BTTS_YES / BTTS_NO.
 */
export function applyPooledPlattRecalibration(marketCode: string, prob: number): number {
  const c = String(marketCode || '').toUpperCase();
  const p = Math.max(1e-4, Math.min(1 - 1e-4, prob));
  const applyFit = (x: number, fit: PlattEntry) => {
    const z = Math.log(x / (1 - x));
    const s = 1 / (1 + Math.exp(-Math.max(-25, Math.min(25, fit.a + fit.b * z))));
    return Number(Math.max(0.01, Math.min(0.99, s)).toFixed(4));
  };
  if (c === 'DC_1X' && PLATT_MAP.DC_1X?.active) return applyFit(p, PLATT_MAP.DC_1X);
  if (c === 'DC_X2' && PLATT_MAP.DC_X2?.active) return applyFit(p, PLATT_MAP.DC_X2);
  if (c === 'BTTS_YES' && PLATT_MAP.BTTS_YES?.active) return applyFit(p, PLATT_MAP.BTTS_YES);
  if (c === 'BTTS_NO' && PLATT_MAP.BTTS_YES?.active) {
    return Number((1 - applyFit(1 - p, PLATT_MAP.BTTS_YES)).toFixed(4));
  }
  return Number(p.toFixed(4));
}

/**
 * Immediate guardrail: uses evidence-gated pooled Platt recalibration when available
 * for the market family, and falls back to gentle 15% shrinkage toward base rate
 * for underdog tail probabilities (< 0.40).
 */
export function recalibrateUnderdogProbability(
  prob: number,
  baseRate: number,
  marketCode?: string
): number {
  if (marketCode) {
    const c = marketCode.toUpperCase();
    if (c === 'DC_1X' || c === 'DC_X2' || c === 'BTTS_YES' || c === 'BTTS_NO') {
      return applyPooledPlattRecalibration(c, prob);
    }
  }
  const p = Math.max(0.01, Math.min(0.99, prob));
  const b = Math.max(0.05, Math.min(0.95, baseRate));
  if (p >= 0.40) return Number(p.toFixed(4));
  const calibrated = p * 0.85 + b * 0.15;
  return Number(Math.max(0.01, Math.min(0.99, calibrated)).toFixed(4));
}

class ShadowLearningLoopStore {
  private records = new Map<string, ShadowPickRecord>();
  private lastAuditAt: string | null = null;
  private downgradedSegments = new Set<string>();
  private cachedHealth: LiveSegmentHealth[] = [];
  private lifecycle = new Map<PromotionFamilyKey, MutableFamilyLifecycle>();

  constructor() {
    this.initLifecycle();
  }

  private initLifecycle(): void {
    for (const meta of FAMILY_META) {
      if (!this.lifecycle.has(meta.family)) {
        this.lifecycle.set(meta.family, {
          status: 'SHADOW',
          promotedAt: null,
          rolledBackAt: null,
          rollbackReason: null,
          livePairsSincePromotion: [],
        });
      }
    }
  }

  public recordShadowPair(record: ShadowPickRecord): void {
    const family =
      record.family ??
      resolvePromotionFamily(
        record.shadowPick?.marketCode ?? record.currentPick?.marketCode ?? '1X2_HOME'
      );
    const lc = this.lifecycle.get(family);
    const servedBy = record.servedBy ?? (lc?.status === 'LIVE' ? 'stacked' : 'v2.5');
    this.records.set(record.fixtureId, { ...record, family, servedBy });
  }

  public recordSettlement(
    fixtureId: string,
    currentOutcome?: number,
    shadowOutcome?: number,
    settledAtOverride?: string
  ): void {
    const existing = this.records.get(fixtureId);
    if (!existing) return;
    const settledAt = settledAtOverride ?? new Date().toISOString();
    existing.settled = {
      settledAt,
      currentOutcome,
      shadowOutcome,
    };
    this.records.set(fixtureId, existing);

    const family =
      existing.family ??
      resolvePromotionFamily(
        existing.shadowPick?.marketCode ?? existing.currentPick?.marketCode ?? '1X2_HOME'
      );
    const hasPair =
      existing.currentPick &&
      existing.shadowPick &&
      existing.shadowPick.tier !== 'ABSTAIN' &&
      typeof currentOutcome === 'number' &&
      typeof shadowOutcome === 'number';

    if (hasPair) {
      const oldB = (existing.currentPick!.probability - currentOutcome!) ** 2;
      const newB = (existing.shadowPick!.probability - shadowOutcome!) ** 2;
      this.evaluateFamilyLifecycle(family, settledAt, oldB, newB);
    }

    this.rebuildSegmentHealthAudit();
  }

  private getSettledShadowPairsForFamily(family: PromotionFamilyKey): Array<{
    settledAt: string;
    oldBrier: number;
    newBrier: number;
  }> {
    const pairs: Array<{ settledAt: string; oldBrier: number; newBrier: number }> = [];
    for (const r of this.records.values()) {
      if (!r.settled) continue;
      const rFam =
        r.family ??
        resolvePromotionFamily(r.shadowPick?.marketCode ?? r.currentPick?.marketCode ?? '1X2_HOME');
      if (rFam !== family) continue;
      if (
        r.currentPick &&
        r.shadowPick &&
        r.shadowPick.tier !== 'ABSTAIN' &&
        typeof r.settled.currentOutcome === 'number' &&
        typeof r.settled.shadowOutcome === 'number'
      ) {
        pairs.push({
          settledAt: r.settled.settledAt,
          oldBrier: (r.currentPick.probability - r.settled.currentOutcome) ** 2,
          newBrier: (r.shadowPick.probability - r.settled.shadowOutcome) ** 2,
        });
      }
    }
    pairs.sort((a, b) => a.settledAt.localeCompare(b.settledAt));
    return pairs;
  }

  private evaluateFamilyLifecycle(
    family: PromotionFamilyKey,
    settledAt: string,
    oldBrier: number,
    newBrier: number
  ): void {
    this.initLifecycle();
    const lc = this.lifecycle.get(family)!;
    const gate = FAMILY_BACKTEST_GATES[family];

    if (lc.status === 'SHADOW') {
      if (!gate.passesBacktestGate) return;
      const allPairs = this.getSettledShadowPairsForFamily(family);
      if (allPairs.length < PROMOTION_MIN_SHADOW_SETTLED) return;
      const avgOld = allPairs.reduce((s, p) => s + p.oldBrier, 0) / allPairs.length;
      const avgNew = allPairs.reduce((s, p) => s + p.newBrier, 0) / allPairs.length;
      if (avgNew <= avgOld + 1e-9) {
        lc.status = 'LIVE';
        lc.promotedAt = settledAt;
        lc.rolledBackAt = null;
        lc.rollbackReason = null;
        lc.livePairsSincePromotion = [];
      }
    } else if (lc.status === 'LIVE') {
      lc.livePairsSincePromotion.push({ settledAt, oldBrier, newBrier });
      if (lc.livePairsSincePromotion.length > ROLLBACK_WINDOW_SIZE) {
        lc.livePairsSincePromotion = lc.livePairsSincePromotion.slice(-ROLLBACK_WINDOW_SIZE);
      }
      if (lc.livePairsSincePromotion.length >= ROLLBACK_WINDOW_SIZE) {
        const win = lc.livePairsSincePromotion;
        const avgOld = win.reduce((s, p) => s + p.oldBrier, 0) / win.length;
        const avgNew = win.reduce((s, p) => s + p.newBrier, 0) / win.length;
        const degradation = avgNew - avgOld;
        if (degradation > ROLLBACK_BRIER_MARGIN) {
          lc.status = 'ROLLED_BACK';
          lc.rolledBackAt = settledAt;
          lc.rollbackReason = `Reverted to v2.5 automatically: rolling ${ROLLBACK_WINDOW_SIZE} settled Brier ${avgNew.toFixed(4)} was worse than v2.5 ${avgOld.toFixed(4)} by ${degradation.toFixed(4)} (margin ${ROLLBACK_BRIER_MARGIN.toFixed(3)}).`;
        }
      }
    }
  }

  public isFamilyLive(marketCode: string): boolean {
    const fam = resolvePromotionFamily(marketCode);
    return this.lifecycle.get(fam)?.status === 'LIVE';
  }

  public getFamilyPromotionStates(): FamilyPromotionState[] {
    this.initLifecycle();
    return FAMILY_META.map((meta) => {
      const gate = FAMILY_BACKTEST_GATES[meta.family];
      const lc = this.lifecycle.get(meta.family)!;
      const shadowPairs = this.getSettledShadowPairsForFamily(meta.family);
      const sCount = shadowPairs.length;
      const sOld =
        sCount > 0
          ? Number((shadowPairs.reduce((s, p) => s + p.oldBrier, 0) / sCount).toFixed(4))
          : null;
      const sNew =
        sCount > 0
          ? Number((shadowPairs.reduce((s, p) => s + p.newBrier, 0) / sCount).toFixed(4))
          : null;
      const sDiff = sOld !== null && sNew !== null ? Number((sOld - sNew).toFixed(4)) : null;

      const win = lc.livePairsSincePromotion.slice(-ROLLBACK_WINDOW_SIZE);
      const wCount = win.length;
      const wOld =
        wCount > 0 ? Number((win.reduce((s, p) => s + p.oldBrier, 0) / wCount).toFixed(4)) : null;
      const wNew =
        wCount > 0 ? Number((win.reduce((s, p) => s + p.newBrier, 0) / wCount).toFixed(4)) : null;
      const wDeg = wOld !== null && wNew !== null ? Number((wNew - wOld).toFixed(4)) : null;

      const statusLabel =
        lc.status === 'LIVE'
          ? 'Live'
          : lc.status === 'ROLLED_BACK'
          ? 'Rolled back'
          : 'Shadow';

      return {
        family: meta.family,
        label: meta.label,
        status: lc.status,
        statusLabel,
        activeEngine: lc.status === 'LIVE' ? 'stacked' : 'v2.5',
        backtest: gate,
        shadowSettledCount: sCount,
        minShadowRequired: PROMOTION_MIN_SHADOW_SETTLED,
        shadowCurrentBrier: sOld,
        shadowNewBrier: sNew,
        shadowBrierDiff: sDiff,
        rollingWindowCount: wCount,
        rollingWindowSize: ROLLBACK_WINDOW_SIZE,
        rollingOldBrier: wOld,
        rollingNewBrier: wNew,
        rollingBrierDegradation: wDeg,
        promotedAt: lc.promotedAt,
        rolledBackAt: lc.rolledBackAt,
        rollbackReason: lc.rollbackReason,
      };
    });
  }

  public getRollbackAlerts(): FamilyRollbackAlert[] {
    return this.getFamilyPromotionStates()
      .filter((f) => f.status === 'ROLLED_BACK' && f.rolledBackAt)
      .map((f) => ({
        family: f.family,
        label: f.label,
        rolledBackAt: f.rolledBackAt!,
        rollingWindowCount: f.rollingWindowCount,
        oldBrier: f.rollingOldBrier ?? 0,
        newBrier: f.rollingNewBrier ?? 0,
        degradation: f.rollingBrierDegradation ?? 0,
        margin: ROLLBACK_BRIER_MARGIN,
        message:
          f.rollbackReason ||
          `${f.label} reverted to v2.5 automatically after rolling ${ROLLBACK_WINDOW_SIZE} settled Brier degradation.`,
      }));
  }

  public rebuildSegmentHealthAudit(): LiveSegmentHealth[] {
    const agg = new Map<
      string,
      { marketCode: string; league: string; sp: number; sy: number; n: number }
    >();
    for (const rec of this.records.values()) {
      if (!rec.settled) continue;
      if (rec.currentPick && typeof rec.settled.currentOutcome === 'number') {
        const key = `${rec.currentPick.marketCode.toUpperCase()}|${rec.league.toUpperCase()}`;
        const cur = agg.get(key) ?? {
          marketCode: rec.currentPick.marketCode.toUpperCase(),
          league: rec.league.toUpperCase(),
          sp: 0,
          sy: 0,
          n: 0,
        };
        cur.sp += rec.currentPick.probability;
        cur.sy += rec.settled.currentOutcome;
        cur.n++;
        agg.set(key, cur);
      }
    }

    this.downgradedSegments.clear();
    const health: LiveSegmentHealth[] = [];
    for (const [key, v] of agg.entries()) {
      const meanP = v.sp / v.n;
      const act = v.sy / v.n;
      const gap = meanP - act;
      const isDrifted = v.n >= 20 && Math.abs(gap) > 0.05;
      if (isDrifted) this.downgradedSegments.add(key);
      health.push({
        segmentKey: key,
        marketCode: v.marketCode,
        league: v.league,
        n: v.n,
        meanPredicted: Number(meanP.toFixed(4)),
        actualHitRate: Number(act.toFixed(4)),
        gap: Number(gap.toFixed(4)),
        status: isDrifted ? 'DOWNGRADED' : 'HEALTHY',
        downgradeNote: isDrifted
          ? `Auto downgraded: hit rate ${(act * 100).toFixed(1)}% vs ${(meanP * 100).toFixed(1)}% predicted (n=${v.n})`
          : undefined,
      });
    }
    health.sort((a, b) => Math.abs(b.gap) - Math.abs(a.gap));
    this.cachedHealth = health;
    this.lastAuditAt = new Date().toISOString();
    return health;
  }

  public getDowngradedSegments(): Set<string> {
    return new Set(this.downgradedSegments);
  }

  public getSummary(): ShadowComparisonSummary {
    const all = Array.from(this.records.values());
    const curTier: Record<string, number> = { HIGH: 0, MEDIUM: 0, LOW: 0 };
    const shTier: Record<string, number> = { HIGH: 0, MEDIUM: 0, LOW: 0, ABSTAIN: 0 };
    let curPicks = 0,
      shPicks = 0,
      shAbstains = 0;
    let curSumY = 0,
      curSumB = 0,
      curSettled = 0;
    let shSumY = 0,
      shSumB = 0,
      shSettled = 0;
    let settledPairs = 0;

    for (const r of all) {
      if (r.currentPick) {
        curPicks++;
        curTier[r.currentPick.tier] = (curTier[r.currentPick.tier] || 0) + 1;
      }
      if (r.shadowPick && r.shadowPick.tier !== 'ABSTAIN') {
        shPicks++;
        shTier[r.shadowPick.tier] = (shTier[r.shadowPick.tier] || 0) + 1;
      } else {
        shAbstains++;
        shTier.ABSTAIN++;
      }
      if (r.settled) {
        const hasC = r.currentPick && typeof r.settled.currentOutcome === 'number';
        const hasS =
          r.shadowPick &&
          r.shadowPick.tier !== 'ABSTAIN' &&
          typeof r.settled.shadowOutcome === 'number';
        if (hasC) {
          curSettled++;
          curSumY += r.settled.currentOutcome!;
          curSumB += (r.currentPick!.probability - r.settled.currentOutcome!) ** 2;
        }
        if (hasS) {
          shSettled++;
          shSumY += r.settled.shadowOutcome!;
          shSumB += (r.shadowPick!.probability - r.settled.shadowOutcome!) ** 2;
        }
        if (hasC && hasS) settledPairs++;
      }
    }

    const curBrier = curSettled > 0 ? Number((curSumB / curSettled).toFixed(4)) : null;
    const shBrier = shSettled > 0 ? Number((shSumB / shSettled).toFixed(4)) : null;
    const diff =
      curBrier !== null && shBrier !== null ? Number((curBrier - shBrier).toFixed(4)) : null;
    const families = this.getFamilyPromotionStates();
    const rollbackAlerts = this.getRollbackAlerts();
    const liveFamiliesCount = families.filter((f) => f.status === 'LIVE').length;
    const rolledBackFamiliesCount = rollbackAlerts.length;

    return {
      mode: liveFamiliesCount > 0 ? 'STAGED_LIVE' : 'SHADOW_ONLY',
      liveFamiliesCount,
      rolledBackFamiliesCount,
      totalFixturesLogged: all.length,
      settledPairs,
      currentEngine: {
        picks: curPicks,
        hitRate: curSettled > 0 ? Number((curSumY / curSettled).toFixed(4)) : null,
        brier: curBrier,
        tierMix: curTier,
      },
      shadowEngine: {
        picks: shPicks,
        abstains: shAbstains,
        hitRate: shSettled > 0 ? Number((shSumY / shSettled).toFixed(4)) : null,
        brier: shBrier,
        tierMix: shTier,
      },
      brierDiffCurrentMinusShadow: diff,
      promotionRequirement:
        'Per market family: positive out of sample backtest gain with 95% CI above zero AND at least 40 settled shadow picks with Brier no worse than v2.5.',
      rollbackRule: `Rolling ${ROLLBACK_WINDOW_SIZE} settled paired picks: revert family to v2.5 automatically if new Brier is worse by more than ${ROLLBACK_BRIER_MARGIN.toFixed(3)}.`,
      families,
      rollbackAlerts,
      immediateGuardrails: IMMEDIATE_GUARDRAILS,
      flaggedSegments: this.cachedHealth.filter((h) => h.status === 'DOWNGRADED'),
      storageSource: 'memory',
      estimatedMbPerMonth: ESTIMATED_SHADOW_MB_PER_MONTH,
      recentRows: this.buildRecentRowsPreview(10),
    };
  }

  private buildRecentRowsPreview(limit = 10) {
    const out: NonNullable<ShadowComparisonSummary['recentRows']> = [];
    const sorted = Array.from(this.records.values()).sort((a, b) =>
      b.recordedAt.localeCompare(a.recordedAt)
    );
    for (const r of sorted) {
      if (r.currentPick) {
        out.push({
          fixture_id: r.fixtureId,
          market: r.currentPick.marketCode,
          engine_version: 'v2.5',
          probability: Number(r.currentPick.probability.toFixed(4)),
          is_pick: true,
          tier: r.currentPick.tier,
          checks_passed: null,
          market_probability: r.currentPick.marketProbability ?? null,
          price: r.currentPick.price ?? null,
          outcome: r.settled?.currentOutcome ?? null,
          created_at: r.recordedAt,
        });
      }
      if (r.shadowPick) {
        out.push({
          fixture_id: r.fixtureId,
          market: r.shadowPick.marketCode,
          engine_version: 'stacked',
          probability: Number(r.shadowPick.probability.toFixed(4)),
          is_pick: r.shadowPick.tier !== 'ABSTAIN',
          tier: r.shadowPick.tier,
          checks_passed: r.shadowPick.checksPassed,
          market_probability: r.shadowPick.marketProbability ?? null,
          price: r.shadowPick.price ?? null,
          outcome: r.settled?.shadowOutcome ?? null,
          created_at: r.recordedAt,
        });
      }
      if (out.length >= limit) break;
    }
    return out.slice(0, limit);
  }

  /**
   * Persists a paired v2.5 + stacked record into Supabase `public.shadow_picks`
   * when remote Supabase is configured. Compact rows (~200 bytes incl. indexes).
   */
  public async persistShadowPairToDb(record: ShadowPickRecord): Promise<{ written: number }> {
    const backend = persistenceBackendInfo();
    if (!backend.isRemoteSupabase || !supabase) return { written: 0 };

    const family =
      record.family ??
      resolvePromotionFamily(
        record.shadowPick?.marketCode ?? record.currentPick?.marketCode ?? '1X2_HOME'
      );
    const rows: Record<string, unknown>[] = [];
    if (record.currentPick) {
      rows.push({
        fixture_id: record.fixtureId,
        league: record.league || '',
        market: record.currentPick.marketCode,
        family,
        engine_version: 'v2.5',
        probability: Number(record.currentPick.probability.toFixed(4)),
        is_pick: true,
        tier: record.currentPick.tier,
        checks_passed: null,
        market_probability: record.currentPick.marketProbability ?? null,
        price: record.currentPick.price ?? null,
        created_at: record.recordedAt,
      });
    }
    if (record.shadowPick) {
      rows.push({
        fixture_id: record.fixtureId,
        league: record.league || '',
        market: record.shadowPick.marketCode,
        family,
        engine_version: 'stacked',
        probability: Number(record.shadowPick.probability.toFixed(4)),
        is_pick: record.shadowPick.tier !== 'ABSTAIN',
        tier: record.shadowPick.tier,
        checks_passed: record.shadowPick.checksPassed,
        market_probability: record.shadowPick.marketProbability ?? null,
        price: record.shadowPick.price ?? null,
        created_at: record.recordedAt,
      });
    }
    if (rows.length === 0) return { written: 0 };

    try {
      const { error } = await (supabase as any)
        .from('shadow_picks')
        .upsert(rows, { onConflict: 'fixture_id,market,engine_version' });
      if (error) return { written: 0 };
      return { written: rows.length };
    } catch {
      return { written: 0 };
    }
  }

  /** Updates settled outcomes for a fixture inside Supabase `public.shadow_picks`. */
  public async settleShadowPicksInDb(
    fixtureId: string,
    outcomesByMarket: Record<string, number>,
    settledAtIso?: string
  ): Promise<void> {
    const backend = persistenceBackendInfo();
    if (!backend.isRemoteSupabase || !supabase) return;
    const settledAt = settledAtIso ?? new Date().toISOString();
    try {
      for (const [market, outcome] of Object.entries(outcomesByMarket)) {
        await (supabase as any)
          .from('shadow_picks')
          .update({ outcome, settled_at: settledAt })
          .eq('fixture_id', fixtureId)
          .eq('market', market)
          .is('settled_at', null);
      }
    } catch {
      // Non-blocking
    }
  }

  /** Prunes `shadow_picks` rows older than `retentionDays` (default 120) to protect the 500 MB cap. */
  public async pruneOldShadowPicksInDb(retentionDays = SHADOW_RETENTION_DAYS): Promise<number> {
    const backend = persistenceBackendInfo();
    if (!backend.isRemoteSupabase || !supabase) return 0;
    try {
      const cutoff = new Date(Date.now() - retentionDays * 86_400_000).toISOString();
      const { data, error } = await (supabase as any)
        .from('shadow_picks')
        .delete()
        .lt('created_at', cutoff)
        .select('id');
      if (error || !Array.isArray(data)) return 0;
      return data.length;
    } catch {
      return 0;
    }
  }

  /**
   * Loads last 120 days of `shadow_picks` from Supabase when available and computes
   * the authoritative per-family promotion & automatic rollback summary.
   */
  public async loadSummaryFromDb(): Promise<ShadowComparisonSummary> {
    const cacheKey = 'shadow_summary_db:v1';
    const cached = await serverCache.get<ShadowComparisonSummary>(cacheKey);
    if (cached) {
      return cached;
    }

    const backend = persistenceBackendInfo();
    if (!backend.isRemoteSupabase || !supabase) {
      return this.getSummary();
    }
    try {
      const cutoff = new Date(Date.now() - SHADOW_RETENTION_DAYS * 86_400_000).toISOString();
      const { data, error } = await (supabase as any)
        .from('shadow_picks')
        .select(
          'fixture_id, league, market, family, engine_version, probability, is_pick, tier, checks_passed, market_probability, price, created_at, outcome, settled_at'
        )
        .gte('created_at', cutoff)
        .order('created_at', { ascending: true })
        .limit(12000);

      if (error || !Array.isArray(data)) {
        return this.getSummary();
      }

      const hydrated = ShadowLearningLoopStore.createIsolated();
      const byFixture = new Map<string, { cur?: any; stk?: any }>();
      for (const row of data) {
        const key = String(row.fixture_id);
        const entry = byFixture.get(key) ?? {};
        if (row.engine_version === 'v2.5') entry.cur = row;
        else if (row.engine_version === 'stacked') entry.stk = row;
        byFixture.set(key, entry);
      }

      for (const [fixtureId, pair] of byFixture.entries()) {
        const ref = pair.stk ?? pair.cur;
        if (!ref) continue;
        hydrated.recordShadowPair({
          fixtureId,
          league: String(ref.league || ''),
          family: (ref.family as PromotionFamilyKey) || resolvePromotionFamily(ref.market),
          recordedAt: String(ref.created_at),
          currentPick: pair.cur
            ? {
                marketCode: String(pair.cur.market),
                probability: Number(pair.cur.probability),
                tier: (pair.cur.tier as ConfidenceTier) || 'LOW',
                marketProbability: pair.cur.market_probability ?? null,
                price: pair.cur.price ?? null,
              }
            : null,
          shadowPick: pair.stk
            ? {
                marketCode: String(pair.stk.market),
                probability: Number(pair.stk.probability),
                tier: pair.stk.is_pick ? ((pair.stk.tier as ConfidenceTier) || 'LOW') : 'ABSTAIN',
                checksPassed: Number(pair.stk.checks_passed ?? 0),
                marketProbability: pair.stk.market_probability ?? null,
                price: pair.stk.price ?? null,
              }
            : null,
        });
        const settledAt = pair.stk?.settled_at ?? pair.cur?.settled_at;
        if (settledAt) {
          hydrated.recordSettlement(
            fixtureId,
            typeof pair.cur?.outcome === 'number' ? pair.cur.outcome : undefined,
            typeof pair.stk?.outcome === 'number' ? pair.stk.outcome : undefined,
            String(settledAt)
          );
        }
      }

      const summary = hydrated.getSummary();
      const result: ShadowComparisonSummary = {
        ...summary,
        storageSource: 'supabase',
        estimatedMbPerMonth: ESTIMATED_SHADOW_MB_PER_MONTH,
        recentRows: data.slice(-10).reverse(),
      };
      await serverCache.set(cacheKey, result, 120);
      return result;
    } catch {
      return this.getSummary();
    }
  }

  public getLastAuditAt(): string | null {
    return this.lastAuditAt;
  }

  /** Creates an isolated store instance for unit/assertion verification without polluting singleton state. */
  public static createIsolated(): ShadowLearningLoopStore {
    return new ShadowLearningLoopStore();
  }
}

export { ShadowLearningLoopStore };
export const shadowLearningLoop = new ShadowLearningLoopStore();
