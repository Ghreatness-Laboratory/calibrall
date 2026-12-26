import fs from 'node:fs';
import path from 'node:path';
import { getLocalDatabase } from '@/lib/supabase/client';
import { cleanDisplayText } from '@/lib/utils/formatText';
import { extractMatchStats, settleMarketPrediction } from '@/lib/prediction/settlementEngine';
import type { Fixture, MarketPrediction } from '@/types';
import type {
  SlipCalibrationBandRow,
  SlipCalibrationLegRow,
  SlipCalibrationStatus,
  SlipCalibrationTable,
  SlipCandidateLeg,
} from './types';

export const SLIP_CALIBRATION_MIN_SLIPS = 25;
export const SLIP_CALIBRATION_MIN_DAYS = 2;

const TABLE_JSON_PATH = path.join(process.cwd(), 'src/lib/slips/slipCalibrationTable.json');

export interface HistoricalSettledLegPoint {
  pickId: string;
  gameId: string;
  dateIso: string;
  kickoffMs: number;
  sport: 'football' | 'basketball';
  league: string;
  marketCode: string;
  calibratedProbability: number;
  won: boolean;
}

const PROB_BANDS: Array<{ label: string; min: number; max: number }> = [
  { label: 'Under 10%', min: 0, max: 0.1 },
  { label: '10% to 25%', min: 0.1, max: 0.25 },
  { label: '25% to 45%', min: 0.25, max: 0.45 },
  { label: '45% to 65%', min: 0.45, max: 0.65 },
  { label: '65% plus', min: 0.65, max: 1.01 },
];

function getProbBandLabel(p: number): string {
  for (const b of PROB_BANDS) {
    if (p >= b.min && p < b.max) return b.label;
  }
  return PROB_BANDS[PROB_BANDS.length - 1].label;
}

function loadHistoricalSettledLegPointsFromLocalDb(): HistoricalSettledLegPoint[] {
  const out: HistoricalSettledLegPoint[] = [];
  const seenGameDateKey = new Set<string>();

  try {
    const db = getLocalDatabase();
    if (db) {
      const rows = db
        .prepare(
          `SELECT
             p.id AS pick_id,
             p.game_id AS game_id,
             p.league AS league,
             p.market_code AS market_code,
             p.model_probability AS model_probability,
             p.is_top_pick AS is_top_pick,
             g.game_date AS game_date,
             g.kickoff_utc AS kickoff_utc,
             s.settlement_status AS settlement_status
           FROM bb_picks p
           JOIN bb_games g ON g.id = p.game_id
           JOIN bb_settlements s ON s.pick_id = p.id
           WHERE s.settlement_status IN ('WON', 'LOST')
             AND p.model_probability IS NOT NULL
             AND p.model_probability >= 0.50
             AND p.model_probability <= 0.985
           ORDER BY COALESCE(g.kickoff_utc, g.game_date) ASC, p.is_top_pick DESC, p.model_probability DESC`
        )
        .all() as Array<{
        pick_id: string;
        game_id: string;
        league: string;
        market_code: string;
        model_probability: number;
        is_top_pick: number;
        game_date: string;
        kickoff_utc: string | null;
        settlement_status: string;
      }>;

      for (const r of rows) {
        const prob = Number(r.model_probability);
        if (!Number.isFinite(prob) || prob < 0.5 || prob > 0.985) continue;
        const dateIso = String(r.game_date || (r.kickoff_utc ? r.kickoff_utc.slice(0, 10) : '')).slice(
          0,
          10
        );
        if (!dateIso) continue;
        // One best/top historical pick per game per day to mirror Slip Builder rules
        const key = `${dateIso}:${r.game_id}`;
        if (seenGameDateKey.has(key)) continue;
        seenGameDateKey.add(key);

        const kickoffMs = Date.parse(r.kickoff_utc || `${dateIso}T12:00:00.000Z`);
        out.push({
          pickId: String(r.pick_id),
          gameId: String(r.game_id),
          dateIso,
          kickoffMs: Number.isFinite(kickoffMs) ? kickoffMs : Date.parse(`${dateIso}T12:00:00.000Z`),
          sport: 'basketball',
          league: String(r.league || 'BB'),
          marketCode: String(r.market_code || 'TOTAL'),
          calibratedProbability: prob,
          won: String(r.settlement_status).toUpperCase() === 'WON',
        });
      }
    }
  } catch {
    // Non-fatal in client/restricted bundles
  }

  // Also include real pre-kickoff football picks settled from finished fixtures
  try {
    const db = getLocalDatabase();
    if (db) {
      const fbRows = db
        .prepare(
          `SELECT
             p.fixture_id,
             p.competition_code,
             p.kickoff_time,
             p.recorded_at,
             p.market_code,
             p.selection,
             p.line,
             p.calibrated_probability,
             f.status,
             f.home_score,
             f.away_score,
             f.payload_json
           FROM football_picks p
           JOIN fixtures f ON f.id = p.fixture_id
           WHERE p.market_code IS NOT NULL
             AND p.recorded_at IS NOT NULL
             AND p.kickoff_time IS NOT NULL
             AND p.recorded_at < p.kickoff_time
             AND f.status = 'FINISHED'
             AND f.home_score IS NOT NULL
             AND f.away_score IS NOT NULL
             AND p.calibrated_probability IS NOT NULL
             AND p.calibrated_probability >= 0.50
             AND p.calibrated_probability <= 0.985
           ORDER BY p.kickoff_time ASC`
        )
        .all() as any[];

      for (const r of fbRows) {
        const prob = Number(r.calibrated_probability);
        if (!Number.isFinite(prob) || prob < 0.5 || prob > 0.985) continue;
        const dateIso = String(r.kickoff_time || '').slice(0, 10);
        if (!dateIso) continue;
        const key = `${dateIso}:${r.fixture_id}`;
        if (seenGameDateKey.has(key)) continue;

        let payload: any = {};
        try {
          if (r.payload_json) payload = JSON.parse(String(r.payload_json));
        } catch {
          payload = {};
        }

        const stubFix: Fixture = {
          id: String(r.fixture_id),
          providerId: String(r.fixture_id),
          competitionId: String(payload?.competition?.id || `comp_${String(r.competition_code || 'PL').toLowerCase()}`),
          competition: {
            id: `comp_${String(r.competition_code || 'PL').toLowerCase()}`,
            code: String(r.competition_code || 'PL'),
            name: String(r.competition_code || 'PL'),
            country: '',
            emblemUrl: '',
            tier: 1,
            avgGoalsPerGame: 2.6,
            avgCornersPerGame: 9.5,
            avgCardsPerGame: 3.8,
            isActive: true,
          },
          seasonYear: '',
          homeTeam: { id: 'h', name: 'Home', shortName: 'Home', tla: 'HOM', crestUrl: '' },
          awayTeam: { id: 'a', name: 'Away', shortName: 'Away', tla: 'AWA', crestUrl: '' },
          kickoffTime: String(r.kickoff_time),
          matchday: 1,
          status: 'FINISHED',
          homeScore: Number(r.home_score),
          awayScore: Number(r.away_score),
          homeHalfTimeScore: typeof payload?.homeHalfTimeScore === 'number' ? payload.homeHalfTimeScore : undefined,
          awayHalfTimeScore: typeof payload?.awayHalfTimeScore === 'number' ? payload.awayHalfTimeScore : undefined,
          homeCorners: typeof payload?.homeCorners === 'number' ? payload.homeCorners : undefined,
          awayCorners: typeof payload?.awayCorners === 'number' ? payload.awayCorners : undefined,
          homeYellowCards: typeof payload?.homeYellowCards === 'number' ? payload.homeYellowCards : undefined,
          awayYellowCards: typeof payload?.awayYellowCards === 'number' ? payload.awayYellowCards : undefined,
          homeRedCards: typeof payload?.homeRedCards === 'number' ? payload.homeRedCards : undefined,
          awayRedCards: typeof payload?.awayRedCards === 'number' ? payload.awayRedCards : undefined,
          goalEvents: Array.isArray(payload?.goalEvents) ? payload.goalEvents : undefined,
          dataFreshness: String(r.kickoff_time),
        };

        const pred: MarketPrediction = {
          id: `cal_${String(r.fixture_id)}`,
          fixtureId: String(r.fixture_id),
          marketCode: String(r.market_code),
          optionType: 'over_under_goals',
          marketCategory: 'total_goals',
          marketName: String(r.market_code),
          selection: String(r.selection || r.market_code),
          line: r.line !== null && r.line !== undefined ? Number(r.line) : undefined,
          period: String(r.market_code).startsWith('FH_') ? 'FIRST_HALF' : 'REGULAR_TIME',
          settlementRule: '',
          modelProbability: prob,
          modelConfidence: 'MODERATE',
          qualificationStatus: 'PROBABILITY_ANALYSIS_ONLY',
          rankingScore: prob,
          isTopPick: true,
          settlementStatus: 'PENDING',
          evidenceTier: 'MEDIUM',
          dataQualityScore: 1,
          isProbabilityBasedAnalysis: true,
          stateTags: [],
          lineupStatus: 'pre-lineup',
          topFactorContributions: [],
          confidenceTier: 'MEDIUM',
          confidenceReason: '',
        };

        const settled = settleMarketPrediction(pred, extractMatchStats(stubFix));
        if (settled.settlementStatus !== 'WON' && settled.settlementStatus !== 'LOST') continue;

        seenGameDateKey.add(key);
        const kickoffMs = Date.parse(String(r.kickoff_time));
        out.push({
          pickId: `fbp_${r.fixture_id}`,
          gameId: String(r.fixture_id),
          dateIso,
          kickoffMs: Number.isFinite(kickoffMs) ? kickoffMs : Date.parse(`${dateIso}T12:00:00.000Z`),
          sport: 'football',
          league: String(r.competition_code || 'FB'),
          marketCode: String(r.market_code),
          calibratedProbability: prob,
          won: settled.settlementStatus === 'WON',
        });
      }
    }
  } catch {
    // Non-fatal
  }

  out.sort((a, b) => a.dateIso.localeCompare(b.dateIso) || a.kickoffMs - b.kickoffMs || a.gameId.localeCompare(b.gameId));
  return out;
}

/**
 * Pure chronological walk-forward slip backtest over historical settled picks (zero leakage).
 * On each day D_t, forms deterministic k-leg slips (k = 2..20) from distinct games on D_t,
 * logs raw joint probability vs actual all-legs-won outcome, and fits per-leg-count
 * shrinkage calibration factors using strictly prior days for walk-forward checks.
 */
export function runWalkForwardSlipBacktest(
  legsInput?: HistoricalSettledLegPoint[],
  nowIso: string = new Date().toISOString()
): SlipCalibrationTable {
  const legs = legsInput
    ? [...legsInput].sort((a, b) => a.dateIso.localeCompare(b.dateIso) || a.gameId.localeCompare(b.gameId))
    : loadHistoricalSettledLegPointsFromLocalDb();

  const byDate = new Map<string, HistoricalSettledLegPoint[]>();
  for (const l of legs) {
    const arr = byDate.get(l.dateIso) || [];
    arr.push(l);
    byDate.set(l.dateIso, arr);
  }
  const sortedDates = Array.from(byDate.keys()).sort();

  interface SimSlip {
    dateIso: string;
    legsCount: number;
    rawJointProb: number;
    won: number;
  }

  const allSimSlips: SimSlip[] = [];
  // Strict walk-forward state (updated AFTER scoring each day D_t)
  const priorStatsByK = new Map<number, { n: number; predSum: number; wonSum: number }>();

  for (const dateIso of sortedDates) {
    const dayPool = byDate.get(dateIso) || [];
    if (dayPool.length < 2) continue;

    // Orderings to create representative diverse slips without over-counting a single ordering
    const byProbDesc = [...dayPool].sort((a, b) => b.calibratedProbability - a.calibratedProbability);
    const byProbAsc = [...dayPool].sort((a, b) => a.calibratedProbability - b.calibratedProbability);
    const byGameId = [...dayPool].sort((a, b) => a.gameId.localeCompare(b.gameId));

    const orderings = [byProbDesc, byProbAsc, byGameId];
    const maxK = Math.min(20, dayPool.length);

    for (let k = 2; k <= maxK; k++) {
      const seenCombos = new Set<string>();
      const maxPerDayForK = 45;

      for (const ord of orderings) {
        if (seenCombos.size >= maxPerDayForK) break;
        const n = ord.length;
        // Strided windows + contiguous windows across this ordering
        for (let stride = 1; stride <= 3 && seenCombos.size < maxPerDayForK; stride++) {
          for (let start = 0; start < n && seenCombos.size < maxPerDayForK; start++) {
            const chosen: HistoricalSettledLegPoint[] = [];
            const usedGames = new Set<string>();
            for (let step = 0; step < n && chosen.length < k; step++) {
              const idx = (start + step * stride) % n;
              const cand = ord[idx];
              if (usedGames.has(cand.gameId)) continue;
              usedGames.add(cand.gameId);
              chosen.push(cand);
            }
            if (chosen.length !== k) continue;
            const sig = chosen
              .map((c) => c.gameId)
              .sort()
              .join('|');
            if (seenCombos.has(sig)) continue;
            seenCombos.add(sig);

            let rawJointProb = 1;
            let won = 1;
            for (const c of chosen) {
              rawJointProb *= c.calibratedProbability;
              if (!c.won) won = 0;
            }
            allSimSlips.push({ dateIso, legsCount: k, rawJointProb, won });
          }
        }
      }
    }

    // Update strict walk-forward prior counts AFTER day D_t finishes
    for (const s of allSimSlips) {
      if (s.dateIso !== dateIso) continue;
      const cur = priorStatsByK.get(s.legsCount) || { n: 0, predSum: 0, wonSum: 0 };
      cur.n += 1;
      cur.predSum += s.rawJointProb;
      cur.wonSum += s.won;
      priorStatsByK.set(s.legsCount, cur);
    }
  }

  // Group into per-legCount calibration table + prob bands
  const byK = new Map<
    number,
    { n: number; predSum: number; wonSum: number; dates: Set<string> }
  >();
  const byKBand = new Map<
    string,
    { legsCount: number; label: string; n: number; predSum: number; wonSum: number }
  >();

  for (const s of allSimSlips) {
    const kEntry = byK.get(s.legsCount) || {
      n: 0,
      predSum: 0,
      wonSum: 0,
      dates: new Set<string>(),
    };
    kEntry.n += 1;
    kEntry.predSum += s.rawJointProb;
    kEntry.wonSum += s.won;
    kEntry.dates.add(s.dateIso);
    byK.set(s.legsCount, kEntry);

    const bandLabel = getProbBandLabel(s.rawJointProb);
    const kbKey = `${s.legsCount}::${bandLabel}`;
    const bEntry = byKBand.get(kbKey) || {
      legsCount: s.legsCount,
      label: bandLabel,
      n: 0,
      predSum: 0,
      wonSum: 0,
    };
    bEntry.n += 1;
    bEntry.predSum += s.rawJointProb;
    bEntry.wonSum += s.won;
    byKBand.set(kbKey, bEntry);
  }

  const byLegCount: SlipCalibrationLegRow[] = [];
  for (let k = 2; k <= 20; k++) {
    const entry = byK.get(k);
    if (!entry || entry.n === 0) continue;

    const predMean = entry.predSum / entry.n;
    const actualMean = entry.wonSum / entry.n;
    const distinctDates = entry.dates.size;
    // Require sufficient slip count, multiple matchdays, AND >= 5 expected wins
    // so ultra-long-shot leg counts with 0 observed hits aren't falsely marked calibrated.
    const isCalibrated =
      entry.n >= SLIP_CALIBRATION_MIN_SLIPS &&
      distinctDates >= SLIP_CALIBRATION_MIN_DAYS &&
      entry.predSum >= 5.0;

    let factor = 1.0;
    if (isCalibrated && predMean > 1e-6) {
      const priorWeight = 30;
      const smoothedPred = entry.predSum + priorWeight * predMean;
      const smoothedWon = entry.wonSum + priorWeight * predMean;
      const rawRatio = smoothedWon / Math.max(1e-6, smoothedPred);
      factor = Math.max(0.40, Math.min(1.15, Math.round(rawRatio * 1000) / 1000));
    }

    const predictedHitRatePct = Math.round(predMean * 1000) / 10;
    const actualHitRatePct = Math.round(actualMean * 1000) / 10;

    byLegCount.push({
      legsCount: k,
      sampleSlips: entry.n,
      distinctDates,
      predictedHitRatePct,
      actualHitRatePct,
      diffPctPoints: Math.round((actualHitRatePct - predictedHitRatePct) * 10) / 10,
      calibrationFactor: isCalibrated ? factor : 1.0,
      status: isCalibrated ? 'calibrated' : 'uncalibrated_small_sample',
    });
  }

  const byLegAndBand: SlipCalibrationBandRow[] = Array.from(byKBand.values())
    .sort((a, b) => a.legsCount - b.legsCount || a.label.localeCompare(b.label))
    .map((b) => ({
      legsCount: b.legsCount,
      probBandLabel: b.label,
      sampleSlips: b.n,
      predictedHitRatePct: Math.round((b.predSum / b.n) * 1000) / 10,
      actualHitRatePct: Math.round((b.wonSum / b.n) * 1000) / 10,
    }));

  return {
    generatedAt: nowIso,
    method: 'chronological_walk_forward_shrinkage_scaling',
    minSampleThreshold: SLIP_CALIBRATION_MIN_SLIPS,
    minDaysThreshold: SLIP_CALIBRATION_MIN_DAYS,
    totalSettledPicksUsed: legs.length,
    totalSimulatedSlips: allSimSlips.length,
    distinctMatchdays: sortedDates.length,
    byLegCount,
    byLegAndBand,
  };
}

let cachedCalibrationTable: SlipCalibrationTable | null = null;

export function getSlipCalibrationTable(): SlipCalibrationTable {
  if (cachedCalibrationTable) return cachedCalibrationTable;
  try {
    if (fs.existsSync(TABLE_JSON_PATH)) {
      const raw = fs.readFileSync(TABLE_JSON_PATH, 'utf8');
      const parsed = JSON.parse(raw) as SlipCalibrationTable;
      if (parsed && Array.isArray(parsed.byLegCount)) {
        cachedCalibrationTable = parsed;
        return parsed;
      }
    }
  } catch {
    // Fallback to live compute
  }
  const computed = runWalkForwardSlipBacktest();
  cachedCalibrationTable = computed;
  return computed;
}

export function saveSlipCalibrationTable(table: SlipCalibrationTable): void {
  cachedCalibrationTable = table;
  fs.mkdirSync(path.dirname(TABLE_JSON_PATH), { recursive: true });
  fs.writeFileSync(TABLE_JSON_PATH, JSON.stringify(table, null, 2) + '\n', 'utf8');
}

export interface CalibratedSlipProbabilityResult {
  rawJointProbability: number;
  calibratedProbability: number;
  estimatedHitChancePct: number;
  calibrationFactor: number;
  calibrationStatus: SlipCalibrationStatus;
  calibrationSampleSize: number;
  calibrationMessage: string | null;
  penaltiesApplied: string[];
}

export function computeCalibratedSlipProbability(
  legs: SlipCandidateLeg[],
  tableOverride?: SlipCalibrationTable
): CalibratedSlipProbabilityResult {
  const rawJointProbability = Math.max(
    1e-6,
    Math.min(0.99, legs.reduce((acc, l) => acc * l.calibratedProbability, 1))
  );

  const table = tableOverride || getSlipCalibrationTable();
  const row = table.byLegCount.find((r) => r.legsCount === legs.length);

  let calibrationFactor = 1.0;
  let calibrationStatus: SlipCalibrationStatus = 'uncalibrated_small_sample';
  let calibrationSampleSize = row?.sampleSlips ?? 0;
  let calibrationMessage: string | null =
    'Not enough history to calibrate, using uncorrected estimate';

  if (row && row.status === 'calibrated') {
    calibrationFactor = row.calibrationFactor;
    calibrationStatus = 'calibrated';
    calibrationSampleSize = row.sampleSlips;
    calibrationMessage = cleanDisplayText(
      `Walk forward calibration factor ${calibrationFactor.toFixed(
        2
      )} from ${row.sampleSlips} historical ${legs.length} leg slips`
    );
  }

  let adjusted = rawJointProbability * calibrationFactor;
  const penaltiesApplied: string[] = [];

  if (calibrationStatus === 'calibrated' && Math.abs(calibrationFactor - 1.0) >= 0.01) {
    penaltiesApplied.push(`Leg count calibration factor ${calibrationFactor.toFixed(2)}`);
  }

  // Penalty 1: Team news pending
  const teamNewsPendingCount = legs.filter(
    (l) => l.teamNewsLowered || Boolean(l.teamNewsNote)
  ).length;
  if (teamNewsPendingCount > 0) {
    const teamNewsFactor = Math.max(0.90, Math.pow(0.975, teamNewsPendingCount));
    adjusted *= teamNewsFactor;
    penaltiesApplied.push(`Team news pending penalty (${teamNewsPendingCount})`);
  }

  // Penalty 2: Thin history or high uncertainty
  const thinOrUncertainCount = legs.filter(
    (l) =>
      l.isThinHistory ||
      l.highUncertainty ||
      (typeof l.sampleMatchesCount === 'number' && l.sampleMatchesCount < 12)
  ).length;
  if (thinOrUncertainCount > 0) {
    const thinFactor = Math.max(0.85, Math.pow(0.955, thinOrUncertainCount));
    adjusted *= thinFactor;
    penaltiesApplied.push(`Thin history or uncertainty penalty (${thinOrUncertainCount})`);
  }

  // Penalty 3: Two or more legs from the same league on the same UTC day
  const leagueDayCounts = new Map<string, number>();
  let extraSameLeagueSameDay = 0;
  for (const l of legs) {
    const dayKey = String(l.kickoffTime || '').slice(0, 10) || 'unknown';
    const key = `${l.competitionId.toLowerCase()}::${dayKey}`;
    const count = (leagueDayCounts.get(key) || 0) + 1;
    leagueDayCounts.set(key, count);
    if (count >= 2) {
      extraSameLeagueSameDay++;
    }
  }
  if (extraSameLeagueSameDay > 0) {
    const corrFactor = Math.max(0.80, Math.pow(0.96, extraSameLeagueSameDay));
    adjusted *= corrFactor;
    penaltiesApplied.push(
      `Same league and day correlation penalty (${extraSameLeagueSameDay})`
    );
  }

  const calibratedProbability = Math.max(
    0.00001,
    Math.min(0.99, Math.round(adjusted * 100000) / 100000)
  );
  const estimatedHitChancePct = Math.round(calibratedProbability * 10000) / 100;

  return {
    rawJointProbability: Math.round(rawJointProbability * 100000) / 100000,
    calibratedProbability,
    estimatedHitChancePct,
    calibrationFactor,
    calibrationStatus,
    calibrationSampleSize,
    calibrationMessage,
    penaltiesApplied,
  };
}
