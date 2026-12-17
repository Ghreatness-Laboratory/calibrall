export interface LatestFailedWorkflowRun {
  workflowName: string;
  runId: string | null;
  runNumber: number | null;
  runUrl: string | null;
  failedAt: string;
  failedStep: string | null;
  error: string | null;
  conclusion: string | null;
  source: 'db' | 'github_api';
}

export interface SyncFreshnessSummary {
  latestSyncTime: string | null;
  lastSuccessfulSyncAt: string | null;
  syncAgeMinutes: number | null;
  isSyncStaleOver6h: boolean;
  nextScheduledRunAt: string;
  scheduledCronUtc: string;
  latestFailedWorkflowRun: LatestFailedWorkflowRun | null;
}

/**
 * Computes the next scheduled GitHub Actions run timestamp for cron `0 *\/2 * * *` (even UTC hours).
 */
export function getNextEvenUtcHourIso(nowMs = Date.now()): string {
  const d = new Date(nowMs);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth();
  const day = d.getUTCDate();
  const hour = d.getUTCHours();

  const nextEvenHour = hour % 2 === 0 ? hour + 2 : hour + 1;
  return new Date(Date.UTC(year, month, day, nextEvenHour, 0, 0, 0)).toISOString();
}

/**
 * Computes the next 00:00 UTC daily provider quota reset timestamp.
 */
export function getNextUtcMidnightIso(nowMs = Date.now()): string {
  const d = new Date(nowMs);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 0, 0, 0, 0)).toISOString();
}

export function formatSyncAgeLabel(ageMinutes: number | null): string {
  if (ageMinutes === null || !Number.isFinite(ageMinutes)) return 'Never synced';
  if (ageMinutes < 60) return `${ageMinutes}m ago`;
  const hours = Math.floor(ageMinutes / 60);
  const mins = ageMinutes % 60;
  return mins > 0 ? `${hours}h ${mins}m ago` : `${hours}h ago`;
}

export function computeSyncFreshnessSummary(params: {
  syncStates: Array<{
    id?: string;
    providerName?: string;
    status?: string | null;
    lastSuccessAt?: string | null;
    lastAttemptAt?: string | null;
    lastError?: string | null;
    quotaHeaders?: Record<string, any> | null;
  }>;
  stepStates?: Array<{
    stepName?: string;
    status?: string | null;
    lastFinishedAt?: string | null;
    lastStartedAt?: string | null;
    lastError?: string | null;
    details?: Record<string, any> | null;
  }>;
  githubWorkflowRun?: LatestFailedWorkflowRun | null;
  githubActionsUrl?: string;
  nowMs?: number;
}): SyncFreshnessSummary {
  const nowMs = params.nowMs ?? Date.now();
  const fallbackActionsUrl =
    params.githubActionsUrl || 'https://github.com/Ghreatness-Laboratory/calibrall/actions';
  let latestSyncTime: string | null = null;
  let lastSuccessfulSyncAt: string | null = null;
  let latestFailedCandidate: LatestFailedWorkflowRun | null = null;

  const considerFailure = (candidate: LatestFailedWorkflowRun | null) => {
    if (!candidate || !candidate.failedAt) return;
    const candMs = Date.parse(candidate.failedAt);
    if (!Number.isFinite(candMs)) return;
    const curMs = latestFailedCandidate ? Date.parse(latestFailedCandidate.failedAt) : -1;
    if (candMs >= curMs) {
      latestFailedCandidate = candidate;
    }
  };

  for (const st of params.syncStates || []) {
    const attemptOrSuccess = st.lastSuccessAt || st.lastAttemptAt;
    if (attemptOrSuccess && (!latestSyncTime || attemptOrSuccess > latestSyncTime)) {
      latestSyncTime = attemptOrSuccess;
    }
    if (st.lastSuccessAt && (!lastSuccessfulSyncAt || st.lastSuccessAt > lastSuccessfulSyncAt)) {
      lastSuccessfulSyncAt = st.lastSuccessAt;
    }

    const stStatus = String(st.status || '').toUpperCase();
    const isExplicitFailure =
      stStatus === 'ERROR' || stStatus === 'FAILED' || stStatus === 'TIMED_OUT';
    const attemptMs = st.lastAttemptAt ? Date.parse(st.lastAttemptAt) : NaN;
    const isTimedOutRunning =
      stStatus === 'RUNNING' &&
      Number.isFinite(attemptMs) &&
      nowMs - attemptMs > 45 * 60_000;

    if (
      st.id?.startsWith('job:github-') &&
      (isExplicitFailure || isTimedOutRunning) &&
      st.lastAttemptAt
    ) {
      const successMs = st.lastSuccessAt ? Date.parse(st.lastSuccessAt) : -1;
      if (Number.isFinite(attemptMs) && attemptMs >= successMs) {
        const meta = st.quotaHeaders && typeof st.quotaHeaders === 'object' ? st.quotaHeaders : {};
        const runNumberRaw = Number(meta.runNumber);
        considerFailure({
          workflowName: String(meta.workflowName || st.providerName || 'Scheduled Sync Pipeline'),
          runId: meta.runId ? String(meta.runId) : null,
          runNumber: Number.isFinite(runNumberRaw) && runNumberRaw > 0 ? runNumberRaw : null,
          runUrl: meta.runUrl ? String(meta.runUrl) : fallbackActionsUrl,
          failedAt: st.lastAttemptAt,
          failedStep: meta.failedStep ? String(meta.failedStep) : null,
          error: st.lastError
            ? String(st.lastError)
            : isTimedOutRunning
            ? 'Workflow run timed out or aborted before completion'
            : null,
          conclusion: isTimedOutRunning ? 'timed_out' : 'failure',
          source: 'db',
        });
      }
    }
  }

  for (const step of params.stepStates || []) {
    const finOrStart = step.lastFinishedAt || step.lastStartedAt;
    if (finOrStart && (!latestSyncTime || finOrStart > latestSyncTime)) {
      latestSyncTime = finOrStart;
    }
    const okStatus = step.status === 'COMPLETED' || step.status === 'PARTIAL';
    if (okStatus && step.lastFinishedAt && (!lastSuccessfulSyncAt || step.lastFinishedAt > lastSuccessfulSyncAt)) {
      lastSuccessfulSyncAt = step.lastFinishedAt;
    }
    if (step.status === 'ERROR' && finOrStart) {
      const meta = step.details && typeof step.details === 'object' ? step.details : {};
      const runNumberRaw = Number(meta.runNumber);
      considerFailure({
        workflowName: String(meta.workflowName || 'Scheduled Sync Pipeline (Every 2 Hours)'),
        runId: meta.runId ? String(meta.runId) : null,
        runNumber: Number.isFinite(runNumberRaw) && runNumberRaw > 0 ? runNumberRaw : null,
        runUrl: meta.runUrl ? String(meta.runUrl) : fallbackActionsUrl,
        failedAt: finOrStart,
        failedStep: step.stepName || null,
        error: step.lastError || `Step ${step.stepName || 'sync'} failed`,
        conclusion: 'failure',
        source: 'db',
      });
    }
  }

  if (params.githubWorkflowRun) {
    considerFailure(params.githubWorkflowRun);
  }

  const successMs = lastSuccessfulSyncAt ? Date.parse(lastSuccessfulSyncAt) : NaN;
  const syncAgeMinutes = Number.isFinite(successMs)
    ? Math.max(0, Math.round((nowMs - successMs) / 60_000))
    : null;

  const isSyncStaleOver6h = syncAgeMinutes === null || syncAgeMinutes > 360;

  // Hide stale historical failures if a newer successful sync completed afterwards (unless sync is still stale >6h)
  if (latestFailedCandidate && Number.isFinite(successMs) && !isSyncStaleOver6h) {
    const failMs = Date.parse((latestFailedCandidate as LatestFailedWorkflowRun).failedAt);
    if (Number.isFinite(failMs) && successMs > failMs) {
      latestFailedCandidate = null;
    }
  }

  return {
    latestSyncTime,
    lastSuccessfulSyncAt,
    syncAgeMinutes,
    isSyncStaleOver6h,
    nextScheduledRunAt: getNextEvenUtcHourIso(nowMs),
    scheduledCronUtc: '0 */2 * * *',
    latestFailedWorkflowRun: latestFailedCandidate,
  };
}
