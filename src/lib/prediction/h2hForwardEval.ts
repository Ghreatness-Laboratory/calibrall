// CALIBRALL: Real Settled-Game Forward Comparison (Baseline vs H2H-adjusted)
// Computes strict Brier score & log loss over real finished fixtures with recorded pre-kickoff picks.
// Never fabricates stats or outcomes: returns null metrics when 0 decisive settled games exist.

import { getLocalDatabase, isProductionRuntime } from '@/lib/supabase/client';
import { getSupabaseServiceClient } from '@/lib/supabase/serverAuth';
import { getCanonicalLeagueKey } from './calibratedParams';
import { isH2HPromotedForLeagueMarket } from './h2hConfigStore';
import { mapMarketCodeToH2HFamily } from './h2hEngine';

export interface ForwardMatchOutcome {
  homeScore: number;
  awayScore: number;
  homeHalfTimeScore?: number | null;
  awayHalfTimeScore?: number | null;
  homeYellowCards?: number | null;
  awayYellowCards?: number | null;
  homeRedCards?: number | null;
  awayRedCards?: number | null;
  homeCorners?: number | null;
  awayCorners?: number | null;
}

export interface ForwardComparisonSample {
  fixtureId: string;
  competitionCode: string;
  marketCode: string;
  selection: string;
  outcome: 0 | 1;
  baselineProb: number;
  h2hProb: number;
}

export interface ForwardComparisonSummary {
  settledCount: number;
  pendingCount: number;
  cardsSettledCount: number;
  changedHeadlineSettledCount: number;
  baselineBrier: number | null;
  h2hBrier: number | null;
  brierDelta: number | null;
  baselineLogLoss: number | null;
  h2hLogLoss: number | null;
  logLossDelta: number | null;
  baselineHitRate: number | null;
  h2hHitRate: number | null;
  cardsBaselineBrier: number | null;
  cardsH2HBrier: number | null;
  cardsBaselineLogLoss: number | null;
  cardsH2HLogLoss: number | null;
  lastSettledAt: string | null;
}

function parseLineFromCode(suffix: string): number | null {
  const digits = suffix.replace(/[^0-9]/g, '');
  if (!digits) return null;
  if (digits.length >= 2) {
    return Number(digits) / 10;
  }
  return Number(digits);
}

/**
 * Strictly grades a marketCode against real verified match statistics.
 * Returns null if match is ungradable, pushes, or lacks required real stats (never guesses).
 */
export function gradeBinaryOutcome(
  marketCode: string,
  outcome: ForwardMatchOutcome
): 0 | 1 | null {
  const code = (marketCode || '').toUpperCase();
  const hg = outcome.homeScore;
  const ag = outcome.awayScore;
  if (!Number.isFinite(hg) || !Number.isFinite(ag)) return null;
  const tg = hg + ag;

  if (code === '1X2_HOME' || code === 'MATCH_RESULT_HOME') return hg > ag ? 1 : 0;
  if (code === '1X2_AWAY' || code === 'MATCH_RESULT_AWAY') return ag > hg ? 1 : 0;
  if (code === '1X2_DRAW' || code === 'MATCH_RESULT_DRAW') return hg === ag ? 1 : 0;
  if (code === 'DC_1X') return hg >= ag ? 1 : 0;
  if (code === 'DC_X2') return ag >= hg ? 1 : 0;
  if (code === 'DC_12') return hg !== ag ? 1 : 0;
  if (code === 'DNB_HOME') return hg === ag ? null : hg > ag ? 1 : 0;
  if (code === 'DNB_AWAY') return hg === ag ? null : ag > hg ? 1 : 0;
  if (code === 'BTTS_YES') return hg > 0 && ag > 0 ? 1 : 0;
  if (code === 'BTTS_NO') return hg === 0 || ag === 0 ? 1 : 0;

  if (code.startsWith('TOTAL_GOALS_O')) {
    const line = parseLineFromCode(code.slice('TOTAL_GOALS_O'.length));
    if (line === null || tg === line) return null;
    return tg > line ? 1 : 0;
  }
  if (code.startsWith('TOTAL_GOALS_U')) {
    const line = parseLineFromCode(code.slice('TOTAL_GOALS_U'.length));
    if (line === null || tg === line) return null;
    return tg < line ? 1 : 0;
  }
  if (code.startsWith('TEAM_GOALS_HOME_O')) {
    const line = parseLineFromCode(code.slice('TEAM_GOALS_HOME_O'.length));
    if (line === null || hg === line) return null;
    return hg > line ? 1 : 0;
  }
  if (code.startsWith('TEAM_GOALS_HOME_U')) {
    const line = parseLineFromCode(code.slice('TEAM_GOALS_HOME_U'.length));
    if (line === null || hg === line) return null;
    return hg < line ? 1 : 0;
  }
  if (code.startsWith('TEAM_GOALS_AWAY_O')) {
    const line = parseLineFromCode(code.slice('TEAM_GOALS_AWAY_O'.length));
    if (line === null || ag === line) return null;
    return ag > line ? 1 : 0;
  }
  if (code.startsWith('TEAM_GOALS_AWAY_U')) {
    const line = parseLineFromCode(code.slice('TEAM_GOALS_AWAY_U'.length));
    if (line === null || ag === line) return null;
    return ag < line ? 1 : 0;
  }

  if (code.startsWith('FH_GOALS_O') || code.startsWith('FH_GOALS_U') || code.startsWith('FH_MULTI_GOALS_')) {
    if (typeof outcome.homeHalfTimeScore !== 'number' || typeof outcome.awayHalfTimeScore !== 'number') {
      return null;
    }
    const htg = outcome.homeHalfTimeScore + outcome.awayHalfTimeScore;
    if (code.startsWith('FH_GOALS_O')) {
      const line = parseLineFromCode(code.slice('FH_GOALS_O'.length));
      if (line === null || htg === line) return null;
      return htg > line ? 1 : 0;
    }
    if (code.startsWith('FH_GOALS_U')) {
      const line = parseLineFromCode(code.slice('FH_GOALS_U'.length));
      if (line === null || htg === line) return null;
      return htg < line ? 1 : 0;
    }
    const m = code.match(/(\d+)_(\d+)$/);
    if (m) {
      const minG = Number(m[1]);
      const maxG = Number(m[2]);
      return htg >= minG && htg <= maxG ? 1 : 0;
    }
  }

  if (code.startsWith('MULTI_GOALS_')) {
    const m = code.match(/(\d+)_(\d+)$/);
    if (!m) return null;
    return tg >= Number(m[1]) && tg <= Number(m[2]) ? 1 : 0;
  }
  if (code.startsWith('TEAM_MULTI_GOALS_HOME_')) {
    const m = code.match(/(\d+)_(\d+)$/);
    if (!m) return null;
    return hg >= Number(m[1]) && hg <= Number(m[2]) ? 1 : 0;
  }
  if (code.startsWith('TEAM_MULTI_GOALS_AWAY_')) {
    const m = code.match(/(\d+)_(\d+)$/);
    if (!m) return null;
    return ag >= Number(m[1]) && ag <= Number(m[2]) ? 1 : 0;
  }

  if (code.startsWith('CARDS_O') || code.startsWith('CARDS_U')) {
    if (typeof outcome.homeYellowCards !== 'number' || typeof outcome.awayYellowCards !== 'number') {
      return null;
    }
    const totalCards =
      outcome.homeYellowCards +
      outcome.awayYellowCards +
      ((outcome.homeRedCards ?? 0) + (outcome.awayRedCards ?? 0));
    const isOver = code.startsWith('CARDS_O');
    const line = parseLineFromCode(code.slice('CARDS_O'.length));
    if (line === null || totalCards === line) return null;
    return isOver ? (totalCards > line ? 1 : 0) : totalCards < line ? 1 : 0;
  }

  if (code.startsWith('CORNERS_O') || code.startsWith('CORNERS_U')) {
    if (typeof outcome.homeCorners !== 'number' || typeof outcome.awayCorners !== 'number') {
      return null;
    }
    const totalCorners = outcome.homeCorners + outcome.awayCorners;
    const isOver = code.startsWith('CORNERS_O');
    const line = parseLineFromCode(code.slice('CORNERS_O'.length));
    if (line === null || totalCorners === line) return null;
    return isOver ? (totalCorners > line ? 1 : 0) : totalCorners < line ? 1 : 0;
  }

  if (code === 'COMBO_HOME_OR_O25') return hg > ag || tg > 2.5 ? 1 : 0;
  if (code === 'COMBO_AWAY_OR_O25') return ag > hg || tg > 2.5 ? 1 : 0;
  if (code === 'COMBO_DRAW_OR_O25') return hg === ag || tg > 2.5 ? 1 : 0;
  if (code === 'COMBO_HOME_OR_BTTS') return hg > ag || (hg > 0 && ag > 0) ? 1 : 0;
  if (code === 'COMBO_AWAY_OR_BTTS') return ag > hg || (hg > 0 && ag > 0) ? 1 : 0;

  return null;
}

function clampProb(p: number): number {
  return Math.max(1e-6, Math.min(1 - 1e-6, p));
}

export function aggregateForwardComparisonSamples(
  samples: ForwardComparisonSample[],
  pendingCount: number,
  changedHeadlineSettledCount = 0,
  lastSettledAt: string | null = null
): ForwardComparisonSummary {
  const n = samples.length;
  if (n === 0) {
    return {
      settledCount: 0,
      pendingCount,
      cardsSettledCount: 0,
      changedHeadlineSettledCount,
      baselineBrier: null,
      h2hBrier: null,
      brierDelta: null,
      baselineLogLoss: null,
      h2hLogLoss: null,
      logLossDelta: null,
      baselineHitRate: null,
      h2hHitRate: null,
      cardsBaselineBrier: null,
      cardsH2HBrier: null,
      cardsBaselineLogLoss: null,
      cardsH2HLogLoss: null,
      lastSettledAt,
    };
  }

  let baseBrierSum = 0;
  let h2hBrierSum = 0;
  let baseLLSum = 0;
  let h2hLLSum = 0;
  let baseHits = 0;
  let h2hHits = 0;

  let cardsN = 0;
  let cardsBaseBrierSum = 0;
  let cardsH2HBrierSum = 0;
  let cardsBaseLLSum = 0;
  let cardsH2HLLSum = 0;

  for (const s of samples) {
    const bp = clampProb(s.baselineProb);
    const hp = clampProb(s.h2hProb);
    const y = s.outcome;
    const bBrier = (bp - y) ** 2;
    const hBrier = (hp - y) ** 2;
    const bLL = -(y * Math.log(bp) + (1 - y) * Math.log(1 - bp));
    const hLL = -(y * Math.log(hp) + (1 - y) * Math.log(1 - hp));

    baseBrierSum += bBrier;
    h2hBrierSum += hBrier;
    baseLLSum += bLL;
    h2hLLSum += hLL;
    if ((bp >= 0.5 ? 1 : 0) === y) baseHits++;
    if ((hp >= 0.5 ? 1 : 0) === y) h2hHits++;

    if (s.marketCode.toUpperCase().startsWith('CARDS_')) {
      cardsN++;
      cardsBaseBrierSum += bBrier;
      cardsH2HBrierSum += hBrier;
      cardsBaseLLSum += bLL;
      cardsH2HLLSum += hLL;
    }
  }

  const baseBrier = Number((baseBrierSum / n).toFixed(5));
  const h2hBrier = Number((h2hBrierSum / n).toFixed(5));
  const baseLL = Number((baseLLSum / n).toFixed(5));
  const h2hLL = Number((h2hLLSum / n).toFixed(5));

  return {
    settledCount: n,
    pendingCount,
    cardsSettledCount: cardsN,
    changedHeadlineSettledCount,
    baselineBrier: baseBrier,
    h2hBrier: h2hBrier,
    brierDelta: Number((baseBrier - h2hBrier).toFixed(5)),
    baselineLogLoss: baseLL,
    h2hLogLoss: h2hLL,
    logLossDelta: Number((baseLL - h2hLL).toFixed(5)),
    baselineHitRate: Number((baseHits / n).toFixed(4)),
    h2hHitRate: Number((h2hHits / n).toFixed(4)),
    cardsBaselineBrier: cardsN > 0 ? Number((cardsBaseBrierSum / cardsN).toFixed(5)) : null,
    cardsH2HBrier: cardsN > 0 ? Number((cardsH2HBrierSum / cardsN).toFixed(5)) : null,
    cardsBaselineLogLoss: cardsN > 0 ? Number((cardsBaseLLSum / cardsN).toFixed(5)) : null,
    cardsH2HLogLoss: cardsN > 0 ? Number((cardsH2HLLSum / cardsN).toFixed(5)) : null,
    lastSettledAt,
  };
}

function extractDualProbsFromPickRow(row: {
  market_code: string;
  competition_code?: string | null;
  calibrated_probability?: number | null;
  reasoning_json?: unknown;
}): { baselineProb: number; h2hProb: number; changedHeadline: boolean } | null {
  const calProb =
    typeof row.calibrated_probability === 'number' && Number.isFinite(row.calibrated_probability)
      ? row.calibrated_probability
      : null;

  let reasoning: Record<string, any> = {};
  if (typeof row.reasoning_json === 'string' && row.reasoning_json.trim()) {
    try {
      reasoning = JSON.parse(row.reasoning_json);
    } catch {
      reasoning = {};
    }
  } else if (row.reasoning_json && typeof row.reasoning_json === 'object') {
    reasoning = row.reasoning_json as Record<string, any>;
  }

  const meta = reasoning?._meta as Record<string, any> | undefined;
  const board = Array.isArray(meta?.marketBoard) ? meta!.marketBoard : [];
  const boardEntry = board.find((b: any) => b?.marketCode === row.market_code);
  const h2hPanel = meta?.h2hPanel as
    | { activeMode?: string; baselineProbWithoutH2H?: number; h2hProbWithH2H?: number }
    | undefined;
  const changedHeadline = Boolean(meta?.h2hShadowSummary?.changedByH2H);

  if (
    boardEntry &&
    typeof boardEntry.probabilityWithoutH2H === 'number' &&
    typeof boardEntry.probabilityWithH2H === 'number'
  ) {
    return {
      baselineProb: boardEntry.probabilityWithoutH2H,
      h2hProb: boardEntry.probabilityWithH2H,
      changedHeadline,
    };
  }

  if (
    typeof h2hPanel?.baselineProbWithoutH2H === 'number' &&
    typeof h2hPanel?.h2hProbWithH2H === 'number'
  ) {
    return {
      baselineProb: h2hPanel.baselineProbWithoutH2H,
      h2hProb: h2hPanel.h2hProbWithH2H,
      changedHeadline,
    };
  }

  if (calProb === null) return null;

  // For unpromoted markets or fixtures with identical baseline & H2H models, both probabilities equal calProb
  const fam = mapMarketCodeToH2HFamily(row.market_code);
  const promoted = Boolean(
    row.competition_code && fam && isH2HPromotedForLeagueMarket(row.competition_code, row.market_code, fam)
  );
  if (!promoted) {
    return {
      baselineProb: calProb,
      h2hProb: calProb,
      changedHeadline,
    };
  }

  return {
    baselineProb: calProb,
    h2hProb: calProb,
    changedHeadline,
  };
}

export async function computeForwardH2HComparison(): Promise<ForwardComparisonSummary> {
  const samples: ForwardComparisonSample[] = [];
  let pendingCount = 0;
  let changedHeadlineSettledCount = 0;
  let lastSettledAt: string | null = null;

  try {
    let pickRows: Array<{
      fixture_id: string;
      competition_code: string | null;
      kickoff_time: string | null;
      market_code: string | null;
      selection: string | null;
      calibrated_probability: number | null;
      reasoning_json: unknown;
    }> = [];

    let fixtureMap = new Map<string, ForwardMatchOutcome & { status?: string; kickoffTime?: string }>();

    const serviceClient = getSupabaseServiceClient();
    if (serviceClient) {
      const { data: picks } = await serviceClient
        .from('football_picks')
        .select('fixture_id, competition_code, kickoff_time, market_code, selection, calibrated_probability, reasoning_json')
        .not('market_code', 'is', null)
        .limit(1000);
      pickRows = Array.isArray(picks) ? picks : [];

      if (pickRows.length > 0) {
        const ids = Array.from(new Set(pickRows.map(r => r.fixture_id)));
        const { data: fxRows } = await serviceClient
          .from('fixtures')
          .select('id, status, kickoff_time, home_score, away_score, payload_json')
          .in('id', ids.slice(0, 500));
        if (Array.isArray(fxRows)) {
          for (const fx of fxRows) {
            let payload: any = {};
            try {
              payload = typeof fx.payload_json === 'string' ? JSON.parse(fx.payload_json) : fx.payload_json || {};
            } catch {
              payload = {};
            }
            if (fx.status === 'FINISHED' && typeof fx.home_score === 'number' && typeof fx.away_score === 'number') {
              fixtureMap.set(String(fx.id), {
                status: 'FINISHED',
                kickoffTime: fx.kickoff_time,
                homeScore: fx.home_score,
                awayScore: fx.away_score,
                homeHalfTimeScore: payload.homeHalfTimeScore ?? null,
                awayHalfTimeScore: payload.awayHalfTimeScore ?? null,
                homeYellowCards: payload.homeYellowCards ?? null,
                awayYellowCards: payload.awayYellowCards ?? null,
                homeRedCards: payload.homeRedCards ?? null,
                awayRedCards: payload.awayRedCards ?? null,
                homeCorners: payload.homeCorners ?? null,
                awayCorners: payload.awayCorners ?? null,
              });
            }
          }
        }
      }
    } else if (!isProductionRuntime()) {
      const db = getLocalDatabase();
      if (db) {
        pickRows = db
          .prepare(
            `SELECT fixture_id, competition_code, kickoff_time, market_code, selection, calibrated_probability, reasoning_json
             FROM football_picks
             WHERE market_code IS NOT NULL
               AND COALESCE(is_hidden, 0) = 0
               AND voided_reason IS NULL`
          )
          .all() as typeof pickRows;

        if (pickRows.length > 0) {
          const fxRows = db
            .prepare(
              `SELECT id, status, kickoff_time, home_score, away_score, payload_json
               FROM fixtures
               WHERE status = 'FINISHED' AND home_score IS NOT NULL AND away_score IS NOT NULL`
            )
            .all() as Array<{
            id: string;
            status: string;
            kickoff_time: string;
            home_score: number;
            away_score: number;
            payload_json?: string | null;
          }>;

          for (const fx of fxRows) {
            let payload: any = {};
            try {
              payload = fx.payload_json ? JSON.parse(fx.payload_json) : {};
            } catch {
              payload = {};
            }
            fixtureMap.set(String(fx.id), {
              status: 'FINISHED',
              kickoffTime: fx.kickoff_time,
              homeScore: fx.home_score,
              awayScore: fx.away_score,
              homeHalfTimeScore: payload.homeHalfTimeScore ?? null,
              awayHalfTimeScore: payload.awayHalfTimeScore ?? null,
              homeYellowCards: payload.homeYellowCards ?? null,
              awayYellowCards: payload.awayYellowCards ?? null,
              homeRedCards: payload.homeRedCards ?? null,
              awayRedCards: payload.awayRedCards ?? null,
              homeCorners: payload.homeCorners ?? null,
              awayCorners: payload.awayCorners ?? null,
            });
          }

          // Also match finished matches stored in canonical `matches` table if reasoning includes homeTeam & awayTeam
          for (const row of pickRows) {
            if (fixtureMap.has(row.fixture_id) || !row.competition_code || !row.kickoff_time) continue;
            let reasoning: any = {};
            try {
              reasoning = typeof row.reasoning_json === 'string' ? JSON.parse(row.reasoning_json) : row.reasoning_json || {};
            } catch {
              reasoning = {};
            }
            const homeName = reasoning?.homeTeam;
            const awayName = reasoning?.awayTeam;
            const datePrefix = String(row.kickoff_time).slice(0, 10);
            if (!homeName || !awayName || !datePrefix) continue;
            const canonLeague = getCanonicalLeagueKey(row.competition_code);
            const mRow = db
              .prepare(
                `SELECT date, home_score, away_score, home_ht_score, away_ht_score,
                        home_corners, away_corners, home_yellow_cards, away_yellow_cards,
                        home_red_cards, away_red_cards
                 FROM matches
                 WHERE competition_code = ?
                   AND substr(date, 1, 10) = ?
                   AND LOWER(home_team_name) = LOWER(?)
                   AND LOWER(away_team_name) = LOWER(?)
                   AND home_score IS NOT NULL AND away_score IS NOT NULL
                 LIMIT 1`
              )
              .get(canonLeague, datePrefix, homeName, awayName) as any;
            if (mRow) {
              fixtureMap.set(row.fixture_id, {
                status: 'FINISHED',
                kickoffTime: mRow.date,
                homeScore: mRow.home_score,
                awayScore: mRow.away_score,
                homeHalfTimeScore: mRow.home_ht_score ?? null,
                awayHalfTimeScore: mRow.away_ht_score ?? null,
                homeCorners: mRow.home_corners ?? null,
                awayCorners: mRow.away_corners ?? null,
                homeYellowCards: mRow.home_yellow_cards ?? null,
                awayYellowCards: mRow.away_yellow_cards ?? null,
                homeRedCards: mRow.home_red_cards ?? null,
                awayRedCards: mRow.away_red_cards ?? null,
              });
            }
          }
        }
      }
    }

    for (const row of pickRows) {
      if (!row.market_code) continue;
      const finished = fixtureMap.get(row.fixture_id);
      if (!finished) {
        pendingCount++;
        continue;
      }

      const outcome = gradeBinaryOutcome(row.market_code, finished);
      if (outcome === null) {
        continue;
      }

      const probs = extractDualProbsFromPickRow({
        market_code: row.market_code,
        competition_code: row.competition_code,
        calibrated_probability: row.calibrated_probability,
        reasoning_json: row.reasoning_json,
      });
      if (!probs) continue;

      if (probs.changedHeadline) changedHeadlineSettledCount++;
      if (finished.kickoffTime && (!lastSettledAt || finished.kickoffTime > lastSettledAt)) {
        lastSettledAt = finished.kickoffTime;
      }

      samples.push({
        fixtureId: row.fixture_id,
        competitionCode: row.competition_code || '',
        marketCode: row.market_code,
        selection: row.selection || row.market_code,
        outcome,
        baselineProb: probs.baselineProb,
        h2hProb: probs.h2hProb,
      });
    }
  } catch {
    // Return zero/null comparison cleanly on read error
  }

  return aggregateForwardComparisonSamples(
    samples,
    pendingCount,
    changedHeadlineSettledCount,
    lastSettledAt
  );
}
