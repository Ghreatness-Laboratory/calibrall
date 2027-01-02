'use client';

import React, { useEffect, useState, useCallback } from 'react';
import {
  Users,
  CreditCard,
  Clock,
  Database,
  Activity,
  RefreshCw,
  AlertCircle,
  DownloadCloud,
  Sparkles,
  CheckCircle2,
} from 'lucide-react';
import { formatAdminDate, formatBytes } from './adminTypes';
import { cleanDisplayText } from '@/lib/utils/formatText';
import { safeFetchJson } from '@/lib/admin/safeFetchJson';
import { formatSyncAgeLabel } from '@/lib/admin/syncFreshnessHelpers';
import ActiveNowCard from './ActiveNowCard';

interface OverviewResponse {
  timestamp: string;
  users: {
    totalUsers: number;
    newUsers7d: number;
    newUsers30d: number;
    usersByTier: { free: number; basic?: number; pro: number; premium: number };
    activeSubscriptions: number;
    expiringIn7d: number;
    suspendedCount: number;
    adminCount: number;
    usersPaid?: number;
    usersExpired?: number;
  };
  sync: {
    latestSyncTime: string | null;
    lastSuccessfulSyncAt?: string | null;
    syncAgeMinutes?: number | null;
    isSyncStaleOver6h?: boolean;
    nextScheduledRunAt?: string | null;
    scheduledCronUtc?: string | null;
    footballFreshness: { fixtureCount: number; newestUpdatedAt: string | null; ageMinutes: number | null };
    basketballFreshness: { fixtureCount: number; newestUpdatedAt: string | null; ageMinutes: number | null };
  };
  dataStatus: {
    totalFootballMatches: number;
    totalBasketballGames: number;
    totalMatchesCombined: number;
    databaseSizeBytes: number | null;
    aggregationMethod: string;
    unresolvedTeamsCount: number;
    matchesPerLeague: Array<{
      sport: 'football' | 'basketball';
      league: string;
      leagueName: string;
      count: number;
      matchesLast14Days?: number;
      earliestDate: string | null;
      latestDate: string | null;
      daysAgo: number | null;
      isStale: boolean;
      fixturesSource?: string;
      hasFixturesSource?: boolean;
    }>;
  };
  providerBudget: {
    callsTodayTotal: number;
    totalBudgetedCallsPerDay: number;
    resetsAtUtc?: string | null;
    monthlyOddsSummary?: {
      monthlyLimit: number;
      monthlyRemaining: number | null;
      monthlyUsed: number | null;
      sharedDailyCap: number;
      footballCreditsToday: number;
      basketballCreditsToday: number;
      lastUpdatedAt: string | null;
      spendAllocationNote: string;
    };
    providers: Array<{
      id: string;
      name: string;
      sport: string;
      callsToday: number;
      dailyQuotaLimit: number;
      budgetedCallsPerDay: number;
      resetsAtUtc?: string;
      unitLabel?: string;
    }>;
  };
  payments: {
    totalPaymentsCount: number;
    manualGrantsCount: number;
    successfulPaymentsCount: number;
  };
  goalRunsCalibration?: {
    realGoalOrderSettled: number;
    deterministicScoreSettled: number;
    awaitingGoalData: number;
    totalFinishedEvaluated: number;
    targetSampleSize: number;
    calibrationReady: boolean;
    promotionEligible: boolean;
  };
  slipCalibration?: {
    generatedAt: string;
    method: string;
    totalSettledPicksUsed: number;
    totalSimulatedSlips: number;
    distinctMatchdays: number;
    byLegCount: Array<{
      legsCount: number;
      sampleSlips: number;
      distinctDates: number;
      predictedHitRatePct: number;
      actualHitRatePct: number;
      diffPctPoints: number;
      calibrationFactor: number;
      status: 'calibrated' | 'uncalibrated_small_sample';
    }>;
  };
  scannedSlips?: {
    totalCount: number;
    totalLegs: number;
    verdictMix: {
      keep: number;
      remove: number;
      change: number;
      cantAnalyse: number;
    };
  };
  recomputeProgress?: {
    hasPendingJob: boolean;
    status: string;
    jobId: string | null;
    processed: number;
    total: number;
    remaining: number;
    nextCursor: number | null;
    evaluatedCount: number;
    skippedFreshCount: number;
    persistedPicksCount: number;
    qualifiedCount: number;
    abstained: number;
    abstainReasonsByCount: Record<string, number>;
    fixturesToday: number;
    databaseSizeBytesBefore: number | null;
    databaseSizeBytesAfter: number | null;
    startedAt: string | null;
    updatedAt: string | null;
    lastError: string | null;
  };
  catchupProgress?: {
    hasPendingJob: boolean;
    status: string;
    cursor: number;
    nextCursor: number;
    totalSteps: number;
    completedSteps: number;
    totalInserted: number;
    lastLabel: string | null;
    databaseSizeBytesBefore: number | null;
    startedAt: string | null;
    updatedAt: string | null;
    lastError: string | null;
  };
}

interface CatchupProgressState {
  running: boolean;
  done: boolean;
  hasPendingJob: boolean;
  nextCursor: number;
  resumedFromStep: number | null;
  completedSteps: number;
  totalSteps: number;
  totalInserted: number;
  ingestedByLeague: Record<string, number>;
  lastLabel: string | null;
  databaseSizeBytesBefore: number | null;
  databaseSizeBytesAfter: number | null;
  errors: string[];
}

interface RecomputeResultState {
  running: boolean;
  done: boolean;
  hasPendingJob: boolean;
  processed: number;
  total: number;
  remaining: number;
  nextCursor: number | null;
  evaluatedCount: number;
  skippedFreshCount: number;
  persistedPicksCount: number;
  lastBatchDurationMs: number | null;
  timedOutEarly: boolean;
  error: string | null;
  result: {
    timestamp: string;
    fixturesToday: number;
    qualifiedCount: number;
    abstained: number;
    abstainReasonsByCount: Record<string, number>;
    persistedPicksCount: number;
    skippedFreshCount: number;
    databaseSizeBytesBefore: number | null;
    databaseSizeBytesAfter: number | null;
  } | null;
}

export default function AdminOverviewSection() {
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryingDbSize, setRetryingDbSize] = useState(false);
  const [catchup, setCatchup] = useState<CatchupProgressState>({
    running: false,
    done: false,
    hasPendingJob: false,
    nextCursor: 0,
    resumedFromStep: null,
    completedSteps: 0,
    totalSteps: 0,
    totalInserted: 0,
    ingestedByLeague: {},
    lastLabel: null,
    databaseSizeBytesBefore: null,
    databaseSizeBytesAfter: null,
    errors: [],
  });
  const [recompute, setRecompute] = useState<RecomputeResultState>({
    running: false,
    done: false,
    hasPendingJob: false,
    processed: 0,
    total: 0,
    remaining: 0,
    nextCursor: null,
    evaluatedCount: 0,
    skippedFreshCount: 0,
    persistedPicksCount: 0,
    lastBatchDurationMs: null,
    timedOutEarly: false,
    error: null,
    result: null,
  });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await safeFetchJson<OverviewResponse>('/api/admin/overview', { cache: 'no-store' });
      if (!res.ok || !res.data) throw new Error(cleanDisplayText(res.error || 'Failed to load overview metrics.'));
      setData(res.data);

      const rp = res.data.recomputeProgress;
      if (rp && rp.hasPendingJob && rp.remaining > 0) {
        setRecompute((prev) =>
          prev.running
            ? prev
            : {
                ...prev,
                running: false,
                done: false,
                hasPendingJob: true,
                processed: Number(rp.processed || 0),
                total: Number(rp.total || 0),
                remaining: Number(rp.remaining || 0),
                nextCursor: typeof rp.nextCursor === 'number' ? rp.nextCursor : null,
                evaluatedCount: Number(rp.evaluatedCount || 0),
                skippedFreshCount: Number(rp.skippedFreshCount || 0),
                persistedPicksCount: Number(rp.persistedPicksCount || 0),
                error: rp.lastError ? cleanDisplayText(rp.lastError) : prev.error,
              }
        );
      }

      const cp = res.data.catchupProgress;
      if (cp && cp.hasPendingJob && cp.nextCursor > 0) {
        setCatchup((prev) =>
          prev.running
            ? prev
            : {
                ...prev,
                running: false,
                done: false,
                hasPendingJob: true,
                nextCursor: Number(cp.nextCursor || 0),
                resumedFromStep: Number(cp.nextCursor || 0),
                completedSteps: Number(cp.completedSteps || 0),
                totalSteps: Number(cp.totalSteps || 0),
                totalInserted: Number(cp.totalInserted || 0),
                lastLabel: cp.lastLabel ? cleanDisplayText(cp.lastLabel) : prev.lastLabel,
                databaseSizeBytesBefore: cp.databaseSizeBytesBefore ?? prev.databaseSizeBytesBefore,
                errors: cp.lastError ? [cleanDisplayText(cp.lastError)] : prev.errors,
              }
        );
      }
    } catch (err: any) {
      setError(cleanDisplayText(err?.message || 'Unable to load admin overview.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleRetryDatabaseSize = useCallback(async () => {
    setRetryingDbSize(true);
    try {
      await load();
    } finally {
      setRetryingDbSize(false);
    }
  }, [load]);

  const handleCatchupResults = useCallback(
    async (opts?: { reset?: boolean }) => {
      const startReset = Boolean(opts?.reset);
      let cursor = startReset ? 0 : Math.max(0, Number(catchup.nextCursor || 0));
      const initialResumedStep = !startReset && cursor > 0 ? cursor : null;
      let firstBeforeSize: number | null = data?.dataStatus?.databaseSizeBytes ?? null;
      let totalInserted = startReset ? 0 : Number(catchup.totalInserted || 0);
      const accumulatedByLeague: Record<string, number> = {};
      const accumulatedErrors: string[] = [];

      setCatchup({
        running: true,
        done: false,
        hasPendingJob: !startReset && cursor > 0,
        nextCursor: cursor,
        resumedFromStep: initialResumedStep,
        completedSteps: cursor,
        totalSteps: startReset ? 0 : catchup.totalSteps,
        totalInserted,
        ingestedByLeague: {},
        lastLabel: initialResumedStep
          ? `Resumed from step ${initialResumedStep}`
          : 'Starting catch up batches...',
        databaseSizeBytesBefore: firstBeforeSize,
        databaseSizeBytesAfter: null,
        errors: [],
      });

      try {
        for (let loop = 0; loop < 100; loop++) {
          const res = await safeFetchJson<any>('/api/admin/catchup-results', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              cursor,
              reset: startReset && loop === 0,
              maxBatchMs: 20_000,
            }),
          });
          if (!res.ok || !res.data?.success) {
            throw new Error(res.error || res.data?.error || 'Catch up batch failed.');
          }
          const json = res.data;

          if (loop === 0 && typeof json.databaseSizeBytesBefore === 'number') {
            firstBeforeSize = json.databaseSizeBytesBefore;
          }
          totalInserted += Number(json.batchInserted || 0);
          const leagueMap = (json.ingestedByLeague || {}) as Record<string, number>;
          for (const [lg, count] of Object.entries(leagueMap)) {
            accumulatedByLeague[lg] = (accumulatedByLeague[lg] || 0) + Number(count || 0);
          }
          if (Array.isArray(json.errors)) {
            for (const e of json.errors) {
              if (typeof e === 'string' && accumulatedErrors.length < 15) {
                accumulatedErrors.push(e);
              }
            }
          }

          const stepLabels = Array.isArray(json.stepsExecuted)
            ? json.stepsExecuted.map((s: any) => s?.label).filter(Boolean)
            : [];
          const lastLabel =
            stepLabels.length > 0
              ? cleanDisplayText(String(stepLabels[stepLabels.length - 1]))
              : null;

          const isDone =
            Boolean(json.done) || json.status === 'done' || json.message === 'done';
          const nextCursorVal = Number(json.nextCursor ?? cursor);
          const nextResumedStep = isDone
            ? initialResumedStep
            : nextCursorVal > 0
            ? nextCursorVal
            : initialResumedStep;

          setCatchup({
            running: !isDone,
            done: isDone,
            hasPendingJob: !isDone && nextCursorVal > 0,
            nextCursor: isDone ? 0 : nextCursorVal,
            resumedFromStep: nextResumedStep,
            completedSteps: Number(json.completedSteps || 0),
            totalSteps: Number(json.totalSteps || 0),
            totalInserted,
            ingestedByLeague: { ...accumulatedByLeague },
            lastLabel,
            databaseSizeBytesBefore: firstBeforeSize,
            databaseSizeBytesAfter:
              typeof json.databaseSizeBytesAfter === 'number'
                ? json.databaseSizeBytesAfter
                : null,
            errors: [...accumulatedErrors],
          });

          if (isDone) break;
          if (nextCursorVal <= cursor && !json.rateLimitedPause) break;
          cursor = nextCursorVal;
          if (json.rateLimitedPause) {
            await new Promise((r) => setTimeout(r, 2_000));
          }
        }
        await load();
      } catch (err: any) {
        setCatchup((prev) => ({
          ...prev,
          running: false,
          hasPendingJob: prev.nextCursor > 0,
          resumedFromStep: prev.nextCursor > 0 ? prev.nextCursor : prev.resumedFromStep,
          errors: [...prev.errors, cleanDisplayText(err?.message || 'Catch up failed')],
        }));
      }
    },
    [catchup.nextCursor, catchup.totalInserted, catchup.totalSteps, data?.dataStatus?.databaseSizeBytes, load]
  );

  const handleRecomputePicks = useCallback(
    async (opts?: { reset?: boolean }) => {
      const startReset = Boolean(opts?.reset);
      let cursorToSend: number | undefined = startReset
        ? 0
        : typeof recompute.nextCursor === 'number'
        ? recompute.nextCursor
        : undefined;

      setRecompute((prev) => ({
        ...prev,
        running: true,
        done: false,
        hasPendingJob: !startReset && prev.hasPendingJob,
        processed: startReset ? 0 : prev.processed,
        total: startReset ? 0 : prev.total,
        remaining: startReset ? 0 : prev.remaining,
        nextCursor: startReset ? 0 : prev.nextCursor,
        evaluatedCount: startReset ? 0 : prev.evaluatedCount,
        skippedFreshCount: startReset ? 0 : prev.skippedFreshCount,
        persistedPicksCount: startReset ? 0 : prev.persistedPicksCount,
        lastBatchDurationMs: null,
        timedOutEarly: false,
        error: null,
        result: startReset ? null : prev.result,
      }));

      try {
        for (let loop = 0; loop < 200; loop++) {
          const payload: Record<string, any> = {};
          if (loop === 0 && startReset) {
            payload.reset = true;
            payload.cursor = 0;
          } else if (typeof cursorToSend === 'number') {
            payload.cursor = cursorToSend;
          }

          const res = await safeFetchJson<any>('/api/admin/recompute-picks', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });
          if (!res.ok || !res.data?.success) {
            throw new Error(res.error || res.data?.error || 'Recompute picks failed.');
          }

          const json = res.data;
          const processed = Number(json.processed || 0);
          const total = Number(json.total || 0);
          const remaining = Math.max(0, Number(json.remaining ?? Math.max(0, total - processed)));
          const nextCursor =
            typeof json.nextCursor === 'number' ? Number(json.nextCursor) : null;
          const isDone =
            Boolean(json.done) ||
            json.status === 'done' ||
            json.message === 'done' ||
            remaining === 0;
          const skippedFreshCount = Number(
            json.skippedFreshCount ?? json.recomputeJob?.skippedFreshCount ?? 0
          );
          const evaluatedCount = Number(
            json.recomputeJob?.evaluatedCount ?? json.batchEvaluated ?? 0
          );
          const persistedPicksCount = Number(json.persistedPicksCount || 0);

          setRecompute({
            running: !isDone,
            done: isDone,
            hasPendingJob: !isDone,
            processed,
            total,
            remaining,
            nextCursor,
            evaluatedCount,
            skippedFreshCount,
            persistedPicksCount,
            lastBatchDurationMs:
              typeof json.batchDurationMs === 'number' ? json.batchDurationMs : null,
            timedOutEarly: Boolean(json.timedOutEarly),
            error: null,
            result: isDone
              ? {
                  timestamp: String(json.timestamp || new Date().toISOString()),
                  fixturesToday: Number(json.fixturesToday || 0),
                  qualifiedCount: Number(json.qualifiedCount || 0),
                  abstained: Number(json.abstained || 0),
                  abstainReasonsByCount: (json.abstainReasonsByCount || {}) as Record<
                    string,
                    number
                  >,
                  persistedPicksCount,
                  skippedFreshCount,
                  databaseSizeBytesBefore:
                    typeof json.databaseSizeBytesBefore === 'number'
                      ? json.databaseSizeBytesBefore
                      : null,
                  databaseSizeBytesAfter:
                    typeof json.databaseSizeBytesAfter === 'number'
                      ? json.databaseSizeBytesAfter
                      : null,
                }
              : null,
          });

          if (isDone || nextCursor === null) break;
          cursorToSend = nextCursor;
        }
        await load();
      } catch (err: any) {
        setRecompute((prev) => ({
          ...prev,
          running: false,
          error: cleanDisplayText(err?.message || 'Recompute picks failed'),
        }));
        await load();
      }
    },
    [load, recompute.nextCursor]
  );

  if (loading && !data) {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-28 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] animate-pulse" />
        ))}
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="p-4 rounded-[12px] border border-[var(--danger)]/30 bg-[var(--danger-soft)] text-[var(--danger)] flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-[13px]">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error || 'Overview metrics unavailable.'}</span>
        </div>
        <button
          type="button"
          onClick={load}
          className="px-3 py-1.5 rounded-[8px] border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--text)] text-[12px]"
        >
          Retry
        </button>
      </div>
    );
  }

  const syncAgeLabel = formatSyncAgeLabel(data.sync.syncAgeMinutes ?? null);
  const resetsLabel = data.providerBudget.resetsAtUtc
    ? cleanDisplayText(formatAdminDate(data.providerBudget.resetsAtUtc))
    : '00:00 UTC';

  return (
    <div className="space-y-4">
      <ActiveNowCard />
      {data.sync.isSyncStaleOver6h && (
        <div
          role="alert"
          data-testid="admin-sync-stale-alert"
          className="p-3.5 rounded-[12px] border border-[var(--danger)]/45 bg-[var(--danger-soft)] text-[var(--text)] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertCircle className="w-4 h-4 text-[var(--danger)] shrink-0 mt-0.5" />
            <div className="space-y-0.5 text-[12px]">
              <div className="font-semibold text-[var(--danger)]">
                Sync freshness alert: last successful sync was {cleanDisplayText(syncAgeLabel)} (over 6 hours old)
              </div>
              <div className="text-[var(--text-2)]">
                Last successful sync: {cleanDisplayText(formatAdminDate(data.sync.lastSuccessfulSyncAt || data.sync.latestSyncTime))} · Next scheduled workflow run: {cleanDisplayText(formatAdminDate(data.sync.nextScheduledRunAt || null))} (every 2 hours UTC). Check GitHub Actions secrets if runs are failing.
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[15px] font-semibold text-[var(--text)]">System overview</h2>
        <button
          type="button"
          onClick={load}
          disabled={loading}
          className="h-8 px-3 rounded-[8px] border border-[var(--border)] bg-[var(--surface-2)] text-[var(--text-2)] hover:text-[var(--text)] text-[12px] flex items-center gap-1.5 transition-colors"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Results Catch Up & Picks Recomputation */}
      <div className="p-4 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-[13.5px] font-semibold text-[var(--text)]">
              Results catch up and live picks
            </h3>
            <p className="text-[12px] text-[var(--text-2)]">
              Ingest missing current season results in resumable batches with football data CSV cards and corners, then recompute today picks.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleCatchupResults()}
              disabled={catchup.running || recompute.running}
              data-testid="admin-catchup-results-btn"
              className="h-9 px-3.5 rounded-[8px] border border-[var(--accent)]/40 bg-[var(--accent-soft)] text-[var(--accent)] hover:opacity-90 disabled:opacity-50 text-[12.5px] font-semibold flex items-center gap-1.5 transition-opacity"
            >
              <DownloadCloud className={`w-3.5 h-3.5 ${catchup.running ? 'animate-pulse' : ''}`} />
              <span>
                {catchup.running
                  ? catchup.resumedFromStep !== null && catchup.resumedFromStep > 0
                    ? `Resumed from step ${catchup.resumedFromStep}`
                    : 'Catching up results...'
                  : catchup.hasPendingJob && catchup.nextCursor > 0
                  ? `Catch up results · Resumed from step ${catchup.nextCursor}`
                  : 'Catch up results'}
              </span>
            </button>
            {catchup.hasPendingJob && catchup.nextCursor > 0 && !catchup.running && (
              <button
                type="button"
                onClick={() => handleCatchupResults({ reset: true })}
                disabled={recompute.running}
                data-testid="admin-catchup-reset-btn"
                className="h-9 px-3 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)] hover:text-[var(--text)] text-[12px] font-medium transition-colors"
              >
                Start fresh
              </button>
            )}
            <button
              type="button"
              onClick={() => handleRecomputePicks()}
              disabled={recompute.running || catchup.running}
              data-testid="admin-recompute-picks-btn"
              className="h-9 px-3.5 rounded-[8px] border border-[var(--border-strong)] bg-[var(--surface-2)] text-[var(--text)] hover:bg-[var(--surface)] disabled:opacity-50 text-[12.5px] font-semibold flex items-center gap-1.5 transition-colors"
            >
              <Sparkles className={`w-3.5 h-3.5 text-[var(--accent)] ${recompute.running ? 'animate-spin' : ''}`} />
              <span>
                {recompute.running
                  ? recompute.total > 0
                    ? `Recomputing ${recompute.processed} of ${recompute.total}`
                    : 'Recomputing picks...'
                  : recompute.hasPendingJob && recompute.remaining > 0 && recompute.total > 0
                  ? `Resume recomputing (${recompute.processed} of ${recompute.total})`
                  : "Recompute today's picks"}
              </span>
            </button>
            {recompute.hasPendingJob && recompute.remaining > 0 && !recompute.running && (
              <button
                type="button"
                onClick={() => handleRecomputePicks({ reset: true })}
                disabled={catchup.running}
                data-testid="admin-recompute-reset-btn"
                className="h-9 px-3 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)] hover:text-[var(--text)] text-[12px] font-medium transition-colors"
              >
                Start fresh
              </button>
            )}
          </div>
        </div>

        {(catchup.running || catchup.done || catchup.hasPendingJob || catchup.errors.length > 0) && (
          <div className="p-3 rounded-[10px] border border-[var(--border)] bg-[var(--surface-2)] space-y-2 text-[12px]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-semibold text-[var(--text)]">
                {catchup.done ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-[var(--accent)]" />
                ) : (
                  <RefreshCw className={`w-3.5 h-3.5 text-[var(--accent)] ${catchup.running ? 'animate-spin' : ''}`} />
                )}
                <span>
                  {catchup.done
                    ? `Catch up complete: ${catchup.totalInserted} matches upserted`
                    : catchup.resumedFromStep !== null && catchup.resumedFromStep > 0
                    ? `Resumed from step ${catchup.resumedFromStep} (${catchup.completedSteps} of ${catchup.totalSteps || '...'})`
                    : `Running step ${catchup.completedSteps} of ${catchup.totalSteps || '...'}`}
                </span>
              </div>
              {catchup.totalSteps > 0 && (
                <span className="font-mono text-[11px] text-[var(--text-2)] tabular-nums">
                  {Math.round((catchup.completedSteps / Math.max(1, catchup.totalSteps)) * 100)}%
                </span>
              )}
            </div>
            {catchup.totalSteps > 0 && (
              <div className="h-1.5 w-full rounded-full bg-[var(--surface)] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[var(--accent)] transition-all"
                  style={{
                    width: `${Math.min(100, Math.round((catchup.completedSteps / Math.max(1, catchup.totalSteps)) * 100))}%`,
                  }}
                />
              </div>
            )}
            {catchup.lastLabel && (
              <div className="text-[11px] text-[var(--text-2)]">{catchup.lastLabel}</div>
            )}
            {Object.keys(catchup.ingestedByLeague).length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {Object.entries(catchup.ingestedByLeague)
                  .sort((a, b) => b[1] - a[1])
                  .map(([lg, cnt]) => (
                    <span
                      key={lg}
                      className="px-2 py-0.5 rounded bg-[var(--surface)] border border-[var(--border)] text-[11px] text-[var(--text)] tabular-nums"
                    >
                      {cleanDisplayText(lg)}: {cnt}
                    </span>
                  ))}
              </div>
            )}
            {(catchup.databaseSizeBytesBefore !== null || catchup.databaseSizeBytesAfter !== null) && (
              <div className="text-[11px] text-[var(--text-2)] tabular-nums flex flex-wrap items-center gap-2">
                <span>
                  Database size: {formatBytes(catchup.databaseSizeBytesBefore)} before, {formatBytes(catchup.databaseSizeBytesAfter)} after
                </span>
                {(catchup.databaseSizeBytesBefore === null || catchup.databaseSizeBytesAfter === null) && (
                  <button
                    type="button"
                    onClick={handleRetryDatabaseSize}
                    disabled={retryingDbSize || loading}
                    className="px-1.5 py-0.5 rounded border border-[var(--border-strong)] bg-[var(--surface)] text-[10.5px] font-medium text-[var(--text)] hover:opacity-80 disabled:opacity-50"
                  >
                    {retryingDbSize ? 'Retrying...' : 'Retry'}
                  </button>
                )}
              </div>
            )}
            {catchup.errors.length > 0 && (
              <div className="text-[11px] text-[var(--danger)] space-y-0.5">
                {catchup.errors.slice(0, 5).map((errMsg, idx) => (
                  <div key={idx}>{cleanDisplayText(errMsg)}</div>
                ))}
              </div>
            )}
          </div>
        )}

        {(recompute.running || (recompute.hasPendingJob && recompute.total > 0)) && (
          <div
            data-testid="admin-recompute-progress"
            className="p-3 rounded-[10px] border border-[var(--border)] bg-[var(--surface-2)] space-y-2 text-[12px]"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-semibold text-[var(--text)]">
                <RefreshCw className={`w-3.5 h-3.5 text-[var(--accent)] ${recompute.running ? 'animate-spin' : ''}`} />
                <span>
                  {recompute.total > 0
                    ? `Recomputing ${recompute.processed} of ${recompute.total}`
                    : 'Recomputing picks...'}
                </span>
              </div>
              {recompute.total > 0 && (
                <span className="font-mono text-[11px] text-[var(--text-2)] tabular-nums">
                  {Math.min(100, Math.round((recompute.processed / Math.max(1, recompute.total)) * 100))}%
                </span>
              )}
            </div>
            {recompute.total > 0 && (
              <div className="h-1.5 w-full rounded-full bg-[var(--surface)] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[var(--accent)] transition-all"
                  style={{
                    width: `${Math.min(100, Math.round((recompute.processed / Math.max(1, recompute.total)) * 100))}%`,
                  }}
                />
              </div>
            )}
            <div className="text-[11px] text-[var(--text-2)] tabular-nums">
              {recompute.remaining > 0 ? `${recompute.remaining} remaining` : 'Finishing'} · {recompute.evaluatedCount} evaluated · {recompute.skippedFreshCount} fresh skipped
              {recompute.lastBatchDurationMs !== null ? ` · Last batch ${recompute.lastBatchDurationMs}ms` : ''}
              {recompute.timedOutEarly ? ' · Saved early before timeout limit' : ''}
            </div>
            {!recompute.running && recompute.hasPendingJob && recompute.remaining > 0 && (
              <div className="text-[11px] text-[var(--text-2)]">
                Progress saved in database. Click Resume recomputing to continue from {recompute.processed} of {recompute.total}.
              </div>
            )}
          </div>
        )}

        {recompute.error && (
          <div className="p-2.5 rounded-[8px] border border-[var(--danger)]/30 bg-[var(--danger-soft)] text-[var(--danger)] text-[12px]">
            {recompute.error}
          </div>
        )}

        {recompute.result && (
          <div className="p-3 rounded-[10px] border border-[var(--border)] bg-[var(--surface-2)] space-y-2 text-[12px]">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[var(--text-2)]">
              <span className="font-semibold text-[var(--text)] flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-[var(--accent)]" />
                <span>Recompute complete ({recompute.processed} of {recompute.total})</span>
              </span>
              <span className="tabular-nums">
                {recompute.result.persistedPicksCount} updated · {recompute.result.skippedFreshCount} fresh skipped
              </span>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
              <div className="p-2 rounded bg-[var(--surface)] border border-[var(--border)]">
                <div className="text-[10.5px] text-[var(--text-3)]">Fixtures today</div>
                <div className="text-[16px] font-bold text-[var(--text)] tabular-nums">
                  {recompute.result.fixturesToday}
                </div>
              </div>
              <div className="p-2 rounded bg-[var(--surface)] border border-[var(--border)]">
                <div className="text-[10.5px] text-[var(--text-3)]">Qualified picks</div>
                <div className="text-[16px] font-bold text-[var(--accent)] tabular-nums">
                  {recompute.result.qualifiedCount}
                </div>
              </div>
              <div className="p-2 rounded bg-[var(--surface)] border border-[var(--border)]">
                <div className="text-[10.5px] text-[var(--text-3)]">Abstained</div>
                <div className="text-[16px] font-bold text-[var(--danger)] tabular-nums">
                  {recompute.result.abstained}
                </div>
              </div>
              <div className="p-2 rounded bg-[var(--surface)] border border-[var(--border)]">
                <div className="text-[10.5px] text-[var(--text-3)]">Database size</div>
                <div className="text-[12px] font-semibold text-[var(--text)] tabular-nums mt-1">
                  {formatBytes(recompute.result.databaseSizeBytesBefore)} to {formatBytes(recompute.result.databaseSizeBytesAfter)}
                </div>
              </div>
            </div>
            {Object.keys(recompute.result.abstainReasonsByCount).length > 0 && (
              <div className="space-y-1 pt-1">
                <div className="text-[11px] font-semibold text-[var(--text-2)]">Abstain reasons by count</div>
                <div className="space-y-1">
                  {Object.entries(recompute.result.abstainReasonsByCount)
                    .sort((a, b) => b[1] - a[1])
                    .map(([reason, count]) => (
                      <div
                        key={reason}
                        className="flex items-center justify-between gap-2 px-2.5 py-1 rounded bg-[var(--surface)] border border-[var(--border)] text-[11.5px]"
                      >
                        <span className="text-[var(--text-2)] truncate">{cleanDisplayText(reason)}</span>
                        <span className="font-semibold text-[var(--text)] tabular-nums shrink-0">{count}</span>
                      </div>
                    ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="p-3.5 rounded-[12px] border border-[var(--border)] bg-[var(--surface)]">
          <div className="text-[11px] uppercase tracking-wide text-[var(--text-3)] flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span>Total users</span>
          </div>
          <div className="text-[22px] font-bold text-[var(--text)] mt-1 tabular-nums">
            {data.users.totalUsers}
          </div>
          <div className="text-[11.5px] text-[var(--text-2)] mt-0.5 tabular-nums">
            {data.users.newUsers7d} in 7d / {data.users.newUsers30d} in 30d
          </div>
        </div>

        <div className="p-3.5 rounded-[12px] border border-[var(--border)] bg-[var(--surface)]">
          <div className="text-[11px] uppercase tracking-wide text-[var(--text-3)] flex items-center gap-1.5">
            <CreditCard className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span>Active subscriptions</span>
          </div>
          <div className="text-[22px] font-bold text-[var(--text)] mt-1 tabular-nums">
            {data.users.activeSubscriptions}
          </div>
          <div className="text-[11.5px] text-[var(--text-2)] mt-0.5 tabular-nums">
            {data.users.expiringIn7d} expiring in 7 days
          </div>
        </div>

        <div className="p-3.5 rounded-[12px] border border-[var(--border)] bg-[var(--surface)]">
          <div className="text-[11px] uppercase tracking-wide text-[var(--text-3)] flex items-center justify-between gap-1.5">
            <span className="flex items-center gap-1.5">
              <Database className="w-3.5 h-3.5 text-[var(--accent)]" />
              <span>Database size</span>
            </span>
          </div>
          <div className="text-[22px] font-bold text-[var(--text)] mt-1 tabular-nums flex items-center gap-2">
            <span>{formatBytes(data.dataStatus.databaseSizeBytes)}</span>
            {(data.dataStatus.databaseSizeBytes === null ||
              data.dataStatus.databaseSizeBytes === undefined ||
              !Number.isFinite(data.dataStatus.databaseSizeBytes)) && (
              <button
                type="button"
                onClick={handleRetryDatabaseSize}
                disabled={retryingDbSize || loading}
                data-testid="admin-db-size-retry-btn"
                className="px-2 py-0.5 rounded-[6px] border border-[var(--border-strong)] bg-[var(--surface-2)] text-[11px] font-semibold text-[var(--text)] hover:bg-[var(--surface)] disabled:opacity-50"
              >
                {retryingDbSize ? 'Retrying...' : 'Retry'}
              </button>
            )}
          </div>
          <div className="text-[11.5px] text-[var(--text-2)] mt-0.5 tabular-nums">
            {data.dataStatus.totalMatchesCombined.toLocaleString()} stored matches
          </div>
        </div>

        <div className="p-3.5 rounded-[12px] border border-[var(--border)] bg-[var(--surface)]">
          <div className="text-[11px] uppercase tracking-wide text-[var(--text-3)] flex items-center gap-1.5">
            <Activity className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span>API budget today</span>
          </div>
          <div className="text-[22px] font-bold text-[var(--text)] mt-1 tabular-nums">
            {data.providerBudget.callsTodayTotal} / {data.providerBudget.totalBudgetedCallsPerDay}
          </div>
          <div className="text-[11.5px] text-[var(--text-2)] mt-0.5 tabular-nums">
            used today · resets at 00:00 UTC ({resetsLabel})
          </div>
        </div>
      </div>

      {/* Tablet Two-Column Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Users per Tier & Subscriptions */}
        <div className="p-4 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] space-y-3">
          <h3 className="text-[13.5px] font-semibold text-[var(--text)]">
            Users by tier and account status
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {(['free', 'basic', 'pro', 'premium'] as const).map((tierKey) => (
              <div
                key={tierKey}
                className="p-2.5 rounded-[8px] border border-[var(--border)] bg-[var(--surface-2)]"
              >
                <div className="text-[11px] uppercase text-[var(--text-3)]">{tierKey}</div>
                <div className="text-[18px] font-semibold text-[var(--text)] tabular-nums mt-0.5">
                  {data.users.usersByTier[tierKey] ?? 0}
                </div>
              </div>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2 pt-1 text-[12px] text-[var(--text-2)]">
            <div className="flex items-center justify-between p-2 rounded-[8px] bg-[var(--surface-2)]">
              <span>Free accounts</span>
              <span className="font-semibold text-[var(--text)] tabular-nums">{data.users.usersByTier.free ?? 0}</span>
            </div>
            <div className="flex items-center justify-between p-2 rounded-[8px] bg-[var(--surface-2)]">
              <span>Paid expiring (7d)</span>
              <span className="font-semibold text-amber-500 tabular-nums">{data.users.expiringIn7d ?? 0}</span>
            </div>
            <div className="flex items-center justify-between p-2 rounded-[8px] bg-[var(--surface-2)]">
              <span>Paid accounts</span>
              <span className="font-semibold text-[var(--accent)] tabular-nums">{data.users.usersPaid ?? data.users.activeSubscriptions}</span>
            </div>
            <div className="flex items-center justify-between p-2 rounded-[8px] bg-[var(--surface-2)]">
              <span>Expired accounts</span>
              <span className="font-semibold text-[var(--danger)] tabular-nums">{data.users.usersExpired ?? 0}</span>
            </div>
            <div className="flex items-center justify-between p-2 rounded-[8px] bg-[var(--surface-2)]">
              <span>Admin accounts</span>
              <span className="font-semibold text-[var(--text)] tabular-nums">{data.users.adminCount}</span>
            </div>
            <div className="flex items-center justify-between p-2 rounded-[8px] bg-[var(--surface-2)]">
              <span>Suspended</span>
              <span className="font-semibold text-[var(--text)] tabular-nums">{data.users.suspendedCount}</span>
            </div>
            <div className="flex items-center justify-between p-2 rounded-[8px] bg-[var(--surface-2)]">
              <span>Payments logged</span>
              <span className="font-semibold text-[var(--text)] tabular-nums">{data.payments.totalPaymentsCount}</span>
            </div>
            <div className="flex items-center justify-between p-2 rounded-[8px] bg-[var(--surface-2)]">
              <span>Manual grants</span>
              <span className="font-semibold text-[var(--text)] tabular-nums">{data.payments.manualGrantsCount}</span>
            </div>
          </div>
        </div>

        {/* Sync Freshness & Provider Budgets */}
        <div className="p-4 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] space-y-3">
          <h3 className="text-[13.5px] font-semibold text-[var(--text)] flex items-center gap-1.5">
            <Clock className="w-4 h-4 text-[var(--accent)]" />
            <span>Sync freshness and provider quota</span>
          </h3>
          <div className="p-2.5 rounded-[8px] bg-[var(--surface-2)] border border-[var(--border)] space-y-1 text-[12px]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--text-2)]">Last successful sync</span>
              <span className={`font-mono ${data.sync.isSyncStaleOver6h ? 'text-[var(--danger)] font-semibold' : 'text-[var(--text)]'}`}>
                {cleanDisplayText(formatAdminDate(data.sync.lastSuccessfulSyncAt || data.sync.latestSyncTime))} ({cleanDisplayText(syncAgeLabel)})
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--text-2)]">Next scheduled run</span>
              <span className="font-mono text-[var(--text)]">
                {cleanDisplayText(formatAdminDate(data.sync.nextScheduledRunAt || null))} (every 2h UTC)
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--text-2)]">Football active slate</span>
              <span className="tabular-nums text-[var(--text)]">{data.sync.footballFreshness.fixtureCount} fixtures</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--text-2)]">Basketball active slate</span>
              <span className="tabular-nums text-[var(--text)]">{data.sync.basketballFreshness.fixtureCount} games</span>
            </div>
          </div>

          {data.providerBudget.monthlyOddsSummary && (
            <div className="p-2.5 rounded-[8px] bg-[var(--surface-2)] border border-[var(--border)] space-y-1 text-[11.5px]">
              <div className="flex items-center justify-between gap-2 font-medium text-[var(--text)]">
                <span>Monthly Odds API 500 credit pool</span>
                <span className="font-mono tabular-nums">
                  {data.providerBudget.monthlyOddsSummary.monthlyUsed !== null
                    ? `${data.providerBudget.monthlyOddsSummary.monthlyUsed} used / ${data.providerBudget.monthlyOddsSummary.monthlyLimit} (${data.providerBudget.monthlyOddsSummary.monthlyRemaining} left)`
                    : `${data.providerBudget.monthlyOddsSummary.sharedDailyCap} per day cap of ${data.providerBudget.monthlyOddsSummary.monthlyLimit} monthly`}
                </span>
              </div>
              <div className="text-[11px] text-[var(--text-2)]">
                {cleanDisplayText(data.providerBudget.monthlyOddsSummary.spendAllocationNote)} Today: {data.providerBudget.monthlyOddsSummary.footballCreditsToday} football + {data.providerBudget.monthlyOddsSummary.basketballCreditsToday} basketball credits.
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            {data.providerBudget.providers.map((p) => {
              const pct = p.budgetedCallsPerDay > 0 ? Math.min(100, (p.callsToday / p.budgetedCallsPerDay) * 100) : 0;
              return (
                <div key={p.id} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-[11.5px]">
                    <span className="text-[var(--text)] font-medium truncate">{cleanDisplayText(p.name)}</span>
                    <span className="font-mono text-[var(--text-2)] tabular-nums shrink-0">
                      {p.callsToday} / {p.budgetedCallsPerDay} {p.unitLabel || 'calls'} · resets 00:00 UTC
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-[var(--surface-2)] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[var(--accent)]"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Goal runs Experimental Calibration Sample Counter */}
      {data.goalRunsCalibration && (
        <div
          className="p-4 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] space-y-3"
          data-testid="admin-goal-runs-calibration"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-[13.5px] font-semibold text-[var(--text)]">
                Goal runs calibration sample
              </h3>
              <p className="text-[12px] text-[var(--text-2)]">
                Ships as Experimental (Speculative only, no High tier) until at least {data.goalRunsCalibration.targetSampleSize} picks settle with real goal order data and calibration is checked.
              </p>
            </div>
            <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[var(--medium-soft)] text-[var(--medium)] border border-[var(--medium)]/30">
              {data.goalRunsCalibration.promotionEligible
                ? 'Ready for review'
                : 'Experimental · Speculative only'}
            </span>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[12px] tabular-nums">
              <span className="text-[var(--text-2)]">Settled with real goal order data</span>
              <span className="font-bold text-[var(--text)]">
                {data.goalRunsCalibration.realGoalOrderSettled} / {data.goalRunsCalibration.targetSampleSize}
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-[var(--surface-2)] overflow-hidden">
              <div
                className="h-full rounded-full bg-[var(--accent)]"
                style={{
                  width: `${Math.min(
                    100,
                    (data.goalRunsCalibration.realGoalOrderSettled /
                      Math.max(1, data.goalRunsCalibration.targetSampleSize)) *
                      100
                  )}%`,
                }}
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 text-[12px]">
            <div className="p-2.5 rounded-[8px] bg-[var(--surface-2)] border border-[var(--border)]">
              <div className="text-[10.5px] text-[var(--text-3)]">Real goal order</div>
              <div className="text-[15px] font-semibold text-[var(--accent)] tabular-nums mt-0.5">
                {data.goalRunsCalibration.realGoalOrderSettled}
              </div>
            </div>
            <div className="p-2.5 rounded-[8px] bg-[var(--surface-2)] border border-[var(--border)]">
              <div className="text-[10.5px] text-[var(--text-3)]">Score decided</div>
              <div className="text-[15px] font-semibold text-[var(--text)] tabular-nums mt-0.5">
                {data.goalRunsCalibration.deterministicScoreSettled}
              </div>
            </div>
            <div className="p-2.5 rounded-[8px] bg-[var(--surface-2)] border border-[var(--border)]">
              <div className="text-[10.5px] text-[var(--text-3)]">Awaiting goal data</div>
              <div className="text-[15px] font-semibold text-[var(--medium)] tabular-nums mt-0.5">
                {data.goalRunsCalibration.awaitingGoalData}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Slip Builder Level Calibration Table */}
      {data.slipCalibration && data.slipCalibration.byLegCount.length > 0 && (
        <div
          className="p-4 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] space-y-3"
          data-testid="admin-slip-calibration"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-[13.5px] font-semibold text-[var(--text)]">
                Slip builder calibration by leg count
              </h3>
              <p className="text-[12px] text-[var(--text-2)]">
                Walk forward backtest across {data.slipCalibration.totalSimulatedSlips.toLocaleString()} simulated slips ({data.slipCalibration.totalSettledPicksUsed} settled games, {data.slipCalibration.distinctMatchdays} days).
              </p>
            </div>
            <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[var(--surface-2)] border border-[var(--border)] text-[var(--text-2)]">
              Predicted vs Actual
            </span>
          </div>

          <div className="overflow-x-auto border border-[var(--border)] rounded-[10px]">
            <table className="w-full text-left text-[12px] tabular-nums">
              <thead className="bg-[var(--surface-2)] text-[var(--text-3)] text-[11px]">
                <tr>
                  <th className="px-3 py-2 font-semibold">Legs</th>
                  <th className="px-3 py-2 font-semibold">Slips</th>
                  <th className="px-3 py-2 font-semibold">Predicted</th>
                  <th className="px-3 py-2 font-semibold">Actual</th>
                  <th className="px-3 py-2 font-semibold">Diff</th>
                  <th className="px-3 py-2 font-semibold">Factor</th>
                  <th className="px-3 py-2 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {data.slipCalibration.byLegCount.map((row) => (
                  <tr key={row.legsCount} className="hover:bg-[var(--surface-2)]/60">
                    <td className="px-3 py-2 font-semibold text-[var(--text)]">{row.legsCount} legs</td>
                    <td className="px-3 py-2 text-[var(--text-2)]">
                      {row.sampleSlips} ({row.distinctDates}d)
                    </td>
                    <td className="px-3 py-2 text-[var(--text-2)]">
                      {row.predictedHitRatePct.toFixed(1)}%
                    </td>
                    <td className="px-3 py-2 font-semibold text-[var(--text)]">
                      {row.actualHitRatePct.toFixed(1)}%
                    </td>
                    <td
                      className={`px-3 py-2 font-semibold ${
                        row.diffPctPoints < -1
                          ? 'text-[var(--danger)]'
                          : row.diffPctPoints > 1
                          ? 'text-[var(--accent)]'
                          : 'text-[var(--text-2)]'
                      }`}
                    >
                      {row.diffPctPoints > 0 ? `+${row.diffPctPoints.toFixed(1)}` : row.diffPctPoints.toFixed(1)} pts
                    </td>
                    <td className="px-3 py-2 font-semibold text-[var(--accent)]">
                      {row.calibrationFactor.toFixed(2)}
                    </td>
                    <td className="px-3 py-2 text-[11px] text-[var(--text-2)]">
                      {row.status === 'calibrated'
                        ? 'Calibrated'
                        : 'Uncalibrated small sample'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Anonymized Scanned Slips Counter (Zero Personal Data) */}
      <div
        className="p-4 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] space-y-3"
        data-testid="admin-scanned-slips-counter"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-[13.5px] font-semibold text-[var(--text)]">
              Scanned slips
            </h3>
            <p className="text-[12px] text-[var(--text-2)]">
              Anonymous aggregate count and verdict mix. User slips are never added to the public record and zero personal data is logged.
            </p>
          </div>
          <span className="px-2.5 py-1 rounded-[8px] text-[12px] font-bold bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent)]/30 tabular-nums">
            {(data.scannedSlips?.totalCount ?? 0).toLocaleString()} slips ({(data.scannedSlips?.totalLegs ?? 0).toLocaleString()} legs)
          </span>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-[12px]">
          <div className="p-2.5 rounded-[8px] bg-[var(--surface-2)] border border-[var(--border)]">
            <div className="text-[10.5px] text-[var(--text-3)]">Keep verdicts</div>
            <div className="text-[15px] font-semibold text-[var(--accent)] tabular-nums mt-0.5">
              {(data.scannedSlips?.verdictMix.keep ?? 0).toLocaleString()}
            </div>
          </div>
          <div className="p-2.5 rounded-[8px] bg-[var(--surface-2)] border border-[var(--border)]">
            <div className="text-[10.5px] text-[var(--text-3)]">Remove verdicts</div>
            <div className="text-[15px] font-semibold text-[var(--danger)] tabular-nums mt-0.5">
              {(data.scannedSlips?.verdictMix.remove ?? 0).toLocaleString()}
            </div>
          </div>
          <div className="p-2.5 rounded-[8px] bg-[var(--surface-2)] border border-[var(--border)]">
            <div className="text-[10.5px] text-[var(--text-3)]">Change verdicts</div>
            <div className="text-[15px] font-semibold text-[var(--medium)] tabular-nums mt-0.5">
              {(data.scannedSlips?.verdictMix.change ?? 0).toLocaleString()}
            </div>
          </div>
          <div className="p-2.5 rounded-[8px] bg-[var(--surface-2)] border border-[var(--border)]">
            <div className="text-[10.5px] text-[var(--text-3)]">Can&apos;t analyse</div>
            <div className="text-[15px] font-semibold text-[var(--text-2)] tabular-nums mt-0.5">
              {(data.scannedSlips?.verdictMix.cantAnalyse ?? 0).toLocaleString()}
            </div>
          </div>
        </div>
      </div>

      {/* Matches per League Data Status */}
      <div className="p-4 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-[13.5px] font-semibold text-[var(--text)]">
              Stored matches per league
            </h3>
            <p className="text-[12px] text-[var(--text-2)]">
              Football: {data.dataStatus.totalFootballMatches.toLocaleString()} matches. Basketball: {data.dataStatus.totalBasketballGames.toLocaleString()} games. Unresolved teams: {data.dataStatus.unresolvedTeamsCount}.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto border border-[var(--border)] rounded-[10px]">
          <table className="w-full text-[12px] text-left">
            <thead className="bg-[var(--surface-2)] text-[var(--text-2)] border-b border-[var(--border)] text-[11px]">
              <tr>
                <th className="px-3 py-2 font-semibold">League</th>
                <th className="px-3 py-2 font-semibold">Latest match</th>
                <th className="px-3 py-2 font-semibold">Fixtures source</th>
                <th className="px-3 py-2 font-semibold text-right">Matches</th>
                <th className="px-3 py-2 font-semibold text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {data.dataStatus.matchesPerLeague.map((item) => {
                const sourceText = item.fixturesSource || 'Fixtures not available for this league';
                const missingSource =
                  item.hasFixturesSource === false ||
                  sourceText === 'Fixtures not available for this league';
                return (
                  <tr
                    key={`${item.sport}:${item.league}`}
                    className={
                      item.isStale
                        ? 'bg-[var(--danger-soft)]/15 hover:bg-[var(--danger-soft)]/25'
                        : 'hover:bg-[var(--surface-2)]/60'
                    }
                  >
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={`font-medium ${
                            item.isStale ? 'text-[var(--danger)]' : 'text-[var(--text)]'
                          }`}
                        >
                          {cleanDisplayText(item.leagueName)}
                        </span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--surface-2)] border border-[var(--border)] text-[var(--text-2)] uppercase">
                          {item.sport}
                        </span>
                      </div>
                    </td>
                    <td className={`px-3 py-2 text-[11px] tabular-nums ${item.isStale ? 'text-[var(--danger)]' : 'text-[var(--text-2)]'}`}>
                      {item.latestDate ? cleanDisplayText(item.latestDate.slice(0, 10)) : 'None'}
                      {typeof item.daysAgo === 'number' ? ` (${item.daysAgo}d)` : ''}
                      {` · 14d: ${item.matchesLast14Days ?? 0}`}
                    </td>
                    <td
                      className={`px-3 py-2 text-[11.5px] ${
                        missingSource ? 'text-[var(--medium)]' : 'text-[var(--text-2)]'
                      }`}
                    >
                      {sourceText}
                    </td>
                    <td className="px-3 py-2 text-right font-semibold text-[var(--text)] tabular-nums">
                      {item.count.toLocaleString()}
                    </td>
                    <td
                      className={`px-3 py-2 text-right text-[11px] font-semibold ${
                        item.isStale ? 'text-[var(--danger)]' : 'text-[var(--accent)]'
                      }`}
                    >
                      {item.isStale ? 'Stale' : 'Current'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
