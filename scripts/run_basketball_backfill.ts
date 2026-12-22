/**
 * CLI runner for Basketball historical backfill (NBA, NCAAB D1, EuroLeague).
 * Usage:
 *   npx tsx scripts/run_basketball_backfill.ts [--dry-run] [--league=NBA|NCAAB|EUROLEAGUE] [--fill-half-scores] [--resume] [--skip-logos]
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  BasketballLeague,
  BASKETBALL_LEAGUE_SEASONS,
  CURRENT_BASKETBALL_SEASON,
} from '../src/lib/basketball/markets';
import {
  upsertBasketballData,
  getBasketballDataStatus,
  getGameDatesMissingHalfScores,
} from '../src/lib/basketball/store';
import { fetchHoopRSeason } from '../src/lib/basketball/sources/hoopRSource';
import {
  fetchEspnScoreboardDates,
  fetchEspnBasketballTeamLogos,
  getCurrentSeasonDateWindow,
} from '../src/lib/basketball/sources/espnScoreboardSource';
import { fetchEuroLeagueSeason } from '../src/lib/basketball/sources/euroleagueSource';
import { syncBasketballTeamLogosFromMap } from '../src/lib/data/teamLogosService';
import { getLocalDatabase, persistenceBackendInfo, supabase } from '../src/lib/supabase/client';
import { chunkArray } from '../src/lib/supabase/pagination';

interface BackfillCheckpoint {
  completedSteps: string[];
  updatedAt: string;
}

function getDbFileStats(): { dbBytes: number; walBytes: number; shmBytes: number; totalBytes: number } {
  const base = path.join(process.cwd(), 'data', 'supabase.db');
  const sizeOf = (p: string) => (fs.existsSync(p) ? fs.statSync(p).size : 0);
  const dbBytes = sizeOf(base);
  const walBytes = sizeOf(`${base}-wal`);
  const shmBytes = sizeOf(`${base}-shm`);
  return { dbBytes, walBytes, shmBytes, totalBytes: dbBytes + walBytes + shmBytes };
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function loadCheckpoint(filePath: string): BackfillCheckpoint {
  try {
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      if (Array.isArray(parsed?.completedSteps)) {
        return { completedSteps: parsed.completedSteps.map(String), updatedAt: String(parsed.updatedAt || '') };
      }
    }
  } catch {
    // ignore corrupt checkpoint
  }
  return { completedSteps: [], updatedAt: new Date().toISOString() };
}

function saveCheckpoint(filePath: string, checkpoint: BackfillCheckpoint): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  checkpoint.updatedAt = new Date().toISOString();
  fs.writeFileSync(filePath, JSON.stringify(checkpoint, null, 2), 'utf8');
}

const CHECKPOINT_STEP_KEY = 'basketball_backfill';

async function loadCheckpointAsync(filePath: string): Promise<BackfillCheckpoint> {
  const backend = persistenceBackendInfo();
  if (backend.isRemoteSupabase && supabase) {
    try {
      const { data } = await supabase
        .from('sync_step_state')
        .select('metadata, updated_at')
        .eq('step_key', CHECKPOINT_STEP_KEY)
        .maybeSingle();
      const steps = (data?.metadata as any)?.completedSteps;
      if (Array.isArray(steps)) {
        return { completedSteps: steps.map(String), updatedAt: String(data?.updated_at || '') };
      }
    } catch {
      // fall through to file checkpoint
    }
  }
  return loadCheckpoint(filePath);
}

async function saveCheckpointAsync(filePath: string, checkpoint: BackfillCheckpoint): Promise<void> {
  checkpoint.updatedAt = new Date().toISOString();
  const backend = persistenceBackendInfo();
  if (backend.isRemoteSupabase && supabase) {
    try {
      await supabase.from('sync_step_state').upsert(
        {
          step_key: CHECKPOINT_STEP_KEY,
          status: 'PARTIAL',
          sport: 'basketball',
          metadata: { completedSteps: checkpoint.completedSteps },
          updated_at: checkpoint.updatedAt,
        },
        { onConflict: 'step_key' }
      );
      return;
    } catch (err: any) {
      console.warn(`Supabase checkpoint write warning: ${err?.message || err}`);
    }
  }
  saveCheckpoint(filePath, checkpoint);
}

function compactLocalSqlite(): void {
  if (!persistenceBackendInfo().isLocalSqlite) return;
  const db = getLocalDatabase();
  if (!db) return;
  try {
    db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    db.exec('VACUUM;');
    db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  } catch (err: any) {
    console.warn(`SQLite compaction warning: ${err?.message || err}`);
  }
}

async function main() {
  const tStart = Date.now();
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const fillHalfScores = args.includes('--fill-half-scores');
  const resume = args.includes('--resume');
  const skipLogos = args.includes('--skip-logos');
  const budgetArg = args.find((a) => a.startsWith('--time-budget-ms='))?.split('=')[1];
  const timeBudgetMs = budgetArg && Number.isFinite(Number(budgetArg)) ? Math.max(10_000, Number(budgetArg)) : 0;
  const isBudgetExceeded = () => timeBudgetMs > 0 && Date.now() - tStart >= timeBudgetMs;

  const halfFillSeasonsArg = args.find((a) => a.startsWith('--half-seasons='))?.split('=')[1];
  const halfFillSeasonsFilter = halfFillSeasonsArg
    ? new Set(halfFillSeasonsArg.split(',').map((s) => s.trim()))
    : null;
  const leagueArg = args.find((a) => a.startsWith('--league='))?.split('=')[1]?.toUpperCase() as
    | BasketballLeague
    | undefined;

  const backend = persistenceBackendInfo();
  if (!dryRun && !backend.isConfigured) {
    throw new Error(backend.message);
  }

  const targetLeagues: BasketballLeague[] = leagueArg
    ? [leagueArg]
    : ['NBA', 'NCAAB', 'EUROLEAGUE'];

  const checkpointPath = path.join(process.cwd(), '.tmp', 'bb_backfill_checkpoint.json');
  const checkpoint: BackfillCheckpoint = resume
    ? await loadCheckpointAsync(checkpointPath)
    : { completedSteps: [], updatedAt: new Date().toISOString() };
  const doneSet = new Set(checkpoint.completedSteps);

  const markStepDone = async (key: string) => {
    if (dryRun) return;
    if (!doneSet.has(key)) {
      doneSet.add(key);
      checkpoint.completedSteps.push(key);
      await saveCheckpointAsync(checkpointPath, checkpoint);
    }
  };

  let pausedForBudget = false;
  const sizeBefore = backend.isLocalSqlite ? getDbFileStats() : null;

  console.log('=== CALIBRALL BASKETBALL BACKFILL RUNNER ===');
  console.log(
    `Backend: ${backend.backend} | Mode: ${dryRun ? 'DRY RUN (no DB writes)' : 'LIVE WRITE'} | Resume: ${resume ? 'ON' : 'OFF'}${timeBudgetMs > 0 ? ` | Budget: ${timeBudgetMs}ms` : ''}`
  );
  console.log(`Leagues: ${targetLeagues.join(', ')}`);
  console.log(`ESPN historical half-score gap-fill: ${fillHalfScores ? 'ENABLED' : 'OFF'}`);
  if (sizeBefore) {
    console.log(
      `SQLite size BEFORE: db=${formatBytes(sizeBefore.dbBytes)} wal=${formatBytes(sizeBefore.walBytes)} shm=${formatBytes(sizeBefore.shmBytes)} total=${formatBytes(sizeBefore.totalBytes)}\n`
    );
  }

  const allEspnLogoUrls: Record<string, string> = {};

  for (const league of targetLeagues) {
    const seasons = BASKETBALL_LEAGUE_SEASONS[league];
    console.log(`\n--- ${league} (${seasons.length} seasons) ---`);

    if (league === 'EUROLEAGUE') {
      for (const season of seasons) {
        const stepKey = `EUROLEAGUE:${season}`;
        if (resume && doneSet.has(stepKey)) {
          console.log(`  [EUROLEAGUE ${season}] skipped (checkpoint)`);
          continue;
        }
        const res = await fetchEuroLeagueSeason(season);
        const withHalf = res.games.filter((g) => g.h1_home !== null && g.h1_away !== null).length;
        const pct = res.games.length > 0 ? Math.round((withHalf * 1000) / res.games.length) / 10 : 0;
        const upsert = await upsertBasketballData(res.teams, res.games, res.unresolvedTeams, dryRun);
        if (upsert.errors.length > 0) {
          throw new Error(`EuroLeague ${season} failed: ${upsert.errors.join(' | ')}`);
        }
        console.log(
          `  [EUROLEAGUE ${season}] read=${res.rowsRead} valid=${res.games.length} skipped=${res.rowsSkipped} half=${pct}% unresolved=${res.unresolvedTeams.length} written=${dryRun ? 0 : upsert.inserted}`
        );
        await markStepDone(stepKey);
        if (isBudgetExceeded()) {
          pausedForBudget = true;
          break;
        }
      }
      if (pausedForBudget) break;
      continue;
    }

    // NBA / NCAAB: 1) hoopR parquet per season
    for (const season of seasons) {
      const stepKey = `${league}:hoopR:${season}`;
      if (resume && doneSet.has(stepKey)) {
        console.log(`  [${league} ${season} hoopR] skipped (checkpoint)`);
        continue;
      }
      const res = await fetchHoopRSeason(league, season);
      const withHalf = res.games.filter((g) => g.h1_home !== null && g.h1_away !== null).length;
      const pct = res.games.length > 0 ? Math.round((withHalf * 1000) / res.games.length) / 10 : 0;
      const upsert = await upsertBasketballData(res.teams, res.games, res.unresolvedTeams, dryRun);
      if (upsert.errors.length > 0) {
        throw new Error(`${league} ${season} hoopR failed: ${upsert.errors.join(' | ')}`);
      }
      console.log(
        `  [${league} ${season} hoopR] read=${res.rowsRead} valid=${res.games.length} skipped=${res.rowsSkipped} (type=${res.skippedReasons.nonTargetSeasonType}, nonD1/AllStar=${res.skippedReasons.exhibitionOrNonD1}, unres=${res.skippedReasons.unresolvedTeam}) half=${pct}% written=${dryRun ? 0 : upsert.inserted}`
      );
      await markStepDone(stepKey);
      if (isBudgetExceeded()) {
        pausedForBudget = true;
        break;
      }
    }
    if (pausedForBudget) break;

    // 2) Current season ESPN scoreboard gap-fill in resumable 20-date batches
    const currentDates = getCurrentSeasonDateWindow(CURRENT_BASKETBALL_SEASON);
    const dateBatches = chunkArray(currentDates, 20);
    let currGamesTotal = 0;
    let currWrittenTotal = 0;
    let currSkippedTotal = 0;

    for (let bIdx = 0; bIdx < dateBatches.length; bIdx++) {
      const batch = dateBatches[bIdx];
      const stepKey = `${league}:espn:${CURRENT_BASKETBALL_SEASON}:batch_${bIdx}`;
      if (resume && doneSet.has(stepKey)) {
        continue;
      }
      const espnCurr = await fetchEspnScoreboardDates({
        league,
        season: CURRENT_BASKETBALL_SEASON,
        dates: batch,
        delayMs: 90,
        concurrency: 2,
      });
      Object.assign(allEspnLogoUrls, espnCurr.logoUrlsByTeamId);
      const upsertCurr = await upsertBasketballData(
        espnCurr.teams,
        espnCurr.games,
        espnCurr.unresolvedTeams,
        dryRun
      );
      if (upsertCurr.errors.length > 0) {
        throw new Error(`${league} current ESPN batch ${bIdx} failed: ${upsertCurr.errors.join(' | ')}`);
      }
      currGamesTotal += espnCurr.games.length;
      currWrittenTotal += dryRun ? 0 : upsertCurr.inserted;
      currSkippedTotal += espnCurr.rowsSkipped;
      await markStepDone(stepKey);
      if (isBudgetExceeded()) {
        pausedForBudget = true;
        break;
      }
    }
    console.log(
      `  [${league} ${CURRENT_BASKETBALL_SEASON} ESPN gap-fill] dates=${currentDates.length} batches=${dateBatches.length} games=${currGamesTotal} skipped=${currSkippedTotal} written=${currWrittenTotal}${pausedForBudget ? ' (paused: time budget)' : ''}`
    );
    if (pausedForBudget) break;

    // 3) ESPN Team Catalog Logos (all NBA & NCAAB D1 teams)
    if (!skipLogos && !dryRun) {
      try {
        const catalogLogos = await fetchEspnBasketballTeamLogos(league);
        Object.assign(allEspnLogoUrls, catalogLogos);
        console.log(`  [${league} ESPN team logos] discovered=${Object.keys(catalogLogos).length}`);
      } catch (err: any) {
        console.warn(`  [${league} ESPN team logos warning]: ${err?.message || err}`);
      }
    }

    // 4) Optional historical half-score gap-fill via ESPN in resumable 20-date batches
    if (fillHalfScores && !dryRun) {
      for (const season of seasons) {
        if (halfFillSeasonsFilter && !halfFillSeasonsFilter.has(season)) continue;
        const missing = await getGameDatesMissingHalfScores(league, season);
        if (missing.dates.length === 0) continue;
        console.log(
          `  [${league} ${season} ESPN half-fill] querying ${missing.dates.length} dates (${missing.totalGamesMissing} games missing h1)...`
        );
        const histBatches = chunkArray(missing.dates, 20);
        let filledTotal = 0;
        let updatedTotal = 0;
        for (let bIdx = 0; bIdx < histBatches.length; bIdx++) {
          const batch = histBatches[bIdx];
          const stepKey = `${league}:halffill:${season}:batch_${bIdx}`;
          if (resume && doneSet.has(stepKey)) continue;
          const espnHist = await fetchEspnScoreboardDates({
            league,
            season,
            dates: batch,
            delayMs: 80,
            concurrency: 3,
          });
          Object.assign(allEspnLogoUrls, espnHist.logoUrlsByTeamId);
          const upsertHist = await upsertBasketballData(
            espnHist.teams,
            espnHist.games,
            espnHist.unresolvedTeams,
            false
          );
          if (upsertHist.errors.length > 0) {
            throw new Error(`${league} ${season} ESPN half-fill failed: ${upsertHist.errors.join(' | ')}`);
          }
          filledTotal += espnHist.games.filter((g) => g.h1_home !== null && g.h1_away !== null).length;
          updatedTotal += upsertHist.inserted;
          await markStepDone(stepKey);
          if (isBudgetExceeded()) {
            pausedForBudget = true;
            break;
          }
        }
        console.log(`    -> half-scores recovered=${filledTotal} rows updated=${updatedTotal}`);
        if (pausedForBudget) break;
      }
      if (pausedForBudget) break;
    }
  }

  if (pausedForBudget) {
    console.log(`\nTime budget (${timeBudgetMs}ms) reached — checkpoint saved (${checkpoint.completedSteps.length} steps). Re-run with --resume to continue.`);
  }

  if (!dryRun && !skipLogos && Object.keys(allEspnLogoUrls).length > 0) {
    console.log(`\n=== SYNCING BASKETBALL TEAM LOGOS (${Object.keys(allEspnLogoUrls).length} URLs) ===`);
    const logoRes = await syncBasketballTeamLogosFromMap(allEspnLogoUrls, 'espn_scoreboard', {
      concurrency: 5,
    });
    console.log(
      `  checked=${logoRes.checked} skippedExisting=${logoRes.skippedExisting} relinked=${logoRes.relinkedStorage} downloaded=${logoRes.updated} failed=${logoRes.failed}`
    );
  }

  if (!dryRun) {
    compactLocalSqlite();
  }

  console.log('\n=== DATA STATUS REPORT ===');
  const status = await getBasketballDataStatus();
  console.log(
    `Total games: ${status.totalGames} | Canonical teams: ${status.totalTeams} | Earliest: ${status.earliestDate} | Latest: ${status.latestDate} | Unresolved: ${status.unresolvedTeamsCount} | Method: ${status.aggregationMethod}`
  );
  console.log('\nLeague Summary:');
  for (const l of status.leagueSummary) {
    console.log(
      `  ${l.league.padEnd(11)} | games=${String(l.count).padStart(6)} | finished=${String(l.finishedCount).padStart(6)} | half=${String(l.withHalfScoresCount).padStart(6)} (${l.halfScoresPct}%) | latest=${l.latestDate}`
    );
  }
  console.log('\nPer League & Season:');
  for (const row of status.gamesPerLeagueAndSeason) {
    console.log(
      `  ${row.league.padEnd(11)} ${row.season} | games=${String(row.count).padStart(5)} | finished=${String(row.finishedCount).padStart(5)} | half=${String(row.withHalfScoresCount).padStart(5)} (${String(row.halfScoresPct).padStart(5)}%) | ${row.earliestDate}..${row.latestDate}`
    );
  }

  if (status.unresolvedTeams.length > 0) {
    console.log('\nUnresolved Team Names:');
    for (const u of status.unresolvedTeams) {
      console.log(`  [${u.sourceProvider}] ${u.sourceName} (${u.count}x)`);
    }
  }

  if (sizeBefore) {
    const sizeAfter = getDbFileStats();
    console.log(
      `\nSQLite size BEFORE: db=${formatBytes(sizeBefore.dbBytes)} wal=${formatBytes(sizeBefore.walBytes)} shm=${formatBytes(sizeBefore.shmBytes)} total=${formatBytes(sizeBefore.totalBytes)}`
    );
    console.log(
      `SQLite size AFTER:  db=${formatBytes(sizeAfter.dbBytes)} wal=${formatBytes(sizeAfter.walBytes)} shm=${formatBytes(sizeAfter.shmBytes)} total=${formatBytes(sizeAfter.totalBytes)}`
    );
  }
}

main().catch((err) => {
  console.error('Backfill failed:', err);
  process.exit(1);
});
