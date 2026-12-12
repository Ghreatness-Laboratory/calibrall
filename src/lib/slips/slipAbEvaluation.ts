import { createHash } from 'node:crypto';
import type { SlipRiskLevel } from '@/lib/tiers';
import type {
  BuiltSlip,
  DailySlipLegRecord,
  SlipAbBandStats,
  SlipAbComparisonSummary,
  SlipAbGateStatus,
  SlipCandidateLeg,
  SlipOddsBandId,
  SlipOddsBasis,
} from './types';
import { searchSlipsWithStats, type SlipSearchOptions } from './slipSearch';

export const SLIP_AB_WINDOW_DAYS = 30;
export const SLIP_AB_MIN_SAMPLE_PER_BAND = 30;
const BOOTSTRAP_ITERATIONS = 2000;

export const SLIP_AB_BANDS: Array<{
  bandId: SlipOddsBandId;
  bandLabel: string;
  minOdds: number;
  maxOdds: number | null;
}> = [
  { bandId: '1.50_to_1.55', bandLabel: '1.50 to 1.55', minOdds: 1.5, maxOdds: 1.55 },
  { bandId: '1.5_to_2.5', bandLabel: '1.55 to 2.5', minOdds: 1.55, maxOdds: 2.5 },
  { bandId: '2.5_to_4.5', bandLabel: '2.5 to 4.5', minOdds: 2.5, maxOdds: 4.5 },
  { bandId: '4.5_to_10', bandLabel: '4.5 to 10', minOdds: 4.5, maxOdds: 10 },
  { bandId: '10_to_50', bandLabel: '10 to 50', minOdds: 10, maxOdds: 50 },
  { bandId: '50_plus', bandLabel: '50 plus', minOdds: 50, maxOdds: null },
];

export function classifySlipOddsBand(targetOdds: number): {
  bandId: SlipOddsBandId;
  bandLabel: string;
  minOdds: number;
  maxOdds: number | null;
} {
  const odds = Number.isFinite(targetOdds) ? targetOdds : 2.0;
  for (const band of SLIP_AB_BANDS) {
    if (band.maxOdds === null) {
      return band;
    }
    if (band.bandId === '1.50_to_1.55') {
      if (odds <= band.maxOdds + 1e-9) {
        return band;
      }
      continue;
    }
    if (odds < band.maxOdds) {
      return band;
    }
  }
  return SLIP_AB_BANDS[SLIP_AB_BANDS.length - 1];
}

export interface SlipAbStoredPairRow {
  id: string;
  parentSource: 'built_slip' | 'daily_preset';
  recordDate: string;
  oddsBand: SlipOddsBandId;
  targetOdds: number;
  riskLevel: SlipRiskLevel;
  oddsBasis: SlipOddsBasis;
  servedVariant: 'builder' | 'control';
  builderCombinedOdds: number;
  builderCombinedProbability: number;
  builderLegs: DailySlipLegRecord[];
  builderStatus: 'PENDING' | 'WON' | 'LOST' | 'VOID';
  builderSettledOdds: number | null;
  controlCombinedOdds: number;
  controlCombinedProbability: number;
  controlLegs: DailySlipLegRecord[];
  controlStatus: 'PENDING' | 'WON' | 'LOST' | 'VOID';
  controlSettledOdds: number | null;
  createdAt: string;
  settledAt: string | null;
}

function createMulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

export function computePairedBootstrapCi90(
  outcomes: Array<{ builderWon: boolean; controlWon: boolean }>,
  seedInput: number = 1337
): {
  ci90LowerPctPoints: number | null;
  ci90UpperPctPoints: number | null;
} {
  const n = outcomes.length;
  if (n < 2) {
    return { ci90LowerPctPoints: null, ci90UpperPctPoints: null };
  }

  const rng = createMulberry32(seedInput);
  const diffs = new Float64Array(BOOTSTRAP_ITERATIONS);

  for (let b = 0; b < BOOTSTRAP_ITERATIONS; b++) {
    let bWin = 0;
    let cWin = 0;
    for (let i = 0; i < n; i++) {
      const idx = Math.floor(rng() * n);
      const item = outcomes[idx];
      if (item.builderWon) bWin++;
      if (item.controlWon) cWin++;
    }
    diffs[b] = ((bWin - cWin) / n) * 100;
  }

  diffs.sort();
  const lowerIdx = Math.max(0, Math.floor(0.05 * (BOOTSTRAP_ITERATIONS - 1)));
  const upperIdx = Math.min(BOOTSTRAP_ITERATIONS - 1, Math.ceil(0.95 * (BOOTSTRAP_ITERATIONS - 1)));
  return {
    ci90LowerPctPoints: round1(diffs[lowerIdx]),
    ci90UpperPctPoints: round1(diffs[upperIdx]),
  };
}

export function evaluateSlipAbComparison(
  rows: SlipAbStoredPairRow[],
  options?: {
    now?: Date;
    windowDays?: number;
    minSamplePerBand?: number;
  }
): SlipAbComparisonSummary {
  const now = options?.now ?? new Date();
  const windowDays = options?.windowDays ?? SLIP_AB_WINDOW_DAYS;
  const minSamplePerBand = options?.minSamplePerBand ?? SLIP_AB_MIN_SAMPLE_PER_BAND;
  const cutoffIso = new Date(now.getTime() - windowDays * 86_400_000).toISOString().slice(0, 10);

  const inWindowSettled = rows.filter((r) => {
    const dateKey = String(r.recordDate || r.createdAt || '').slice(0, 10);
    if (!dateKey || dateKey < cutoffIso) return false;
    const bSettled = r.builderStatus === 'WON' || r.builderStatus === 'LOST';
    const cSettled = r.controlStatus === 'WON' || r.controlStatus === 'LOST';
    return bSettled && cSettled;
  });

  const bands: SlipAbBandStats[] = SLIP_AB_BANDS.map((bandDef, bandIdx) => {
    const bandRows = inWindowSettled.filter((r) => {
      if (r.oddsBand === bandDef.bandId) return true;
      return classifySlipOddsBand(r.targetOdds).bandId === bandDef.bandId;
    });

    const sampleSize = bandRows.length;
    const outcomes = bandRows.map((r) => ({
      builderWon: r.builderStatus === 'WON',
      controlWon: r.controlStatus === 'WON',
    }));

    const builderWon = outcomes.filter((o) => o.builderWon).length;
    const controlWon = outcomes.filter((o) => o.controlWon).length;
    const builderHitRatePct = sampleSize > 0 ? round1((builderWon / sampleSize) * 100) : null;
    const controlHitRatePct = sampleSize > 0 ? round1((controlWon / sampleSize) * 100) : null;
    const diffPctPoints =
      builderHitRatePct !== null && controlHitRatePct !== null
        ? round1(builderHitRatePct - controlHitRatePct)
        : null;

    const seed = (bandIdx + 1) * 10007 + sampleSize * 97 + builderWon * 13 + controlWon * 7;
    const { ci90LowerPctPoints, ci90UpperPctPoints } = computePairedBootstrapCi90(outcomes, seed);

    const reverted = Boolean(
      sampleSize >= minSamplePerBand &&
        builderHitRatePct !== null &&
        controlHitRatePct !== null &&
        builderHitRatePct < controlHitRatePct - 1e-9 &&
        ci90UpperPctPoints !== null &&
        ci90UpperPctPoints < 0
    );

    const passesGate = !reverted;
    const servedVariant: 'builder' | 'control' = reverted ? 'control' : 'builder';
    const statusLabel = reverted
      ? 'Reverted: not better in our record'
      : sampleSize < minSamplePerBand
      ? `Builder picks - proof building (${sampleSize} of ${minSamplePerBand} settled)`
      : 'Builder picks active';

    return {
      bandId: bandDef.bandId,
      bandLabel: bandDef.bandLabel,
      minOdds: bandDef.minOdds,
      maxOdds: bandDef.maxOdds,
      sampleSize,
      builderWon,
      controlWon,
      builderHitRatePct,
      controlHitRatePct,
      diffPctPoints,
      ci90LowerPctPoints,
      ci90UpperPctPoints,
      passesGate,
      reverted,
      servedVariant,
      statusLabel,
    };
  });

  return {
    windowDays,
    minSamplePerBand,
    totalSettledComparisons: inWindowSettled.length,
    bands,
    generatedAt: now.toISOString(),
  };
}

export function getGateStatusForTargetOdds(
  targetOdds: number,
  summary: SlipAbComparisonSummary
): SlipAbGateStatus {
  const bandMeta = classifySlipOddsBand(targetOdds);
  const stats = summary.bands.find((b) => b.bandId === bandMeta.bandId);
  const sampleSize = stats?.sampleSize ?? 0;
  const reverted = Boolean(stats?.reverted);
  const passesGate = !reverted;
  const servedVariant: 'builder' | 'control' = reverted ? 'control' : 'builder';
  const statusLabel =
    stats?.statusLabel ||
    (reverted
      ? 'Reverted: not better in our record'
      : sampleSize < summary.minSamplePerBand
      ? `Builder picks - proof building (${sampleSize} of ${summary.minSamplePerBand} settled)`
      : 'Builder picks active');

  return {
    bandId: bandMeta.bandId,
    bandLabel: bandMeta.bandLabel,
    sampleSize,
    passesGate,
    reverted,
    servedVariant,
    statusLabel,
  };
}

/**
 * Builds the shadow Control slip using strictly Fixtures headline picks on the same fixtures
 * (or the same eligible slate when the builder's exact fixtures cannot land in-band on headline picks).
 */
export function buildControlSlipForCandidatePool(params: {
  builderSlip: BuiltSlip;
  candidates: SlipCandidateLeg[];
  searchOptions: Omit<SlipSearchOptions, 'selectionScope' | 'maxResults'>;
}): BuiltSlip | null {
  const { builderSlip, candidates, searchOptions } = params;
  const builderMatchIds = new Set(builderSlip.legs.map((l) => l.matchId));
  const topPickCandidates = candidates.filter((c) => c.isTopPick === true);
  if (topPickCandidates.length === 0) return null;

  const sameFixturesTopPicks = topPickCandidates.filter((c) => builderMatchIds.has(c.matchId));

  // 1. Try headline picks on the exact same fixtures in-band
  if (sameFixturesTopPicks.length >= Math.min(2, builderMatchIds.size)) {
    const exactInBand = searchSlipsWithStats(sameFixturesTopPicks, {
      ...searchOptions,
      selectionScope: 'fixtures_only',
      maxResults: 1,
      allowClosestFallback: false,
      timeBudgetMs: Math.min(searchOptions.timeBudgetMs ?? 800, 800),
    });
    if (exactInBand.slips.length > 0) {
      return exactInBand.slips[0];
    }
  }

  // 2. Try headline picks across the same eligible fixture slate in-band
  const slateInBand = searchSlipsWithStats(topPickCandidates, {
    ...searchOptions,
    selectionScope: 'fixtures_only',
    maxResults: 1,
    allowClosestFallback: false,
    timeBudgetMs: Math.min(searchOptions.timeBudgetMs ?? 1200, 1200),
  });
  if (slateInBand.slips.length > 0) {
    return slateInBand.slips[0];
  }

  // 3. Closest fallback on the exact same fixtures' headline picks
  if (sameFixturesTopPicks.length >= 1) {
    const exactClosest = searchSlipsWithStats(sameFixturesTopPicks, {
      ...searchOptions,
      selectionScope: 'fixtures_only',
      maxResults: 1,
      allowClosestFallback: true,
      timeBudgetMs: Math.min(searchOptions.timeBudgetMs ?? 800, 800),
    });
    if (exactClosest.slips.length > 0) {
      return exactClosest.slips[0];
    }
  }

  // 4. Closest fallback across the eligible fixture slate's headline picks
  const slateClosest = searchSlipsWithStats(topPickCandidates, {
    ...searchOptions,
    selectionScope: 'fixtures_only',
    maxResults: 1,
    allowClosestFallback: true,
    timeBudgetMs: Math.min(searchOptions.timeBudgetMs ?? 1000, 1000),
  });
  return slateClosest.slips[0] ?? null;
}

export function buildSlipAbRecordId(
  parentId: string,
  recordDate: string,
  targetOdds: number
): string {
  const hash12 = createHash('sha256')
    .update(`${parentId}|${recordDate}|${targetOdds.toFixed(2)}`)
    .digest('hex')
    .slice(0, 12);
  return `slipab_${recordDate}_${hash12}`;
}
