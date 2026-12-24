import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { getLocalDatabase } from '../src/lib/supabase/client';

type LeagueGroupKey = 'UK_WITH_REF' | 'EURO_NO_REF' | 'EXTRA_GOALS_ONLY';
const GROUPS: LeagueGroupKey[] = ['UK_WITH_REF', 'EURO_NO_REF', 'EXTRA_GOALS_ONLY'];

interface WalkForwardEntry {
  leagueGroup: LeagueGroupKey;
  market: string;
  matches: number;
  samples: number;
  modelBrier: number;
  baseBrier: number;
  brierSkill: number;
  ci95Lower: number;
  ci95Upper: number;
  allowed: boolean;
  reason?: string;
}

interface CalibratedParamsShape {
  generatedAt?: string;
  totalFinishedMatches?: number;
  walkForwardMarketValidation: Record<LeagueGroupKey, Record<string, WalkForwardEntry>>;
}

function readSnapshot(): CalibratedParamsShape {
  const paramsPath = path.join(process.cwd(), 'src/lib/prediction/calibratedParams.json');
  return JSON.parse(fs.readFileSync(paramsPath, 'utf8')) as CalibratedParamsShape;
}

function readShotsArtifact(): {
  walkForwardWindow?: { totalMatches?: number };
  byFamily?: Record<
    string,
    { nMatches?: number; bss?: number; bssCi95?: [number, number] }
  >;
} | null {
  try {
    const p = path.join(process.cwd(), 'src/lib/prediction/shotsArtifact.json');
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch {
    return null;
  }
}

function passesUnchangedEvidenceGate(entry: WalkForwardEntry | undefined): boolean {
  if (!entry) return false;
  return entry.matches >= 30 && entry.brierSkill > 0 && entry.ci95Lower > 0;
}

function formatCell(entry: WalkForwardEntry | undefined): string {
  if (!entry || entry.matches === 0) return 'N/A (n=0)';
  const ok = passesUnchangedEvidenceGate(entry);
  const bss = `${entry.brierSkill >= 0 ? '+' : ''}${entry.brierSkill.toFixed(4)}`;
  const ci = `[${entry.ci95Lower.toFixed(4)}, ${entry.ci95Upper.toFixed(4)}]`;
  return `${ok ? 'Validated' : 'Not validated'} ${bss} ${ci} (n=${entry.matches})`;
}

function hasPopulatedLocalDb(): boolean {
  try {
    const db = getLocalDatabase();
    if (!db) return false;
    const row = db.prepare('SELECT COUNT(*) as c FROM historical_matches').get() as { c?: number };
    return Number(row?.c || 0) > 0;
  } catch {
    return false;
  }
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const checkOnly = args.has('--check-only');
  const before = readSnapshot();

  const canRunCalibration =
    !checkOnly &&
    (hasPopulatedLocalDb() ||
      Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY && (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL)));

  if (canRunCalibration) {
    console.log('[retest_market_validation] Running walk-forward recalibration via scripts/calibrate_models_from_db.ts...');
    execFileSync(
      process.execPath,
      [path.join(process.cwd(), 'node_modules/tsx/dist/cli.mjs'), 'scripts/calibrate_models_from_db.ts'],
      { stdio: 'inherit', env: process.env }
    );
  } else {
    console.log(
      checkOnly
        ? '[retest_market_validation] --check-only mode: auditing current calibratedParams.json without recalibrating.'
        : '[retest_market_validation] No populated local DB or Supabase service-role env found; auditing current calibratedParams.json.'
    );
  }

  const after = readSnapshot();
  const marketKeys = Object.keys(after.walkForwardMarketValidation?.UK_WITH_REF || {});

  const lines: string[] = [];
  lines.push(`# Monthly Market Validation Report`);
  lines.push(`Generated from calibratedParams.json (${after.generatedAt || 'unknown'}, ${after.totalFinishedMatches || 0} finished matches).`);
  lines.push(`Evidence gate unchanged: matches >= 30 && BSS > 0 && 95% CI lower > 0.`);
  lines.push('');
  lines.push(`| Market | UK_WITH_REF | EURO_NO_REF | EXTRA_GOALS_ONLY |`);
  lines.push(`| --- | --- | --- | --- |`);

  const statusChanges: string[] = [];
  for (const market of marketKeys) {
    const rowCells = GROUPS.map((g) => {
      const prevEntry = before.walkForwardMarketValidation?.[g]?.[market];
      const nextEntry = after.walkForwardMarketValidation?.[g]?.[market];
      const prevOk = passesUnchangedEvidenceGate(prevEntry);
      const nextOk = passesUnchangedEvidenceGate(nextEntry);
      if (canRunCalibration && prevOk !== nextOk) {
        statusChanges.push(`${market} (${g}): ${prevOk ? 'Validated' : 'Not validated'} -> ${nextOk ? 'Validated' : 'Not validated'}`);
      }
      return formatCell(nextEntry);
    });
    lines.push(`| ${market} | ${rowCells.join(' | ')} |`);
  }

  const shots = readShotsArtifact();
  if (shots?.byFamily) {
    for (const [fam, rep] of Object.entries(shots.byFamily)) {
      const n = Number(rep?.nMatches || 0);
      const bss = Number(rep?.bss || 0);
      const ci = rep?.bssCi95 || [-1, 1];
      const cell =
        n >= 30 && bss > 0 && ci[0] > 0
          ? `Validated +${bss.toFixed(4)} [${ci[0].toFixed(4)}, ${ci[1].toFixed(4)}] (n=${n})`
          : `Not validated (n=${n})`;
      lines.push(`| ${fam} | ${cell} | ${cell} | ${cell} |`);
    }
  }

  lines.push('');
  if (statusChanges.length > 0) {
    lines.push(`## Status changes (${statusChanges.length})`);
    for (const ch of statusChanges) lines.push(`- ${ch}`);
  } else {
    lines.push(`No market changed validation status. Retest when more settled matches are available.`);
  }

  const report = lines.join('\n');
  console.log(report);

  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (summaryPath) {
    fs.appendFileSync(summaryPath, report + '\n', 'utf8');
  }
}

main().catch((err) => {
  console.error('[retest_market_validation] Failed:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
