import { ALL_SYNC_STEPS, runDailyRetentionIfDue, runSyncStep } from '../src/lib/data/syncStepService';
import { assertServiceRoleConfigured } from '../src/lib/supabase/client';

async function runDirectInRunner(): Promise<void> {
  assertServiceRoleConfigured();
  console.log('[scheduled-sync] Running directly inside GitHub Actions runner (0 Vercel CPU).');
  for (const step of ALL_SYNC_STEPS) {
    const mode = 'full';
    console.log(`\n=== Running step: ${step} ===`);
    if (step === 'recompute') {
      // Loop through all batched recompute chunks in GitHub Actions and persist shadow pairs off Vercel
      for (let batchIdx = 0; batchIdx < 100; batchIdx++) {
        const res = await runSyncStep('recompute', {
          sport: 'all',
          mode,
          resetCursor: batchIdx === 0,
          timeBudgetMs: 42_000,
          persistShadow: true,
        });
        console.log(
          `[sync:recompute batch ${batchIdx + 1}] ok=${res.ok} status=${res.status} processed=${res.state.processedItems}/${res.state.totalItems} durationMs=${res.durationMs}`
        );
        if (!res.ok) {
          throw new Error(`Sync step 'recompute' failed: ${res.state.lastError || res.status}`);
        }
        if (res.status !== 'PARTIAL') break;
      }
      continue;
    }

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

  const base = appUrl.replace(/\/+$/, '');
  const targetUrl = `${base}/api/v1/sync?step=all&sport=all&mode=full`;
  console.log(`[scheduled-sync] Calling batched HTTP sync endpoint: ${targetUrl}`);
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

  let parsed: any = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = null;
  }

  let recomputeStatus = parsed?.results?.steps?.recompute?.status;
  for (let batchIdx = 1; recomputeStatus === 'PARTIAL' && batchIdx < 100; batchIdx++) {
    const recUrl = `${base}/api/v1/sync?step=recompute&sport=all&mode=full`;
    console.log(`[scheduled-sync] Continuing recompute batch ${batchIdx + 1}: ${recUrl}`);
    const recRes = await fetch(recUrl, {
      method: 'POST',
      headers: {
        'x-sync-secret': syncSecret,
        'Content-Type': 'application/json',
      },
    });
    const recText = await recRes.text();
    console.log(`[scheduled-sync:recompute] HTTP ${recRes.status}: ${recText.slice(0, 400)}`);
    if (!recRes.ok) {
      throw new Error(`Batched recompute HTTP ${recRes.status}`);
    }
    try {
      const recJson = JSON.parse(recText);
      recomputeStatus = recJson?.stepState?.status || recJson?.results?.stepRun?.status;
    } catch {
      break;
    }
  }
}

async function main() {
  const hasUrl = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || process.env.SUPABASE_URL?.trim()
  );
  const hasServiceRole = Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim());

  if (hasUrl && !hasServiceRole) {
    throw new Error('SUPABASE_SERVICE_ROLE_KEY not set');
  }

  if (hasUrl && hasServiceRole) {
    await runDirectInRunner();
  } else {
    await runBatchedHttpFallback();
  }
}

main().catch((err) => {
  console.error('[scheduled-sync] Fatal error:', err);
  process.exit(1);
});
