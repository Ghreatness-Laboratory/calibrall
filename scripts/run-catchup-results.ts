import { upsertProviderSyncState } from '../src/lib/data/providerCallLogger';
import {
  readCatchupStepState,
  resetCatchupStepState,
  runSyncStep,
  saveCatchupStepState,
} from '../src/lib/data/syncStepService';
import {
  reconcileStaleFixturesFromMatchesOnly,
  runSeasonCatchupBatch,
} from '../src/lib/data/resultsIngestion';
import { matchesStore } from '../src/lib/data/matchesStore';
import { getFootballDataProvider } from '../src/lib/data/provider';
import { serverCache } from '../src/lib/cache/serverCache';
import { syncBasketballFixturesOnly } from '../src/lib/basketball/liveSync';

function getGithubWorkflowMeta() {
  const workflowName = process.env.GITHUB_WORKFLOW?.trim() || 'Season Catch-Up Results';
  const runId = process.env.GITHUB_RUN_ID?.trim() || null;
  const runNumberRaw = Number(process.env.GITHUB_RUN_NUMBER || '');
  const runNumber = Number.isFinite(runNumberRaw) && runNumberRaw > 0 ? runNumberRaw : null;
  const serverUrl = (process.env.GITHUB_SERVER_URL?.trim() || 'https://github.com').replace(/\/+$/, '');
  const repo = process.env.GITHUB_REPOSITORY?.trim() || 'Ghreatness-Laboratory/calibrall';
  const runUrl = runId ? `${serverUrl}/${repo}/actions/runs/${runId}` : null;
  return { workflowName, runId, runNumber, runUrl };
}

function resolveNonVercelRenderUrl(): string | null {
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
      `Refusing to invoke Vercel deployment (${candidate}) from catch-up workflow. Configure SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY or RENDER_URL.`
    );
  }
  return candidate.replace(/\/+$/, '');
}

async function recordCatchupJobState(
  status: 'RUNNING' | 'ONLINE' | 'ERROR',
  extra?: { failedStep?: string | null; lastError?: string | null; successAt?: string | null }
): Promise<void> {
  const hasSupabase =
    Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || process.env.SUPABASE_URL?.trim()) &&
    Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim());
  if (!hasSupabase) return;

  const meta = getGithubWorkflowMeta();
  const nowIso = new Date().toISOString();
  await upsertProviderSyncState('job:github-catchup-results', {
    sport: 'workflow',
    providerName: meta.workflowName,
    status,
    lastAttemptAt: nowIso,
    ...(extra?.successAt ? { lastSuccessAt: extra.successAt } : {}),
    lastError: status === 'ONLINE' ? null : (extra?.lastError ?? null),
    quotaHeaders: {
      workflowName: meta.workflowName,
      runId: meta.runId || '',
      runNumber: meta.runNumber !== null ? String(meta.runNumber) : '',
      runUrl: meta.runUrl || '',
      failedStep: extra?.failedStep || '',
    },
  }).catch(() => {});
}

async function runDirectInRunner(reset: boolean): Promise<void> {
  console.log('[catchup-results] Running resumable season catch-up directly against Supabase in GitHub Actions (no browser required).');
  await recordCatchupJobState('RUNNING');

  try {
    let persisted = reset ? await resetCatchupStepState() : await readCatchupStepState();
    let cursor = persisted.done ? 0 : Math.max(0, persisted.cursor || 0);
    let totalInserted = persisted.done ? 0 : persisted.totalInserted;
    const ingestedByLeague: Record<string, number> = persisted.done ? {} : { ...persisted.ingestedByLeague };
    const errors: string[] = persisted.done ? [] : [...persisted.errors];

    console.log(`[catchup-results] Starting from persisted cursor=${cursor} (reset=${reset}).`);

    for (let batchIdx = 0; batchIdx < 80; batchIdx++) {
      const batch = await runSeasonCatchupBatch({
        cursor,
        timeBudgetMs: 120_000,
        allowExtendedBudget: true,
      });

      totalInserted += batch.batchInserted;
      for (const [lg, cnt] of Object.entries(batch.ingestedByLeague || {})) {
        ingestedByLeague[lg] = (ingestedByLeague[lg] || 0) + Number(cnt || 0);
      }
      for (const e of batch.errors || []) {
        if (errors.length < 20 && !errors.includes(e)) errors.push(e);
      }
      const lastStep = batch.stepsExecuted[batch.stepsExecuted.length - 1];

      persisted = await saveCatchupStepState({
        status: batch.done ? 'COMPLETED' : 'PARTIAL',
        cursor: batch.done ? 0 : batch.nextCursor,
        completedSteps: batch.completedSteps,
        totalSteps: batch.totalSteps,
        totalInserted,
        ingestedByLeague,
        lastLabel: lastStep?.label || persisted.lastLabel,
        done: batch.done,
        rateLimitedPause: batch.rateLimitedPause,
        errors,
      });

      console.log(
        `[catchup batch ${batchIdx + 1}] steps=${batch.completedSteps}/${batch.totalSteps} batchInserted=${batch.batchInserted} totalInserted=${totalInserted} done=${batch.done} rateLimitedPause=${batch.rateLimitedPause}`
      );

      if (batch.batchInserted > 0) {
        await reconcileStaleFixturesFromMatchesOnly({ minAgeHours: 3 });
        matchesStore.clearPreloadCache();
        getFootballDataProvider().bustCanonicalSlateCache();
        await serverCache.bust('live_fixtures:');
      }

      if (batch.done || batch.nextCursor <= cursor) break;
      cursor = batch.nextCursor;
    }

    if (totalInserted > 0) {
      console.log('[catchup-results] Recomputing picks for updated match history...');
      for (let idx = 0; idx < 100; idx++) {
        const rec = await runSyncStep('recompute', {
          sport: 'all',
          mode: 'full',
          resetCursor: idx === 0,
          timeBudgetMs: 90_000,
          allowExtendedBudget: true,
          persistShadow: true,
        });
        console.log(
          `[catchup:recompute ${idx + 1}] ok=${rec.ok} status=${rec.status} processed=${rec.state.processedItems}/${rec.state.totalItems}`
        );
        if (!rec.ok || rec.status !== 'PARTIAL') break;
      }
    }

    try {
      const bbSync = await syncBasketballFixturesOnly('full');
      console.log(
        `[catchup-results:basketball] status=${bbSync.status} upserted=${bbSync.totalGamesUpserted} errors=${bbSync.errors.length}`
      );
    } catch (bbErr: any) {
      console.warn(`[catchup-results:basketball] warning: ${bbErr?.message || bbErr}`);
    }

    await recordCatchupJobState('ONLINE', { successAt: new Date().toISOString() });
  } catch (err: any) {
    await recordCatchupJobState('ERROR', {
      failedStep: 'catchup-results',
      lastError: err?.message || 'Catch-up workflow failed',
    });
    throw err;
  }
}

async function runRenderHttpFallback(reset: boolean): Promise<void> {
  const base = resolveNonVercelRenderUrl();
  const adminSecret = process.env.ADMIN_SECRET?.trim();
  if (!base || !adminSecret) {
    throw new Error('Configure SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY (preferred) or RENDER_URL + ADMIN_SECRET.');
  }

  let cursor: number | undefined = reset ? 0 : undefined;
  for (let loop = 0; loop < 80; loop++) {
    const res = await fetch(`${base}/api/admin/catchup-results`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-admin-secret': adminSecret,
      },
      body: JSON.stringify({
        ...(typeof cursor === 'number' ? { cursor } : {}),
        ...(loop === 0 && reset ? { reset: true } : {}),
        maxBatchMs: 20_000,
      }),
    });
    const text = await res.text();
    console.log(`[catchup:render batch ${loop + 1}] HTTP ${res.status}: ${text.slice(0, 400)}`);
    if (!res.ok) {
      throw new Error(`Render catch-up HTTP ${res.status}`);
    }
    const json = JSON.parse(text);
    if (json.done) break;
    const nextCursor = Number(json.nextCursor ?? (cursor ?? 0) + 1);
    if (typeof cursor === 'number' && nextCursor <= cursor) break;
    cursor = nextCursor;
  }
}

async function main() {
  const reset = process.argv.includes('--reset') || process.env.RESET_CURSOR === 'true';
  const hasSupabase =
    Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || process.env.SUPABASE_URL?.trim()) &&
    Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim());

  if (hasSupabase) {
    await runDirectInRunner(reset);
  } else {
    await runRenderHttpFallback(reset);
  }
}

main().catch((err) => {
  console.error('[catchup-results] Fatal error:', err);
  process.exit(1);
});
