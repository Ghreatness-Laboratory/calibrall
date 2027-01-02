'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Users, Loader2, Check } from 'lucide-react';
import { safeFetchJson } from '@/lib/admin/safeFetchJson';

interface EditorLink {
  key: string;
  label: string;
  url: string;
  enabled: boolean;
  placeholder: string;
}

export default function AdminCommunitySection() {
  const [links, setLinks] = useState<EditorLink[]>([]);
  const [tableReady, setTableReady] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await safeFetchJson<{ links: EditorLink[]; tableReady: boolean }>('/api/admin/community', {
      cache: 'no-store',
    });
    if (!res.ok || !res.data) {
      setError(res.error || 'Could not load community links.');
    } else {
      setLinks(res.data.links);
      setTableReady(res.data.tableReady);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const update = (key: string, patch: Partial<EditorLink>) => {
    setSaved(false);
    setFieldErrors((prev) => ({ ...prev, [key]: '' }));
    setLinks((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    setSaved(false);
    setFieldErrors({});
    const res = await safeFetchJson<any>('/api/admin/community', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ links: links.map((l) => ({ key: l.key, url: l.url, enabled: l.enabled })) }),
    });
    if (!res.ok) {
      setFieldErrors(res.data?.fieldErrors || {});
      setError(res.data?.error || res.error || 'Could not save.');
    } else {
      setSaved(true);
      setLinks((prev) =>
        prev.map((l) => {
          const fresh = (res.data?.links || []).find((x: any) => x.key === l.key);
          return fresh ? { ...l, url: fresh.url, enabled: fresh.enabled } : l;
        })
      );
    }
    setSaving(false);
  };

  return (
    <section className="space-y-4" data-testid="admin-community">
      <div className="flex items-start gap-3">
        <div className="w-9 h-9 rounded-[10px] bg-[var(--accent-soft)] flex items-center justify-center shrink-0">
          <Users className="w-4 h-4 text-[var(--accent)]" />
        </div>
        <div>
          <h2 className="font-display text-[16px] font-bold text-[var(--text)]">Community links</h2>
          <p className="text-[12.5px] leading-[1.55] text-[var(--text-2)]">
            These appear on the Community page and in the menu. A link only shows once it is switched on.
          </p>
        </div>
      </div>

      {!tableReady && !loading && (
        <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface-2)] p-3 text-[12.5px] text-[var(--text-2)]">
          The community_links table does not exist yet. Run the 20270102010000_community_links migration in
          Supabase, then reload this page.
        </div>
      )}

      {loading ? (
        <div className="text-[12.5px] text-[var(--text-2)] flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading links...
        </div>
      ) : (
        <div className="space-y-3">
          {links.map((l) => (
            <div key={l.key} className="rounded-[14px] border border-[var(--line)] bg-[var(--surface)] p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <label htmlFor={`community-${l.key}`} className="text-[13.5px] font-semibold text-[var(--text)]">
                  {l.label}
                </label>
                <label className="inline-flex items-center gap-2 text-[12.5px] text-[var(--text-2)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={l.enabled}
                    onChange={(e) => update(l.key, { enabled: e.target.checked })}
                    className="w-4 h-4 accent-[var(--accent)]"
                  />
                  Show
                </label>
              </div>
              <input
                id={`community-${l.key}`}
                type="url"
                inputMode="url"
                autoComplete="off"
                value={l.url}
                placeholder={l.placeholder}
                onChange={(e) => update(l.key, { url: e.target.value })}
                className="w-full min-h-[44px] rounded-[10px] border border-[var(--line)] bg-[var(--surface-2)] px-3 text-[13px] text-[var(--text)] placeholder:text-[var(--text-3)] focus:outline-none focus:border-[var(--accent)]"
              />
              {fieldErrors[l.key] && <p className="text-[12px] text-[var(--danger,#e5484d)]">{fieldErrors[l.key]}</p>}
            </div>
          ))}
        </div>
      )}

      {error && <p className="text-[12.5px] text-[var(--danger,#e5484d)]">{error}</p>}

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={save}
          disabled={saving || loading}
          className="min-h-[44px] px-5 rounded-[12px] bg-[var(--accent)] text-[var(--accent-ink)] text-[13.5px] font-semibold disabled:opacity-60 touch-press"
        >
          {saving ? 'Saving...' : 'Save links'}
        </button>
        {saved && (
          <span className="inline-flex items-center gap-1 text-[12.5px] text-[var(--accent)]">
            <Check className="w-4 h-4" /> Saved
          </span>
        )}
      </div>
    </section>
  );
}
