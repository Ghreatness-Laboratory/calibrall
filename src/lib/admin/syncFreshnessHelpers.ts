export interface SyncFreshnessSummary {
  latestSyncTime: string | null;
  lastSuccessfulSyncAt: string | null;
  syncAgeMinutes: number | null;
  isSyncStaleOver6h: boolean;
  nextScheduledRunAt: string;
  scheduledCronUtc: string;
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
    lastSuccessAt?: string | null;
    lastAttemptAt?: string | null;
  }>;
  stepStates?: Array<{
    status?: string | null;
    lastFinishedAt?: string | null;
    lastStartedAt?: string | null;
  }>;
  nowMs?: number;
}): SyncFreshnessSummary {
  const nowMs = params.nowMs ?? Date.now();
  let latestSyncTime: string | null = null;
  let lastSuccessfulSyncAt: string | null = null;

  for (const st of params.syncStates || []) {
    const attemptOrSuccess = st.lastSuccessAt || st.lastAttemptAt;
    if (attemptOrSuccess && (!latestSyncTime || attemptOrSuccess > latestSyncTime)) {
      latestSyncTime = attemptOrSuccess;
    }
    if (st.lastSuccessAt && (!lastSuccessfulSyncAt || st.lastSuccessAt > lastSuccessfulSyncAt)) {
      lastSuccessfulSyncAt = st.lastSuccessAt;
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
  }

  const successMs = lastSuccessfulSyncAt ? Date.parse(lastSuccessfulSyncAt) : NaN;
  const syncAgeMinutes = Number.isFinite(successMs)
    ? Math.max(0, Math.round((nowMs - successMs) / 60_000))
    : null;

  return {
    latestSyncTime,
    lastSuccessfulSyncAt,
    syncAgeMinutes,
    isSyncStaleOver6h: syncAgeMinutes === null || syncAgeMinutes > 360,
    nextScheduledRunAt: getNextEvenUtcHourIso(nowMs),
    scheduledCronUtc: '0 */2 * * *',
  };
}
