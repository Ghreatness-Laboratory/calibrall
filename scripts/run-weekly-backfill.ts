import { NextRequest } from 'next/server';
import { POST as catchupPost } from '../src/app/api/admin/catchup-results/route';

const FIVE_HOURS_MS = 5 * 60 * 60 * 1000;
const CALL_INTERVAL_WAIT_MS = 2_000;
const BATCH_BUDGET_MS = 20_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isResponseDone(json: any): boolean {
  return json?.status === 'done' || json?.message === 'done' || json?.done === true;
}

async function runDirectInRunner(): Promise<void> {
  const secret =
    process.env.ADMIN_SECRET?.trim() ||
    'direct-github-runner-secret-placeholder-32chars';
  if (!process.env.ADMIN_SECRET) {
    process.env.ADMIN_SECRET = secret;
  }

  console.log('[weekly-backfill] Running catch-up loop directly inside GitHub Actions runner (5h cap).');
  const startedAt = Date.now();
  let cursor = 0;
  let batch = 0;

  while (true) {
    if (Date.now() - startedAt >= FIVE_HOURS_MS) {
      throw new Error('[weekly-backfill] Reached 5 hour cap before response reported done.');
    }

    batch++;
    const req = new NextRequest('http://localhost:3000/api/admin/catchup-results', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-admin-secret': secret,
      },
      body: JSON.stringify({
        cursor,
        reset: batch === 1,
        maxBatchMs: BATCH_BUDGET_MS,
      }),
    });

    const res = await catchupPost(req);
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json?.success) {
      throw new Error(
        `[weekly-backfill] Batch ${batch} failed (HTTP ${res.status}): ${json?.error || 'Unknown error'}`
      );
    }

    const statusLabel = isResponseDone(json) ? 'done' : String(json?.status || 'more to do');
    console.log(
      `[weekly-backfill] batch=${batch} status="${statusLabel}" completed=${json?.completedSteps ?? 0}/${json?.totalSteps ?? 0} inserted=${json?.batchInserted ?? 0} durationMs=${json?.durationMs ?? 0}`
    );

    if (isResponseDone(json)) {
      console.log('[weekly-backfill] Finished with status "done".');
      break;
    }

    cursor = typeof json?.nextCursor === 'number' ? json.nextCursor : cursor;
    if (Date.now() + CALL_INTERVAL_WAIT_MS - startedAt >= FIVE_HOURS_MS) {
      throw new Error('[weekly-backfill] Reached 5 hour cap before next batch.');
    }
    await sleep(CALL_INTERVAL_WAIT_MS);
  }
}

async function runHttpFallback(): Promise<void> {
  const appUrl = process.env.CALIBRALL_APP_URL?.trim();
  const adminSecret = process.env.ADMIN_SECRET?.trim();
  if (!appUrl || !adminSecret) {
    throw new Error('Configure SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY or CALIBRALL_APP_URL + ADMIN_SECRET.');
  }

  const base = appUrl.replace(/\/+$/, '');
  const startedAt = Date.now();
  let cursor = 0;
  let batch = 0;

  console.log(`[weekly-backfill] Looping ${base}/api/admin/catchup-results (2s wait, 5h cap).`);

  while (true) {
    if (Date.now() - startedAt >= FIVE_HOURS_MS) {
      throw new Error('[weekly-backfill] Reached 5 hour cap before response reported done.');
    }

    batch++;
    const res = await fetch(`${base}/api/admin/catchup-results`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-admin-secret': adminSecret,
      },
      body: JSON.stringify({
        cursor,
        reset: batch === 1,
        maxBatchMs: BATCH_BUDGET_MS,
      }),
    });

    const text = await res.text();
    let json: any = {};
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      json = {};
    }

    if (!res.ok || !json?.success) {
      throw new Error(
        `[weekly-backfill] HTTP batch ${batch} failed (${res.status}): ${json?.error || text.slice(0, 200)}`
      );
    }

    const statusLabel = isResponseDone(json) ? 'done' : String(json?.status || 'more to do');
    console.log(
      `[weekly-backfill] batch=${batch} HTTP=${res.status} status="${statusLabel}" completed=${json?.completedSteps ?? 0}/${json?.totalSteps ?? 0} inserted=${json?.batchInserted ?? 0}`
    );

    if (isResponseDone(json)) {
      console.log('[weekly-backfill] Finished with status "done".');
      break;
    }

    cursor = typeof json?.nextCursor === 'number' ? json.nextCursor : cursor;
    if (Date.now() + CALL_INTERVAL_WAIT_MS - startedAt >= FIVE_HOURS_MS) {
      throw new Error('[weekly-backfill] Reached 5 hour cap before next batch.');
    }
    await sleep(CALL_INTERVAL_WAIT_MS);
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
