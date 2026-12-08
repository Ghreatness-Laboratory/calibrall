'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Heart, Download, Loader2, Calendar, Wallet } from 'lucide-react';
import {
  PaginationControls,
  formatAdminDate,
  formatCurrencyAmount,
} from './adminTypes';
import { safeFetchJson } from '@/lib/admin/safeFetchJson';

interface AdminSupportPaymentItem {
  id: string;
  reference: string;
  amountKobo: number;
  currency: string;
  status: 'pending' | 'success' | 'failed' | 'abandoned';
  supporterDisplayName: string;
  message: string | null;
  anonymous: boolean;
  createdAt: string;
  paidAt: string | null;
}

interface AdminSupportTotals {
  monthTotalKobo: number;
  monthCount: number;
  allTimeTotalKobo: number;
  allTimeCount: number;
  currency: 'NGN';
}

export default function AdminSupportSection() {
  const [payments, setPayments] = useState<AdminSupportPaymentItem[]>([]);
  const [totals, setTotals] = useState<AdminSupportTotals>({
    monthTotalKobo: 0,
    monthCount: 0,
    allTimeTotalKobo: 0,
    allTimeCount: 0,
    currency: 'NGN',
  });
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadSupportPayments = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: '25',
        status: statusFilter,
      });
      if (search.trim()) qs.set('search', search.trim());

      const res = await safeFetchJson<any>(`/api/admin/support?${qs.toString()}`, {
        cache: 'no-store',
      });
      if (!res.ok || !res.data) {
        throw new Error(res.error || 'Failed to load support payments.');
      }

      setPayments(Array.isArray(res.data.payments) ? res.data.payments : []);
      if (res.data.totals) setTotals(res.data.totals);
      setTotal(Number(res.data.total) || 0);
      setTotalPages(Math.max(1, Number(res.data.totalPages) || 1));
    } catch (err: any) {
      setError(err?.message || 'Unable to load support payments.');
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter, search]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadSupportPayments();
    }, 150);
    return () => clearTimeout(timer);
  }, [loadSupportPayments]);

  const handleExportCsv = async () => {
    setExporting(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        format: 'csv',
        status: statusFilter,
      });
      if (search.trim()) qs.set('search', search.trim());
      const res = await fetch(`/api/admin/support?${qs.toString()}`, { cache: 'no-store' });
      if (!res.ok) {
        throw new Error('Could not export support CSV.');
      }
      const csvText = await res.text();
      const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `calibrall-support-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      URL.revokeObjectURL(url);
    } catch (err: any) {
      setError(err?.message || 'CSV export failed.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Totals Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="p-4 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] space-y-1">
          <div className="flex items-center gap-2 text-[12px] text-[var(--text-2)]">
            <Calendar className="w-4 h-4 text-[var(--accent)]" />
            <span>This month</span>
          </div>
          <div className="font-display text-[22px] font-bold text-[var(--text)] tabular-nums">
            {formatCurrencyAmount(totals.monthTotalKobo, totals.currency)}
          </div>
          <div className="text-[11.5px] text-[var(--text-3)] tabular-nums">
            {totals.monthCount} confirmed {totals.monthCount === 1 ? 'contribution' : 'contributions'}
          </div>
        </div>

        <div className="p-4 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] space-y-1">
          <div className="flex items-center gap-2 text-[12px] text-[var(--text-2)]">
            <Wallet className="w-4 h-4 text-[var(--accent)]" />
            <span>All time</span>
          </div>
          <div className="font-display text-[22px] font-bold text-[var(--accent)] tabular-nums">
            {formatCurrencyAmount(totals.allTimeTotalKobo, totals.currency)}
          </div>
          <div className="text-[11.5px] text-[var(--text-3)] tabular-nums">
            {totals.allTimeCount} confirmed {totals.allTimeCount === 1 ? 'contribution' : 'contributions'}
          </div>
        </div>
      </div>

      {/* Main Support Ledger */}
      <div className="p-4 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div>
            <h2 className="text-[15px] font-semibold text-[var(--text)] flex items-center gap-2">
              <Heart className="w-4 h-4 text-[var(--accent)]" />
              <span>Support contributions</span>
            </h2>
            <p className="text-[12px] text-[var(--text-2)]">
              Voluntary supporter contributions separate from subscription plans.
            </p>
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={exporting}
            className="h-9 px-3.5 rounded-[8px] border border-[var(--border)] bg-[var(--surface-2)] hover:border-[var(--accent)] text-[var(--text)] text-[12.5px] font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50 shrink-0"
          >
            {exporting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5 text-[var(--accent)]" />
            )}
            <span>Export CSV</span>
          </button>
        </div>

        {/* Filters */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search reference, name, or message"
            className="h-9 px-3 rounded-[8px] border border-[var(--border)] bg-[var(--surface-2)] text-[13px] text-[var(--text)] placeholder:text-[var(--text-3)]"
          />
          <select
            aria-label="Filter support status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="h-9 px-3 rounded-[8px] border border-[var(--border)] bg-[var(--surface-2)] text-[13px] text-[var(--text)]"
          >
            <option value="all">All statuses</option>
            <option value="success">Success</option>
            <option value="pending">Pending</option>
            <option value="abandoned">Abandoned</option>
            <option value="failed">Failed</option>
          </select>
        </div>

        {error && (
          <div className="p-3 rounded-[8px] border border-[var(--danger)]/30 bg-[var(--danger-soft)] text-[var(--danger)] text-[12.5px]">
            {error}
          </div>
        )}

        {loading && payments.length === 0 ? (
          <div className="space-y-2 animate-pulse">
            <div className="h-16 rounded-[10px] bg-[var(--surface-2)] border border-[var(--border)]" />
            <div className="h-16 rounded-[10px] bg-[var(--surface-2)] border border-[var(--border)]" />
          </div>
        ) : payments.length === 0 ? (
          <div className="p-6 text-center text-[13px] text-[var(--text-2)] border border-[var(--border)] rounded-[10px] bg-[var(--surface-2)]">
            No support contributions recorded yet.
          </div>
        ) : (
          <div className="space-y-2">
            {payments.map((item) => {
              const displayName = item.anonymous ? 'Anonymous' : item.supporterDisplayName;
              const isSuccess = item.status === 'success';
              const isPending = item.status === 'pending';
              return (
                <div
                  key={item.id}
                  className="p-3.5 rounded-[10px] border border-[var(--border)] bg-[var(--surface-2)] space-y-2 min-w-0"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-[13.5px] font-semibold text-[var(--text)] truncate">
                        {displayName}
                      </div>
                      <div className="text-[11px] font-mono text-[var(--text-3)] truncate">
                        {item.reference}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-display font-bold text-[14px] text-[var(--text)] tabular-nums">
                        {formatCurrencyAmount(item.amountKobo, item.currency)}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-[4px] text-[11px] font-medium capitalize ${
                          isSuccess
                            ? 'bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent)]/30'
                            : isPending
                            ? 'bg-[var(--medium-soft)] text-[var(--medium)] border border-[var(--medium)]/30'
                            : 'bg-[var(--danger-soft)] text-[var(--danger)] border border-[var(--danger)]/30'
                        }`}
                      >
                        {item.status}
                      </span>
                    </div>
                  </div>

                  {item.message && (
                    <div className="p-2.5 rounded-[8px] bg-[var(--surface)] border border-[var(--border)] text-[12px] text-[var(--text-2)] break-words">
                      {item.message}
                    </div>
                  )}

                  <div className="text-[11.5px] text-[var(--text-3)]">
                    {formatAdminDate(item.paidAt || item.createdAt)}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <PaginationControls
          page={page}
          totalPages={totalPages}
          total={total}
          onPageChange={setPage}
        />
      </div>
    </div>
  );
}
