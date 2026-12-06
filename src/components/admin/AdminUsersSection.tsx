'use client';

import React, { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { Search, ArrowUpRight, AlertCircle, Copy, Check } from 'lucide-react';
import {
  AdminUserItem,
  PaginationControls,
  formatAdminDate,
  getAdminUserStatusDisplay,
  type AdminStatusBadgeTone,
} from './adminTypes';
import { safeFetchJson } from '@/lib/admin/safeFetchJson';

function getStatusBadgeClasses(tone: AdminStatusBadgeTone): string {
  if (tone === 'accent') {
    return 'border-[var(--accent)]/40 bg-[var(--accent-soft)] text-[var(--accent)]';
  }
  if (tone === 'amber') {
    return 'border-amber-500/40 bg-amber-500/10 text-amber-500';
  }
  if (tone === 'danger') {
    return 'border-[var(--danger)]/40 bg-[var(--danger-soft)] text-[var(--danger)]';
  }
  return 'border-[var(--border-strong)] bg-[var(--surface)] text-[var(--text-2)]';
}

function formatTierName(tier: AdminUserItem['tier']): string {
  if (tier === 'premium') return 'Premium';
  if (tier === 'pro') return 'Pro';
  return 'Free';
}

export default function AdminUsersSection() {
  const [users, setUsers] = useState<AdminUserItem[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [tierFilter, setTierFilter] = useState('all');
  const [roleFilter, setRoleFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: '25',
        tier: tierFilter,
        role: roleFilter,
        status: statusFilter,
      });
      if (search.trim()) qs.set('search', search.trim());

      const res = await safeFetchJson<any>(`/api/admin/users?${qs.toString()}`, { cache: 'no-store' });
      if (!res.ok || !res.data) throw new Error(res.error || 'Failed to load users.');
      const json = res.data;
      setUsers(Array.isArray(json.users) ? json.users : []);
      setTotal(Number(json.total) || 0);
      setTotalPages(Math.max(1, Number(json.totalPages) || 1));
    } catch (err: any) {
      setError(err?.message || 'Unable to load user directory.');
    } finally {
      setLoading(false);
    }
  }, [page, search, tierFilter, roleFilter, statusFilter]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadUsers();
    }, 180);
    return () => clearTimeout(timer);
  }, [loadUsers]);

  const handleCopyUuid = async (id: string) => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(id);
      }
      setCopiedId(id);
      setTimeout(() => {
        setCopiedId((prev) => (prev === id ? null : prev));
      }, 1800);
    } catch {
      setCopiedId(id);
      setTimeout(() => {
        setCopiedId((prev) => (prev === id ? null : prev));
      }, 1800);
    }
  };

  return (
    <div className="space-y-4 w-full min-w-0">
      <div className="p-3.5 sm:p-4 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] space-y-3 min-w-0 overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 min-w-0">
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold text-[var(--text)]">User directory</h2>
            <p className="text-[12px] text-[var(--text-2)] break-words">
              Search and manage roles, subscription tiers, expiry dates, and account status.
            </p>
          </div>
          <div className="text-[12px] text-[var(--text-2)] tabular-nums shrink-0">
            {total} matching accounts
          </div>
        </div>

        {/* Search & Filters */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2.5 min-w-0">
          <div className="relative md:col-span-2 lg:col-span-1 min-w-0">
            <Search className="w-4 h-4 text-[var(--text-3)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search email, name, or ID"
              className="w-full min-w-0 h-9 pl-9 pr-3 rounded-[8px] border border-[var(--border)] bg-[var(--surface-2)] text-[13px] text-[var(--text)] placeholder:text-[var(--text-3)] focus:outline-none focus:border-[var(--accent)]"
            />
          </div>

          <select
            aria-label="Filter by tier"
            value={tierFilter}
            onChange={(e) => {
              setTierFilter(e.target.value);
              setPage(1);
            }}
            className="w-full min-w-0 h-9 px-3 rounded-[8px] border border-[var(--border)] bg-[var(--surface-2)] text-[13px] text-[var(--text)]"
          >
            <option value="all">All tiers</option>
            <option value="free">Free</option>
            <option value="pro">Pro</option>
            <option value="premium">Premium</option>
          </select>

          <select
            aria-label="Filter by role"
            value={roleFilter}
            onChange={(e) => {
              setRoleFilter(e.target.value);
              setPage(1);
            }}
            className="w-full min-w-0 h-9 px-3 rounded-[8px] border border-[var(--border)] bg-[var(--surface-2)] text-[13px] text-[var(--text)]"
          >
            <option value="all">All roles</option>
            <option value="user">Standard user</option>
            <option value="admin">Admin</option>
          </select>

          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="w-full min-w-0 h-9 px-3 rounded-[8px] border border-[var(--border)] bg-[var(--surface-2)] text-[13px] text-[var(--text)]"
          >
            <option value="all">All statuses</option>
            <option value="trial">In trial</option>
            <option value="no_trial">No trial yet</option>
            <option value="trial_ending_3d">Trial ending in 3d</option>
            <option value="paid">Paid plan</option>
            <option value="expired">Expired</option>
            <option value="active">Active (not suspended)</option>
            <option value="suspended">Suspended only</option>
            <option value="expiring">Paid expiring in 7d</option>
          </select>
        </div>

        {error && (
          <div className="p-3 rounded-[8px] border border-[var(--danger)]/30 bg-[var(--danger-soft)] text-[var(--danger)] text-[12.5px] flex items-center gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span className="break-words min-w-0">{error}</span>
          </div>
        )}

        {/* 1 card per row on phones, 2-column grid on md+ */}
        {loading && users.length === 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 min-w-0">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="h-36 rounded-[10px] border border-[var(--border)] bg-[var(--surface-2)] animate-pulse min-w-0"
              />
            ))}
          </div>
        ) : users.length === 0 ? (
          <div className="p-6 text-center text-[13px] text-[var(--text-2)] border border-[var(--border)] rounded-[10px] bg-[var(--surface-2)]">
            No user accounts matched the selected filters.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 min-w-0" data-testid="admin-users-grid">
            {users.map((u) => {
              const statusBadge = getAdminUserStatusDisplay(u);
              const isCopied = copiedId === u.id;
              return (
                <article
                  key={u.id}
                  data-testid="admin-user-card"
                  className="p-3.5 rounded-[10px] border border-[var(--border)] bg-[var(--surface-2)] flex flex-col justify-between gap-3 min-w-0 w-full overflow-hidden"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 min-w-0">
                    <div className="min-w-0 flex-1">
                      <div className="text-[14px] font-semibold text-[var(--text)] break-words">
                        {u.displayName || u.email || 'Unnamed member'}
                      </div>
                      <div className="text-[12px] text-[var(--text-2)] break-all mt-0.5">
                        {u.email}
                      </div>
                    </div>

                    <div className="shrink-0 self-start">
                      <span
                        data-testid="admin-user-status-badge"
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-[4px] border text-[11px] font-semibold whitespace-nowrap ${getStatusBadgeClasses(
                          statusBadge.tone
                        )}`}
                      >
                        {statusBadge.label}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-1 text-[11.5px] text-[var(--text-2)] min-w-0">
                    <div className="min-w-0 break-words">
                      <span className="text-[var(--text-3)]">Plan tier: </span>
                      <span className="text-[var(--text)] font-medium">
                        {formatTierName(u.tier)}
                      </span>
                    </div>
                    <div className="min-w-0 break-words">
                      <span className="text-[var(--text-3)]">Trial days left: </span>
                      <span className="text-[var(--text)] tabular-nums">
                        {u.accessStatus === 'trial'
                          ? `${u.trialDaysRemaining}d`
                          : u.trialEndsAt
                          ? '0d'
                          : 'None'}
                      </span>
                    </div>
                    <div className="min-w-0 break-words">
                      <span className="text-[var(--text-3)]">Trial start: </span>
                      <span className="text-[var(--text)]">{formatAdminDate(u.trialStartedAt)}</span>
                    </div>
                    <div className="min-w-0 break-words">
                      <span className="text-[var(--text-3)]">Trial end: </span>
                      <span className="text-[var(--text)]">{formatAdminDate(u.trialEndsAt)}</span>
                    </div>
                    <div className="min-w-0 break-words">
                      <span className="text-[var(--text-3)]">Paid expiry: </span>
                      <span className="text-[var(--text)]">
                        {u.role === 'admin'
                          ? 'Never'
                          : u.tierExpiresAt
                          ? formatAdminDate(u.tierExpiresAt)
                          : 'None'}
                      </span>
                    </div>
                    <div className="min-w-0 break-words">
                      <span className="text-[var(--text-3)]">Last sign in: </span>
                      <span className="text-[var(--text)]">{formatAdminDate(u.lastSignInAt)}</span>
                    </div>
                    <div className="min-w-0 break-words sm:col-span-2">
                      <span className="text-[var(--text-3)]">Created: </span>
                      <span className="text-[var(--text)]">{formatAdminDate(u.createdAt)}</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border)] min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0 flex-1">
                      <span
                        className="text-[11px] font-mono text-[var(--text-3)] truncate min-w-0"
                        title={u.id}
                      >
                        {u.id}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopyUuid(u.id)}
                        aria-label={`Copy ID for ${u.email || u.id}`}
                        className="h-6 px-2 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] text-[10.5px] font-medium text-[var(--text-2)] hover:text-[var(--text)] hover:border-[var(--border-strong)] inline-flex items-center gap-1 shrink-0 transition-colors"
                      >
                        {isCopied ? (
                          <>
                            <Check className="w-3 h-3 text-[var(--accent)]" />
                            <span className="text-[var(--accent)]">Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    </div>

                    <Link
                      href={`/admin/users/${encodeURIComponent(u.id)}`}
                      className="h-8 px-3 rounded-[8px] bg-[var(--accent-fill)] text-[var(--accent-ink)] text-[12px] font-semibold inline-flex items-center gap-1 shrink-0 hover:opacity-90 transition-opacity"
                    >
                      <span>Manage</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                </article>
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
