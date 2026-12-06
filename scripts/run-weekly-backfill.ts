import { parse } from 'csv-parse/sync';
import { NextRequest } from 'next/server';
import { POST as backfillPost } from '../src/app/api/admin/backfill/route';

const EUROPEAN_LEAGUES = [
  'E0', 'E1', 'E2', 'E3', 'EC', 'SC0', 'SC1', 'SC2', 'SC3',
  'SP1', 'SP2', 'I1', 'I2', 'D1', 'D2', 'F1', 'F2', 'N1',
  'B1', 'P1', 'T1', 'G1',
];

const EXTRA_LEAGUES = [
  'ARG', 'AUT', 'BSA', 'CHN', 'DNK', 'FIN', 'IRL', 'JPN',
  'MEX', 'NOR', 'POL', 'ROU', 'RUS', 'SWE', 'SWZ', 'USA',
];

async function runDirectInRunner(): Promise<void> {
  const secret =
    process.env.ADMIN_SECRET?.trim() ||
    'direct-github-runner-secret-placeholder-32chars';
  if (!process.env.ADMIN_SECRET) {
    process.env.ADMIN_SECRET = secret;
  }

  console.log('[weekly-backfill] Running CSV backfills directly inside GitHub Actions runner.');
  const jobs = [
    ...EUROPEAN_LEAGUES.map((league) => ({ league, season: '2627' })),
    ...EXTRA_LEAGUES.map((league) => ({ league, season: '2026' })),
  ];

  // Quick parser reference sanity check
  if (typeof parse !== 'function') {
    throw new Error('csv-parse unavailable');
  }

  for (const job of jobs) {
    const req = new NextRequest(
      `http://localhost:3000/api/admin/backfill?league=${job.league}&season=${job.season}`,
      {
        method: 'POST',
        headers: { 'x-admin-secret': secret },
      }
    );
    const res = await backfillPost(req);
    const json = await res.json().catch(() => ({}));
    console.log(
      `  ${job.league} ${job.season} -> status=${res.status} inserted=${json?.rowsInserted ?? 0} skipped=${json?.rowsSkipped ?? 0}`
    );
  }
}

async function runHttpFallback(): Promise<void> {
  const appUrl = process.env.CALIBRALL_APP_URL?.trim();
  const adminSecret = process.env.ADMIN_SECRET?.trim();
  if (!appUrl || !adminSecret) {
    throw new Error('Configure SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY or CALIBRALL_APP_URL + ADMIN_SECRET.');
  }

  const base = appUrl.replace(/\/+$/, '');
  const jobs = [
    ...EUROPEAN_LEAGUES.map((league) => ({ league, season: '2627' })),
    ...EXTRA_LEAGUES.map((league) => ({ league, season: '2026' })),
  ];

  for (const job of jobs) {
    const res = await fetch(
      `${base}/api/admin/backfill?league=${job.league}&season=${job.season}`,
      {
        method: 'POST',
        headers: { 'x-admin-secret': adminSecret },
      }
    );
    const snippet = (await res.text()).slice(0, 200);
    console.log(`  ${job.league} ${job.season} -> HTTP ${res.status}: ${snippet}`);
    await new Promise((r) => setTimeout(r, 750));
  }
}

async function main() {
  const hasSupabase =
    Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || process.env.SUPABASE_URL?.trim()) &&
    Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim());

  if (hasSupabase) {
    await runDirectInRunner();
  } else {
    await runHttpFallback();
  }
}

main().catch((err) => {
  console.error('[weekly-backfill] Fatal error:', err);
  process.exit(1);
});
