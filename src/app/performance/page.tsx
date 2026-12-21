'use client';

import React, { useState, useEffect, useCallback } from 'react';
import dynamic from 'next/dynamic';
import type { CalibratedBasketballParamsFile } from '@/lib/basketball/calibration';
import type { BasketballLeague, BasketballMarketCategory } from '@/lib/basketball/markets';
import type {
  BasketballForwardSummary,
  BasketballForwardPickRow,
} from '@/lib/basketball/settlementService';
import type {
  FootballForwardSummary,
  FootballForwardPickItem,
  FootballForwardBreakdownRow,
} from '@/lib/prediction/footballForwardRecord';
import SupportReminderCard from '@/components/SupportReminderCard';

const SectionSkeleton = () => (
  <div className="h-40 rounded-[18px] bg-[var(--surface)] border border-[var(--line)] animate-pulse" />
);

const PerformanceChart = dynamic(() => import('@/components/PerformanceChart'), {
  loading: SectionSkeleton,
});
const SlipRecordSection = dynamic(() => import('@/components/slips/SlipRecordSection'), {
  loading: SectionSkeleton,
});
const DataStatusDiagnostics = dynamic(() => import('@/components/DataStatusDiagnostics'), {
  loading: SectionSkeleton,
});
import { useSport } from '@/lib/context/SportContext';
import { cleanDisplayText } from '@/lib/utils/formatText';
import { cachedFetchJson } from '@/lib/utils/clientFetchCache';
import {
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Fingerprint,
  RotateCcw,
} from 'lucide-react';

type MainSectionTab = 'forward_record' | 'breakdowns' | 'providers';
type ResultFilter = 'ALL' | 'PENDING' | 'WON' | 'HALF_WON' | 'LOST' | 'PUSH' | 'VOID';

interface PaginationMeta {
  page: number;
  pageSize: number;
  totalFiltered: number;
  totalPages: number;
}

interface FootballResponsePayload {
  sport: 'football';
  summary: FootballForwardSummary;
  forwardPicks: FootballForwardPickItem[];
  pagination: PaginationMeta;
  filterOptions: {
    leagues: Array<{ code: string; name: string }>;
    markets: Array<{ code: string; name: string }>;
    tiers: string[];
  };
}

interface BasketballResponsePayload {
  sport: 'basketball';
  walkForward?: CalibratedBasketballParamsFile;
  forwardSummary: BasketballForwardSummary;
  forwardPicks: BasketballForwardPickRow[];
  pagination: PaginationMeta;
  filterOptions: {
    leagues: string[];
    markets: string[];
    tiers: string[];
  };
}

const SETTLEMENT_LABELS: Record<string, string> = {
  WON: 'Won',
  HALF_WON: 'Half won',
  LOST: 'Lost',
  PUSH: 'Push',
  VOID: 'Void',
  PENDING: 'Pending',
};

const RESULT_OPTIONS: Array<{ value: ResultFilter; label: string }> = [
  { value: 'ALL', label: 'All results' },
  { value: 'PENDING', label: 'Pending' },
  { value: 'WON', label: 'Won' },
  { value: 'HALF_WON', label: 'Half won' },
  { value: 'LOST', label: 'Lost' },
  { value: 'PUSH', label: 'Push' },
  { value: 'VOID', label: 'Void' },
];

function formatTierLabel(tier: string): string {
  const up = String(tier || 'MEDIUM').toUpperCase();
  if (up === 'HIGH') return 'Tier High';
  if (up === 'LOW') return 'Tier Low';
  if (up === 'SPECULATIVE') return 'Tier Speculative';
  return 'Tier Medium';
}

function formatSignedRoi(roi: number): string {
  if (roi >= 0) return `+${roi.toFixed(1)}% ROI`;
  return `−${Math.abs(roi).toFixed(1)}% ROI`;
}

function shortenHash(hash: string): string {
  if (!hash) return '';
  if (hash.length <= 18) return hash;
  return `${hash.slice(0, 10)}…${hash.slice(-6)}`;
}

function formatShortTimestamp(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function ResultBadge({ status }: { status: string }) {
  if (status === 'WON') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold bg-[var(--accent-soft)] border border-[var(--accent)]/40 text-[var(--accent)]">
        <CheckCircle2 className="w-3 h-3" />
        <span>Won</span>
      </span>
    );
  }
  if (status === 'HALF_WON') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold bg-[var(--accent-soft)] border border-[var(--accent)]/40 text-[var(--accent)]">
        <span>Half won</span>
      </span>
    );
  }
  if (status === 'LOST') {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold bg-[var(--danger-soft)] border border-[var(--danger)]/40 text-[var(--danger)]">
        Lost
      </span>
    );
  }
  if (status === 'PUSH') {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold bg-[var(--medium-soft)] border border-[var(--medium)]/40 text-[var(--medium)]">
        Push
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold bg-[var(--surface-2)] border border-[var(--line)] text-[var(--text-2)]">
      {SETTLEMENT_LABELS[status] || 'Pending'}
    </span>
  );
}

const BB_CATEGORY_LABEL: Record<BasketballMarketCategory, string> = {
  game_total: 'Game total',
  home_total: 'Home team total',
  away_total: 'Away team total',
  h1_game_total: '1st half game total',
  h1_team_total: '1st half team total',
};

export default function PerformancePage() {
  const { sport, isSwitching } = useSport();
  const isBasketball = sport === 'basketball';

  const [sectionTab, setSectionTab] = useState<MainSectionTab>('forward_record');
  const [breakdownSubTab, setBreakdownSubTab] = useState<'leagues' | 'markets'>('leagues');

  // Shared query filters & pagination (reset when switching sport)
  const [leagueFilter, setLeagueFilter] = useState<string>('ALL');
  const [marketFilter, setMarketFilter] = useState<string>('ALL');
  const [tierFilter, setTierFilter] = useState<string>('ALL');
  const [resultFilter, setResultFilter] = useState<ResultFilter>('ALL');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [page, setPage] = useState<number>(1);
  const pageSize = 20;

  const [fbData, setFbData] = useState<FootballResponsePayload | null>(null);
  const [bbData, setBbData] = useState<BasketballResponsePayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [bbWalkLeague, setBbWalkLeague] = useState<BasketballLeague>('NBA');
  const [bbWalkCategory, setBbWalkCategory] = useState<BasketballMarketCategory>('game_total');

  const resetFilters = useCallback(() => {
    setLeagueFilter('ALL');
    setMarketFilter('ALL');
    setTierFilter('ALL');
    setResultFilter('ALL');
    setDateFrom('');
    setDateTo('');
    setPage(1);
  }, []);

  useEffect(() => {
    resetFilters();
  }, [sport, resetFilters]);

  useEffect(() => {
    if (isSwitching) return;
    let active = true;
    setLoading(true);
    setError(null);

    const params = new URLSearchParams({
      sport: isBasketball ? 'basketball' : 'football',
      page: String(page),
      pageSize: String(pageSize),
      league: leagueFilter,
      market: marketFilter,
      tier: tierFilter,
      result: resultFilter,
    });
    if (dateFrom) params.set('dateFrom', dateFrom);
    if (dateTo) params.set('dateTo', dateTo);

    cachedFetchJson<any>(`/api/v1/performance/summary?${params.toString()}`, { ttlMs: 120_000 })
      .then((res) => {
        if (!res.ok || !res.data) throw new Error(`HTTP ${res.status}`);
        if (!active) return;
        const json = res.data;
        if (isBasketball) {
          setBbData(json as BasketballResponsePayload);
        } else {
          setFbData(json as FootballResponsePayload);
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Failed to load forward record');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    if (!isBasketball) {
      cachedFetchJson<any>('/api/v1/performance/summary?sport=basketball&page=1&pageSize=1', {
        ttlMs: 120_000,
      })
        .then((res) => {
          if (active && res.ok && res.data) {
            setBbData(res.data as BasketballResponsePayload);
          }
        })
        .catch(() => {
          // Non-fatal: basketball ledger summary stays empty if unavailable
        });
    }

    return () => {
      active = false;
    };
  }, [isBasketball, isSwitching, page, leagueFilter, marketFilter, tierFilter, resultFilter, dateFrom, dateTo]);

  const hasActiveFilter =
    leagueFilter !== 'ALL' ||
    marketFilter !== 'ALL' ||
    tierFilter !== 'ALL' ||
    resultFilter !== 'ALL' ||
    Boolean(dateFrom) ||
    Boolean(dateTo);

  if (isSwitching) {
    return (
      <div className="space-y-4 py-2 animate-pulse">
        <div className="h-7 w-56 bg-[var(--surface-2)] rounded-[12px]" />
        <div className="h-24 bg-[var(--surface)] rounded-[18px] border border-[var(--line)]" />
        <div className="grid grid-cols-2 gap-2">
          <div className="h-20 bg-[var(--surface)] rounded-[18px] border border-[var(--line)]" />
          <div className="h-20 bg-[var(--surface)] rounded-[18px] border border-[var(--line)]" />
        </div>
        <div className="h-48 bg-[var(--surface)] rounded-[18px] border border-[var(--line)]" />
      </div>
    );
  }

  // =========================================================================
  // BASKETBALL FORWARD RECORD VIEW
  // =========================================================================
  if (isBasketball) {
    const fwd = bbData?.forwardSummary;
    const fwdPicks = bbData?.forwardPicks || [];
    const pagination = bbData?.pagination || { page: 1, pageSize, totalFiltered: 0, totalPages: 1 };
    const filterOpts = bbData?.filterOptions || { leagues: [], markets: [], tiers: [] };
    const settledCount = fwd?.settledCount ?? 0;

    const walkForwardLeague = bbData?.walkForward?.leagues?.[bbWalkLeague] || null;
    const activeFamily =
      walkForwardLeague?.families.find((f) => f.marketCategory === bbWalkCategory) ||
      walkForwardLeague?.families[0] ||
      null;

    const roiSubtext = fwd
      ? `ROI on ${fwd.pricedSettledCount} of ${fwd.totalPicks} picks with real prices`
      : 'Real bookmaker prices only';

    return (
      <div className="space-y-4 py-2">
        <header className="space-y-1">
          <h1 className="font-display text-[26px] font-[700] leading-[1.18] tracking-[-0.02em] text-[var(--text)]">
            Basketball forward record
          </h1>
          <p className="text-[12.5px] sm:text-[13px] leading-[1.5] text-[var(--text-2)]">
            Every pre tipoff headline projection stored before start and settled from official scores. Strictly separate from football.
          </p>
        </header>

        <div className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-4 space-y-1.5">
          <div className="flex items-center gap-2 text-[var(--accent)] font-[600] text-[13px]">
            <ShieldCheck className="w-4 h-4 shrink-0" strokeWidth={2} />
            <span>Pre tipoff immutable ledger</span>
          </div>
          <p className="text-[12px] leading-[1.5] text-[var(--text-2)] flex items-center gap-1.5">
            <Fingerprint className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
            <span>Pick fingerprint: proves this pick wasn&apos;t changed after kickoff.</span>
          </p>
        </div>

        {error && (
          <div className="bg-[var(--danger-soft)] border border-[var(--danger)]/30 rounded-[12px] p-3 text-[12.5px] text-[var(--danger)]">
            Failed to load live basketball ledger: {cleanDisplayText(error)}
          </div>
        )}

        {/* 2x2 KPI Grid */}
        <div className="grid grid-cols-2 gap-2">
          <div className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-3.5 flex flex-col justify-between min-h-[88px]">
            <div className="text-[11px] text-[var(--text-2)]">Settled</div>
            <div className="flex items-baseline gap-1.5 mt-1">
              <div className="font-display text-[20px] font-[700] text-[var(--text)] tabular-nums leading-none">
                {loading && !fwd ? '—' : settledCount}
              </div>
              {fwd && (
                <div className="text-[10.5px] text-[var(--text-2)] tabular-nums">
                  {fwd.wonCount}W · {fwd.lostCount}L · {fwd.pushCount}P
                </div>
              )}
            </div>
            <div className="text-[10.5px] text-[var(--text-3)] mt-1">
              {fwd ? `${fwd.pendingCount} pending · ${fwd.voidCount} void` : 'Live picks'}
            </div>
          </div>

          <div className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-3.5 flex flex-col justify-between min-h-[88px]">
            <div className="text-[11px] text-[var(--text-2)]">Hit rate &amp; ROI</div>
            <div className="flex items-baseline gap-1.5 flex-wrap mt-1">
              <div className="font-display text-[20px] font-[700] text-[var(--accent)] tabular-nums leading-none">
                {loading && !fwd
                  ? '—'
                  : fwd && fwd.hitRate !== null
                  ? `${(fwd.hitRate * 100).toFixed(1)}%`
                  : '—'}
              </div>
              <div className="text-[10.5px] text-[var(--text-2)] tabular-nums font-semibold">
                {fwd && fwd.pricedSettledCount > 0 && fwd.yieldRoi !== null
                  ? formatSignedRoi(fwd.yieldRoi)
                  : 'No real prices saved'}
              </div>
            </div>
            <div className="text-[10.5px] text-[var(--text-3)] mt-1">{roiSubtext}</div>
          </div>

          <div className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-3.5 flex flex-col justify-between min-h-[88px]">
            <div className="text-[11px] text-[var(--text-2)]">Brier score</div>
            <div className="flex items-baseline gap-1.5 mt-1">
              <div className="font-display text-[20px] font-[700] text-[var(--accent)] tabular-nums leading-none">
                {loading && !fwd ? '—' : fwd && fwd.brierScore !== null ? fwd.brierScore.toFixed(4) : '—'}
              </div>
            </div>
            <div className="text-[10.5px] text-[var(--text-3)] mt-1">Live settled picks</div>
          </div>

          <div className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-3.5 flex flex-col justify-between min-h-[88px]">
            <div className="text-[11px] text-[var(--text-2)]">Log loss</div>
            <div className="flex items-baseline gap-1.5 mt-1">
              <div className="font-display text-[20px] font-[700] text-[var(--text)] tabular-nums leading-none">
                {loading && !fwd ? '—' : fwd && fwd.logLoss !== null ? fwd.logLoss.toFixed(4) : '—'}
              </div>
            </div>
            <div className="text-[10.5px] text-[var(--text-3)] mt-1">Separate ledger</div>
          </div>
        </div>

        {(!fwd || settledCount < 100) && (
          <div className="rounded-[18px] p-3.5 border border-[var(--medium)]/35 bg-[var(--medium-soft)] flex items-start gap-2.5 text-[12px] text-[var(--text)]">
            <AlertTriangle className="w-4 h-4 text-[var(--medium)] shrink-0 mt-0.5" />
            <div className="leading-[1.5]">
              <span className="font-semibold text-[var(--medium)]">Sample size note (&lt; 100 settled picks): </span>
              <span className="text-[var(--text-2)]">
                Only {settledCount} settled basketball picks recorded in the live forward ledger so far.
              </span>
            </div>
          </div>
        )}

        {/* Live Forward Calibration Curve */}
        {fwd && fwd.calibrationBuckets.length > 0 ? (
          <PerformanceChart
            buckets={fwd.calibrationBuckets}
            brierScore={fwd.brierScore ?? undefined}
            logLoss={fwd.logLoss ?? undefined}
            hitRate={fwd.hitRate ?? undefined}
            title="Live forward calibration curve"
            subtitle="Predicted probability vs realized frequency from settled pre tipoff basketball picks."
            badgeText={fwd.brierScore !== null ? `Brier ${fwd.brierScore.toFixed(4)}` : `${settledCount} settled`}
          />
        ) : (
          <div className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-4 text-center space-y-1">
            <div className="text-[13px] font-semibold text-[var(--text)]">
              Live forward calibration curve
            </div>
            <p className="text-[12px] text-[var(--text-2)]">
              Calibration curve appears after settled pre tipoff basketball picks are recorded.
            </p>
          </div>
        )}

        {/* Filters + Paginated Basketball Picks */}
        <div className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-[14px] font-[600] text-[var(--text)]">
                Forward record
              </h2>
              <p className="text-[11.5px] text-[var(--text-2)]">
                Newest first · {pagination.totalFiltered} matching picks
              </p>
            </div>
            {hasActiveFilter && (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[var(--accent)] px-2.5 py-1.5 rounded-[10px] bg-[var(--surface-2)] border border-[var(--line)]"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[12px]">
            <select
              aria-label="Filter by league"
              value={leagueFilter}
              onChange={(e) => {
                setLeagueFilter(e.target.value);
                setPage(1);
              }}
              className="min-h-[40px] px-2.5 rounded-[10px] bg-[var(--surface-2)] border border-[var(--line)] text-[var(--text)]"
            >
              <option value="ALL">All leagues</option>
              {filterOpts.leagues.map((lg) => (
                <option key={lg} value={lg}>
                  {lg === 'EUROLEAGUE' ? 'EuroLeague' : lg}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by market"
              value={marketFilter}
              onChange={(e) => {
                setMarketFilter(e.target.value);
                setPage(1);
              }}
              className="min-h-[40px] px-2.5 rounded-[10px] bg-[var(--surface-2)] border border-[var(--line)] text-[var(--text)]"
            >
              <option value="ALL">All markets</option>
              {filterOpts.markets.map((mk) => (
                <option key={mk} value={mk}>
                  {BB_CATEGORY_LABEL[mk as BasketballMarketCategory] || cleanDisplayText(mk)}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by tier"
              value={tierFilter}
              onChange={(e) => {
                setTierFilter(e.target.value);
                setPage(1);
              }}
              className="min-h-[40px] px-2.5 rounded-[10px] bg-[var(--surface-2)] border border-[var(--line)] text-[var(--text)]"
            >
              <option value="ALL">All tiers</option>
              {(filterOpts.tiers.length > 0 ? filterOpts.tiers : ['HIGH', 'MEDIUM']).map((t) => (
                <option key={t} value={t}>
                  {formatTierLabel(t)}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by result"
              value={resultFilter}
              onChange={(e) => {
                setResultFilter(e.target.value as ResultFilter);
                setPage(1);
              }}
              className="min-h-[40px] px-2.5 rounded-[10px] bg-[var(--surface-2)] border border-[var(--line)] text-[var(--text)]"
            >
              {RESULT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>

            <input
              type="date"
              aria-label="Date from"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                setPage(1);
              }}
              className="min-h-[40px] px-2.5 rounded-[10px] bg-[var(--surface-2)] border border-[var(--line)] text-[var(--text)]"
            />

            <input
              type="date"
              aria-label="Date to"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                setPage(1);
              }}
              className="min-h-[40px] px-2.5 rounded-[10px] bg-[var(--surface-2)] border border-[var(--line)] text-[var(--text)]"
            />
          </div>

          {loading ? (
            <div className="space-y-2 animate-pulse">
              <div className="h-24 bg-[var(--surface-2)] rounded-[12px]" />
              <div className="h-24 bg-[var(--surface-2)] rounded-[12px]" />
            </div>
          ) : fwdPicks.length === 0 ? (
            <div className="bg-[var(--surface-2)] border border-[var(--line)] rounded-[12px] p-4 text-center space-y-1">
              <div className="text-[13px] font-semibold text-[var(--text)]">
                No pre tipoff basketball picks match these filters
              </div>
              <p className="text-[12px] text-[var(--text-2)]">
                Only picks recorded before tipoff appear here.
              </p>
            </div>
          ) : (
            <div className="border border-[var(--line)] rounded-[12px] divide-y divide-[var(--line)] overflow-hidden">
              {fwdPicks.map((row) => (
                <div key={row.id} className="p-3.5 bg-[var(--surface)] space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-[13.5px] font-semibold text-[var(--text)] truncate">
                        {cleanDisplayText(row.matchLabel)}
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap text-[11px] text-[var(--text-2)]">
                        <span>{row.league === 'EUROLEAGUE' ? 'EuroLeague' : row.league}</span>
                        <span>·</span>
                        <span>{formatShortTimestamp(row.kickoffUtc || row.recordedAt)}</span>
                        <span>·</span>
                        <span className="px-1.5 py-0.5 rounded bg-[var(--surface-2)] border border-[var(--line)] text-[var(--text)] font-medium">
                          {cleanDisplayText(row.modelVersion)}
                        </span>
                      </div>
                    </div>
                    <ResultBadge status={row.settlementStatus} />
                  </div>

                  <div className="text-[12.5px] text-[var(--text)]">
                    <span className="text-[var(--text-2)]">{cleanDisplayText(row.marketLabel)}: </span>
                    <strong className="font-semibold text-[var(--accent)]">
                      {cleanDisplayText(row.selection)}
                    </strong>{' '}
                    <span className="text-[11.5px] text-[var(--text-2)] tabular-nums">
                      (Line {row.line})
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 bg-[var(--surface-2)] rounded-[10px] p-2.5 text-center text-[11px] border border-[var(--line)]">
                    <div>
                      <span className="text-[var(--text-3)] block text-[10px]">Tier &amp; probability</span>
                      <span className="text-[var(--accent)] font-semibold tabular-nums">
                        {formatTierLabel(row.confidenceTier)} · {(row.modelProbability * 100).toFixed(1)}%
                      </span>
                    </div>
                    <div>
                      <span className="text-[var(--text-3)] block text-[10px]">Bookmaker price</span>
                      {row.hasRealPrice && row.marketOdds !== null ? (
                        <span className="text-[var(--text)] font-semibold tabular-nums">
                          @{row.marketOdds.toFixed(2)} · {cleanDisplayText(row.bookmakerName || '')}
                        </span>
                      ) : (
                        <span className="text-[var(--text-3)]">No real price saved</span>
                      )}
                    </div>
                    <div>
                      <span className="text-[var(--text-3)] block text-[10px]">Model</span>
                      <span className="text-[var(--text)] font-medium">
                        {cleanDisplayText(row.modelVersion)}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-2)] tabular-nums">
                    <span className="text-[var(--text)] font-medium">
                      {cleanDisplayText(row.settledReason)}
                      {row.brierError !== null ? ` · Brier ${row.brierError.toFixed(4)}` : ''}
                    </span>
                    <span className="font-mono text-[10.5px] text-[var(--text-3)]" title={row.recordHash}>
                      {shortenHash(row.recordHash)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {pagination.totalPages > 1 && (
            <div className="flex items-center justify-between pt-1 text-[12px]">
              <button
                type="button"
                disabled={pagination.page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 min-h-[40px] px-3 rounded-[10px] bg-[var(--surface-2)] border border-[var(--line)] disabled:opacity-40"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>Previous</span>
              </button>
              <span className="text-[var(--text-2)] tabular-nums">
                Page {pagination.page} of {pagination.totalPages}
              </span>
              <button
                type="button"
                disabled={pagination.page >= pagination.totalPages}
                onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
                className="inline-flex items-center gap-1 min-h-[40px] px-3 rounded-[10px] bg-[var(--surface-2)] border border-[var(--line)] disabled:opacity-40"
              >
                <span>Next</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>

        {/* Walk-forward parameter summary (model reference only, not forward picks) */}
        {walkForwardLeague && activeFamily && activeFamily.calibrationTable.length > 0 && (
          <div className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-[14px] font-[600] text-[var(--text)]">
                  Walk forward calibration reference
                </h2>
                <p className="text-[11.5px] text-[var(--text-2)]">
                  Historical model calibration parameters ({bbWalkLeague === 'EUROLEAGUE' ? 'EuroLeague' : bbWalkLeague})
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                {(['NBA', 'NCAAB', 'EUROLEAGUE'] as BasketballLeague[]).map((lg) => (
                  <button
                    key={lg}
                    type="button"
                    onClick={() => setBbWalkLeague(lg)}
                    className={`min-h-[38px] px-3 rounded-full text-[11px] font-medium border ${
                      bbWalkLeague === lg
                        ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)] font-semibold'
                        : 'bg-[var(--surface-2)] border-[var(--line)] text-[var(--text-2)]'
                    }`}
                  >
                    {lg === 'EUROLEAGUE' ? 'EuroLeague' : lg}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {walkForwardLeague.families.map((fam) => (
                <button
                  key={fam.marketCategory}
                  type="button"
                  onClick={() => setBbWalkCategory(fam.marketCategory)}
                  className={`px-3 py-1.5 rounded-full text-[11px] border ${
                    activeFamily.marketCategory === fam.marketCategory
                      ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)] font-semibold'
                      : 'bg-[var(--surface-2)] border-[var(--line)] text-[var(--text-2)]'
                  }`}
                >
                  {BB_CATEGORY_LABEL[fam.marketCategory]}
                </button>
              ))}
            </div>
            <PerformanceChart
              buckets={activeFamily.calibrationTable.map((bin) => ({
                binRange: cleanDisplayText(bin.binRange),
                binCenter: bin.predictedProbMean,
                predictedProbMean: bin.predictedProbMean,
                observedFrequency: bin.observedFrequency,
                sampleCount: bin.sampleCount,
              }))}
              brierScore={activeFamily.calibratedBrier}
              logLoss={activeFamily.calibratedLogLoss}
              title={`Walk forward ${BB_CATEGORY_LABEL[activeFamily.marketCategory]}`}
              subtitle={`Out of sample fit across N=${activeFamily.sampleSize.toLocaleString()} historical games.`}
              badgeText={`ECE ${(activeFamily.ece * 100).toFixed(2)}%`}
            />
          </div>
        )}

        <SlipRecordSection />

        <DataStatusDiagnostics />

        <SupportReminderCard />
      </div>
    );
  }

  // =========================================================================
  // FOOTBALL FORWARD RECORD VIEW
  // =========================================================================
  const summary = fbData?.summary;
  const items = fbData?.forwardPicks || [];
  const pagination = fbData?.pagination || { page: 1, pageSize, totalFiltered: 0, totalPages: 1 };
  const filterOpts = fbData?.filterOptions || { leagues: [], markets: [], tiers: [] };
  const settledCount = summary?.settledCount ?? 0;

  const roiCoverageText = summary
    ? `ROI on ${summary.pricedSettledCount} of ${summary.totalPicks} picks with real prices`
    : 'Real bookmaker prices only';

  const sectionTabs: Array<{ id: MainSectionTab; label: string }> = [
    { id: 'forward_record', label: 'Forward record' },
    { id: 'breakdowns', label: 'Breakdowns' },
    { id: 'providers', label: 'Data & providers' },
  ];

  const renderBreakdownList = (rows: FootballForwardBreakdownRow[], emptyLabel: string) => {
    if (!rows || rows.length === 0) {
      return (
        <div className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-4 text-center text-[12.5px] text-[var(--text-2)]">
          {emptyLabel}
        </div>
      );
    }
    return (
      <div className="border border-[var(--line)] bg-[var(--surface)] rounded-[18px] divide-y divide-[var(--line)] overflow-hidden">
        {rows.map((row) => (
          <div key={row.key} className="p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="text-[13px] font-semibold text-[var(--text)]">
                {cleanDisplayText(row.label)}
              </div>
              <span className="text-[11px] text-[var(--text-2)] tabular-nums">
                {row.settledCount} settled · {row.totalPicks} total
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2 text-center bg-[var(--surface-2)] rounded-[10px] p-2 text-[11px] tabular-nums border border-[var(--line)]">
              <div>
                <span className="text-[var(--text-3)] block text-[10px]">Record</span>
                <span className="text-[var(--text)] font-medium">
                  {row.wonCount}W {row.halfWonCount > 0 ? `· ${row.halfWonCount}HW ` : ''}· {row.lostCount}L
                  {row.pushCount > 0 ? ` · ${row.pushCount}P` : ''}
                </span>
              </div>
              <div>
                <span className="text-[var(--text-3)] block text-[10px]">Hit rate</span>
                <span className="text-[var(--accent)] font-semibold">
                  {row.hitRate !== null ? `${(row.hitRate * 100).toFixed(1)}%` : '—'}
                </span>
              </div>
              <div>
                <span className="text-[var(--text-3)] block text-[10px]">Brier / Log loss</span>
                <span className="text-[var(--text)]">
                  {row.brierScore !== null ? row.brierScore.toFixed(4) : '—'} /{' '}
                  {row.logLoss !== null ? row.logLoss.toFixed(4) : '—'}
                </span>
              </div>
            </div>
          </div>
        ))}
      </div>
    );
  };

  return (
    <div className="space-y-4 py-2">
      <header className="space-y-1">
        <h1 className="font-display text-[26px] font-[700] leading-[1.18] tracking-[-0.02em] text-[var(--text)]">
          Forward record &amp; calibration
        </h1>
        <p className="text-[12.5px] sm:text-[13px] leading-[1.5] text-[var(--text-2)]">
          Every headline pick generated before kickoff in the live database, locked at kickoff and graded after full time.
        </p>
      </header>

      <div className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-4 space-y-1.5">
        <div className="flex items-center gap-2 text-[var(--accent)] font-[600] text-[13px]">
          <ShieldCheck className="w-4 h-4 shrink-0" strokeWidth={2} />
          <span>Pre kickoff forward record protocol</span>
        </div>
        <p className="text-[12px] leading-[1.5] text-[var(--text-2)] flex items-center gap-1.5">
          <Fingerprint className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
          <span>Pick fingerprint: proves this pick wasn&apos;t changed after kickoff.</span>
        </p>
      </div>

      {error && (
        <div className="bg-[var(--danger-soft)] border border-[var(--danger)]/30 rounded-[12px] p-3 text-[12.5px] text-[var(--danger)]">
          Failed to load forward record: {cleanDisplayText(error)}
        </div>
      )}

      {/* 2x2 KPI Summary Grid */}
      <div className="grid grid-cols-2 gap-2">
        <div className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-3.5 flex flex-col justify-between min-h-[88px]">
          <div className="text-[11px] text-[var(--text-2)]">Settled</div>
          <div className="flex items-baseline gap-1.5 mt-1 flex-wrap">
            <div className="font-display text-[20px] font-[700] text-[var(--text)] tabular-nums leading-none">
              {loading && !summary ? '—' : settledCount}
            </div>
            {summary && (
              <div className="text-[10.5px] text-[var(--text-2)] tabular-nums font-medium">
                {summary.wonCount}W
                {summary.halfWonCount > 0 ? ` · ${summary.halfWonCount}HW` : ''} · {summary.lostCount}L
                {summary.pushCount > 0 ? ` · ${summary.pushCount}P` : ''}
              </div>
            )}
          </div>
          <div className="text-[10.5px] text-[var(--text-3)] mt-1">
            {summary
              ? `${summary.pendingCount} pending · ${summary.voidCount} void · ${summary.settledTodayCount} settled today`
              : 'Live database'}
          </div>
        </div>

        <div className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-3.5 flex flex-col justify-between min-h-[88px]">
          <div className="text-[11px] text-[var(--text-2)]">Hit rate &amp; ROI</div>
          <div className="flex items-baseline gap-1.5 flex-wrap mt-1">
            <div className="font-display text-[20px] font-[700] text-[var(--accent)] tabular-nums leading-none">
              {loading && !summary
                ? '—'
                : summary && summary.hitRate !== null
                ? `${(summary.hitRate * 100).toFixed(1)}%`
                : '—'}
            </div>
            <div className="text-[10.5px] text-[var(--text-2)] tabular-nums font-semibold">
              {summary && summary.pricedSettledCount > 0 && summary.yieldRoi !== null
                ? formatSignedRoi(summary.yieldRoi)
                : 'No real prices saved'}
            </div>
          </div>
          <div className="text-[10.5px] text-[var(--text-3)] mt-1">{roiCoverageText}</div>
        </div>

        <div className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-3.5 flex flex-col justify-between min-h-[88px]">
          <div className="text-[11px] text-[var(--text-2)]">Brier score</div>
          <div className="flex items-baseline gap-1.5 mt-1">
            <div className="font-display text-[20px] font-[700] text-[var(--accent)] tabular-nums leading-none">
              {loading && !summary
                ? '—'
                : summary && summary.brierScore !== null
                ? summary.brierScore.toFixed(4)
                : '—'}
            </div>
          </div>
          <div className="text-[10.5px] text-[var(--text-3)] mt-1">Live settled picks</div>
        </div>

        <div className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-3.5 flex flex-col justify-between min-h-[88px]">
          <div className="text-[11px] text-[var(--text-2)]">Log loss</div>
          <div className="flex items-baseline gap-1.5 mt-1">
            <div className="font-display text-[20px] font-[700] text-[var(--text)] tabular-nums leading-none">
              {loading && !summary
                ? '—'
                : summary && summary.logLoss !== null
                ? summary.logLoss.toFixed(4)
                : '—'}
            </div>
          </div>
          <div className="text-[10.5px] text-[var(--text-3)] mt-1">Pre kickoff probabilities</div>
        </div>
      </div>

      {/* Sample-size caveat under 100 settled picks */}
      {(!summary || settledCount < 100) && (
        <div className="rounded-[18px] p-3.5 border border-[var(--medium)]/35 bg-[var(--medium-soft)] flex items-start gap-2.5 text-[12px] text-[var(--text)]">
          <AlertTriangle className="w-4 h-4 text-[var(--medium)] shrink-0 mt-0.5" />
          <div className="leading-[1.5]">
            <span className="font-semibold text-[var(--medium)]">Sample size note (&lt; 100 settled picks): </span>
            <span className="text-[var(--text-2)]">
              Only {settledCount} settled football picks recorded in the live forward ledger so far.
            </span>
          </div>
        </div>
      )}

      {/* Separate Basketball Forward Record Summary (never mixed with football) */}
      {(() => {
        const bbFwd = bbData?.forwardSummary;
        const bbSettled = bbFwd?.settledCount ?? 0;
        return (
          <section className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <h2 className="font-display text-[14px] font-[600] text-[var(--text)]">
                  Basketball forward record
                </h2>
                <p className="text-[11.5px] text-[var(--text-2)]">
                  Separate pre tipoff ledger (NBA, NCAAB, EuroLeague). Never mixed with football.
                </p>
              </div>
              <span className="text-[11px] font-medium text-[var(--text-2)] tabular-nums">
                {bbSettled} settled · {bbFwd?.pendingCount ?? 0} pending
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2 text-center bg-[var(--surface-2)] rounded-[12px] p-2.5 text-[11px] tabular-nums border border-[var(--line)]">
              <div>
                <span className="text-[var(--text-3)] block text-[10px]">Record</span>
                <span className="text-[var(--text)] font-semibold">
                  {bbFwd ? `${bbFwd.wonCount}W · ${bbFwd.lostCount}L · ${bbFwd.pushCount}P` : '0W · 0L · 0P'}
                </span>
              </div>
              <div>
                <span className="text-[var(--text-3)] block text-[10px]">Brier score</span>
                <span className="text-[var(--accent)] font-semibold">
                  {bbFwd && bbFwd.brierScore !== null ? bbFwd.brierScore.toFixed(4) : '—'}
                </span>
              </div>
              <div>
                <span className="text-[var(--text-3)] block text-[10px]">Log loss</span>
                <span className="text-[var(--text)] font-semibold">
                  {bbFwd && bbFwd.logLoss !== null ? bbFwd.logLoss.toFixed(4) : '—'}
                </span>
              </div>
            </div>
            {bbSettled < 100 && (
              <p className="text-[11px] text-[var(--text-2)]">
                Sample size note (&lt; 100 settled picks): Only {bbSettled} settled basketball picks recorded in the live forward ledger so far. Switch sport to Basketball for full breakdowns and filters.
              </p>
            )}
          </section>
        );
      })()}

      {/* Calibration Curve computed strictly from real settled picks */}
      {summary && summary.calibrationBuckets.length > 0 ? (
        <PerformanceChart
          buckets={summary.calibrationBuckets}
          brierScore={summary.brierScore ?? undefined}
          logLoss={summary.logLoss ?? undefined}
          hitRate={summary.hitRate ?? undefined}
          title="Probability calibration curve"
          subtitle="Comparison between pre kickoff calibrated probability and realized outcomes across live settled picks."
          badgeText={summary.brierScore !== null ? `Brier ${summary.brierScore.toFixed(4)}` : `${settledCount} settled`}
        />
      ) : (
        <div className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-4 text-center space-y-1">
          <div className="text-[13px] font-semibold text-[var(--text)]">
            Probability calibration curve
          </div>
          <p className="text-[12px] text-[var(--text-2)]">
            Calibration curve appears after settled pre kickoff picks are recorded.
          </p>
        </div>
      )}

      {/* Sub-navigation */}
      <div className="space-y-3 pt-1">
        <div
          role="tablist"
          aria-label="Record sections"
          className="flex items-center gap-1 overflow-x-auto scrollbar-none border-b border-[var(--line)] -mx-4 px-4 sm:mx-0 sm:px-0"
        >
          {sectionTabs.map((tab) => {
            const active = sectionTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                aria-selected={active}
                onClick={() => setSectionTab(tab.id)}
                type="button"
                className={`relative min-h-[44px] px-3 text-[12.5px] font-medium whitespace-nowrap transition-colors touch-press shrink-0 ${
                  active ? 'text-[var(--text)] font-semibold' : 'text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
              >
                {tab.label}
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-0 left-3 right-3 h-[2px] rounded-full bg-[var(--accent)]"
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* FORWARD RECORD TAB */}
        {sectionTab === 'forward_record' && (
          <div className="space-y-3">
            <div className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-semibold text-[var(--text)]">
                  Filter picks ({pagination.totalFiltered} matching)
                </span>
                {hasActiveFilter && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[var(--accent)] px-2.5 py-1 rounded-[10px] bg-[var(--surface-2)] border border-[var(--line)]"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Reset</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[12px]">
                <select
                  aria-label="Filter by league"
                  value={leagueFilter}
                  onChange={(e) => {
                    setLeagueFilter(e.target.value);
                    setPage(1);
                  }}
                  className="min-h-[40px] px-2.5 rounded-[10px] bg-[var(--surface-2)] border border-[var(--line)] text-[var(--text)]"
                >
                  <option value="ALL">All leagues</option>
                  {filterOpts.leagues.map((lg) => (
                    <option key={lg.code} value={lg.code}>
                      {cleanDisplayText(lg.name)}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Filter by market"
                  value={marketFilter}
                  onChange={(e) => {
                    setMarketFilter(e.target.value);
                    setPage(1);
                  }}
                  className="min-h-[40px] px-2.5 rounded-[10px] bg-[var(--surface-2)] border border-[var(--line)] text-[var(--text)]"
                >
                  <option value="ALL">All markets</option>
                  {filterOpts.markets.map((mk) => (
                    <option key={mk.code} value={mk.code}>
                      {cleanDisplayText(mk.name)}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Filter by tier"
                  value={tierFilter}
                  onChange={(e) => {
                    setTierFilter(e.target.value);
                    setPage(1);
                  }}
                  className="min-h-[40px] px-2.5 rounded-[10px] bg-[var(--surface-2)] border border-[var(--line)] text-[var(--text)]"
                >
                  <option value="ALL">All tiers</option>
                  {(filterOpts.tiers.length > 0 ? filterOpts.tiers : ['HIGH', 'MEDIUM', 'LOW']).map((t) => (
                    <option key={t} value={t}>
                      {formatTierLabel(t)}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Filter by result"
                  value={resultFilter}
                  onChange={(e) => {
                    setResultFilter(e.target.value as ResultFilter);
                    setPage(1);
                  }}
                  className="min-h-[40px] px-2.5 rounded-[10px] bg-[var(--surface-2)] border border-[var(--line)] text-[var(--text)]"
                >
                  {RESULT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>

                <input
                  type="date"
                  aria-label="Date from"
                  value={dateFrom}
                  onChange={(e) => {
                    setDateFrom(e.target.value);
                    setPage(1);
                  }}
                  className="min-h-[40px] px-2.5 rounded-[10px] bg-[var(--surface-2)] border border-[var(--line)] text-[var(--text)]"
                />

                <input
                  type="date"
                  aria-label="Date to"
                  value={dateTo}
                  onChange={(e) => {
                    setDateTo(e.target.value);
                    setPage(1);
                  }}
                  className="min-h-[40px] px-2.5 rounded-[10px] bg-[var(--surface-2)] border border-[var(--line)] text-[var(--text)]"
                />
              </div>
            </div>

            {loading ? (
              <div className="space-y-2 animate-pulse">
                <div className="h-28 bg-[var(--surface)] border border-[var(--line)] rounded-[18px]" />
                <div className="h-28 bg-[var(--surface)] border border-[var(--line)] rounded-[18px]" />
              </div>
            ) : items.length === 0 ? (
              <div className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-5 text-center space-y-1">
                <div className="text-[13.5px] font-semibold text-[var(--text)]">
                  No pre kickoff football picks recorded yet
                </div>
                <p className="text-[12px] text-[var(--text-2)]">
                  Every headline pick generated before kickoff is logged here automatically and graded after full time.
                </p>
              </div>
            ) : (
              <div className="border border-[var(--line)] bg-[var(--surface)] rounded-[18px] overflow-hidden divide-y divide-[var(--line)]">
                {items.map((pick, idx) => {
                  const rowIndex = (pagination.page - 1) * pagination.pageSize + idx + 1;
                  return (
                    <div
                      key={pick.id}
                      className="p-4 space-y-2.5 hover:bg-[var(--surface-2)]/50 transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-[var(--text-2)] tabular-nums">
                          Pick #{rowIndex} · {formatShortTimestamp(pick.kickoffTime)}
                        </span>
                        <ResultBadge status={pick.settlementStatus} />
                      </div>

                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="font-display text-[14px] font-[600] text-[var(--text)]">
                            {cleanDisplayText(pick.matchLabel)}
                          </h3>
                          <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-[var(--surface-2)] border border-[var(--line)] text-[var(--text-2)]">
                            {cleanDisplayText(pick.competitionName)}
                          </span>
                          <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-[var(--surface-2)] border border-[var(--line)] text-[var(--text)] font-medium">
                            {cleanDisplayText(pick.modelVersion)}
                          </span>
                        </div>

                        <div className="text-[12.5px] text-[var(--text)]">
                          <span className="text-[var(--text-2)]">{cleanDisplayText(pick.marketName)}: </span>
                          <strong className="font-semibold text-[var(--accent)]">
                            {cleanDisplayText(pick.selection)}
                          </strong>
                          {pick.line !== null && (
                            <span className="text-[11.5px] text-[var(--text-2)] tabular-nums">
                              {' '}· Line {pick.line}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-2 bg-[var(--surface-2)] rounded-[12px] p-2.5 text-center text-[11px] border border-[var(--line)]">
                        <div>
                          <span className="text-[var(--text-3)] block text-[10px]">Tier &amp; probability</span>
                          <span className="text-[var(--accent)] font-semibold tabular-nums">
                            {formatTierLabel(pick.confidenceTier)} · {(pick.calibratedProbability * 100).toFixed(1)}%
                          </span>
                        </div>
                        <div>
                          <span className="text-[var(--text-3)] block text-[10px]">Bookmaker price</span>
                          {pick.hasRealPrice && pick.bookmakerOdds !== null ? (
                            <span className="text-[var(--text)] font-semibold tabular-nums">
                              @{pick.bookmakerOdds.toFixed(2)} · {cleanDisplayText(pick.bookmakerName || '')}
                              {pick.impliedProbability !== null
                                ? ` (${(pick.impliedProbability * 100).toFixed(1)}%)`
                                : ''}
                            </span>
                          ) : (
                            <span className="text-[var(--text-3)]">No real price saved</span>
                          )}
                        </div>
                        <div>
                          <span className="text-[var(--text-3)] block text-[10px]">Model version</span>
                          <span className="text-[var(--text)] font-medium">
                            {cleanDisplayText(pick.modelVersion)}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-2)] pt-0.5 tabular-nums">
                        <span className="text-[var(--text)] font-medium">
                          {cleanDisplayText(pick.settledReason)}
                          {pick.brierError !== null ? ` · Brier ${pick.brierError.toFixed(4)}` : ''}
                        </span>
                        <span
                          className="font-mono text-[10.5px] text-[var(--text-3)]"
                          title={pick.recordHash}
                        >
                          {shortenHash(pick.recordHash)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {pagination.totalPages > 1 && (
              <div className="flex items-center justify-between pt-1 text-[12px]">
                <button
                  type="button"
                  disabled={pagination.page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-1 min-h-[44px] px-3.5 rounded-[12px] bg-[var(--surface)] border border-[var(--line)] disabled:opacity-40"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span>Previous</span>
                </button>
                <span className="text-[var(--text-2)] tabular-nums">
                  Page {pagination.page} of {pagination.totalPages}
                </span>
                <button
                  type="button"
                  disabled={pagination.page >= pagination.totalPages}
                  onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
                  className="inline-flex items-center gap-1 min-h-[44px] px-3.5 rounded-[12px] bg-[var(--surface)] border border-[var(--line)] disabled:opacity-40"
                >
                  <span>Next</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        )}

        {/* BREAKDOWNS TAB (STRICTLY FROM REAL DATA) */}
        {sectionTab === 'breakdowns' && (
          <div className="space-y-3">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setBreakdownSubTab('leagues')}
                className={`min-h-[40px] px-3.5 rounded-full text-[12px] font-medium border ${
                  breakdownSubTab === 'leagues'
                    ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)] font-semibold'
                    : 'bg-[var(--surface)] border-[var(--line)] text-[var(--text-2)]'
                }`}
              >
                By league
              </button>
              <button
                type="button"
                onClick={() => setBreakdownSubTab('markets')}
                className={`min-h-[40px] px-3.5 rounded-full text-[12px] font-medium border ${
                  breakdownSubTab === 'markets'
                    ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)] font-semibold'
                    : 'bg-[var(--surface)] border-[var(--line)] text-[var(--text-2)]'
                }`}
              >
                By market
              </button>
            </div>

            {breakdownSubTab === 'leagues'
              ? renderBreakdownList(summary?.byLeague || [], 'No live league data recorded yet.')
              : renderBreakdownList(summary?.byMarket || [], 'No live market data recorded yet.')}

            {/* Forward Model vs Market Comparison (published strictly at >= 200 settled priced picks per family) */}
            <section className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h3 className="font-display text-[14px] font-semibold text-[var(--text)]">
                  Forward test: model vs market probability
                </h3>
                <span className="text-[11px] text-[var(--text-3)]">
                  Published at 200 settled priced picks per family
                </span>
              </div>
              {(() => {
                const rows = summary?.modelVsMarketByFamily || [];
                const published = rows.filter((r) => r.readyForPublish);
                if (rows.length === 0) {
                  return (
                    <p className="text-[12px] text-[var(--text-2)]">
                      Collecting live settled picks with stored bookmaker prices. Results appear automatically once a market family reaches 200 settled picks.
                    </p>
                  );
                }
                return (
                  <div className="space-y-2">
                    {published.map((r) => (
                      <div
                        key={r.familyKey}
                        className="p-2.5 rounded-[12px] bg-[var(--surface-2)] flex flex-wrap items-center justify-between gap-2 text-[12px]"
                      >
                        <div>
                          <span className="font-semibold text-[var(--text)]">{cleanDisplayText(r.label)}</span>
                          <span className="ml-2 text-[11px] text-[var(--text-3)] tabular-nums">
                            {r.settledPricedCount} settled
                          </span>
                        </div>
                        <div className="flex items-center gap-3 font-mono tabular-nums text-[11.5px]">
                          <span className="text-[var(--text-2)]">
                            Hit {r.hitRate !== null ? `${(r.hitRate * 100).toFixed(1)}%` : 'N/A'}
                          </span>
                          <span className="text-[var(--text)]">
                            Model Brier {r.modelBrier?.toFixed(4) ?? 'N/A'}
                          </span>
                          <span className="text-[var(--accent)]">
                            Market Brier {r.marketBrier?.toFixed(4) ?? 'N/A'}
                          </span>
                        </div>
                      </div>
                    ))}
                    {published.length === 0 && (
                      <p className="text-[12px] text-[var(--text-2)]">
                        No market family has reached 200 settled priced picks yet. Current progress:{' '}
                        {rows
                          .slice(0, 4)
                          .map((r) => `${cleanDisplayText(r.label)} ${r.settledPricedCount} of ${r.minRequired}`)
                          .join(', ')}
                        .
                      </p>
                    )}
                  </div>
                );
              })()}
            </section>
          </div>
        )}

        {/* DATA & PROVIDERS TAB */}
        {sectionTab === 'providers' && <DataStatusDiagnostics />}
      </div>

      <SlipRecordSection />

      <SupportReminderCard />
    </div>
  );
}
