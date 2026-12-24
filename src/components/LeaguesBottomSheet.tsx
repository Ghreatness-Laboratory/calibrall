'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Search, X } from 'lucide-react';
import {
  CountryCompetitionGroup,
  CompetitionWithCount,
  competitionMatchesSearch,
} from '@/lib/data/competitionSearch';
import { cleanDisplayText } from '@/lib/utils/formatText';
import type { SportFilter } from '@/types';

const POPULAR_FOOTBALL_IDS = [
  'comp_pl',
  'comp_pd',
  'comp_sa',
  'comp_bl1',
  'comp_fl1',
  'comp_cl',
  'comp_elc',
  'comp_ded',
  'comp_ppl',
  'comp_sc0',
] as const;

const POPULAR_BASKETBALL_IDS = ['comp_nba', 'comp_euroleague', 'comp_ncaab'] as const;

const COUNTRY_FLAGS: Record<string, string> = {
  england: '🏴󠁧󠁢󠁥󠁮󠁧󠁿',
  spain: '🇪🇸',
  italy: '🇮🇹',
  germany: '🇩🇪',
  france: '🇫🇷',
  europe: '🇪🇺',
  netherlands: '🇳🇱',
  portugal: '🇵🇹',
  scotland: '🏴󠁧󠁢󠁳󠁣󠁴󠁿',
  brazil: '🇧🇷',
  'south america': '🌎',
  turkey: '🇹🇷',
  belgium: '🇧🇪',
  greece: '🇬🇷',
  denmark: '🇩🇰',
  austria: '🇦🇹',
  switzerland: '🇨🇭',
  norway: '🇳🇴',
  sweden: '🇸🇪',
  usa: '🇺🇸',
  'united states': '🇺🇸',
  mexico: '🇲🇽',
  argentina: '🇦🇷',
  japan: '🇯🇵',
  australia: '🇦🇺',
  international: '🌍',
  world: '🌍',
};

function getCountryFlag(country?: string | null): string {
  const key = (country || '').trim().toLowerCase();
  return COUNTRY_FLAGS[key] || '🏳️';
}

function LeagueCrest({ comp }: { comp: CompetitionWithCount }) {
  const [imgFailed, setImgFailed] = useState(false);

  if (comp.emblemUrl && !imgFailed) {
    return (
      <span className="w-6 h-6 rounded-full bg-[#EEF2F0] overflow-hidden flex items-center justify-center shrink-0 border border-[var(--line)]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={comp.emblemUrl}
          alt=""
          className="w-4 h-4 object-contain"
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
        />
      </span>
    );
  }

  return (
    <span
      className="w-6 h-6 rounded-full bg-[var(--surface-2)] flex items-center justify-center text-[13px] leading-none shrink-0 border border-[var(--line)]"
      aria-hidden="true"
    >
      {getCountryFlag(comp.country)}
    </span>
  );
}

interface LeaguesBottomSheetProps {
  open: boolean;
  sport: SportFilter;
  groups: CountryCompetitionGroup[];
  selectedIds: string[];
  totalFixturesCount: number;
  onClose: () => void;
  onApply: (ids: string[]) => void;
}

export default function LeaguesBottomSheet({
  open,
  sport,
  groups,
  selectedIds,
  totalFixturesCount,
  onClose,
  onApply,
}: LeaguesBottomSheetProps) {
  const [mounted, setMounted] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [draftIds, setDraftIds] = useState<string[]>(selectedIds);
  const onCloseRef = useRef(onClose);
  const selectedIdsRef = useRef(selectedIds);
  onCloseRef.current = onClose;
  selectedIdsRef.current = selectedIds;

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open) return;
    setDraftIds(selectedIdsRef.current.map((id) => id.toLowerCase()));
    setSearchQuery('');

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', handleKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  const allCompetitions = useMemo(() => {
    const seen = new Map<string, CompetitionWithCount>();
    for (const grp of groups) {
      for (const comp of grp.competitions) {
        const key = comp.id.toLowerCase();
        if (!seen.has(key)) {
          seen.set(key, comp);
        }
      }
    }
    return seen;
  }, [groups]);

  const popularCompetitions = useMemo(() => {
    const order =
      sport === 'basketball'
        ? POPULAR_BASKETBALL_IDS
        : sport === 'all'
        ? [...POPULAR_FOOTBALL_IDS, ...POPULAR_BASKETBALL_IDS]
        : POPULAR_FOOTBALL_IDS;

    const list: CompetitionWithCount[] = [];
    for (const id of order) {
      const comp = allCompetitions.get(id);
      if (comp && competitionMatchesSearch(comp, searchQuery)) {
        list.push(comp);
      }
    }
    return list;
  }, [allCompetitions, sport, searchQuery]);

  const filteredGroups = useMemo(() => {
    return groups
      .map((grp) => ({
        country: grp.country,
        competitions: grp.competitions.filter((comp) =>
          competitionMatchesSearch(comp, searchQuery)
        ),
      }))
      .filter((grp) => grp.competitions.length > 0);
  }, [groups, searchQuery]);

  const draftSet = useMemo(() => new Set(draftIds.map((id) => id.toLowerCase())), [draftIds]);

  const previewCount = useMemo(() => {
    if (draftSet.size === 0) return totalFixturesCount;
    let sum = 0;
    for (const [id, comp] of allCompetitions.entries()) {
      if (draftSet.has(id)) {
        sum += comp.fixtureCount;
      }
    }
    return sum;
  }, [draftSet, allCompetitions, totalFixturesCount]);

  const toggleLeague = (id: string) => {
    const key = id.toLowerCase();
    setDraftIds((prev) => {
      const exists = prev.some((x) => x.toLowerCase() === key);
      return exists ? prev.filter((x) => x.toLowerCase() !== key) : [...prev, id];
    });
  };

  const handleSelectAll = () => {
    const visibleIds: string[] = [];
    const seen = new Set<string>();
    for (const grp of filteredGroups) {
      for (const comp of grp.competitions) {
        const key = comp.id.toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          visibleIds.push(comp.id);
        }
      }
    }
    setDraftIds(visibleIds);
  };

  const handleClear = () => {
    setDraftIds([]);
  };

  const renderRow = (comp: CompetitionWithCount, keyPrefix: string) => {
    const key = comp.id.toLowerCase();
    const checked = draftSet.has(key);
    const hasGames = comp.fixtureCount > 0;
    const emptyLabel = comp.isActive === false ? 'Off-season' : 'No games';

    return (
      <button
        key={`${keyPrefix}-${comp.id}`}
        type="button"
        onClick={() => toggleLeague(comp.id)}
        role="checkbox"
        aria-checked={checked}
        className={`w-full min-h-[46px] px-3 py-2 flex items-center justify-between gap-2.5 text-left transition-colors border-b border-[var(--line)] last:border-b-0 outline-none focus-visible:bg-[var(--surface-2)] ${
          checked
            ? 'bg-[var(--accent-soft)]'
            : hasGames
            ? 'hover:bg-[var(--surface-2)]'
            : 'opacity-55 hover:opacity-80 hover:bg-[var(--surface-2)]'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <LeagueCrest comp={comp} />
          <div className="min-w-0 flex-1">
            <div
              className={`text-[13px] truncate leading-tight ${
                checked
                  ? 'font-semibold text-[var(--accent)]'
                  : hasGames
                  ? 'font-medium text-[var(--text)]'
                  : 'font-normal text-[var(--text-2)]'
              }`}
            >
              {cleanDisplayText(comp.name)}
            </div>
            {keyPrefix === 'pop' && (
              <div className="text-[11px] text-[var(--text-3)] truncate leading-tight mt-0.5">
                {comp.country}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {hasGames ? (
            <span
              className={`text-[12px] tabular-nums font-semibold ${
                checked ? 'text-[var(--accent)]' : 'text-[var(--text-2)]'
              }`}
            >
              {comp.fixtureCount}
            </span>
          ) : (
            <span className="text-[11px] text-[var(--text-3)] whitespace-nowrap">
              {emptyLabel}
            </span>
          )}
          <span
            aria-hidden="true"
            className={`w-[20px] h-[20px] rounded-[6px] border flex items-center justify-center shrink-0 transition-colors ${
              checked
                ? 'bg-[var(--accent-fill)] border-[var(--accent-fill)] text-[#0A0E0D]'
                : 'bg-transparent border-[var(--line)]'
            }`}
          >
            {checked && <Check className="w-3.5 h-3.5" strokeWidth={2.75} />}
          </span>
        </div>
      </button>
    );
  };

  if (!mounted || !open) return null;

  return createPortal(
    <div
      className="fixed inset-x-0 top-0 bottom-[calc(62px+max(16px,env(safe-area-inset-bottom,0px)))] z-[115] bg-black/65 backdrop-blur-[2px] flex items-end justify-center md:bottom-0 md:items-center md:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Choose leagues"
      data-testid="leagues-bottom-sheet"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[430px] md:max-w-[480px] max-h-[calc(100%-20px)] md:max-h-[84dvh] bg-[var(--surface)] border-t md:border border-[var(--line)] rounded-t-[20px] md:rounded-[20px] shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="md:hidden pt-2 pb-1 flex justify-center shrink-0">
          <span className="w-9 h-1 rounded-full bg-[var(--line)]" />
        </div>

        {/* Header */}
        <div className="px-4 py-2.5 border-b border-[var(--line)] flex items-center justify-between gap-2 shrink-0">
          <h2 className="font-display text-[17px] font-semibold text-[var(--text)] leading-tight">
            Choose leagues
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close choose leagues"
            className="w-9 h-9 min-w-[36px] min-h-[36px] rounded-[10px] border border-[var(--line)] bg-[var(--surface-2)] text-[var(--text-2)] hover:text-[var(--text)] flex items-center justify-center shrink-0 touch-press outline-none focus-visible:border-[var(--accent-border)]"
          >
            <X className="w-4 h-4" strokeWidth={2} />
          </button>
        </div>

        {/* Search + Clear / Select all */}
        <div className="px-4 pt-3 pb-2.5 border-b border-[var(--line)] space-y-2.5 shrink-0">
          <div className="relative">
            <Search className="w-4 h-4 text-[var(--text-3)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" strokeWidth={2} />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search league or country"
              data-testid="leagues-sheet-search"
              className="w-full h-[40px] min-h-[40px] pl-9 pr-9 rounded-[11px] bg-[var(--surface-2)] border border-[var(--line)] text-[13px] text-[var(--text)] placeholder:text-[var(--text-3)] outline-none focus-visible:border-[var(--accent-border)]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear league search"
                className="absolute right-0 top-0 h-[40px] w-[40px] flex items-center justify-center text-[var(--text-2)] hover:text-[var(--text)]"
              >
                <X className="w-3.5 h-3.5" strokeWidth={2} />
              </button>
            )}
          </div>

          <div className="flex items-center justify-between text-[12px]">
            <span className="text-[var(--text-2)] tabular-nums">
              {draftSet.size === 0 ? 'All leagues' : `${draftSet.size} selected`}
            </span>
            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={handleClear}
                className="font-semibold text-[var(--text-2)] hover:text-[var(--text)] transition-colors outline-none focus-visible:text-[var(--accent)]"
              >
                Clear
              </button>
              <button
                type="button"
                onClick={handleSelectAll}
                className="font-semibold text-[var(--accent)] hover:opacity-85 transition-opacity outline-none focus-visible:underline"
              >
                Select all
              </button>
            </div>
          </div>
        </div>

        {/* Scrollable Popular + All Leagues by Country */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-3 space-y-4">
          {popularCompetitions.length > 0 && (
            <section aria-label="Popular leagues" className="space-y-1.5">
              <div className="text-[11px] uppercase tracking-[0.06em] font-semibold text-[var(--text-3)] px-0.5">
                Popular
              </div>
              <div className="rounded-[14px] border border-[var(--line)] bg-[var(--bg)] overflow-hidden">
                {popularCompetitions.map((comp) => renderRow(comp, 'pop'))}
              </div>
            </section>
          )}

          <section aria-label="All leagues" className="space-y-3">
            <div className="text-[11px] uppercase tracking-[0.06em] font-semibold text-[var(--text-3)] px-0.5">
              All leagues
            </div>

            {filteredGroups.length === 0 ? (
              <div className="py-8 text-center text-[13px] text-[var(--text-2)]">
                No leagues match &ldquo;{searchQuery}&rdquo;
              </div>
            ) : (
              filteredGroups.map((grp) => (
                <div key={grp.country} className="space-y-1.5">
                  <div className="flex items-center gap-1.5 px-0.5 text-[12px] font-semibold text-[var(--text-2)]">
                    <span aria-hidden="true">{getCountryFlag(grp.country)}</span>
                    <span>{grp.country}</span>
                  </div>
                  <div className="rounded-[14px] border border-[var(--line)] bg-[var(--bg)] overflow-hidden">
                    {grp.competitions.map((comp) => renderRow(comp, 'all'))}
                  </div>
                </div>
              ))
            )}
          </section>
        </div>

        {/* Sticky Bottom Apply Button */}
        <div className="px-4 py-3 border-t border-[var(--line)] bg-[var(--surface)] shrink-0">
          <button
            type="button"
            onClick={() => {
              onApply(draftIds);
              onClose();
            }}
            data-testid="leagues-sheet-apply"
            className="w-full h-[44px] min-h-[44px] px-4 rounded-[12px] bg-[var(--accent-fill)] text-[#0A0E0D] text-[13.5px] font-bold touch-press tabular-nums"
          >
            Show {previewCount} {previewCount === 1 ? 'game' : 'games'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
