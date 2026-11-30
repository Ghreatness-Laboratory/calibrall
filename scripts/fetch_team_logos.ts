import fs from 'node:fs/promises';
import path from 'node:path';
import {
  fetchMissingTeamLogos,
  getTeamsLogoSummaryAndMissing,
} from '../src/lib/data/teamLogosService';

async function main() {
  console.log('[fetch_team_logos] Checking initial teams coverage...');
  const before = await getTeamsLogoSummaryAndMissing();
  console.log(
    `[BEFORE] ${before.withLogo}/${before.totalTeams} teams have logos (${before.missing} missing) across ${before.byLeague.length} leagues.`
  );

  const report = await fetchMissingTeamLogos({
    timeBudgetMs: 0,
  });

  const crestsDir = path.resolve(process.cwd(), 'public', 'crests');
  let localFiles = 0;
  let totalBytes = 0;
  try {
    const entries = await fs.readdir(crestsDir);
    for (const entry of entries) {
      if (!entry.endsWith('.webp') && !entry.endsWith('.png')) continue;
      const st = await fs.stat(path.join(crestsDir, entry));
      if (st.isFile()) {
        localFiles++;
        totalBytes += st.size;
      }
    }
  } catch {
    // Directory may not exist if remote Supabase Storage is configured
  }

  console.log('\n=== TEAM LOGOS REPORT ===');
  console.log(
    `Before: ${report.before.withLogo}/${report.before.totalTeams} (${report.before.missing} missing)`
  );
  console.log(
    `After:  ${report.after.withLogo}/${report.after.totalTeams} (${report.after.missing} missing)`
  );
  console.log(
    `Added:  +${report.updatedCount} (football-data.org: ${report.updatedBySource.footballDataOrg}, thesportsdb: ${report.updatedBySource.theSportsDb})`
  );
  console.log(
    `API Calls: football-data.org=${report.apiCallsMade.footballDataOrg}, thesportsdb=${report.apiCallsMade.theSportsDb}`
  );
  console.log(
    `Local Storage: ${localFiles} files, ${(totalBytes / 1024 / 1024).toFixed(2)} MB`
  );

  console.log('\n=== PER LEAGUE (BEFORE -> AFTER / TOTAL) ===');
  const beforeByCode = new Map(report.before.byLeague.map((l) => [l.competitionCode, l]));
  for (const afterLeague of report.after.byLeague) {
    const b = beforeByCode.get(afterLeague.competitionCode);
    const bWith = b ? b.withLogo : 0;
    console.log(
      `  ${afterLeague.competitionCode.padEnd(5)} ${afterLeague.competitionName.padEnd(32)} ${String(bWith).padStart(3)} -> ${String(afterLeague.withLogo).padStart(3)} / ${String(afterLeague.total).padStart(3)} (missing: ${afterLeague.missing})`
    );
  }

  console.log(`\n=== STILL MISSING (${report.stillMissingTeams.length}) ===`);
  for (const t of report.stillMissingTeams) {
    console.log(`  [${t.competitionCode}] ${t.name} (${t.id})`);
  }

  if (report.skippedReasons.length > 0) {
    console.log('\n=== SKIPPED / NOTES ===');
    for (const r of report.skippedReasons) {
      console.log(`  - ${r}`);
    }
  }

  await fs.writeFile(
    '/tmp/team_logos_report.json',
    JSON.stringify(
      {
        ...report,
        localFiles,
        totalBytes,
      },
      null,
      2
    ),
    'utf8'
  );
}

main().catch((err) => {
  console.error('[fetch_team_logos] FAILED:', err);
  process.exit(1);
});
