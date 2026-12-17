import { upsertProviderSyncState } from '../src/lib/data/providerCallLogger';
import {
  ALL_SYNC_STEPS,
  readCatchupStepState,
  resetCatchupStepState,
  runDailyRetentionIfDue,
  runSyncStep,
  saveCatchupStepState,
  type SyncStepName,
} from '../src/lib/data/syncStepService';
import {
  reconcileStaleFixturesFromMatchesOnly,
  runSeasonCatchupBatch,
} from '../src/lib/data/resultsIngestion';
import { matchesStore } from '../src/lib/data/matchesStore';
import { getFootballDataProvider } from '../src/lib/data/provider';
import { serverCache } from '../src/lib/cache/serverCache';

function getGithubWorkflowMeta(defaultName: string) {
  const workflowName = process.env.GITHUB_WORKFLOW?.trim() || defaultName;
  const runId = process.env.GITHUB_RUN_ID?.trim() || null;
  const runNumberRaw = Number(process.env.GITHUB_RUN_NUMBER || '');
  const runNumber = Number.isFinite(runNumberRaw) && runNumberRaw > 0 ? runNumberRaw : null;
  const serverUrl = (process.env.GITHUB_SERVER_URL?.trim() || 'https://github.com').replace(/\/+$/, '');
  const repo = process.env.GITHUB_REPOSITORY?.trim() || 'Ghreatness-Laboratory/calibrall';
  const runUrl = runId ? `${serverUrl}/${repo}/actions/runs/${runId}` : null;
  return { workflowName, runId, runNumber, runUrl };
}

function resolveNonVercelHttpUrl(): string | null {
  const renderUrl = (process.env.RENDER_URL || process.env.RENDER_APP_URL || '').trim();
  const appUrl = (process.env.CALIBRALL_APP_URL || '').trim();
  const candidate = renderUrl || appUrl;
  if (!candidate) return null;

  let hostname = '';
  try {
    hostname = new URL(candidate).hostname.toLowerCase();
  } catch {
    throw new Error(`Invalid fallback URL: ${candidate}`);
  }
  if (hostname === 'vercel.app' || hostname.endsWith('.vercel.app')) {
    throw new Error(
      `Refusing to invoke Vercel deployment (${candidate}) from GitHub Actions. Configure SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY (preferred) or RENDER_URL.`
    );
  }
  return candidate.replace(/\/+$/, '');
}

async function recordScheduledSyncJobState(
  status: 'RUNNING' | 'ONLINE' | 'ERROR',
  extra?: { failedStep?: string | null; lastError?: string | null; callsUsedLastRun?: number; successAt?: string | null }
): Promise<void> {
  const hasSupabase =
    Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || process.env.SUPABASE_URL?.trim()) &&
    Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim());
  if (!hasSupabase) return;

  const meta = getGithubWorkflowMeta('Scheduled Sync Pipeline (Every 2 Hours)');
  const nowIso = new Date().toISOString();
  await upsertProviderSyncState('job:github-scheduled-sync', {
    sport: 'workflow',
    providerName: meta.workflowName,
    status,
    lastAttemptAt: nowIso,
    ...(extra?.successAt ? { lastSuccessAt: extra.successAt } : {}),
    lastError: status === 'ONLINE' ? null : (extra?.lastError ?? null),
    callsUsedLastRun: extra?.callsUsedLastRun ?? 0,
    quotaHeaders: {
      workflowName: meta.workflowName,
      runId: meta.runId || '',
      runNumber: meta.runNumber !== null ? String(meta.runNumber) : '',
      runUrl: meta.runUrl || '',
      failedStep: extra?.failedStep || '',
    },
  }).catch(() => {});
}

async function runResumableCatchupInRunner(): Promise<void> {
  const reset = process.env.RESET_CURSOR === 'true';
  let state = reset ? await resetCatchupStepState() : await readCatchupStepState();
  let cursor = state.done ? 0 : Math.max(0, state.cursor || 0);
  let totalInserted = state.done ? 0 : state.totalInserted;
  const ingestedByLeague: Record<string, number> = state.done ? {} : { ...state.ingestedByLeague };
  const errors: string[] = state.done ? [] : [...state.errors];

  console.log(`\n=== Running resumable season catch-up in runner (start cursor=${cursor}) ===`);
  for (let batchIdx = 0; batchIdx < 60; batchIdx++) {
    const res = await runSeasonCatchupBatch({
      cursor,
      timeBudgetMs: 120_000,
      allowExtendedBudget: true,
    });
    totalInserted += res.batchInserted;
    for (const [lg, cnt] of Object.entries(res.ingestedByLeague || {})) {
      ingestedByLeague[lg] = (ingestedByLeague[lg] || 0) + Number(cnt || 0);
    }
    for (const e of res.errors || []) {
      if (errors.length < 20 && !errors.includes(e)) errors.push(e);
    }
    const lastStep = res.stepsExecuted[res.stepsExecuted.length - 1];
    state = await saveCatchupStepState({
      status: res.done ? 'COMPLETED' : 'PARTIAL',
      cursor: res.done ? 0 : res.nextCursor,
      completedSteps: res.completedSteps,
      totalSteps: res.totalSteps,
      totalInserted,
      ingestedByLeague,
      lastLabel: lastStep?.label || state.lastLabel,
      done: res.done,
      rateLimitedPause: res.rateLimitedPause,
      errors,
    });
    console.log(
      `[sync:catchup batch ${batchIdx + 1}] steps=${res.completedSteps}/${res.totalSteps} inserted=${res.batchInserted} (total=${totalInserted}) done=${res.done} rateLimitedPause=${res.rateLimitedPause}`
    );
    if (res.batchInserted > 0) {
      await reconcileStaleFixturesFromMatchesOnly({ minAgeHours: 3 });
      matchesStore.clearPreloadCache();
      getFootballDataProvider().bustCanonicalSlateCache();
      await serverCache.bust('live_fixtures:');
    }
    if (res.done || res.rateLimitedPause || res.nextCursor <= cursor) break;
    cursor = res.nextCursor;
  }
}

async function runDirectInRunner(): Promise<void> {
  console.log('[scheduled-sync] Running directly against Supabase inside GitHub Actions runner (0 Vercel CPU).');
  await recordScheduledSyncJobState('RUNNING');

  let currentStep: SyncStepName | 'catchup' | 'retention' = 'fixtures';
  try {
    for (const step of ALL_SYNC_STEPS) {
      currentStep = step;
      const mode = 'full';
      console.log(`\n=== Running step: ${step} ===`);

      if (step === 'results') {
        let prevCursor: string | null = null;
        for (let batchIdx = 0; batchIdx < 40; batchIdx++) {
          const res = await runSyncStep('results', {
            sport: 'all',
            mode,
            resetCursor: batchIdx === 0,
            timeBudgetMs: 120_000,
            allowExtendedBudget: true,
          });
          console.log(
            `[sync:results batch ${batchIdx + 1}] ok=${res.ok} status=${res.status} processed=${res.state.processedItems}/${res.state.totalItems} cursor=${res.state.cursor} durationMs=${res.durationMs}`
          );
          if (!res.ok) {
            throw new Error(`Sync step 'results' failed: ${res.state.lastError || res.status}`);
          }
          const hitRateLimitPause = Boolean(
            res.results?.staleResults?.rateLimitedPause ||
              res.results?.recentResults?.rateLimitedPause ||
              res.results?.catchup?.rateLimitedPause
          );
          if (
            res.status !== 'PARTIAL' ||
            hitRateLimitPause ||
            (batchIdx > 0 && res.state.cursor === prevCursor)
          ) {
            break;
          }
          prevCursor = res.state.cursor;
        }
        continue;
      }

      if (step === 'recompute') {
        for (let batchIdx = 0; batchIdx < 100; batchIdx++) {
          const res = await runSyncStep('recompute', {
            sport: 'all',
            mode,
            resetCursor: batchIdx === 0,
            timeBudgetMs: 90_000,
            allowExtendedBudget: true,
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
        allowExtendedBudget: true,
      });
      console.log(
        `[sync:${step}] ok=${res.ok} status=${res.status} processed=${res.state.processedItems} durationMs=${res.durationMs}`
      );
      if (!res.ok) {
        throw new Error(`Sync step '${step}' failed: ${res.state.lastError || res.status}`);
      }
    }

    const pendingCatchup = await readCatchupStepState().catch(() => null);
    if (
      process.env.RUN_CATCHUP === 'true' ||
      process.env.RESET_CURSOR === 'true' ||
      Boolean(pendingCatchup?.hasPendingJob && !pendingCatchup?.done)
    ) {
      currentStep = 'catchup';
      await runResumableCatchupInRunner();
    }

    currentStep = 'retention';
    console.log('\n=== Checking daily retention cleanup ===');
    const retentionRes = await runDailyRetentionIfDue();
    console.log('[sync:retention]', JSON.stringify(retentionRes));

    const revalBase = (process.env.RENDER_URL || process.env.RENDER_APP_URL || process.env.CALIBRALL_APP_URL || '').trim();
    const revalSecret = process.env.REVALIDATE_SECRET?.trim();
    if (revalBase && revalSecret && !revalBase.toLowerCase().includes('.vercel.app')) {
      const target = `${revalBase.replace(/\/+$/, '')}/api/revalidate`;
      await fetch(target, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-revalidate-secret': revalSecret,
        },
        body: JSON.stringify({ paths: ['/fixtures', '/predictions', '/markets', '/performance'] }),
      }).catch(() => {});
    }

    await recordScheduledSyncJobState('ONLINE', {
      successAt: new Date().toISOString(),
    });
  } catch (err: any) {
    await recordScheduledSyncJobState('ERROR', {
      failedStep: currentStep,
      lastError: err?.message || `Step ${currentStep} failed`,
    });
    throw err;
  }
}

async function runBatchedRenderHttpFallback(): Promise<void> {
  const base = resolveNonVercelHttpUrl();
  const syncSecret = (process.env.SYNC_SECRET || process.env.CRON_SECRET || '').trim();
  if (!base || !syncSecret) {
    throw new Error(
      'Configure SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY (preferred) or RENDER_URL + SYNC_SECRET.'
    );
  }

  const targetUrl = `${base}/api/v1/sync?step=all&sport=all&mode=full`;
  console.log(`[scheduled-sync] Calling Render HTTP sync endpoint: ${targetUrl}`);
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
    throw new Error(`Render sync HTTP ${res.status}`);
  }

  let parsed: any = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = null;
  }

  let resultsStatus = parsed?.results?.steps?.results?.status;
  for (let batchIdx = 1; resultsStatus === 'PARTIAL' && batchIdx < 40; batchIdx++) {
    const resUrl = `${base}/api/v1/sync?step=results&sport=all&mode=full`;
    console.log(`[scheduled-sync] Continuing results batch ${batchIdx + 1}: ${resUrl}`);
    const stepRes = await fetch(resUrl, {
      method: 'POST',
      headers: {
        'x-sync-secret': syncSecret,
        'Content-Type': 'application/json',
      },
    });
    const stepText = await stepRes.text();
    console.log(`[scheduled-sync:results] HTTP ${stepRes.status}: ${stepText.slice(0, 400)}`);
    if (!stepRes.ok) {
      throw new Error(`Batched results HTTP ${stepRes.status}`);
    }
    try {
      const stepJson = JSON.parse(stepText);
      resultsStatus = stepJson?.stepState?.status || stepJson?.results?.stepRun?.status;
    } catch {
      break;
    }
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

  const adminSecret = process.env.ADMIN_SECRET?.trim();
  if (adminSecret && (process.env.RUN_CATCHUP === 'true' || process.env.RESET_CURSOR === 'true')) {
    let cursor: number | undefined = process.env.RESET_CURSOR === 'true' ? 0 : undefined;
    for (let loop = 0; loop < 60; loop++) {
      const catchupRes = await fetch(`${base}/api/admin/catchup-results`, {
        method: 'POST',
        headers: {
          'x-admin-secret': adminSecret,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          ...(typeof cursor === 'number' ? { cursor } : {}),
          ...(loop === 0 && process.env.RESET_CURSOR === 'true' ? { reset: true } : {}),
          maxBatchMs: 20_000,
        }),
      });
      const catchupText = await catchupRes.text();
      console.log(`[scheduled-sync:catchup batch ${loop + 1}] HTTP ${catchupRes.status}: ${catchupText.slice(0, 400)}`);
      if (!catchupRes.ok) break;
      const catchupJson = JSON.parse(catchupText);
      if (catchupJson.done || catchupJson.rateLimitedPause) break;
      const nextCursor = Number(catchupJson.nextCursor ?? (cursor ?? 0) + 1);
      if (typeof cursor === 'number' && nextCursor <= cursor) break;
      cursor = nextCursor;
    }
  }
}

async function main() {
  const hasSupabase =
    Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || process.env.SUPABASE_URL?.trim()) &&
    Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim());

  if (hasSupabase) {
    await runDirectInRunner();
  } else {
    await runBatchedRenderHttpFallback();
  }
}

main().catch((err) => {
  console.error('[scheduled-sync] Fatal error:', err);
  process.exit(1);
});
