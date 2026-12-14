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
import type { ConfidenceTier, Fixture, MarketPrediction, MatchStatus } from '@/types';
import { isSupabaseConfigured, persistenceBackendInfo, supabase } from '@/lib/supabase/client';
import { serverCache } from '@/lib/cache/serverCache';
import { extractMatchStats, settleMarketPrediction } from './settlementEngine';
import artifacts from './stackerArtifacts.json';
import pooledRecal from './pooledRecalibration.json';
import { getShotsWalkForwardStats, type ShotsMarketFamilyKey } from './shotsModel';

export const PROMOTION_MIN_SHADOW_SETTLED = 40;
export const ROLLBACK_WINDOW_SIZE = 50;
export const ROLLBACK_BRIER_MARGIN = 0.005;
export const SHADOW_RETENTION_DAYS = 120;
/** Keep all families strictly in shadow until explicitly approved for live promotion. */
export const SHADOW_PROMOTION_LOCKED = true;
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
  | 'half_markets'
  | 'total_shots'
  | 'team_shots'
  | 'total_sot'
  | 'team_sot';

export function isShotsPromotionFamily(family: PromotionFamilyKey): family is ShotsMarketFamilyKey {
  return (
    family === 'total_shots' ||
    family === 'team_shots' ||
    family === 'total_sot' ||
    family === 'team_sot'
  );
}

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
  shadowStoredCount: number;
  shadowSettledTotalCount: number;
  v25StoredCount: number;
  v25SettledCount: number;
  oldestTimestamp: string | null;
  newestTimestamp: string | null;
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
  totalRecorded: number;
  totalRowsStored: number;
  oldestTimestamp: string | null;
  newestTimestamp: string | null;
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
  storageSource?: 'supabase' | 'sqlite' | 'memory';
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
  if (c.startsWith('SHOTS_')) return 'total_shots';
  if (c.startsWith('TEAM_SHOTS_')) return 'team_shots';
  if (c.startsWith('SOT_')) return 'total_sot';
  if (c.startsWith('TEAM_SOT_')) return 'team_sot';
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
  { family: 'total_shots', label: 'Total shots', markets: ['SHOTS_O235', 'SHOTS_U235'] },
  { family: 'team_shots', label: 'Team shots', markets: ['TEAM_SHOTS_HOME_O115', 'TEAM_SHOTS_AWAY_O105'] },
  { family: 'total_sot', label: 'Total shots on target', markets: ['SOT_O85', 'SOT_U85'] },
  { family: 'team_sot', label: 'Team shots on target', markets: ['TEAM_SOT_HOME_O45', 'TEAM_SOT_AWAY_O35'] },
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
    if (isShotsPromotionFamily(meta.family)) {
      const wf = getShotsWalkForwardStats(meta.family);
      const brierGain = Number(wf.brierGain.toFixed(4));
      const ciLo = Number(wf.brierGainCi95[0].toFixed(4));
      const ciHi = Number(wf.brierGainCi95[1].toFixed(4));
      const passes = brierGain > 0 && ciLo > 0;
      out[meta.family] = {
        family: meta.family,
        label: meta.label,
        markets: meta.markets,
        n: wf.nMatches,
        brierGain,
        ciLo,
        ciHi,
        passesBacktestGate: passes,
        note: passes
          ? 'Walk forward 95% CI strictly above zero (staged shadow promotion)'
          : 'Walk forward 95% CI crosses zero; kept in shadow',
      };
      continue;
    }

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
  private familyRecords = new Map<string, ShadowPickRecord>();
  private lastAuditAt: string | null = null;
  private downgradedSegments = new Set<string>();
  private cachedHealth: LiveSegmentHealth[] = [];
  private lifecycle = new Map<PromotionFamilyKey, MutableFamilyLifecycle>();
  private pendingWrites = new Set<Promise<unknown>>();

  constructor() {
    this.initLifecycle();
  }

  private getAllRecordsList(): ShadowPickRecord[] {
    return [...this.records.values(), ...this.familyRecords.values()];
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
    const normalized = { ...record, family, servedBy };
    if (isShotsPromotionFamily(family)) {
      this.familyRecords.set(`${record.fixtureId}::${family}`, normalized);
    } else {
      this.records.set(record.fixtureId, normalized);
    }
  }

  public recordSettlement(
    fixtureId: string,
    currentOutcome?: number,
    shadowOutcome?: number,
    settledAtOverride?: string,
    familyOverride?: PromotionFamilyKey
  ): void {
    const settledAt = settledAtOverride ?? new Date().toISOString();
    const applyToRecord = (key: string, map: Map<string, ShadowPickRecord>) => {
      const existing = map.get(key);
      if (!existing) return;
      existing.settled = {
        settledAt,
        currentOutcome,
        shadowOutcome,
      };
      map.set(key, existing);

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
    };

    if (familyOverride && isShotsPromotionFamily(familyOverride)) {
      applyToRecord(`${fixtureId}::${familyOverride}`, this.familyRecords);
    } else {
      applyToRecord(fixtureId, this.records);
      for (const key of this.familyRecords.keys()) {
        if (key.startsWith(`${fixtureId}::`)) {
          applyToRecord(key, this.familyRecords);
        }
      }
    }

    this.rebuildSegmentHealthAudit();
  }

  private getSettledShadowPairsForFamily(family: PromotionFamilyKey): Array<{
    settledAt: string;
    oldBrier: number;
    newBrier: number;
  }> {
    const pairs: Array<{ settledAt: string; oldBrier: number; newBrier: number }> = [];
    for (const r of this.getAllRecordsList()) {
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
      if (SHADOW_PROMOTION_LOCKED && !isShotsPromotionFamily(family)) return;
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
    if (SHADOW_PROMOTION_LOCKED && !isShotsPromotionFamily(fam)) return false;
    return this.lifecycle.get(fam)?.status === 'LIVE';
  }

  public getFamilyPromotionStates(): FamilyPromotionState[] {
    this.initLifecycle();
    const rowStats = new Map<
      PromotionFamilyKey,
      {
        shadowStored: number;
        shadowSettled: number;
        v25Stored: number;
        v25Settled: number;
        oldest: string | null;
        newest: string | null;
      }
    >();
    const touchTs = (
      entry: { oldest: string | null; newest: string | null },
      ts: string | null | undefined
    ) => {
      if (!ts) return;
      if (!entry.oldest || ts < entry.oldest) entry.oldest = ts;
      if (!entry.newest || ts > entry.newest) entry.newest = ts;
    };
    for (const r of this.getAllRecordsList()) {
      if (r.shadowPick) {
        const fam = resolvePromotionFamily(r.shadowPick.marketCode);
        const st = rowStats.get(fam) ?? {
          shadowStored: 0,
          shadowSettled: 0,
          v25Stored: 0,
          v25Settled: 0,
          oldest: null,
          newest: null,
        };
        st.shadowStored++;
        if (r.settled && typeof r.settled.shadowOutcome === 'number') st.shadowSettled++;
        touchTs(st, r.recordedAt);
        rowStats.set(fam, st);
      }
      if (r.currentPick) {
        const fam = resolvePromotionFamily(r.currentPick.marketCode);
        const st = rowStats.get(fam) ?? {
          shadowStored: 0,
          shadowSettled: 0,
          v25Stored: 0,
          v25Settled: 0,
          oldest: null,
          newest: null,
        };
        st.v25Stored++;
        if (r.settled && typeof r.settled.currentOutcome === 'number') st.v25Settled++;
        touchTs(st, r.recordedAt);
        rowStats.set(fam, st);
      }
    }

    return FAMILY_META.map((meta) => {
      const gate = FAMILY_BACKTEST_GATES[meta.family];
      const lc = this.lifecycle.get(meta.family)!;
      const st = rowStats.get(meta.family);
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
        shadowStoredCount: st?.shadowStored ?? 0,
        shadowSettledTotalCount: st?.shadowSettled ?? 0,
        v25StoredCount: st?.v25Stored ?? 0,
        v25SettledCount: st?.v25Settled ?? 0,
        oldestTimestamp: st?.oldest ?? null,
        newestTimestamp: st?.newest ?? null,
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
    for (const rec of this.getAllRecordsList()) {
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
    const all = this.getAllRecordsList();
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
    let oldestTimestamp: string | null = null;
    let newestTimestamp: string | null = null;
    let totalRowsStored = 0;
    for (const r of all) {
      if (r.currentPick) totalRowsStored++;
      if (r.shadowPick) totalRowsStored++;
      if (r.recordedAt) {
        if (!oldestTimestamp || r.recordedAt < oldestTimestamp) oldestTimestamp = r.recordedAt;
        if (!newestTimestamp || r.recordedAt > newestTimestamp) newestTimestamp = r.recordedAt;
      }
    }

    return {
      mode: liveFamiliesCount > 0 ? 'STAGED_LIVE' : 'SHADOW_ONLY',
      liveFamiliesCount,
      rolledBackFamiliesCount,
      totalFixturesLogged: all.length,
      totalRecorded: all.length,
      totalRowsStored,
      oldestTimestamp,
      newestTimestamp,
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
    const sorted = this.getAllRecordsList().sort((a, b) =>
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

  private isDbAvailable(): boolean {
    const backend = persistenceBackendInfo();
    return backend.backend !== 'misconfigured' && isSupabaseConfigured && Boolean(supabase);
  }

  /** Awaits all pending asynchronous shadow DB writes in the current batch/request. */
  public async flushPendingWrites(): Promise<void> {
    if (this.pendingWrites.size === 0) return;
    const batch = Array.from(this.pendingWrites);
    await Promise.allSettled(batch);
  }

  /**
   * Persists a paired v2.5 + stacked record into `shadow_picks` (Supabase or local SQLite).
   * Stamps each engine row with its own market family and tracks write completion.
   */
  public persistShadowPairToDb(record: ShadowPickRecord): Promise<{ written: number }> {
    const run = async (): Promise<{ written: number }> => {
      if (!this.isDbAvailable() || !supabase) return { written: 0 };

      const rows: Record<string, unknown>[] = [];
      if (record.currentPick) {
        rows.push({
          fixture_id: record.fixtureId,
          league: record.league || '',
          market: record.currentPick.marketCode,
          family: resolvePromotionFamily(record.currentPick.marketCode),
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
          family: resolvePromotionFamily(record.shadowPick.marketCode),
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
        await serverCache.bust('shadow_summary_db:v1');
        return { written: rows.length };
      } catch {
        return { written: 0 };
      }
    };

    const promise = run().finally(() => {
      this.pendingWrites.delete(promise);
    });
    this.pendingWrites.add(promise);
    return promise;
  }

  /** Updates settled outcomes for a fixture inside `shadow_picks`. */
  public async settleShadowPicksInDb(
    fixtureId: string,
    outcomesByMarket: Record<string, number | null>,
    settledAtIso?: string
  ): Promise<number> {
    if (!this.isDbAvailable() || !supabase) return 0;
    const settledAt = settledAtIso ?? new Date().toISOString();
    let updated = 0;
    try {
      for (const [market, outcome] of Object.entries(outcomesByMarket)) {
        const { data, error } = await (supabase as any)
          .from('shadow_picks')
          .update({ outcome, settled_at: settledAt })
          .eq('fixture_id', fixtureId)
          .eq('market', market)
          .is('settled_at', null)
          .select('id');
        if (!error && Array.isArray(data)) {
          updated += data.length;
        }
      }
      if (updated > 0) {
        await serverCache.bust('shadow_summary_db:v1');
      }
    } catch {
      // Non-blocking
    }
    return updated;
  }

  /**
   * Settles all unsettled rows in `shadow_picks` (`settled_at IS NULL`) by joining
   * `fixtures` (and enriching with `matches` for HT/corner/card stats when missing).
   */
  public async settlePendingShadowPicksInDb(options?: {
    batchSize?: number;
  }): Promise<{
    checkedRows: number;
    settledRows: number;
    voidedRows: number;
    skippedPending: number;
  }> {
    if (!this.isDbAvailable() || !supabase) {
      return { checkedRows: 0, settledRows: 0, voidedRows: 0, skippedPending: 0 };
    }

    const batchSize = Math.max(50, Math.min(2000, options?.batchSize ?? 1000));
    const unsettledRows: any[] = [];
    for (let offset = 0; offset < 25_000; offset += batchSize) {
      const { data, error } = await (supabase as any)
        .from('shadow_picks')
        .select('id, fixture_id, market, engine_version')
        .is('settled_at', null)
        .order('created_at', { ascending: true })
        .range(offset, offset + batchSize - 1);
      if (error || !Array.isArray(data) || data.length === 0) break;
      unsettledRows.push(...data);
      if (data.length < batchSize) break;
    }

    if (unsettledRows.length === 0) {
      return { checkedRows: 0, settledRows: 0, voidedRows: 0, skippedPending: 0 };
    }

    const fixtureIds = Array.from(new Set(unsettledRows.map((r) => String(r.fixture_id))));
    const fixtureById = new Map<string, any>();
    for (let i = 0; i < fixtureIds.length; i += 200) {
      const chunk = fixtureIds.slice(i, i + 200);
      const { data: fixRows } = await (supabase as any)
        .from('fixtures')
        .select(
          'id, provider_id, status, competition_code, competition_id, home_team_id, away_team_id, home_team_name, away_team_name, kickoff_time, home_score, away_score, payload_json'
        )
        .in('id', chunk);
      if (Array.isArray(fixRows)) {
        for (const f of fixRows) fixtureById.set(String(f.id), f);
      }
    }

    // Fetch matching rows from `matches` for fixtures needing HT/corner/card enrichment
    const providerIds = Array.from(
      new Set(
        Array.from(fixtureById.values())
          .map((f) => (f?.provider_id ? String(f.provider_id) : ''))
          .filter(Boolean)
      )
    );
    const matchByProviderId = new Map<string, any>();
    for (let i = 0; i < providerIds.length; i += 200) {
      const chunk = providerIds.slice(i, i + 200);
      const { data: mRows } = await (supabase as any)
        .from('matches')
        .select(
          'provider_id, status, home_score, away_score, home_half_time_score, away_half_time_score, home_corners, away_corners, home_yellow_cards, away_yellow_cards, home_red_cards, away_red_cards, home_shots, away_shots, home_shots_on_target, away_shots_on_target'
        )
        .in('provider_id', chunk);
      if (Array.isArray(mRows)) {
        for (const m of mRows) {
          if (m?.provider_id) matchByProviderId.set(String(m.provider_id), m);
        }
      }
    }

    const nowIso = new Date().toISOString();
    let settledRows = 0;
    let voidedRows = 0;
    let skippedPending = 0;

    for (const row of unsettledRows) {
      const fid = String(row.fixture_id);
      const fixRow = fixtureById.get(fid);
      if (!fixRow) {
        skippedPending++;
        continue;
      }

      let payload: Record<string, any> = {};
      if (typeof fixRow.payload_json === 'string' && fixRow.payload_json.trim()) {
        try {
          payload = JSON.parse(fixRow.payload_json);
        } catch {
          payload = {};
        }
      } else if (fixRow.payload_json && typeof fixRow.payload_json === 'object') {
        payload = fixRow.payload_json;
      }

      const mRow = fixRow.provider_id ? matchByProviderId.get(String(fixRow.provider_id)) : undefined;
      const rawStatus = String(fixRow.status || mRow?.status || payload?.status || 'SCHEDULED').toUpperCase();
      const status: MatchStatus =
        rawStatus === 'FINISHED' ||
        rawStatus === 'POSTPONED' ||
        rawStatus === 'CANCELED' ||
        rawStatus === 'IN_PLAY' ||
        rawStatus === 'PAUSED' ||
        rawStatus === 'TIMED'
          ? (rawStatus as MatchStatus)
          : 'SCHEDULED';

      const pickNum = (...vals: unknown[]): number | undefined => {
        for (const v of vals) {
          if (v !== null && v !== undefined && Number.isFinite(Number(v))) return Number(v);
        }
        return undefined;
      };

      const homeScore = pickNum(fixRow.home_score, payload?.homeScore, mRow?.home_score);
      const awayScore = pickNum(fixRow.away_score, payload?.awayScore, mRow?.away_score);

      if (status === 'FINISHED' && (homeScore === undefined || awayScore === undefined)) {
        skippedPending++;
        continue;
      }
      if (status !== 'FINISHED' && status !== 'POSTPONED' && status !== 'CANCELED') {
        skippedPending++;
        continue;
      }

      const fixtureObj: Fixture = {
        id: fid,
        providerId: String(fixRow.provider_id || fid),
        competitionId: String(fixRow.competition_id || fixRow.competition_code || 'PL'),
        competition: {
          id: String(fixRow.competition_id || 'comp'),
          code: String(fixRow.competition_code || payload?.competition?.code || 'PL'),
          name: String(payload?.competition?.name || fixRow.competition_code || 'Football'),
          country: '',
          emblemUrl: '',
          tier: 1,
          avgGoalsPerGame: 2.6,
          avgCornersPerGame: 9.5,
          avgCardsPerGame: 3.8,
          isActive: true,
        },
        seasonYear: String(payload?.seasonYear || ''),
        homeTeam: {
          id: String(fixRow.home_team_id || 'home'),
          name: String(fixRow.home_team_name || payload?.homeTeam?.name || 'Home'),
          shortName: String(fixRow.home_team_name || 'Home'),
          tla: 'HOM',
          crestUrl: '',
        },
        awayTeam: {
          id: String(fixRow.away_team_id || 'away'),
          name: String(fixRow.away_team_name || payload?.awayTeam?.name || 'Away'),
          shortName: String(fixRow.away_team_name || 'Away'),
          tla: 'AWY',
          crestUrl: '',
        },
        kickoffTime: String(fixRow.kickoff_time || nowIso),
        matchday: Number(payload?.matchday || 1),
        status,
        homeScore,
        awayScore,
        homeHalfTimeScore: pickNum(payload?.homeHalfTimeScore, mRow?.home_half_time_score),
        awayHalfTimeScore: pickNum(payload?.awayHalfTimeScore, mRow?.away_half_time_score),
        homeCorners: pickNum(payload?.homeCorners, mRow?.home_corners),
        awayCorners: pickNum(payload?.awayCorners, mRow?.away_corners),
        homeYellowCards: pickNum(payload?.homeYellowCards, mRow?.home_yellow_cards),
        awayYellowCards: pickNum(payload?.awayYellowCards, mRow?.away_yellow_cards),
        homeRedCards: pickNum(payload?.homeRedCards, mRow?.home_red_cards),
        awayRedCards: pickNum(payload?.awayRedCards, mRow?.away_red_cards),
        homeShots: pickNum(payload?.homeShots, mRow?.home_shots),
        awayShots: pickNum(payload?.awayShots, mRow?.away_shots),
        homeShotsOnTarget: pickNum(payload?.homeShotsOnTarget, mRow?.home_shots_on_target),
        awayShotsOnTarget: pickNum(payload?.awayShotsOnTarget, mRow?.away_shots_on_target),
        goalEvents: Array.isArray(payload?.goalEvents) ? payload.goalEvents : undefined,
        dataFreshness: nowIso,
      };

      const stats = extractMatchStats(fixtureObj);
      const marketCode = String(row.market);
      const settled = settleMarketPrediction(
        {
          id: String(row.id || `${fid}_${marketCode}`),
          fixtureId: fid,
          marketCode,
          optionType: 'over_under_goals',
          marketCategory: 'total_goals',
          marketName: marketCode,
          selection: marketCode,
          period: 'FULL_MATCH',
          settlementRule: 'Standard 90 minutes',
          modelProbability: 0.5,
          calibratedProbability: 0.5,
          confidenceTier: 'LOW',
          confidenceReason: '',
          reasoning: [],
          isTopPick: false,
          isValidated: true,
        } as unknown as MarketPrediction,
        stats
      );

      let numericOutcome: number | null | undefined;
      if (settled.settlementStatus === 'WON') numericOutcome = 1;
      else if (settled.settlementStatus === 'HALF_WON') numericOutcome = 0.75;
      else if (settled.settlementStatus === 'PUSH') numericOutcome = 0.5;
      else if (settled.settlementStatus === 'HALF_LOST') numericOutcome = 0.25;
      else if (settled.settlementStatus === 'LOST') numericOutcome = 0;
      else if (settled.settlementStatus === 'VOID') numericOutcome = null;
      else {
        skippedPending++;
        continue;
      }

      const updateQuery = (supabase as any)
        .from('shadow_picks')
        .update({ outcome: numericOutcome, settled_at: nowIso });
      const filteredQuery = row.id
        ? updateQuery.eq('id', row.id).is('settled_at', null)
        : updateQuery
            .eq('fixture_id', fid)
            .eq('market', marketCode)
            .eq('engine_version', String(row.engine_version))
            .is('settled_at', null);

      const { error: updErr } = await filteredQuery;
      if (!updErr) {
        if (numericOutcome === null) voidedRows++;
        else settledRows++;
      }
    }

    if (settledRows > 0 || voidedRows > 0) {
      await serverCache.bust('shadow_summary_db:v1');
    }

    return {
      checkedRows: unsettledRows.length,
      settledRows,
      voidedRows,
      skippedPending,
    };
  }

  /** Prunes `shadow_picks` rows older than `retentionDays` (default 120) to protect the 500 MB cap. */
  public async pruneOldShadowPicksInDb(retentionDays = SHADOW_RETENTION_DAYS): Promise<number> {
    if (!this.isDbAvailable() || !supabase) return 0;
    try {
      const cutoff = new Date(Date.now() - retentionDays * 86_400_000).toISOString();
      const { data, error } = await (supabase as any)
        .from('shadow_picks')
        .delete()
        .lt('created_at', cutoff)
        .select('id');
      if (error || !Array.isArray(data)) return 0;
      if (data.length > 0) {
        await serverCache.bust('shadow_summary_db:v1');
      }
      return data.length;
    } catch {
      return 0;
    }
  }

  /**
   * Loads `shadow_picks` from Supabase/SQLite when available and computes
   * per-family stored/settled counts, timestamps, promotion status, and Brier comparison.
   */
  public async loadSummaryFromDb(): Promise<ShadowComparisonSummary> {
    const cacheKey = 'shadow_summary_db:v1';
    const cached = await serverCache.get<ShadowComparisonSummary>(cacheKey);
    if (cached) {
      return cached;
    }

    const backend = persistenceBackendInfo();
    if (!this.isDbAvailable() || !supabase) {
      return this.getSummary();
    }
    try {
      const allRows: any[] = [];
      const pageSize = 1000;
      for (let offset = 0; offset < 100_000; offset += pageSize) {
        const { data, error } = await (supabase as any)
          .from('shadow_picks')
          .select(
            'fixture_id, league, market, family, engine_version, probability, is_pick, tier, checks_passed, market_probability, price, created_at, outcome, settled_at'
          )
          .order('created_at', { ascending: true })
          .range(offset, offset + pageSize - 1);

        if (error) {
          return this.getSummary();
        }
        if (!Array.isArray(data) || data.length === 0) break;
        allRows.push(...data);
        if (data.length < pageSize) break;
      }

      const hydrated = ShadowLearningLoopStore.createIsolated();
      const byFixture = new Map<string, { cur?: any; stk?: any }>();
      const rowStats = new Map<
        PromotionFamilyKey,
        {
          shadowStored: number;
          shadowSettled: number;
          v25Stored: number;
          v25Settled: number;
          oldest: string | null;
          newest: string | null;
        }
      >();
      let globalOldest: string | null = null;
      let globalNewest: string | null = null;

      for (const row of allRows) {
        const fam = row.market
          ? resolvePromotionFamily(String(row.market))
          : ((row.family as PromotionFamilyKey) || 'result');
        const key = isShotsPromotionFamily(fam)
          ? `${String(row.fixture_id)}::${fam}`
          : String(row.fixture_id);
        const entry = byFixture.get(key) ?? {};
        if (row.engine_version === 'v2.5') entry.cur = row;
        else if (row.engine_version === 'stacked') entry.stk = row;
        byFixture.set(key, entry);

        const st = rowStats.get(fam) ?? {
          shadowStored: 0,
          shadowSettled: 0,
          v25Stored: 0,
          v25Settled: 0,
          oldest: null,
          newest: null,
        };
        const ts = row.created_at ? String(row.created_at) : null;
        if (ts) {
          if (!globalOldest || ts < globalOldest) globalOldest = ts;
          if (!globalNewest || ts > globalNewest) globalNewest = ts;
          if (!st.oldest || ts < st.oldest) st.oldest = ts;
          if (!st.newest || ts > st.newest) st.newest = ts;
        }
        const isSettled = Boolean(row.settled_at) && typeof row.outcome === 'number';
        if (row.engine_version === 'stacked') {
          st.shadowStored++;
          if (isSettled) st.shadowSettled++;
        } else if (row.engine_version === 'v2.5') {
          st.v25Stored++;
          if (isSettled) st.v25Settled++;
        }
        rowStats.set(fam, st);
      }

      for (const [pairKey, pair] of byFixture.entries()) {
        const ref = pair.stk ?? pair.cur;
        if (!ref) continue;
        const fixtureId = String(ref.fixture_id || pairKey.split('::')[0]);
        const pairFamily = resolvePromotionFamily(String(ref.market || '1X2_HOME'));
        hydrated.recordShadowPair({
          fixtureId,
          league: String(ref.league || ''),
          family: pairFamily,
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
            String(settledAt),
            pairFamily
          );
        }
      }

      const summary = hydrated.getSummary();
      const families = summary.families.map((fam) => {
        const st = rowStats.get(fam.family);
        return {
          ...fam,
          shadowStoredCount: st?.shadowStored ?? 0,
          shadowSettledTotalCount: st?.shadowSettled ?? 0,
          v25StoredCount: st?.v25Stored ?? 0,
          v25SettledCount: st?.v25Settled ?? 0,
          oldestTimestamp: st?.oldest ?? null,
          newestTimestamp: st?.newest ?? null,
        };
      });

      const result: ShadowComparisonSummary = {
        ...summary,
        families,
        totalRowsStored: allRows.length,
        oldestTimestamp: globalOldest,
        newestTimestamp: globalNewest,
        storageSource: backend.isRemoteSupabase ? 'supabase' : 'sqlite',
        estimatedMbPerMonth: ESTIMATED_SHADOW_MB_PER_MONTH,
        recentRows: allRows.slice(-10).reverse().map((r) => ({
          ...r,
          is_pick: Boolean(r.is_pick),
        })),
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
