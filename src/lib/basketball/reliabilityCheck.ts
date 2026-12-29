// CALIBRALL: Live Basketball Reliability Check (Admin Model Audit)
// Compares live settled bb_picks against predicted probability by market family & bucket.
// Flags any family or bucket whose hit rate drifts more than 5 percentage points with 100+ settled picks.

import {
  BASKETBALL_ALL_CATEGORIES,
  BASKETBALL_CATEGORY_LABELS,
  type BasketballMarketCategory,
} from './markets';
import {
  getLocalDatabase,
  isProductionRuntime,
  persistenceBackendInfo,
  supabase,
} from '@/lib/supabase/client';
import { fetchAllRows } from '@/lib/supabase/pagination';
import { chunkArray } from '@/lib/supabase/pagination';
import {
  CALIBRATED_BASKETBALL_PARAMS,
  BASKETBALL_CALIBRATION_PARAMS_STEP_KEY,
} from './calibratedParams';

export const RELIABILITY_MIN_SAMPLE = 100;
export const RELIABILITY_DRIFT_THRESHOLD_PTS = 5;

export interface BasketballReliabilityBucket {
  label: string;
  low: number;
  high: number;
  count: number;
  wins: number;
  hitRate: number | null;
  avgPredictedProb: number | null;
  driftPts: number | null;
  flagged: boolean;
}

export interface BasketballReliabilityFamilyRow {
  marketCategory: BasketballMarketCategory;
  label: string;
  settledCount: number;
  wins: number;
  hitRate: number | null;
  avgPredictedProb: number | null;
  driftPts: number | null;
  flagged: boolean;
  flagReason: string | null;
  buckets: BasketballReliabilityBucket[];
}

export interface BasketballReliabilityReport {
  storageSource: 'supabase' | 'sqlite' | 'none';
  generatedAt: string;
  minSample: number;
  driftThresholdPts: number;
  totalSettledPicks: number;
  flaggedFamiliesCount: number;
  supabaseParamsStored: boolean;
  supabaseParamsStepKey: string;
  supabaseParamsVersion: string | null;
  supabaseParamsUpdatedAt: string | null;
  bundledParamsVersion: string | null;
  families: BasketballReliabilityFamilyRow[];
}

const BUCKET_DEFS: Array<{ label: string; low: number; high: number }> = [
  { label: 'Under 50%', low: 0, high: 0.5 },
  { label: '50% to 60%', low: 0.5, high: 0.6 },
  { label: '60% to 70%', low: 0.6, high: 0.7 },
  { label: '70% to 80%', low: 0.7, high: 0.8 },
  { label: '80% to 90%', low: 0.8, high: 0.9 },
  { label: '90% to 100%', low: 0.9, high: 1.01 },
];

function bucketIndexForProb(p: number): number {
  for (let i = 0; i < BUCKET_DEFS.length; i++) {
    if (p >= BUCKET_DEFS[i].low && p < BUCKET_DEFS[i].high) return i;
  }
  return BUCKET_DEFS.length - 1;
}

interface SettledPickSample {
  marketCategory: BasketballMarketCategory;
  predictedProb: number;
  won: boolean;
}

async function loadSettledBasketballSamples(): Promise<{
  storageSource: 'supabase' | 'sqlite' | 'none';
  samples: SettledPickSample[];
  supabaseParamsStored: boolean;
  supabaseParamsVersion: string | null;
  supabaseParamsUpdatedAt: string | null;
}> {
  const backend = persistenceBackendInfo();
  const validCategories = new Set<string>(BASKETBALL_ALL_CATEGORIES);

  if (backend.isRemoteSupabase && supabase) {
    let supabaseParamsStored = false;
    let supabaseParamsVersion: string | null = null;
    let supabaseParamsUpdatedAt: string | null = null;

    try {
      const { data: paramRow } = await supabase
        .from('calibration_state')
        .select('metadata, updated_at')
        .eq('step_key', BASKETBALL_CALIBRATION_PARAMS_STEP_KEY)
        .maybeSingle();
      if (paramRow?.metadata && typeof paramRow.metadata === 'object') {
        supabaseParamsStored = true;
        supabaseParamsVersion =
          String((paramRow.metadata as any).calibratorVersion || '') || null;
        supabaseParamsUpdatedAt = paramRow.updated_at ? String(paramRow.updated_at) : null;
      }
    } catch {
      // ignore metadata lookup failure
    }

    const { data: settlements, error: sErr } = await fetchAllRows<any>((from, to) =>
      supabase
        .from('bb_settlements')
        .select('pick_id, settlement_status')
        .in('settlement_status', ['WON', 'LOST'])
        .order('id', { ascending: true })
        .range(from, to)
    );

    if (sErr || !Array.isArray(settlements) || settlements.length === 0) {
      return {
        storageSource: 'supabase',
        samples: [],
        supabaseParamsStored,
        supabaseParamsVersion,
        supabaseParamsUpdatedAt,
      };
    }

    const outcomeByPickId = new Map<string, boolean>();
    for (const s of settlements) {
      if (s?.pick_id) {
        outcomeByPickId.set(String(s.pick_id), s.settlement_status === 'WON');
      }
    }

    const pickIds = Array.from(outcomeByPickId.keys());
    const samples: SettledPickSample[] = [];

    for (const chunk of chunkArray(pickIds, 200)) {
      const { data: picks } = await supabase
        .from('bb_picks')
        .select('id, market_category, model_probability')
        .in('id', chunk);
      if (!Array.isArray(picks)) continue;
      for (const p of picks) {
        const cat = String(p?.market_category || '');
        const prob = Number(p?.model_probability);
        const won = outcomeByPickId.get(String(p?.id));
        if (won === undefined || !validCategories.has(cat) || !Number.isFinite(prob)) continue;
        samples.push({
          marketCategory: cat as BasketballMarketCategory,
          predictedProb: Math.max(0, Math.min(1, prob)),
          won,
        });
      }
    }

    return {
      storageSource: 'supabase',
      samples,
      supabaseParamsStored,
      supabaseParamsVersion,
      supabaseParamsUpdatedAt,
    };
  }

  if (!isProductionRuntime()) {
    const db = getLocalDatabase();
    if (db) {
      try {
        const rows = db
          .prepare(
            `SELECT p.market_category, p.model_probability, s.settlement_status
             FROM bb_settlements s
             JOIN bb_picks p ON p.id = s.pick_id
             WHERE s.settlement_status IN ('WON', 'LOST')`
          )
          .all() as Array<{
          market_category: string;
          model_probability: number;
          settlement_status: string;
        }>;
        const samples: SettledPickSample[] = [];
        for (const r of rows) {
          const cat = String(r.market_category || '');
          const prob = Number(r.model_probability);
          if (!validCategories.has(cat) || !Number.isFinite(prob)) continue;
          samples.push({
            marketCategory: cat as BasketballMarketCategory,
            predictedProb: Math.max(0, Math.min(1, prob)),
            won: r.settlement_status === 'WON',
          });
        }
        return {
          storageSource: 'sqlite',
          samples,
          supabaseParamsStored: false,
          supabaseParamsVersion: null,
          supabaseParamsUpdatedAt: null,
        };
      } catch {
        return {
          storageSource: 'sqlite',
          samples: [],
          supabaseParamsStored: false,
          supabaseParamsVersion: null,
          supabaseParamsUpdatedAt: null,
        };
      }
    }
  }

  return {
    storageSource: 'none',
    samples: [],
    supabaseParamsStored: false,
    supabaseParamsVersion: null,
    supabaseParamsUpdatedAt: null,
  };
}

export async function computeBasketballReliabilityReport(): Promise<BasketballReliabilityReport> {
  const loaded = await loadSettledBasketballSamples();
  const byCategory = new Map<BasketballMarketCategory, SettledPickSample[]>();
  for (const cat of BASKETBALL_ALL_CATEGORIES) {
    byCategory.set(cat, []);
  }
  for (const s of loaded.samples) {
    byCategory.get(s.marketCategory)?.push(s);
  }

  const families: BasketballReliabilityFamilyRow[] = [];
  let flaggedFamiliesCount = 0;

  for (const cat of BASKETBALL_ALL_CATEGORIES) {
    const list = byCategory.get(cat) || [];
    const settledCount = list.length;
    const wins = list.filter((x) => x.won).length;
    const hitRate = settledCount > 0 ? Math.round((wins / settledCount) * 10000) / 10000 : null;
    const avgPredictedProb =
      settledCount > 0
        ? Math.round((list.reduce((acc, x) => acc + x.predictedProb, 0) / settledCount) * 10000) /
          10000
        : null;
    const driftPts =
      hitRate !== null && avgPredictedProb !== null
        ? Math.round((hitRate - avgPredictedProb) * 1000) / 10
        : null;

    const bucketAcc = BUCKET_DEFS.map(() => ({ count: 0, wins: 0, probSum: 0 }));
    for (const s of list) {
      const idx = bucketIndexForProb(s.predictedProb);
      bucketAcc[idx].count += 1;
      bucketAcc[idx].wins += s.won ? 1 : 0;
      bucketAcc[idx].probSum += s.predictedProb;
    }

    const buckets: BasketballReliabilityBucket[] = BUCKET_DEFS.map((def, idx) => {
      const b = bucketAcc[idx];
      const bHit = b.count > 0 ? Math.round((b.wins / b.count) * 10000) / 10000 : null;
      const bPred = b.count > 0 ? Math.round((b.probSum / b.count) * 10000) / 10000 : null;
      const bDrift =
        bHit !== null && bPred !== null ? Math.round((bHit - bPred) * 1000) / 10 : null;
      const bFlagged =
        b.count >= RELIABILITY_MIN_SAMPLE &&
        bDrift !== null &&
        Math.abs(bDrift) > RELIABILITY_DRIFT_THRESHOLD_PTS;
      return {
        label: def.label,
        low: def.low,
        high: def.high,
        count: b.count,
        wins: b.wins,
        hitRate: bHit,
        avgPredictedProb: bPred,
        driftPts: bDrift,
        flagged: bFlagged,
      };
    });

    const overallFlagged =
      settledCount >= RELIABILITY_MIN_SAMPLE &&
      driftPts !== null &&
      Math.abs(driftPts) > RELIABILITY_DRIFT_THRESHOLD_PTS;
    const flaggedBuckets = buckets.filter((b) => b.flagged);
    const flagged = overallFlagged || flaggedBuckets.length > 0;
    if (flagged) flaggedFamiliesCount += 1;

    let flagReason: string | null = null;
    if (overallFlagged && driftPts !== null) {
      flagReason = `Overall drift ${driftPts > 0 ? '+' : ''}${driftPts.toFixed(1)} pts across ${settledCount} settled picks`;
    } else if (flaggedBuckets.length > 0) {
      const worst = flaggedBuckets
        .slice()
        .sort((a, b) => Math.abs(b.driftPts ?? 0) - Math.abs(a.driftPts ?? 0))[0];
      flagReason = `${worst.label} drifted ${(worst.driftPts ?? 0) > 0 ? '+' : ''}${(worst.driftPts ?? 0).toFixed(1)} pts (n=${worst.count})`;
    }

    families.push({
      marketCategory: cat,
      label: BASKETBALL_CATEGORY_LABELS[cat],
      settledCount,
      wins,
      hitRate,
      avgPredictedProb,
      driftPts,
      flagged,
      flagReason,
      buckets,
    });
  }

  return {
    storageSource: loaded.storageSource,
    generatedAt: new Date().toISOString(),
    minSample: RELIABILITY_MIN_SAMPLE,
    driftThresholdPts: RELIABILITY_DRIFT_THRESHOLD_PTS,
    totalSettledPicks: loaded.samples.length,
    flaggedFamiliesCount,
    supabaseParamsStored: loaded.supabaseParamsStored,
    supabaseParamsStepKey: BASKETBALL_CALIBRATION_PARAMS_STEP_KEY,
    supabaseParamsVersion: loaded.supabaseParamsVersion,
    supabaseParamsUpdatedAt: loaded.supabaseParamsUpdatedAt,
    bundledParamsVersion: CALIBRATED_BASKETBALL_PARAMS.calibratorVersion || null,
    families,
  };
}
