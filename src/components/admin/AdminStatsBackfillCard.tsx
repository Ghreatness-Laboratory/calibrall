'use client';

import React, { useState, useCallback, useEffect } from 'react';
import { Database, Play, Pause, RefreshCw } from 'lucide-react';
import { safeFetchJson } from '@/lib/admin/safeFetchJson';
import { cleanDisplayText } from '@/lib/utils/formatText';

interface CoverageStats {
  configured?: boolean;
  totalFinished: number;
  missingHalfTime: number;
  missingCorners: number;
  missingCards: number;
  missingAny: number;
  error?: string;
}

export function AdminStatsBackfillCard() {
  const [coverage, setCoverage] = useState<CoverageStats | null>(null);
  const [running, setRunning] = useState(false);
  const [paused, setPaused] = useState(false);
  const [rowsDone, setRowsDone] = useState(0);
  const [rowsUpdated, setRowsUpdated] = useState(0);
  const [rowsLeft, setRowsLeft] = useState<number | null>(null);
  const [totalCandidates, setTotalCandidates] = useState<number | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [pendingReasons, setPendingReasons] = useState<Record<string, number>>({});
  const pauseRef = React.useRef(false);

  const loadCoverage = useCallback(async () => {
    try {
      const res = await safeFetchJson<CoverageStats>('/api/admin/backfill-stats', { cache: 'no-store' });
      if (!res.ok || !res.data) return;
      setCoverage(res.data);
      if (typeof res.data.missingAny === 'number') {
        setRowsLeft(res.data.missingAny);
      }
    } catch {
      // Ignore transient load error
    }
  }, []);

  useEffect(() => {
    loadCoverage();
  }, [loadCoverage]);

  const handleRunBackfill = async () => {
    pauseRef.current = false;
    setPaused(false);
    setRunning(true);
    setRowsDone(0);
    setRowsUpdated(0);
    setPendingReasons({});
    setStatusMessage('Running batch backfill for half time scores, corners, and cards...');
    let offset = 0;
    let totalChecked = 0;
    let totalUpd = 0;
    let initialTotal: number | null = null;
    const aggReasons: Record<string, number> = {};

    try {
      for (let round = 0; round < 30 && !pauseRef.current; round++) {
        const res = await safeFetchJson<any>('/api/admin/backfill-stats', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ batchSize: 25, offset, recompute: true }),
        });
        if (!res.ok || !res.data?.success) {
          setStatusMessage(cleanDisplayText(res.error || res.data?.error || 'Backfill batch failed.'));
          break;
        }
        const json = res.data;
        if (initialTotal === null) {
          initialTotal = Number(json.totalCandidates || 0);
          setTotalCandidates(initialTotal);
        }
        totalChecked += Number(json.batchProcessed || 0);
        totalUpd += Number(json.rowsUpdated || 0);
        setRowsDone(totalChecked);
        setRowsUpdated(totalUpd);
        setRowsLeft(Number(json.rowsLeft || 0));
        if (json.pendingReasons && typeof json.pendingReasons === 'object') {
          for (const [k, v] of Object.entries(json.pendingReasons)) {
            aggReasons[k] = (aggReasons[k] || 0) + Number(v || 0);
          }
          setPendingReasons({ ...aggReasons });
        }
        if (!json.hasMore) {
          const recompNote = json.recomputed?.ran ? ' Picks and market boards recomputed.' : '';
          setStatusMessage(
            cleanDisplayText(
              `Completed: ${totalUpd} fixtures updated, ${json.stillPending ?? 0} remaining without CSV stats.${recompNote}`
            )
          );
          break;
        }
        offset = Number(json.nextOffset ?? offset);
      }
      if (pauseRef.current) {
        setPaused(true);
        setStatusMessage(`Paused at ${totalChecked} rows checked (${totalUpd} updated). Click Resume backfill to continue.`);
      }
    } catch (e: unknown) {
      setStatusMessage(cleanDisplayText((e as Error).message || 'Network error during backfill.'));
    } finally {
      setRunning(false);
      await loadCoverage();
    }
  };

  const handlePause = () => {
    pauseRef.current = true;
  };

  const pct =
    totalCandidates && totalCandidates > 0
      ? Math.min(100, Math.round((rowsDone / totalCandidates) * 100))
      : 0;

  return (
    <div className="p-3.5 sm:p-4 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] space-y-2.5 min-w-0">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="space-y-0.5 min-w-0">
          <div className="flex items-center gap-1.5 text-[13.5px] font-semibold text-[var(--text)]">
            <Database className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
            <span>Half time, corners, and cards backfill</span>
          </div>
          <p className="text-[12px] text-[var(--text-2)]">
            {coverage
              ? `${coverage.totalFinished} finished fixtures (${coverage.missingHalfTime} missing half time, ${coverage.missingCorners} missing corners, ${coverage.missingCards} missing cards).`
              : 'Checks finished fixtures and backfills missing stats in resumable batches of 25.'}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={loadCoverage}
            disabled={running}
            className="h-8 px-2.5 rounded-[8px] border border-[var(--border)] bg-[var(--surface-2)] text-[var(--text-2)] text-[12px] font-medium flex items-center gap-1 hover:text-[var(--text)] disabled:opacity-50"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Refresh</span>
          </button>
          {running ? (
            <button
              type="button"
              onClick={handlePause}
              className="h-8 px-3 rounded-[8px] border border-[var(--border)] bg-[var(--surface-2)] text-[var(--text)] text-[12px] font-semibold flex items-center gap-1.5"
            >
              <Pause className="w-3 h-3" />
              <span>Pause</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleRunBackfill}
              className="h-8 px-3 rounded-[8px] bg-[var(--accent)] text-black text-[12px] font-semibold flex items-center gap-1.5 hover:opacity-90"
            >
              <Play className="w-3 h-3" />
              <span>{paused ? 'Resume backfill' : 'Run backfill'}</span>
            </button>
          )}
        </div>
      </div>

      {(running || statusMessage || totalCandidates !== null) && (
        <div className="space-y-1.5 pt-1 border-t border-[var(--border)]">
          <div className="flex items-center justify-between text-[11.5px] text-[var(--text-2)]">
            <span>
              Rows done: <strong className="text-[var(--text)]">{rowsDone}</strong> ({rowsUpdated} updated)
            </span>
            <span>
              Rows left: <strong className="text-[var(--text)]">{rowsLeft ?? 0}</strong>
            </span>
          </div>
          {totalCandidates !== null && totalCandidates > 0 && (
            <div className="w-full h-1.5 rounded-full bg-[var(--surface-2)] overflow-hidden">
              <div
                className="h-full bg-[var(--accent)] transition-all duration-300"
                style={{ width: `${pct}%` }}
              />
            </div>
          )}
          {statusMessage && <p className="text-[11.5px] text-[var(--text-2)]">{statusMessage}</p>}
          {Object.keys(pendingReasons).length > 0 && (
            <p className="text-[11px] text-[var(--text-3)]">
              Skipped reasons:{' '}
              {cleanDisplayText(
                Object.entries(pendingReasons)
                  .map(([reason, cnt]) => `${cnt} ${reason}`)
                  .join('; ')
              )}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

