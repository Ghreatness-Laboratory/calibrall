'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { Activity, AlertTriangle, CheckCircle2, Clock, Layers, Play, RefreshCw } from 'lucide-react';
import { PaginationControls, formatAdminDate } from './adminTypes';
import { cleanDisplayText } from '@/lib/utils/formatText';
import { safeFetchJson } from '@/lib/admin/safeFetchJson';

interface SyncStepStateItem {
  stepName: 'fixtures' | 'results' | 'recompute' | 'settlement';
  status: string;
  sport: string;
  cursor: string | null;
  totalItems: number;
  processedItems: number;
  lastStartedAt: string | null;
  lastFinishedAt: string | null;
  durationMs: number | null;
  lastError: string | null;
  updatedAt: string;
}

interface ApiResponseLogItem {
  id: string;
  route: string;
  method: string;
  statusCode: number;
  durationMs: number;
  rowCount: number;
  sport: string | null;
  meta?: Record<string, any>;
  createdAt: string;
}

interface SystemHealthResponse {
  timestamp: string;
  errorCount24h: number;
  callLogs: {
    items: Array<{
      id: string;
      timestamp: string;
      provider: string;
      endpoint: string;
      method: string;
      statusCode: number | null;
      ok: boolean;
      latencyMs: number;
      leagueCode: string | null;
      syncMode: string | null;
      quotaRemaining: string | null;
      responseBody: string;
      error: string | null;
    }>;
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
  };
  providerSyncStates: Array<{
    sport: string;
    providerName: string;
    status: string;
    lastAttemptAt: string | null;
    lastSuccessAt: string | null;
    lastError: string | null;
    recordsCount: number;
  }>;
  syncSteps?: SyncStepStateItem[];
  apiResponseLogs?: ApiResponseLogItem[];
  recentJobs: Array<{
    id: string;
    provider: string;
    jobType: string;
    status: string;
    recordsProcessed: number;
    errorMessage: string | null;
    startedAt: string;
    completedAt: string | null;
  }>;
  staleFixturesAlert?: {
    checkedAt: string;
    thresholdHours: number;
    count: number;
    oldestKickoffAt: string | null;
    items: Array<{
      id: string;
      competitionCode: string;
      competitionName: string;
      homeTeamName: string;
      awayTeamName: string;
      kickoffTime: string;
      status: string;
      hoursPastKickoff: number;
      lastCheckedAt: string | null;
    }>;
  };
}

const STEP_LABELS: Record<SyncStepStateItem['stepName'], string> = {
  fixtures: '1. Fixtures',
  results: '2. Results ingest',
  recompute: '3. Picks recompute',
  settlement: '4. Settlement',
};

export default function AdminSystemHealthSection() {
  const [data, setData] = useState<SystemHealthResponse | null>(null);
  const [page, setPage] = useState(1);
  const [providerFilter, setProviderFilter] = useState('all');
  const [onlyErrors, setOnlyErrors] = useState(false);
  const [loading, setLoading] = useState(true);
  const [runningStep, setRunningStep] = useState<string | null>(null);
  const [stepNotice, setStepNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadHealth = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: '25',
        provider: providerFilter,
        onlyErrors: String(onlyErrors),
      });
      const res = await safeFetchJson<SystemHealthResponse>(`/api/admin/system-health?${qs.toString()}`, {
        cache: 'no-store',
      });
      if (!res.ok || !res.data) throw new Error(res.error || 'Failed to load system health.');
      setData(res.data);
    } catch (err: any) {
      setError(err?.message || 'Unable to load system health.');
    } finally {
      setLoading(false);
    }
  }, [page, providerFilter, onlyErrors]);

  useEffect(() => {
    loadHealth();
  }, [loadHealth]);

  const handleRunStep = async (step: SyncStepStateItem['stepName']) => {
    setRunningStep(step);
    setStepNotice(null);
    setError(null);
    try {
      const res = await safeFetchJson<any>('/api/admin/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sport: 'all', mode: 'full', step }),
      });
      if (!res.ok) {
        throw new Error(res.error || `Step ${step} failed.`);
      }
      const json = res.data || {};
      setStepNotice(
        `Step "${step}" finished: ${json?.stepState?.status || 'COMPLETED'} (${json?.recordsProcessed ?? 0} items, ${json?.stepState?.durationMs ?? 0}ms).`
      );
      await loadHealth();
    } catch (err: any) {
      setError(err?.message || `Unable to run step ${step}.`);
    } finally {
      setRunningStep(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[15px] font-semibold text-[var(--text)] flex items-center gap-2">
          <Activity className="w-4 h-4 text-[var(--accent)]" />
          <span>System health and provider logs</span>
        </h2>
        <button
          type="button"
          onClick={loadHealth}
          disabled={loading}
          className="h-8 px-3 rounded-[8px] border border-[var(--border)] bg-[var(--surface-2)] text-[12px] text-[var(--text)] flex items-center gap-1.5"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {error && (
        <div className="p-3 rounded-[8px] border border-[var(--danger)]/30 bg-[var(--danger-soft)] text-[var(--danger)] text-[12.5px]">
          {error}
        </div>
      )}

      {stepNotice && (
        <div className="p-3 rounded-[8px] border border-[var(--accent)]/30 bg-[var(--accent-soft)] text-[var(--accent)] text-[12.5px]">
          {stepNotice}
        </div>
      )}

      {data && (
        <>
          {/* Stale Fixtures Alert (>6h past kickoff and not final) */}
          {data.staleFixturesAlert && (
            <div
              className={`p-4 rounded-[12px] border space-y-2.5 ${
                data.staleFixturesAlert.count > 0
                  ? 'border-[var(--danger)]/40 bg-[var(--danger-soft)]'
                  : 'border-[var(--accent)]/30 bg-[var(--accent-soft)]'
              }`}
              data-testid="admin-stale-fixtures-alert"
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  {data.staleFixturesAlert.count > 0 ? (
                    <AlertTriangle className="w-4 h-4 text-[var(--danger)] shrink-0" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 text-[var(--accent)] shrink-0" />
                  )}
                  <h3
                    className={`text-[13.5px] font-semibold ${
                      data.staleFixturesAlert.count > 0 ? 'text-[var(--danger)]' : 'text-[var(--accent)]'
                    }`}
                  >
                    {data.staleFixturesAlert.count > 0
                      ? `Stale fixtures alert: ${data.staleFixturesAlert.count} non final over ${data.staleFixturesAlert.thresholdHours}h past kickoff`
                      : `Results up to date: 0 fixtures over ${data.staleFixturesAlert.thresholdHours}h past kickoff`}
                  </h3>
                </div>
                {data.staleFixturesAlert.oldestKickoffAt && (
                  <span className="text-[11px] text-[var(--text-2)]">
                    Oldest kickoff: {formatAdminDate(data.staleFixturesAlert.oldestKickoffAt)}
                  </span>
                )}
              </div>

              {data.staleFixturesAlert.items.length > 0 && (
                <div className="overflow-x-auto border border-[var(--border)] rounded-[8px] bg-[var(--surface)]">
                  <table className="w-full text-left border-collapse text-[11.5px]">
                    <thead className="bg-[var(--surface-2)] text-[var(--text-2)] border-b border-[var(--border)]">
                      <tr>
                        <th className="py-1.5 px-3 font-medium">Match</th>
                        <th className="py-1.5 px-3 font-medium">League</th>
                        <th className="py-1.5 px-3 font-medium">Kickoff</th>
                        <th className="py-1.5 px-3 font-medium">Age</th>
                        <th className="py-1.5 px-3 font-medium">Status</th>
                        <th className="py-1.5 px-3 font-medium text-right">Last checked</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)]">
                      {data.staleFixturesAlert.items.slice(0, 25).map((item) => (
                        <tr key={item.id}>
                          <td className="py-1.5 px-3 font-medium text-[var(--text)]">
                            {cleanDisplayText(`${item.homeTeamName} v ${item.awayTeamName}`)}
                          </td>
                          <td className="py-1.5 px-3 text-[var(--text-2)]">
                            {cleanDisplayText(item.competitionName || item.competitionCode)}
                          </td>
                          <td className="py-1.5 px-3 text-[var(--text-2)] whitespace-nowrap">
                            {formatAdminDate(item.kickoffTime)}
                          </td>
                          <td className="py-1.5 px-3 font-semibold text-[var(--danger)] tabular-nums">
                            {item.hoursPastKickoff}h
                          </td>
                          <td className="py-1.5 px-3 text-[var(--text-2)]">
                            {cleanDisplayText(item.status)}
                          </td>
                          <td className="py-1.5 px-3 text-right text-[var(--text-3)] whitespace-nowrap">
                            {item.lastCheckedAt ? formatAdminDate(item.lastCheckedAt) : 'Never'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* Resumable Sync Pipeline Steps */}
          <div className="p-4 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[13.5px] font-semibold text-[var(--text)] flex items-center gap-2">
                <Layers className="w-4 h-4 text-[var(--accent)]" />
                <span>Sync pipeline steps</span>
              </h3>
              <span className="text-[11px] text-[var(--text-3)]">Resumable &lt;50s steps</span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
              {(data.syncSteps || []).map((st) => {
                const isRunning = runningStep === st.stepName || st.status === 'RUNNING';
                const statusColor =
                  st.status === 'ERROR'
                    ? 'text-[var(--danger)] bg-[var(--danger-soft)]'
                    : st.status === 'PARTIAL' || st.status === 'RUNNING'
                    ? 'text-[var(--medium)] bg-[var(--medium-soft)]'
                    : st.status === 'COMPLETED'
                    ? 'text-[var(--accent)] bg-[var(--accent-soft)]'
                    : 'text-[var(--text-2)] bg-[var(--surface)]';

                return (
                  <div
                    key={st.stepName}
                    className="p-3 rounded-[10px] border border-[var(--border)] bg-[var(--surface-2)] flex flex-col justify-between gap-2 text-[12px]"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[var(--text)]">
                          {STEP_LABELS[st.stepName] || st.stepName}
                        </span>
                        <span className={`px-2 py-0.5 rounded-[4px] text-[10.5px] font-semibold ${statusColor}`}>
                          {cleanDisplayText(st.status)}
                        </span>
                      </div>
                      <div className="text-[11px] text-[var(--text-2)] space-y-0.5 tabular-nums">
                        <div>
                          Processed: <span className="text-[var(--text)] font-medium">{st.processedItems}</span>
                          {st.totalItems > 0 ? ` / ${st.totalItems}` : ''}
                        </div>
                        <div>
                          Duration: <span className="text-[var(--text)] font-medium">{st.durationMs !== null ? `${st.durationMs}ms` : 'N/A'}</span>
                        </div>
                        {st.cursor && (
                          <div className="truncate">
                            Cursor: <span className="font-mono text-[var(--text)]">{st.cursor}</span>
                          </div>
                        )}
                        <div>Finished: {formatAdminDate(st.lastFinishedAt)}</div>
                      </div>
                      {st.lastError && (
                        <div className="p-1.5 rounded-[6px] bg-[var(--danger-soft)] text-[var(--danger)] text-[11px] break-words">
                          {cleanDisplayText(st.lastError)}
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => handleRunStep(st.stepName)}
                      disabled={runningStep !== null}
                      className="h-8 px-2.5 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] hover:border-[var(--accent)]/50 text-[11.5px] font-medium text-[var(--text)] disabled:opacity-50 flex items-center justify-center gap-1.5"
                    >
                      <Play className={`w-3 h-3 ${isRunning ? 'animate-pulse text-[var(--accent)]' : ''}`} />
                      <span>{runningStep === st.stepName ? 'Running...' : 'Run step'}</span>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* API Response Time Logs */}
          <div className="p-4 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[13.5px] font-semibold text-[var(--text)] flex items-center gap-2">
                <Clock className="w-4 h-4 text-[var(--accent)]" />
                <span>API response logs</span>
              </h3>
              <span className="text-[11px] text-[var(--text-3)] tabular-nums">
                Latest {(data.apiResponseLogs || []).length} calls
              </span>
            </div>

            {!data.apiResponseLogs || data.apiResponseLogs.length === 0 ? (
              <div className="p-3 rounded-[8px] bg-[var(--surface-2)] text-[12px] text-[var(--text-2)]">
                No API response logs recorded yet.
              </div>
            ) : (
              <div className="overflow-x-auto border border-[var(--border)] rounded-[8px]">
                <table className="w-full text-left border-collapse text-[11.5px]">
                  <thead className="bg-[var(--surface-2)] text-[var(--text-2)] border-b border-[var(--border)]">
                    <tr>
                      <th className="py-2 px-3 font-medium">Route</th>
                      <th className="py-2 px-3 font-medium">Sport</th>
                      <th className="py-2 px-3 font-medium">Status</th>
                      <th className="py-2 px-3 font-medium">Error</th>
                      <th className="py-2 px-3 font-medium text-right">Duration</th>
                      <th className="py-2 px-3 font-medium text-right">Rows</th>
                      <th className="py-2 px-3 font-medium text-right">Recorded</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {data.apiResponseLogs.map((row) => (
                      <tr key={row.id} className="hover:bg-[var(--surface-2)]/50">
                        <td className="py-1.5 px-3 font-mono text-[var(--text)]">{row.route}</td>
                        <td className="py-1.5 px-3 text-[var(--text-2)]">{row.sport || 'all'}</td>
                        <td
                          className={`py-1.5 px-3 font-mono font-semibold ${
                            row.statusCode >= 400 ? 'text-[var(--danger)]' : 'text-[var(--accent)]'
                          }`}
                        >
                          {row.statusCode}
                        </td>
                        <td className="py-1.5 px-3 text-[var(--danger)] max-w-[280px] truncate" title={typeof row.meta?.error === 'string' ? row.meta.error : undefined}>
                          {typeof row.meta?.error === 'string' && row.meta.error.trim()
                            ? cleanDisplayText(row.meta.error)
                            : '—'}
                        </td>
                        <td
                          className={`py-1.5 px-3 text-right font-mono tabular-nums ${
                            row.durationMs >= 1000 ? 'text-[var(--medium)] font-semibold' : 'text-[var(--text)]'
                          }`}
                        >
                          {row.durationMs}ms
                        </td>
                        <td className="py-1.5 px-3 text-right font-mono tabular-nums text-[var(--text)]">
                          {row.rowCount}
                        </td>
                        <td className="py-1.5 px-3 text-right text-[var(--text-3)] whitespace-nowrap">
                          {formatAdminDate(row.createdAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Provider Sync States */}
            <div className="p-4 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-[13.5px] font-semibold text-[var(--text)]">Provider sync states</h3>
                <span
                  className={`px-2 py-0.5 rounded-[4px] text-[11px] font-medium ${
                    data.errorCount24h > 0
                      ? 'bg-[var(--danger-soft)] text-[var(--danger)]'
                      : 'bg-[var(--accent-soft)] text-[var(--accent)]'
                  }`}
                >
                  {data.errorCount24h} errors in 24h
                </span>
              </div>

              {data.providerSyncStates.length === 0 ? (
                <div className="p-3 rounded-[8px] bg-[var(--surface-2)] text-[12px] text-[var(--text-2)]">
                  No sync state entries recorded yet.
                </div>
              ) : (
                <div className="space-y-2">
                  {data.providerSyncStates.map((st, idx) => (
                    <div
                      key={`${st.sport}:${idx}`}
                      className="p-2.5 rounded-[8px] border border-[var(--border)] bg-[var(--surface-2)] space-y-1 text-[12px]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[var(--text)] uppercase">
                          {cleanDisplayText(st.sport)} · {cleanDisplayText(st.providerName)}
                        </span>
                        <span
                          className={`text-[11px] font-medium ${
                            st.status === 'ERROR' ? 'text-[var(--danger)]' : 'text-[var(--accent)]'
                          }`}
                        >
                          {cleanDisplayText(st.status)}
                        </span>
                      </div>
                      <div className="text-[11px] text-[var(--text-2)]">
                        Last success: {formatAdminDate(st.lastSuccessAt)} ({st.recordsCount} records)
                      </div>
                      {st.lastError && (
                        <div className="text-[11px] text-[var(--danger)]">
                          Error: {cleanDisplayText(st.lastError)}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Recent Cron / Sync Runs */}
            <div className="p-4 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] space-y-3">
              <h3 className="text-[13.5px] font-semibold text-[var(--text)]">Recent cron and sync runs</h3>
              {data.recentJobs.length === 0 ? (
                <div className="p-3 rounded-[8px] bg-[var(--surface-2)] text-[12px] text-[var(--text-2)]">
                  No sync job runs recorded yet.
                </div>
              ) : (
                <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                  {data.recentJobs.map((job) => (
                    <div
                      key={job.id}
                      className="p-2.5 rounded-[8px] border border-[var(--border)] bg-[var(--surface-2)] space-y-1 text-[12px]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-[var(--text)] truncate">
                          {cleanDisplayText(job.provider)} ({cleanDisplayText(job.jobType)})
                        </span>
                        <span
                          className={`text-[11px] font-medium shrink-0 ${
                            job.status === 'FAILED' ? 'text-[var(--danger)]' : 'text-[var(--accent)]'
                          }`}
                        >
                          {cleanDisplayText(job.status)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-[var(--text-2)]">
                        <span>{formatAdminDate(job.startedAt)}</span>
                        <span className="tabular-nums">{job.recordsProcessed} records</span>
                      </div>
                      {job.errorMessage && (
                        <div className="text-[11px] text-[var(--danger)]">{job.errorMessage}</div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Paginated Provider Call Logs */}
          <div className="p-4 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <h3 className="text-[14px] font-semibold text-[var(--text)]">Provider call logs</h3>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Filter by provider"
                  value={providerFilter}
                  onChange={(e) => {
                    setProviderFilter(e.target.value);
                    setPage(1);
                  }}
                  className="h-8 px-2.5 rounded-[8px] border border-[var(--border)] bg-[var(--surface-2)] text-[12px] text-[var(--text)]"
                >
                  <option value="all">All providers</option>
                  <option value="football-data">Football Data</option>
                  <option value="the-odds-api">The Odds API</option>
                  <option value="api-football">API Football</option>
                  <option value="balldontlie">Balldontlie</option>
                  <option value="espn">ESPN</option>
                </select>

                <label className="h-8 px-2.5 rounded-[8px] border border-[var(--border)] bg-[var(--surface-2)] text-[12px] text-[var(--text)] flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={onlyErrors}
                    onChange={(e) => {
                      setOnlyErrors(e.target.checked);
                      setPage(1);
                    }}
                  />
                  <span>Errors only</span>
                </label>
              </div>
            </div>

            {data.callLogs.items.length === 0 ? (
              <div className="p-6 text-center text-[13px] text-[var(--text-2)] border border-[var(--border)] rounded-[10px] bg-[var(--surface-2)]">
                No provider call logs found for this filter.
              </div>
            ) : (
              <div className="space-y-2">
                {data.callLogs.items.map((log) => (
                  <div
                    key={log.id}
                    className="p-3 rounded-[10px] border border-[var(--border)] bg-[var(--surface-2)] space-y-1 text-[12px]"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {log.ok ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                        ) : (
                          <AlertTriangle className="w-3.5 h-3.5 text-[var(--danger)] shrink-0" />
                        )}
                        <span className="font-semibold text-[var(--text)]">
                          {cleanDisplayText(log.provider)}
                        </span>
                        <span className="font-mono text-[11px] text-[var(--text-2)] truncate">
                          {log.method} {log.endpoint}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-[11px] font-mono text-[var(--text-2)] shrink-0">
                        <span>HTTP {log.statusCode ?? 'ERR'}</span>
                        <span>{log.latencyMs}ms</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-3)]">
                      <span>{formatAdminDate(log.timestamp)}</span>
                      <span>
                        {log.syncMode ? `Mode: ${cleanDisplayText(log.syncMode)}` : ''}
                        {log.quotaRemaining ? ` · Quota left: ${log.quotaRemaining}` : ''}
                      </span>
                    </div>

                    {log.error && (
                      <div className="p-2 rounded-[6px] bg-[var(--danger-soft)] text-[var(--danger)] text-[11.5px] font-mono break-all">
                        {log.error}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            <PaginationControls
              page={data.callLogs.page}
              totalPages={data.callLogs.totalPages}
              total={data.callLogs.total}
              onPageChange={setPage}
            />
          </div>
        </>
      )}
    </div>
  );
}
