/**
 * Weekly Basketball Post-Hoc Calibration Refit
 *
 * Loads finished basketball games chronologically (from Supabase in production/CI,
 * or dev-only local SQLite when remote Supabase is not configured).
 * For every league with >= 1,000 finished games:
 *   - Runs strictly causal walk-forward across game_total, home_total, away_total,
 *     h1_game_total, h1_team_total, plus extended moneyline and spread families.
 *   - Compares raw, Platt, Beta, and Isotonic PAV calibrators via expanding time-ordered folds
 *     (calibrator never sees any game it is scored on).
 *   - Selects the winning calibrator per (league, market) strictly by out-of-sample log loss.
 *   - Updates src/lib/basketball/calibratedParams.json with a deterministic calibratorVersion.
 *   - Leagues with < 1,000 finished games keep their existing calibratedParams.json entry untouched.
 *   - When Supabase is configured, persists the refit summary/version to calibration_state.
 */

import fs from 'fs';
import path from 'path';
import {
  assertServiceRoleConfigured,
  getLocalDatabase,
  isProductionRuntime,
  persistenceBackendInfo,
  supabase,
} from '../src/lib/supabase/client';
import { fetchAllRows } from '../src/lib/supabase/pagination';
import {
  buildCalibratorVersion,
  CalibratedBasketballParamsFile,
  MIN_CALIBRATION_GAMES,
  runLeagueWalkForwardBacktest,
} from '../src/lib/basketball/calibration';
import { BASKETBALL_CALIBRATION_PARAMS_STEP_KEY } from '../src/lib/basketball/calibratedParams';
import { BASKETBALL_MODEL_VERSION } from '../src/lib/basketball/picker';
import type { BasketballLeague } from '../src/lib/basketball/markets';
import type { StoredBbGame } from '../src/lib/basketball/store';

const PARAMS_PATH = path.resolve(process.cwd(), 'src/lib/basketball/calibratedParams.json');
const ALL_LEAGUES: BasketballLeague[] = ['NBA', 'NCAAB', 'EUROLEAGUE'];
const CALIBRATION_STEP_KEY = 'basketball_calibration';

function normalizeGameRow(r: any): StoredBbGame {
  return {
    id: String(r.id),
    league: String(r.league) as BasketballLeague,
    season: String(r.season),
    game_date: String(r.game_date).slice(0, 10),
    kickoff_utc: r.kickoff_utc ? String(r.kickoff_utc) : null,
    home_id: String(r.home_id),
    away_id: String(r.away_id),
    neutral: Boolean(r.neutral),
    status: 'FINISHED',
    home_pts: Number(r.home_pts),
    away_pts: Number(r.away_pts),
    h1_home: r.h1_home !== null && r.h1_home !== undefined ? Number(r.h1_home) : null,
    h1_away: r.h1_away !== null && r.h1_away !== undefined ? Number(r.h1_away) : null,
    ot_periods: Number(r.ot_periods) || 0,
    q_scores:
      typeof r.q_scores === 'string' && r.q_scores
        ? JSON.parse(r.q_scores)
        : r.q_scores || null,
    source: String(r.source || ''),
  };
}

async function loadFinishedGamesByLeague(league: BasketballLeague): Promise<StoredBbGame[]> {
  const backend = persistenceBackendInfo();
  if (backend.isRemoteSupabase && supabase) {
    const { data, error } = await fetchAllRows<any>((from, to) =>
      supabase
        .from('bb_games')
        .select(
          'id, league, season, game_date, kickoff_utc, home_id, away_id, neutral, status, home_pts, away_pts, h1_home, h1_away, ot_periods, q_scores, source'
        )
        .eq('league', league)
        .eq('status', 'FINISHED')
        .not('home_pts', 'is', null)
        .not('away_pts', 'is', null)
        .order('game_date', { ascending: true })
        .order('kickoff_utc', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to)
    );
    if (error) {
      throw new Error(`Failed loading ${league} games from Supabase: ${error.message}`);
    }
    return (data || []).map(normalizeGameRow);
  }

  const db = getLocalDatabase();
  if (!db) {
    throw new Error('Neither remote Supabase nor local dev SQLite is available.');
  }
  const rows = db
    .prepare(
      `SELECT id, league, season, game_date, kickoff_utc, home_id, away_id, neutral, status,
              home_pts, away_pts, h1_home, h1_away, ot_periods, q_scores, source
       FROM bb_games
       WHERE league = ? AND status = 'FINISHED'
         AND home_pts IS NOT NULL AND away_pts IS NOT NULL
       ORDER BY game_date ASC, kickoff_utc ASC, id ASC`
    )
    .all(league) as any[];
  return rows.map(normalizeGameRow);
}

async function main() {
  if (isProductionRuntime()) {
    assertServiceRoleConfigured();
  }
  const generatedAt = new Date().toISOString();
  const existing = JSON.parse(
    fs.readFileSync(PARAMS_PATH, 'utf8')
  ) as CalibratedBasketballParamsFile;

  const updatedLeagues = { ...existing.leagues };
  const updatedVersions: string[] = [];
  const refitReport: Array<{
    league: BasketballLeague;
    status: 'refit' | 'preserved';
    finishedGames: number;
    calibratorVersion: string;
    families: Array<{
      market: string;
      calibrator: string;
      rawEce: number | null;
      ece: number;
      rawLogLoss: number;
      calLogLoss: number;
      rawBrier: number;
      calBrier: number;
      n: number;
    }>;
  }> = [];

  for (const league of ALL_LEAGUES) {
    const games = await loadFinishedGamesByLeague(league);
    if (games.length < MIN_CALIBRATION_GAMES) {
      const prevVersion =
        existing.leagues?.[league]?.calibratorVersion ||
        `preserved_${String(existing.generatedAt || '').slice(0, 10)}`;
      console.log(
        `[bb-cal] ${league}: ${games.length} finished games (< ${MIN_CALIBRATION_GAMES}); preserving existing params (${prevVersion}).`
      );
      refitReport.push({
        league,
        status: 'preserved',
        finishedGames: games.length,
        calibratorVersion: prevVersion,
        families: [],
      });
      continue;
    }

    const summary = runLeagueWalkForwardBacktest(league, games, { generatedAt });
    updatedLeagues[league] = summary;
    const version = summary.calibratorVersion || buildCalibratorVersion(league, generatedAt, String(games.length));
    updatedVersions.push(`${league}:${version}`);

    const allFamilies = summary.families;
    console.log(
      `\n[bb-cal] ${league}: refit on ${games.length} finished games (eval=${summary.evaluatedGames}, version=${version})`
    );
    const familySummaries = allFamilies.map((f) => {
      console.log(
        `  ${f.marketCategory.padEnd(14)} | n=${String(f.sampleSize).padStart(5)} | cal=${f.calibratorType.padEnd(8)} | LL ${f.rawLogLoss.toFixed(4)}->${f.calibratedLogLoss.toFixed(4)} | Brier ${f.rawBrier.toFixed(4)}->${f.calibratedBrier.toFixed(4)} (base ${f.baselineBrier.toFixed(4)}) | ECE ${(f.rawEce ?? 0).toFixed(4)}->${f.ece.toFixed(4)} | ${f.gateAction}`
      );
      return {
        market: f.marketCategory,
        calibrator: f.calibratorType,
        rawEce: f.rawEce ?? null,
        ece: f.ece,
        rawLogLoss: f.rawLogLoss,
        calLogLoss: f.calibratedLogLoss,
        rawBrier: f.rawBrier,
        calBrier: f.calibratedBrier,
        baseBrier: f.baselineBrier,
        gateAction: f.gateAction,
        n: f.sampleSize,
      };
    });

    refitReport.push({
      league,
      status: 'refit',
      finishedGames: games.length,
      calibratorVersion: version,
      families: familySummaries,
    });
  }

  const fileVersion =
    updatedVersions.length > 0
      ? buildCalibratorVersion('ALL', generatedAt, updatedVersions.join('|'))
      : existing.calibratorVersion || buildCalibratorVersion('ALL', generatedAt, 'unchanged');

  const outFile: CalibratedBasketballParamsFile = {
    generatedAt,
    modelVersion: BASKETBALL_MODEL_VERSION,
    calibratorVersion: fileVersion,
    selectionMetric: 'time_ordered_oof_log_loss',
    minGamesPerLeague: MIN_CALIBRATION_GAMES,
    totalsOnly: false,
    leagues: updatedLeagues,
  };

  if (updatedVersions.length > 0) {
    fs.writeFileSync(PARAMS_PATH, JSON.stringify(outFile, null, 2) + '\n', 'utf8');
    console.log(`\n[bb-cal] Wrote ${PARAMS_PATH} (version=${fileVersion}).`);
  } else {
    console.log('\n[bb-cal] No league met the 1,000-game threshold; calibratedParams.json unchanged.');
  }

  const backend = persistenceBackendInfo();
  if (backend.isRemoteSupabase && supabase) {
    const { error: paramsErr } = await supabase.from('calibration_state').upsert(
      {
        step_key: BASKETBALL_CALIBRATION_PARAMS_STEP_KEY,
        status: 'COMPLETED',
        sport: 'basketball',
        metadata: outFile,
        updated_at: generatedAt,
      },
      { onConflict: 'step_key' }
    );
    if (paramsErr) {
      const msg = `Failed to persist full basketball calibrator params to calibration_state (${BASKETBALL_CALIBRATION_PARAMS_STEP_KEY}): ${paramsErr.message}`;
      if (isProductionRuntime()) throw new Error(msg);
      console.warn(`[bb-cal] ${msg}`);
    } else {
      console.log(
        `[bb-cal] Persisted full calibrator params (platt/beta/isotonic/stats) to Supabase calibration_state (${BASKETBALL_CALIBRATION_PARAMS_STEP_KEY}).`
      );
    }

    const { error } = await supabase.from('calibration_state').upsert(
      {
        step_key: CALIBRATION_STEP_KEY,
        status: 'COMPLETED',
        sport: 'basketball',
        metadata: {
          calibratorVersion: fileVersion,
          modelVersion: BASKETBALL_MODEL_VERSION,
          selectionMetric: 'time_ordered_oof_log_loss',
          paramsStepKey: BASKETBALL_CALIBRATION_PARAMS_STEP_KEY,
          generatedAt,
          leagues: refitReport,
        },
        updated_at: generatedAt,
      },
      { onConflict: 'step_key' }
    );
    if (error) {
      console.warn(`[bb-cal] calibration_state upsert warning: ${error.message}`);
    } else {
      console.log(`[bb-cal] Recorded calibration summary in Supabase calibration_state (${CALIBRATION_STEP_KEY}).`);
    }
  } else if (isProductionRuntime()) {
    throw new Error('SUPABASE_SERVICE_ROLE_KEY not set — refusing to write calibrator params locally in production.');
  }
}

main().catch((err) => {
  console.error('[bb-cal] Fatal error:', err);
  process.exit(1);
});
