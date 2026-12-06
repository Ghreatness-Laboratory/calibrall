'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle } from 'lucide-react';
import type { FamilyRollbackAlert } from '@/lib/prediction/shadowLearningLoop';
import { safeFetchJson } from '@/lib/admin/safeFetchJson';

export function AdminRollbackAlertBanner() {
  const [alerts, setAlerts] = useState<FamilyRollbackAlert[]>([]);

  useEffect(() => {
    let active = true;
    safeFetchJson<any>('/api/admin/model-audit', { cache: 'no-store' })
      .then((res) => {
        if (!active || !res.ok || !res.data) return;
        const list = Array.isArray(res.data?.shadowComparison?.rollbackAlerts)
          ? (res.data.shadowComparison.rollbackAlerts as FamilyRollbackAlert[])
          : [];
        setAlerts(list);
      })
      .catch(() => {
        // Silent fail; banner only renders on active rollback alerts
      });
    return () => {
      active = false;
    };
  }, []);

  if (alerts.length === 0) return null;

  return (
    <div
      role="alert"
      className="p-3.5 rounded-[12px] border border-rose-500/40 bg-rose-500/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-[12.5px]"
    >
      <div className="flex items-start gap-2.5 min-w-0">
        <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
        <div className="space-y-0.5 min-w-0">
          <div className="font-semibold text-[var(--text)]">
            Automatic model rollback triggered ({alerts.length}{' '}
            {alerts.length === 1 ? 'family' : 'families'})
          </div>
          <div className="text-[12px] text-[var(--text-2)] break-words">
            {alerts.map((a) => `${a.label}: ${a.message}`).join(' ')}
          </div>
        </div>
      </div>
      <Link
        href="/admin/model-audit"
        className="px-3 py-1.5 rounded-[8px] border border-rose-400/40 text-[12px] font-semibold text-[var(--text)] hover:bg-rose-500/20 whitespace-nowrap shrink-0"
      >
        View model audit
      </Link>
    </div>
  );
}
