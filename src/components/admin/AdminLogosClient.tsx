'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Image as ImageIcon,
  RefreshCw,
  Upload,
  Link2,
  Search,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import TeamCrest from '@/components/TeamCrest';
import { safeFetchJson } from '@/lib/admin/safeFetchJson';

interface LeagueLogoStats {
  competitionCode: string;
  competitionName: string;
  country: string;
  total: number;
  withLogo: number;
  missing: number;
}

interface MissingTeamItem {
  id: string;
  name: string;
  shortName: string;
  competitionCode: string;
  competitionName: string;
  country: string;
}

interface MissingTeamsLeagueGroup {
  competitionCode: string;
  competitionName: string;
  country: string;
  totalTeams: number;
  withLogoCount: number;
  missingCount: number;
  teams: MissingTeamItem[];
}

interface LogoStatusPayload {
  totalTeams: number;
  withLogo: number;
  missing: number;
  byLeague: LeagueLogoStats[];
  missingByLeague: MissingTeamsLeagueGroup[];
}

interface FetchLogosReport {
  before: {
    totalTeams: number;
    withLogo: number;
    missing: number;
    byLeague: LeagueLogoStats[];
  };
  after: {
    totalTeams: number;
    withLogo: number;
    missing: number;
    byLeague: LeagueLogoStats[];
  };
  updatedCount: number;
  updatedBySource: {
    footballDataOrg: number;
    theSportsDb: number;
  };
  apiCallsMade: {
    footballDataOrg: number;
    theSportsDb: number;
  };
  skippedReasons: string[];
  partial: boolean;
  remainingMissingCount: number;
}

export default function AdminLogosClient() {
  const [data, setData] = useState<LogoStatusPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [fetchingMissing, setFetchingMissing] = useState(false);
  const [fetchProgressNote, setFetchProgressNote] = useState<string | null>(null);
  const [lastReport, setLastReport] = useState<FetchLogosReport | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedLeague, setSelectedLeague] = useState<string>('ALL');
  const [showLeagueTable, setShowLeagueTable] = useState(false);

  const [urlInputs, setUrlInputs] = useState<Record<string, string>>({});
  const [savingTeamId, setSavingTeamId] = useState<string | null>(null);
  const [rowMessages, setRowMessages] = useState<Record<string, { ok: boolean; text: string }>>({});

  const loadSummary = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await safeFetchJson<any>('/api/admin/logos', { cache: 'no-store' });
      if (!res.ok || !res.data) {
        throw new Error(res.error || `HTTP ${res.status}`);
      }
      setData(res.data);
    } catch (err: any) {
      setError(err?.message || 'Failed to load team logos.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  const handleFetchMissing = async () => {
    setFetchingMissing(true);
    setError(null);
    setFetchProgressNote('Scanning Football Data and TheSportsDB...');

    let initialBefore: FetchLogosReport['before'] | null = null;
    let totalFdUpdated = 0;
    let totalTsdbUpdated = 0;
    let totalFdCalls = 0;
    let totalTsdbCalls = 0;
    let allReasons: string[] = [];
    let latestReport: FetchLogosReport | null = null;

    try {
      const maxRounds = 12;
      for (let round = 0; round < maxRounds; round++) {
        const res = await safeFetchJson<any>('/api/admin/logos/fetch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            limit: 40,
            timeBudgetMs: 42000,
            skipLeagueBatch: round > 0,
            competitions: selectedLeague !== 'ALL' ? [selectedLeague] : undefined,
          }),
        });
        if (!res.ok || !res.data) {
          throw new Error(res.error || `HTTP ${res.status}`);
        }

        const report = res.data as FetchLogosReport;
        if (!initialBefore) initialBefore = report.before;
        totalFdUpdated += report.updatedBySource.footballDataOrg;
        totalTsdbUpdated += report.updatedBySource.theSportsDb;
        totalFdCalls += report.apiCallsMade.footballDataOrg;
        totalTsdbCalls += report.apiCallsMade.theSportsDb;
        allReasons = Array.from(new Set([...allReasons, ...(report.skippedReasons || [])])).slice(0, 30);

        latestReport = {
          before: initialBefore,
          after: report.after,
          updatedCount: totalFdUpdated + totalTsdbUpdated,
          updatedBySource: {
            footballDataOrg: totalFdUpdated,
            theSportsDb: totalTsdbUpdated,
          },
          apiCallsMade: {
            footballDataOrg: totalFdCalls,
            theSportsDb: totalTsdbCalls,
          },
          skippedReasons: allReasons,
          partial: report.partial,
          remainingMissingCount: report.remainingMissingCount,
        };
        setLastReport(latestReport);

        if (!report.partial || report.updatedCount === 0) {
          break;
        }
        setFetchProgressNote(
          `Updated ${totalFdUpdated + totalTsdbUpdated} crests so far (${report.remainingMissingCount} missing)...`
        );
      }

      await loadSummary();
    } catch (err: any) {
      setError(err?.message || 'Failed fetching missing logos.');
    } finally {
      setFetchingMissing(false);
      setFetchProgressNote(null);
    }
  };

  const handleSaveUrl = async (teamId: string) => {
    const rawUrl = (urlInputs[teamId] || '').trim();
    if (!rawUrl) {
      setRowMessages((prev) => ({ ...prev, [teamId]: { ok: false, text: 'Paste an image URL first.' } }));
      return;
    }

    setSavingTeamId(teamId);
    setRowMessages((prev) => {
      const next = { ...prev };
      delete next[teamId];
      return next;
    });

    try {
      const res = await safeFetchJson<any>('/api/admin/logos/team', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ teamId, imageUrl: rawUrl }),
      });
      if (!res.ok || !res.data) {
        throw new Error(res.error || `HTTP ${res.status}`);
      }
      setRowMessages((prev) => ({
        ...prev,
        [teamId]: { ok: true, text: `Saved (${Math.max(1, Math.round((res.data.byteSize || 0) / 1024))} KB WebP)` },
      }));
      await loadSummary();
    } catch (err: any) {
      setRowMessages((prev) => ({
        ...prev,
        [teamId]: { ok: false, text: err?.message || 'Save failed.' },
      }));
    } finally {
      setSavingTeamId(null);
    }
  };

  const handleUploadFile = async (teamId: string, file: File | null) => {
    if (!file) return;
    setSavingTeamId(teamId);
    setRowMessages((prev) => {
      const next = { ...prev };
      delete next[teamId];
      return next;
    });

    try {
      const form = new FormData();
      form.append('teamId', teamId);
      form.append('file', file);

      const res = await safeFetchJson<any>('/api/admin/logos/team', {
        method: 'POST',
        body: form,
      });
      if (!res.ok || !res.data) {
        throw new Error(res.error || `HTTP ${res.status}`);
      }
      setRowMessages((prev) => ({
        ...prev,
        [teamId]: { ok: true, text: `Uploaded (${Math.max(1, Math.round((res.data.byteSize || 0) / 1024))} KB WebP)` },
      }));
      await loadSummary();
    } catch (err: any) {
      setRowMessages((prev) => ({
        ...prev,
        [teamId]: { ok: false, text: err?.message || 'Upload failed.' },
      }));
    } finally {
      setSavingTeamId(null);
    }
  };

  const filteredGroups = useMemo(() => {
    if (!data) return [];
    const q = searchQuery.trim().toLowerCase();
    return data.missingByLeague
      .filter((g) => selectedLeague === 'ALL' || g.competitionCode === selectedLeague)
      .map((g) => {
        if (!q) return g;
        const leagueMatch =
          g.competitionName.toLowerCase().includes(q) ||
          g.competitionCode.toLowerCase().includes(q) ||
          g.country.toLowerCase().includes(q);
        const teams = leagueMatch
          ? g.teams
          : g.teams.filter(
              (t) =>
                t.name.toLowerCase().includes(q) ||
                t.shortName.toLowerCase().includes(q) ||
                t.id.toLowerCase().includes(q)
            );
        return { ...g, teams, missingCount: teams.length };
      })
      .filter((g) => g.teams.length > 0);
  }, [data, searchQuery, selectedLeague]);

  const coveragePct = data && data.totalTeams > 0
    ? Math.round((data.withLogo / data.totalTeams) * 100)
    : 0;

  return (
    <div className="space-y-4">
      {/* Header & Primary Action */}
      <div className="p-4 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <ImageIcon className="w-4 h-4 text-[var(--accent)]" />
            <h1 className="text-[18px] font-bold text-[var(--text)]">Team logos manager</h1>
          </div>
          <p className="text-[12.5px] text-[var(--text-2)]">
            Resized 128px WebP crests stored in the public crests bucket. Teams missing a crest fall back cleanly to stable team initials.
          </p>
        </div>

        <button
          type="button"
          onClick={handleFetchMissing}
          disabled={fetchingMissing || loading}
          className="h-9 px-4 rounded-[8px] bg-[var(--accent)] text-[#09110E] text-[12.5px] font-semibold flex items-center justify-center gap-1.5 hover:opacity-90 disabled:opacity-50 transition-opacity shrink-0"
        >
          {fetchingMissing ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <RefreshCw className="w-3.5 h-3.5" />
          )}
          <span>{fetchingMissing ? 'Fetching missing logos...' : 'Fetch missing logos'}</span>
        </button>
      </div>

      {/* Coverage KPIs */}
      {data && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="p-3.5 rounded-[10px] border border-[var(--border)] bg-[var(--surface)]">
            <div className="text-[11px] uppercase tracking-wider text-[var(--text-2)]">Total clubs</div>
            <div className="text-[22px] font-bold text-[var(--text)] mt-0.5 tabular-nums">{data.totalTeams}</div>
          </div>
          <div className="p-3.5 rounded-[10px] border border-[var(--border)] bg-[var(--surface)]">
            <div className="text-[11px] uppercase tracking-wider text-[var(--text-2)]">Stored logos</div>
            <div className="text-[22px] font-bold text-[var(--accent)] mt-0.5 tabular-nums">
              {data.withLogo} <span className="text-[13px] font-medium text-[var(--text-2)]">({coveragePct}%)</span>
            </div>
          </div>
          <div className="p-3.5 rounded-[10px] border border-[var(--border)] bg-[var(--surface)]">
            <div className="text-[11px] uppercase tracking-wider text-[var(--text-2)]">Missing logos</div>
            <div className="text-[22px] font-bold text-[var(--text)] mt-0.5 tabular-nums">{data.missing}</div>
          </div>
        </div>
      )}

      {fetchProgressNote && (
        <div className="p-3 rounded-[10px] border border-[var(--accent)] bg-[var(--accent-soft)] text-[12.5px] text-[var(--text)] flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)] shrink-0" />
          <span>{fetchProgressNote}</span>
        </div>
      )}

      {error && (
        <div className="p-3 rounded-[10px] border border-[#7F2E35] bg-[#2D1418] text-[12.5px] text-[#F5C2C7] flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {lastReport && (
        <div className="p-3.5 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] space-y-1.5">
          <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--text)]">
            <CheckCircle2 className="w-4 h-4 text-[var(--accent)]" />
            <span>
              Fetch run complete: {lastReport.before.withLogo} to {lastReport.after.withLogo} of {lastReport.after.totalTeams} teams covered (+{lastReport.updatedCount} added)
            </span>
          </div>
          <div className="text-[12px] text-[var(--text-2)]">
            Football Data: {lastReport.updatedBySource.footballDataOrg} saved ({lastReport.apiCallsMade.footballDataOrg} calls) · TheSportsDB: {lastReport.updatedBySource.theSportsDb} saved ({lastReport.apiCallsMade.theSportsDb} calls) · Remaining missing: {lastReport.remainingMissingCount}
          </div>
        </div>
      )}

      {/* Per-League Coverage Toggle */}
      {data && data.byLeague.length > 0 && (
        <div className="rounded-[10px] border border-[var(--border)] bg-[var(--surface)] overflow-hidden">
          <button
            type="button"
            onClick={() => setShowLeagueTable((v) => !v)}
            className="w-full px-4 py-2.5 flex items-center justify-between text-[12.5px] font-semibold text-[var(--text)] hover:bg-[var(--surface-2)] transition-colors"
          >
            <span>Coverage by league ({data.byLeague.length} leagues)</span>
            {showLeagueTable ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
          {showLeagueTable && (
            <div className="overflow-x-auto border-t border-[var(--border)]">
              <table className="w-full text-left text-[12px]">
                <thead className="bg-[var(--surface-2)] text-[var(--text-2)]">
                  <tr>
                    <th className="px-3 py-2 font-medium">League</th>
                    <th className="px-3 py-2 font-medium">Country</th>
                    <th className="px-3 py-2 font-medium text-right">Stored</th>
                    <th className="px-3 py-2 font-medium text-right">Missing</th>
                    <th className="px-3 py-2 font-medium text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {data.byLeague.map((l) => (
                    <tr key={l.competitionCode} className="hover:bg-[var(--surface-2)]">
                      <td className="px-3 py-2 font-medium text-[var(--text)]">
                        {l.competitionName} <span className="text-[11px] text-[var(--text-2)]">({l.competitionCode})</span>
                      </td>
                      <td className="px-3 py-2 text-[var(--text-2)]">{l.country}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-[var(--accent)]">{l.withLogo}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-[var(--text)]">{l.missing}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-[var(--text-2)]">{l.total}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Search & League Filter */}
      {data && (
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[var(--text-2)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter missing teams or leagues..."
              className="w-full h-9 pl-9 pr-3 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] text-[12.5px] text-[var(--text)] placeholder:text-[var(--text-2)] focus:outline-none focus:border-[var(--accent)]"
            />
          </div>
          <select
            value={selectedLeague}
            onChange={(e) => setSelectedLeague(e.target.value)}
            aria-label="Filter by league"
            className="h-9 px-3 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] text-[12.5px] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
          >
            <option value="ALL">All leagues with missing logos</option>
            {data.missingByLeague.map((g) => (
              <option key={g.competitionCode} value={g.competitionCode}>
                {g.competitionName} ({g.missingCount} missing)
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Missing Teams Grouped By League */}
      {loading && !data ? (
        <div className="p-8 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] flex items-center justify-center gap-2 text-[13px] text-[var(--text-2)]">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Loading missing team logos...</span>
        </div>
      ) : filteredGroups.length === 0 ? (
        <div className="p-8 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] text-center space-y-1">
          <CheckCircle2 className="w-6 h-6 text-[var(--accent)] mx-auto" />
          <div className="text-[14px] font-semibold text-[var(--text)]">
            {data && data.missing === 0 ? 'All teams have stored logos' : 'No matching missing teams'}
          </div>
          <div className="text-[12.5px] text-[var(--text-2)]">
            {data && data.missing === 0
              ? 'Every canonical club currently has a stored logo.'
              : 'Adjust your search or league filter to inspect other clubs.'}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredGroups.map((group) => (
            <section
              key={group.competitionCode}
              className="rounded-[12px] border border-[var(--border)] bg-[var(--surface)] overflow-hidden"
            >
              <div className="px-4 py-2.5 border-b border-[var(--border)] bg-[var(--surface-2)] flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-[13.5px] font-semibold text-[var(--text)]">
                    {group.competitionName}
                  </h2>
                  <p className="text-[11.5px] text-[var(--text-2)]">
                    {group.country} · {group.withLogoCount} of {group.totalTeams} have logos
                  </p>
                </div>
                <span className="px-2 py-0.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] text-[11.5px] font-medium text-[var(--text)] tabular-nums">
                  {group.missingCount} missing
                </span>
              </div>

              <div className="divide-y divide-[var(--border)]">
                {group.teams.map((team) => {
                  const isSaving = savingTeamId === team.id;
                  const msg = rowMessages[team.id];
                  return (
                    <div
                      key={team.id}
                      className="px-4 py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <TeamCrest
                          teamName={team.name}
                          canonicalTeamId={team.id}
                          size={32}
                        />
                        <div className="min-w-0">
                          <div className="text-[13px] font-medium text-[var(--text)] truncate">
                            {team.name}
                          </div>
                          <div className="text-[11px] text-[var(--text-2)] truncate">
                            {team.shortName}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 lg:w-[520px]">
                        <div className="flex items-center gap-1.5 flex-1">
                          <div className="relative flex-1">
                            <Link2 className="w-3.5 h-3.5 text-[var(--text-2)] absolute left-2.5 top-1/2 -translate-y-1/2" />
                            <input
                              type="url"
                              value={urlInputs[team.id] || ''}
                              onChange={(e) =>
                                setUrlInputs((prev) => ({ ...prev, [team.id]: e.target.value }))
                              }
                              placeholder="Paste crest image URL..."
                              disabled={isSaving}
                              className="w-full h-8 pl-8 pr-2.5 rounded-[7px] border border-[var(--border)] bg-[var(--surface-2)] text-[12px] text-[var(--text)] placeholder:text-[var(--text-2)] focus:outline-none focus:border-[var(--accent)]"
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => handleSaveUrl(team.id)}
                            disabled={isSaving}
                            className="h-8 px-3 rounded-[7px] border border-[var(--border)] bg-[var(--surface-2)] text-[12px] font-medium text-[var(--text)] hover:border-[var(--accent)] disabled:opacity-50 shrink-0"
                          >
                            {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Save URL'}
                          </button>
                        </div>

                        <label className="h-8 px-3 rounded-[7px] border border-[var(--border)] bg-[var(--surface-2)] text-[12px] font-medium text-[var(--text)] hover:border-[var(--accent)] flex items-center justify-center gap-1.5 cursor-pointer shrink-0">
                          <Upload className="w-3.5 h-3.5 text-[var(--accent)]" />
                          <span>Upload</span>
                          <input
                            type="file"
                            accept="image/png,image/webp,image/jpeg,image/svg+xml"
                            className="hidden"
                            disabled={isSaving}
                            onChange={(e) => {
                              const file = e.target.files?.[0] || null;
                              e.currentTarget.value = '';
                              handleUploadFile(team.id, file);
                            }}
                          />
                        </label>
                      </div>

                      {msg && (
                        <div
                          className={`text-[11.5px] ${
                            msg.ok ? 'text-[var(--accent)]' : 'text-[#F5C2C7]'
                          }`}
                        >
                          {msg.text}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
