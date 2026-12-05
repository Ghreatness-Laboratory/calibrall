/**
 * PHASE 4: Shadow Learning Loop & Automatic Segment Downgrade Tracker
 * Runs the stacked multi-check engine in shadow mode alongside the active v2.5 engine.
 * Stores paired picks + inputs + settled outcomes, rebuilds segment health audits,
 * flags and auto-downgrades drifted segments (N >= 20, |pred - actual| > 5pp),
 * and reports whether shadow has cleared the promotion rule to switch live.
 */
import type { ConfidenceTier } from '@/types';

export interface ShadowPickRecord {
  fixtureId: string;
  league: string;
  recordedAt: string;
  currentPick: {
    marketCode: string;
    probability: number;
    tier: ConfidenceTier;
  } | null;
  shadowPick: {
    marketCode: string;
    probability: number;
    tier: ConfidenceTier | 'ABSTAIN';
    checksPassed: number;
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

export interface ShadowComparisonSummary {
  mode: 'SHADOW_ONLY' | 'READY_FOR_PROMOTION';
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
  flaggedSegments: LiveSegmentHealth[];
}

class ShadowLearningLoopStore {
  private records = new Map<string, ShadowPickRecord>();
  private lastAuditAt: string | null = null;
  private downgradedSegments = new Set<string>();
  private cachedHealth: LiveSegmentHealth[] = [];

  public recordShadowPair(record: ShadowPickRecord): void {
    this.records.set(record.fixtureId, record);
  }

  public recordSettlement(fixtureId: string, currentOutcome?: number, shadowOutcome?: number): void {
    const existing = this.records.get(fixtureId);
    if (!existing) return;
    existing.settled = {
      settledAt: new Date().toISOString(),
      currentOutcome,
      shadowOutcome,
    };
    this.records.set(fixtureId, existing);
    this.rebuildSegmentHealthAudit();
  }

  public rebuildSegmentHealthAudit(): LiveSegmentHealth[] {
    const agg = new Map<string, { marketCode: string; league: string; sp: number; sy: number; n: number }>();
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
    let curPicks = 0, shPicks = 0, shAbstains = 0;
    let curSumY = 0, curSumB = 0, curSettled = 0;
    let shSumY = 0, shSumB = 0, shSettled = 0;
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
        const hasS = r.shadowPick && r.shadowPick.tier !== 'ABSTAIN' && typeof r.settled.shadowOutcome === 'number';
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
    const diff = curBrier !== null && shBrier !== null ? Number((curBrier - shBrier).toFixed(4)) : null;
    const ready = settledPairs >= 100 && diff !== null && diff > 0.002;

    return {
      mode: ready ? 'READY_FOR_PROMOTION' : 'SHADOW_ONLY',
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
      promotionRequirement: 'Requires at least 100 settled paired shadow picks with positive out of sample Brier gain (> 0.002).',
      flaggedSegments: this.cachedHealth.filter((h) => h.status === 'DOWNGRADED'),
    };
  }

  public getLastAuditAt(): string | null {
    return this.lastAuditAt;
  }
}

export const shadowLearningLoop = new ShadowLearningLoopStore();
