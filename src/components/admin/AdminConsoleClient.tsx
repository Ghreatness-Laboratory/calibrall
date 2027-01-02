'use client';

import React, { useState, useEffect } from 'react';
import dynamic from 'next/dynamic';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  LayoutGrid,
  Users,
  CreditCard,
  SlidersHorizontal,
  Layers,
  Activity,
  History,
  Shield,
  Database,
  Image as ImageIcon,
  Heart,
  Users as CommunityIcon,
} from 'lucide-react';
import AdminOverviewSection from './AdminOverviewSection';
import { AdminStatsBackfillCard } from './AdminStatsBackfillCard';
import { AdminRollbackAlertBanner } from './AdminRollbackAlertBanner';
import { RecordSkeleton } from '@/components/RouteSkeletons';

const TabSkeleton = () => <RecordSkeleton rows={3} />;
const AdminUsersSection = dynamic(() => import('./AdminUsersSection'), { loading: TabSkeleton });
const AdminPaymentsSection = dynamic(() => import('./AdminPaymentsSection'), { loading: TabSkeleton });
const AdminSupportSection = dynamic(() => import('./AdminSupportSection'), { loading: TabSkeleton });
const AdminCommunitySection = dynamic(() => import('./AdminCommunitySection'), { loading: TabSkeleton });
const AdminContentModelSection = dynamic(() => import('./AdminContentModelSection'), { loading: TabSkeleton });
const AdminTierConfigSection = dynamic(() => import('./AdminTierConfigSection'), { loading: TabSkeleton });
const AdminSystemHealthSection = dynamic(() => import('./AdminSystemHealthSection'), { loading: TabSkeleton });
const AdminAuditLogSection = dynamic(() => import('./AdminAuditLogSection'), { loading: TabSkeleton });

export type AdminTabKey =
  | 'overview'
  | 'users'
  | 'payments'
  | 'support'
  | 'community'
  | 'content'
  | 'tiers'
  | 'health'
  | 'audit';

const TABS: Array<{ key: AdminTabKey; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { key: 'overview', label: 'Overview', icon: LayoutGrid },
  { key: 'users', label: 'Users', icon: Users },
  { key: 'payments', label: 'Payments', icon: CreditCard },
  { key: 'support', label: 'Support', icon: Heart },
  { key: 'community', label: 'Community', icon: CommunityIcon },
  { key: 'content', label: 'Content and model', icon: SlidersHorizontal },
  { key: 'tiers', label: 'Tier rules', icon: Layers },
  { key: 'health', label: 'System health', icon: Activity },
  { key: 'audit', label: 'Audit log', icon: History },
];

export default function AdminConsoleClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawTab = searchParams.get('tab') as AdminTabKey | null;
  const validTab = TABS.some((t) => t.key === rawTab) ? (rawTab as AdminTabKey) : 'overview';
  const [activeTab, setActiveTab] = useState<AdminTabKey>(validTab);

  useEffect(() => {
    setActiveTab(validTab);
  }, [validTab]);

  const handleTabSelect = (key: AdminTabKey) => {
    setActiveTab(key);
    router.replace(key === 'overview' ? '/admin' : `/admin?tab=${key}`, { scroll: false });
  };

  return (
    <div className="space-y-4 w-full min-w-0">
      {/* Header */}
      <div className="p-3.5 sm:p-4 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] flex flex-col md:flex-row md:items-center justify-between gap-3 min-w-0">
        <div className="space-y-0.5 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <Shield className="w-4 h-4 text-[var(--accent)] shrink-0" />
            <h1 className="text-[18px] font-bold text-[var(--text)] truncate">System admin</h1>
          </div>
          <p className="text-[12.5px] text-[var(--text-2)] break-words">
            Operations, user entitlements, payments, pick moderation, tier configuration, and health.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Link
            href="/admin/logos"
            className="h-9 px-3.5 rounded-[8px] border border-[var(--border)] bg-[var(--surface-2)] text-[var(--text)] text-[12.5px] font-medium flex items-center justify-center gap-1.5 hover:border-[var(--accent)] transition-colors shrink-0"
          >
            <ImageIcon className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span>Team logos</span>
          </Link>
          <Link
            href="/admin/model-audit"
            className="h-9 px-3.5 rounded-[8px] border border-[var(--border)] bg-[var(--surface-2)] text-[var(--text)] text-[12.5px] font-medium flex items-center justify-center gap-1.5 hover:border-[var(--accent)] transition-colors shrink-0"
          >
            <Activity className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span>Model audit</span>
          </Link>
          <Link
            href="/admin/backfill"
            className="h-9 px-3.5 rounded-[8px] border border-[var(--border)] bg-[var(--surface-2)] text-[var(--text)] text-[12.5px] font-medium flex items-center justify-center gap-1.5 hover:border-[var(--accent)] transition-colors shrink-0"
          >
            <Database className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span>Backfill console</span>
          </Link>
        </div>
      </div>

      <AdminRollbackAlertBanner />
      <AdminStatsBackfillCard />

      {/* Responsive Tab Navigation (scrolls inside its own container) */}
      <div
        className="w-full min-w-0 max-w-full overflow-x-auto scrollbar-none pb-1"
        data-testid="admin-tabs-scroll"
      >
        <div role="tablist" aria-label="Admin sections" className="inline-flex items-center gap-1.5 min-w-max">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => handleTabSelect(tab.key)}
                className={`h-9 px-3 rounded-[8px] border text-[12.5px] font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                  isActive
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Section Viewport */}
      <div className="w-full min-w-0">
        {activeTab === 'overview' && <AdminOverviewSection />}
        {activeTab === 'users' && <AdminUsersSection />}
        {activeTab === 'payments' && <AdminPaymentsSection />}
        {activeTab === 'support' && <AdminSupportSection />}
        {activeTab === 'community' && <AdminCommunitySection />}
        {activeTab === 'content' && <AdminContentModelSection />}
        {activeTab === 'tiers' && <AdminTierConfigSection />}
        {activeTab === 'health' && <AdminSystemHealthSection />}
        {activeTab === 'audit' && <AdminAuditLogSection />}
      </div>
    </div>
  );
}
