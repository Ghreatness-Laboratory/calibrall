import { ALL_SYNC_STEPS, runDailyRetentionIfDue, runSyncStep } from '../src/lib/data/syncStepService';

async function runDirectInRunner(): Promise<void> {
  console.log('[scheduled-sync] Running directly inside GitHub Actions runner (0 Vercel CPU).');
  for (const step of ALL_SYNC_STEPS) {
    const mode = step === 'fixtures' ? 'full' : 'full';
    console.log(`\n=== Running step: ${step} ===`);
    const res = await runSyncStep(step, {
      sport: 'all',
      mode,
      timeBudgetMs: 120_000,
    });
    console.log(
      `[sync:${step}] ok=${res.ok} status=${res.status} processed=${res.state.processedItems} durationMs=${res.durationMs}`
    );
    if (!res.ok) {
      throw new Error(`Sync step '${step}' failed: ${res.state.lastError || res.status}`);
    }
  }

  console.log('\n=== Checking daily retention cleanup ===');
  const retentionRes = await runDailyRetentionIfDue();
  console.log('[sync:retention]', JSON.stringify(retentionRes));

  const appUrl = process.env.CALIBRALL_APP_URL?.trim();
  const revalSecret = process.env.REVALIDATE_SECRET?.trim();
  if (appUrl && revalSecret) {
    const target = `${appUrl.replace(/\/+$/, '')}/api/revalidate`;
    await fetch(target, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-revalidate-secret': revalSecret,
      },
      body: JSON.stringify({ paths: ['/fixtures', '/predictions', '/markets', '/performance'] }),
    }).catch(() => {});
  }
}

async function runBatchedHttpFallback(): Promise<void> {
  const appUrl = process.env.CALIBRALL_APP_URL?.trim();
  const syncSecret = (process.env.SYNC_SECRET || process.env.CRON_SECRET || '').trim();
  if (!appUrl || !syncSecret) {
    throw new Error(
      'Configure either SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY or CALIBRALL_APP_URL + SYNC_SECRET.'
    );
  }

  const targetUrl = `${appUrl.replace(/\/+$/, '')}/api/v1/sync?step=all&sport=all&mode=full`;
  console.log(`[scheduled-sync] Calling single batched HTTP sync endpoint: ${targetUrl}`);
  const res = await fetch(targetUrl, {
    method: 'POST',
    headers: {
      'x-sync-secret': syncSecret,
      'Content-Type': 'application/json',
    },
  });
  const text = await res.text();
  console.log(`[scheduled-sync] HTTP ${res.status}: ${text.slice(0, 600)}`);
  if (!res.ok) {
    throw new Error(`Batched sync HTTP ${res.status}`);
  }
}

async function main() {
  const hasSupabase =
    Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || process.env.SUPABASE_URL?.trim()) &&
    Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim());

  if (hasSupabase) {
    await runDirectInRunner();
  } else {
    await runBatchedHttpFallback();
  }
}

main().catch((err) => {
  console.error('[scheduled-sync] Fatal error:', err);
  process.exit(1);
});
