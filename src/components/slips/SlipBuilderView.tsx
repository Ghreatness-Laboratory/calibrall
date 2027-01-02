'use client';

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import Link from 'next/link';
import LoadCountdown from '@/components/LoadCountdown';
import {
  Layers,
  SlidersHorizontal,
  Sparkles,
  Lock,
  AlertTriangle,
  ArrowRight,
  Info,
  ShieldCheck,
  ChevronDown,
  Loader2,
  Pencil,
  Trash2,
  X,
} from 'lucide-react';
import { useSport } from '@/lib/context/SportContext';
import { useAuth } from '@/lib/context/AuthContext';
import {
  formatTargetOddsCeilingText,
  getMaxLegsForTargetOdds,
  getSlipBuilderTierPolicy,
  SLIP_BUILDER_GLOBAL_BOUNDS,
  SLIP_RISK_RULES,
  SlipRiskLevel,
} from '@/lib/tiers';
import type { CountryCompetitionGroup } from '@/lib/data/competitionSearch';
import { cleanDisplayText } from '@/lib/utils/formatText';
import { bustClientFetchCache, cachedFetchJson } from '@/lib/utils/clientFetchCache';
import {
  getStoredSavedSlips,
  saveSlipToStorage,
  removeSavedSlipFromStorage,
  StoredSavedSlip,
  getStoredManualSlipLegs,
  removeManualSlipLeg,
  clearManualSlipLegs,
  StoredManualSlipLeg,
} from '@/lib/storage/userStorage';
import { formatOddsNumber } from '@/lib/slips/slipProbability';
import {
  BuiltSlip,
  SLIP_MARKET_OPTIONS,
  SlipAbComparisonSummary,
  SlipBuildResponse,
  SlipCandidateLeg,
  SlipDayFilter,
  SlipLegCountOption,
  SlipMarketGroupKey,
  SlipMinTierFilter,
  SlipOddsBasis,
  SlipSelectionMode,
  SlipSportFilter,
  SlipVariantKey,
} from '@/lib/slips/types';
import SlipCard from './SlipCard';
import SlipFiltersSheet from './SlipFiltersSheet';
import ChangePlanSheet from '@/components/ChangePlanSheet';

const TARGET_CHIPS = [1.5, 2, 3, 4, 5, 10, 20, 50, 100, 500, 1000, 2000] as const;
const MAX_LEGS_PRESETS = [1, 2, 3, 4, 5, 6, 8, 10, 15, 20] as const;

function parseTargetInput(raw: string): number {
  const cleaned = raw.replace(/,/g, '').replace(/\s+/g, '').trim();
  if (!cleaned) return NaN;
  return Number(cleaned);
}

function formatTargetChip(val: number): string {
  if (val >= 1000) return val.toLocaleString('en-US');
  return Number.isInteger(val) ? String(val) : val.toFixed(2);
}

function formatCustomInputDisplay(val: number): string {
  if (!Number.isFinite(val)) return '2';
  if (val >= 100) return Math.round(val).toLocaleString('en-US');
  if (Number.isInteger(val)) return String(val);
  return String(Number(val.toFixed(2)));
}

export default function SlipBuilderView() {
  const { sport: globalSport, setSport: setGlobalSport, isHydrated } = useSport();
  const { user, isAdmin } = useAuth();

  const initialPolicy = useMemo(
    () => getSlipBuilderTierPolicy(user?.tier || 'free', isAdmin),
    [user?.tier, isAdmin]
  );

  const [targetOdds, setTargetOdds] = useState<number>(2);
  const [isCustomTarget, setIsCustomTarget] = useState<boolean>(false);
  const [customTargetInput, setCustomTargetInput] = useState<string>('2');
  const [day, setDay] = useState<SlipDayFilter>('today');
  const [sport, setSport] = useState<SlipSportFilter>(
    globalSport === 'basketball' ? 'basketball' : globalSport === 'all' ? 'all' : 'football'
  );
  const hasSyncedGlobalSportRef = useRef(false);
  const [selectedCompetitionIds, setSelectedCompetitionIds] = useState<string[]>([]);
  const [selectedMarkets, setSelectedMarkets] = useState<SlipMarketGroupKey[]>([]);
  const [minTier, setMinTier] = useState<SlipMinTierFilter>('MEDIUM');
  const [maxLegsOverride, setMaxLegsOverride] = useState<number | null>(null);
  const [exactLegs, setExactLegs] = useState<number | null>(null);
  const [includeLowerTier, setIncludeLowerTier] = useState<boolean>(false);
  const [dayAutoNote, setDayAutoNote] = useState<string | null>(null);
  const [riskLevel, setRiskLevel] = useState<SlipRiskLevel>('safe');
  const [oddsBasis, setOddsBasis] = useState<SlipOddsBasis>('real');

  const [optionsOpen, setOptionsOpen] = useState<boolean>(false);
  const [isFormCollapsed, setIsFormCollapsed] = useState<boolean>(false);
  const [competitionGroups, setCompetitionGroups] = useState<CountryCompetitionGroup[]>([]);
  const [basketballUpcomingCount, setBasketballUpcomingCount] = useState<number>(0);
  const [basketballNextGameDate, setBasketballNextGameDate] = useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [upgradeSheetOpen, setUpgradeSheetOpen] = useState(false);

  const customInputRef = useRef<HTMLInputElement | null>(null);
  const resultsRef = useRef<HTMLElement | null>(null);

  const [quota, setQuota] = useState<SlipBuildResponse['quota']>({
    tier: initialPolicy.tier,
    isAdmin: initialPolicy.isAdmin,
    dailyBuildLimit: initialPolicy.dailyBuildLimit,
    buildsUsedToday: 0,
    buildsRemainingToday: initialPolicy.dailyBuildLimit,
    maxTargetOdds: initialPolicy.maxTargetOdds,
    allowedStyles: initialPolicy.allowedStyles,
    bestPriceComparison: initialPolicy.bestPriceComparison,
  });

  const [result, setResult] = useState<SlipBuildResponse | null>(null);
  const [abComparison, setAbComparison] = useState<SlipAbComparisonSummary | null>(null);
  const [selectionMode, setSelectionMode] = useState<SlipSelectionMode>('auto');
  const [selectedLegOption, setSelectedLegOption] = useState<number | null>(null);
  const [activeVariantTab, setActiveVariantTab] = useState<SlipVariantKey>('safest');
  const [isBuilding, setIsBuilding] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [savedSlipIds, setSavedSlipIds] = useState<Set<string>>(new Set());
  const [trackedSlipSigs, setTrackedSlipSigs] = useState<Set<string>>(new Set());
  const [trackingSlipSig, setTrackingSlipSig] = useState<string | null>(null);
  const [trackFeedback, setTrackFeedback] = useState<string | null>(null);
  const [manualLegs, setManualLegs] = useState<StoredManualSlipLeg[]>([]);

  const effectiveMaxLegs =
    exactLegs ?? maxLegsOverride ?? getMaxLegsForTargetOdds(targetOdds, undefined, riskLevel);

  useEffect(() => {
    const saved = getStoredSavedSlips();
    setSavedSlipIds(new Set(saved.map((s) => s.slipId)));
    setManualLegs(getStoredManualSlipLegs());

    const syncManual = () => {
      setManualLegs(getStoredManualSlipLegs());
    };
    window.addEventListener('focus', syncManual);
    window.addEventListener('storage', syncManual);

    if (typeof window !== 'undefined') {
      const rawParam = new URLSearchParams(window.location.search).get('targetOdds');
      if (rawParam) {
        const parsed = parseTargetInput(rawParam);
        if (Number.isFinite(parsed) && parsed > 0) {
          const clamped = Math.max(
            SLIP_BUILDER_GLOBAL_BOUNDS.minTargetOdds,
            Math.min(SLIP_BUILDER_GLOBAL_BOUNDS.maxTargetOdds, parsed)
          );
          const matchedChip = TARGET_CHIPS.find((c) => Math.abs(c - clamped) < 0.005);
          if (matchedChip !== undefined) {
            setIsCustomTarget(false);
            setTargetOdds(matchedChip);
            setCustomTargetInput(formatCustomInputDisplay(matchedChip));
          } else {
            const rounded = Math.round(clamped * 100) / 100;
            setIsCustomTarget(true);
            setTargetOdds(rounded);
            setCustomTargetInput(formatCustomInputDisplay(rounded));
          }
        }
      }
    }

    return () => {
      window.removeEventListener('focus', syncManual);
      window.removeEventListener('storage', syncManual);
    };
  }, []);

  const loadInitialContext = useCallback(async () => {
    try {
      const [quotaRes, compAllRes] = await Promise.all([
        cachedFetchJson<{ quota?: any; abComparison?: SlipAbComparisonSummary }>(
          '/api/v1/slips/build',
          { ttlMs: 15_000 }
        ),
        cachedFetchJson<{
          data?: Array<{ id?: string; sport?: string; fixtureCount?: number }>;
          groupedByCountry?: CountryCompetitionGroup[];
        }>(`/api/v1/competitions?sport=all&day=${day}`, { ttlMs: 120_000 }),
      ]);

      if (quotaRes.ok && quotaRes.data?.quota) {
        setQuota(quotaRes.data.quota);
      }
      if (quotaRes.ok && quotaRes.data?.abComparison) {
        setAbComparison(quotaRes.data.abComparison);
      }
      if (compAllRes.ok && compAllRes.data) {
        if (Array.isArray(compAllRes.data.groupedByCountry)) {
          setCompetitionGroups(compAllRes.data.groupedByCountry);
        }
        if (Array.isArray(compAllRes.data.data)) {
          const bbCount = compAllRes.data.data
            .filter((c) => c.sport === 'basketball' || c.id === 'comp_nba')
            .reduce((sum, c) => sum + (Number(c.fixtureCount) || 0), 0);
          setBasketballUpcomingCount(bbCount);
        }
      }
    } catch {
      // Non-fatal
    }
  }, [day]);

  useEffect(() => {
    if (!isHydrated || hasSyncedGlobalSportRef.current) return;
    hasSyncedGlobalSportRef.current = true;
    const nextSport: SlipSportFilter =
      globalSport === 'basketball' ? 'basketball' : globalSport === 'all' ? 'all' : 'football';
    setSport(nextSport);
  }, [isHydrated, globalSport]);

  useEffect(() => {
    loadInitialContext();
  }, [loadInitialContext]);

  useEffect(() => {
    if (sport !== 'basketball' || basketballUpcomingCount > 0) {
      setBasketballNextGameDate(null);
      return;
    }
    let cancelled = false;
    cachedFetchJson<{ nextGameDate?: string | null }>(
      `/api/v1/fixtures?sport=basketball&day=${day}&limit=1`,
      { ttlMs: 120_000 }
    )
      .then((res) => {
        if (!cancelled && res.ok && res.data?.nextGameDate) {
          setBasketballNextGameDate(res.data.nextGameDate);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [sport, day, basketballUpcomingCount]);

  const handleSelectChip = (val: number) => {
    setIsCustomTarget(false);
    setTargetOdds(val);
    setCustomTargetInput(formatCustomInputDisplay(val));
    if (val >= 10 && day === 'today') {
      setDay('next_3_days');
      setDayAutoNote(
        `Defaulted to Next 3 days for ${formatOddsNumber(val)} odds target so the builder has enough eligible matches.`
      );
    }
    setErrorMessage(null);
  };

  const handleOpenCustomTarget = () => {
    setIsCustomTarget(true);
    setCustomTargetInput(formatCustomInputDisplay(targetOdds));
    setErrorMessage(null);
    requestAnimationFrame(() => {
      customInputRef.current?.focus();
      customInputRef.current?.select();
    });
  };

  const handleCustomTargetChange = (raw: string) => {
    const allowedChars = raw.replace(/[^0-9.,]/g, '');
    setCustomTargetInput(allowedChars);
    const parsed = parseTargetInput(allowedChars);
    if (Number.isFinite(parsed)) {
      setTargetOdds(parsed);
    }
    setErrorMessage(null);
  };

  const handleCustomTargetBlur = () => {
    const parsed = parseTargetInput(customTargetInput);
    if (Number.isFinite(parsed)) {
      const clamped = Math.max(
        SLIP_BUILDER_GLOBAL_BOUNDS.minTargetOdds,
        Math.min(SLIP_BUILDER_GLOBAL_BOUNDS.maxTargetOdds, parsed)
      );
      setTargetOdds(clamped);
      setCustomTargetInput(formatCustomInputDisplay(clamped));
    }
  };

  const scrollResultsIntoView = () => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });
  };

  const [errorIsTierRestriction, setErrorIsTierRestriction] = useState(false);

  const handleBuild = async (overrides?: {
    oddsBasis?: SlipOddsBasis;
    selectionMode?: SlipSelectionMode;
    targetOdds?: number;
    day?: SlipDayFilter;
    exactLegs?: number | null;
    maxLegs?: number | null;
    includeLowerTier?: boolean;
    dayAutoNote?: string | null;
  }) => {
    const activeOddsBasis = overrides?.oddsBasis ?? oddsBasis;
    if (overrides?.oddsBasis && overrides.oddsBasis !== oddsBasis) {
      setOddsBasis(overrides.oddsBasis);
    }
    const activeSelectionMode = overrides?.selectionMode ?? selectionMode;
    if (overrides?.selectionMode && overrides.selectionMode !== selectionMode) {
      setSelectionMode(overrides.selectionMode);
    }
    const activeDay = overrides?.day ?? day;
    if (overrides?.day && overrides.day !== day) {
      setDay(overrides.day);
    }
    const activeExactLegs =
      overrides && 'exactLegs' in overrides ? overrides.exactLegs ?? null : exactLegs;
    if (overrides && 'exactLegs' in overrides) {
      setExactLegs(activeExactLegs);
    }
    const activeIncludeLowerTier =
      overrides && 'includeLowerTier' in overrides
        ? Boolean(overrides.includeLowerTier)
        : includeLowerTier;
    if (overrides && 'includeLowerTier' in overrides) {
      setIncludeLowerTier(activeIncludeLowerTier);
    }
    if (overrides && 'dayAutoNote' in overrides) {
      setDayAutoNote(overrides.dayAutoNote ?? null);
    } else if (overrides?.day) {
      setDayAutoNote(null);
    }

    setErrorMessage(null);
    setErrorIsTierRestriction(false);
    const parsedTarget =
      typeof overrides?.targetOdds === 'number'
        ? overrides.targetOdds
        : isCustomTarget
        ? parseTargetInput(customTargetInput)
        : Number(targetOdds);
    if (typeof overrides?.targetOdds === 'number') {
      setTargetOdds(overrides.targetOdds);
      setCustomTargetInput(formatCustomInputDisplay(overrides.targetOdds));
    }
    if (
      !Number.isFinite(parsedTarget) ||
      parsedTarget < SLIP_BUILDER_GLOBAL_BOUNDS.minTargetOdds ||
      parsedTarget > SLIP_BUILDER_GLOBAL_BOUNDS.maxTargetOdds
    ) {
      setErrorMessage(
        `Enter target odds between ${SLIP_BUILDER_GLOBAL_BOUNDS.minTargetOdds.toFixed(
          1
        )} and ${SLIP_BUILDER_GLOBAL_BOUNDS.maxTargetOdds.toLocaleString('en-US')}.`
      );
      return;
    }

    const requestMaxLegs =
      activeExactLegs ??
      (overrides && 'maxLegs' in overrides && typeof overrides.maxLegs === 'number'
        ? overrides.maxLegs
        : maxLegsOverride) ??
      getMaxLegsForTargetOdds(parsedTarget, undefined, riskLevel);

    setSelectedLegOption(null);
    setActiveVariantTab('safest');
    setTrackFeedback(null);
    setIsFormCollapsed(true);
    setIsBuilding(true);
    scrollResultsIntoView();

    let res: Response;
    try {
      res = await fetch('/api/v1/slips/build', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetOdds: parsedTarget,
          day: activeDay,
          sport,
          competitionIds: selectedCompetitionIds,
          markets: selectedMarkets,
          maxLegs: requestMaxLegs,
          exactLegs: activeExactLegs,
          includeLowerTier: activeIncludeLowerTier,
          style: riskLevel,
          riskLevel,
          minTier,
          oddsBasis: activeOddsBasis,
          selectionMode: activeSelectionMode,
        }),
      });
    } catch {
      setIsBuilding(false);
      setErrorMessage('Network error while building slips. Please try again.');
      return;
    }

    try {
      const rawText = await res.text();
      let json: any = null;
      if (rawText) {
        try {
          json = JSON.parse(rawText);
        } catch {
          json = null;
        }
      }

      if (!res.ok) {
        setResult(null);
        const serverCode = typeof json?.code === 'string' ? json.code : '';
        const isTier403 =
          res.status === 403 &&
          !quota.isAdmin &&
          Boolean(json?.tierRestricted || serverCode.startsWith('TIER_'));
        setErrorIsTierRestriction(isTier403);

        if (res.status === 408 || res.status === 504 || serverCode === 'TIMEOUT') {
          setErrorMessage(
            json?.error || 'Taking too long, try a smaller target or fewer legs'
          );
        } else if (!json) {
          setErrorMessage('Something went wrong on our side, try again');
        } else if (res.status >= 500) {
          setErrorMessage(
            cleanDisplayText(json?.error || 'Something went wrong on our side, try again')
          );
        } else {
          setErrorMessage(
            cleanDisplayText(json?.error || 'Something went wrong on our side, try again')
          );
        }
        return;
      }

      if (!json || typeof json !== 'object') {
        setResult(null);
        setErrorMessage('Something went wrong on our side, try again');
        return;
      }

      const data = json as SlipBuildResponse;
      if (data.dayAutoExpandedFrom && data.request?.day && data.request.day !== activeDay) {
        setDay(data.request.day);
        setDayAutoNote(
          `Switched from Today to Next 3 days because Today could not reach ${formatOddsNumber(parsedTarget)} odds.`
        );
      }
      setResult(data);
      const firstAvailVariant = data.variantSlips?.find((v) => v.slip)?.variant ?? 'safest';
      setActiveVariantTab(firstAvailVariant);
      if (data.quota) setQuota(data.quota);
      if (data.abComparison) setAbComparison(data.abComparison);
      scrollResultsIntoView();
    } catch {
      setResult(null);
      setErrorMessage('Something went wrong on our side, try again');
    } finally {
      setIsBuilding(false);
    }
  };

  const getSlipLegSig = (slip: BuiltSlip): string =>
    slip.legs
      .map((l) => `${l.matchId}:${l.marketCode}`)
      .sort()
      .join('|');

  const getAlternativesForSlip = (slip: BuiltSlip): SlipCandidateLeg[] => {
    const map = result?.fixtureAlternatives;
    if (!map) return [];
    const out: SlipCandidateLeg[] = [];
    const seenIds = new Set<string>();
    for (const l of slip.legs) {
      if (seenIds.has(l.matchId)) continue;
      seenIds.add(l.matchId);
      const alts = map[l.matchId];
      if (Array.isArray(alts)) {
        out.push(...alts);
      }
    }
    return out;
  };

  const handleTrackSlip = async (slip: BuiltSlip) => {
    const sig = getSlipLegSig(slip);
    if (trackedSlipSigs.has(sig) || trackingSlipSig) return;
    setTrackingSlipSig(sig);
    setTrackFeedback(null);
    try {
      const res = await fetch('/api/v1/slips/record', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slip,
          oddsBasis: result?.request.oddsBasis ?? oddsBasis,
        }),
      });
      if (res.ok) {
        const json = await res.json();
        setTrackedSlipSigs((prev) => {
          const next = new Set(prev);
          next.add(sig);
          return next;
        });
        bustClientFetchCache('/api/v1/slips/record');
        setTrackFeedback(
          json?.alreadyTracked
            ? 'Already in your Slip record (duplicate skipped).'
            : 'Saved to your Slip record and will settle automatically from final scores.'
        );
      } else {
        setTrackFeedback('Could not track slip right now. Please try again.');
      }
    } catch {
      setTrackFeedback('Could not track slip right now. Please try again.');
    } finally {
      setTrackingSlipSig(null);
    }
  };

  const handleSlipUpdated = (updatedSlip: BuiltSlip, previousSlipId?: string) => {
    const matchTargetId = previousSlipId || updatedSlip.slipId;
    setResult((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        slips: prev.slips.map((s) => (s.slipId === matchTargetId ? updatedSlip : s)),
        variantSlips: prev.variantSlips?.map((v) =>
          (v.slip && v.slip.slipId === matchTargetId) ||
          (updatedSlip.variant && v.variant === updatedSlip.variant)
            ? { ...v, slip: updatedSlip }
            : v
        ),
        bestByLegCount: prev.bestByLegCount?.map((opt) =>
          opt.slip && opt.slip.slipId === matchTargetId ? { ...opt, slip: updatedSlip } : opt
        ),
      };
    });
  };

  const handleToggleSaveSlip = (slip: BuiltSlip) => {
    if (savedSlipIds.has(slip.slipId)) {
      const updated = removeSavedSlipFromStorage(slip.slipId);
      setSavedSlipIds(new Set(updated.map((s) => s.slipId)));
      return;
    }

    const toStore: StoredSavedSlip = {
      slipId: slip.slipId,
      savedAt: new Date().toISOString(),
      targetOdds: slip.targetOdds,
      style: slip.style,
      combinedOdds: slip.combinedOdds,
      combinedProbability: slip.combinedProbability,
      estimatedHitChancePct: slip.estimatedHitChancePct,
      includesModelFairOdds: slip.includesModelFairOdds,
      honestNotice: slip.honestNotice,
      legs: slip.legs.map((l) => ({
        matchId: l.matchId,
        sport: l.sport,
        matchLabel: l.matchLabel,
        competitionName: l.competitionName,
        kickoffTime: l.kickoffTime,
        marketCode: l.marketCode,
        marketName: l.marketName,
        line: l.line ?? null,
        selection: l.selection,
        decimalOdds: l.decimalOdds,
        oddsSourceType: l.oddsSourceType,
        bookmakerName: l.bookmakerName,
        priceAgeLabel: l.priceAgeLabel,
        calibratedProbability: l.calibratedProbability,
        confidenceTier: l.confidenceTier,
        isTopPick: l.isTopPick,
        isAlternate: l.isAlternate,
        alternateReason: l.alternateReason ?? null,
        isSpeculative: l.isSpeculative,
        isExperimental: l.isExperimental,
        passedBacktest: l.passedBacktest,
        oneLineWhy: l.oneLineWhy,
      })),
    };
    const updated = saveSlipToStorage(toStore);
    setSavedSlipIds(new Set(updated.map((s) => s.slipId)));
  };

  const quotaText =
    quota.dailyBuildLimit === null
      ? 'Unlimited builds'
      : `${quota.buildsRemainingToday ?? 0} of ${quota.dailyBuildLimit} builds left today`;

  const activeFiltersCount =
    selectedCompetitionIds.length + selectedMarkets.length + (minTier === 'HIGH' ? 1 : 0);
  const hasModifiedOptions =
    maxLegsOverride !== null ||
    exactLegs !== null ||
    includeLowerTier ||
    oddsBasis !== 'real' ||
    minTier !== 'MEDIUM';
  const targetLockedByTier = !quota.isAdmin && targetOdds > quota.maxTargetOdds + 1e-6;

  const formatDayLabel = (d: SlipDayFilter) =>
    d === 'next_3_days' ? 'Next 3 days' : d === 'tomorrow' ? 'Tomorrow' : 'Today';
  const dayLabel = formatDayLabel(day);
  const sportLabel =
    sport === 'basketball' ? 'Basketball' : sport === 'all' ? 'Both sports' : 'Football';
  const activeRiskRule = SLIP_RISK_RULES[riskLevel] ?? SLIP_RISK_RULES.safe;
  const riskLabel = activeRiskRule.label;
  const summaryLabel = `Target ${formatOddsNumber(
    targetOdds
  )} \u00b7 ${dayLabel} \u00b7 ${sportLabel} \u00b7 ${riskLabel}`;

  const competitionNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const grp of competitionGroups) {
      for (const comp of grp.competitions) {
        map.set(comp.id.toLowerCase(), cleanDisplayText(comp.name));
      }
    }
    return map;
  }, [competitionGroups]);

  const activeFilterChips = useMemo(() => {
    const req = result?.request;
    const d = req?.day ?? day;
    const sp = req?.sport ?? sport;
    const comps = req?.competitionIds ?? selectedCompetitionIds;
    const mkts = req?.markets ?? selectedMarkets;
    const mt = req?.minTier ?? minTier;
    const rl = req?.riskLevel ?? riskLevel;
    const ob = req?.oddsBasis ?? oddsBasis;
    const ml = req?.maxLegs ?? effectiveMaxLegs;

    const chips: Array<{ key: string; label: string }> = [
      { key: 'day', label: `Day: ${formatDayLabel(d)}` },
      {
        key: 'sport',
        label: `Sport: ${
          sp === 'basketball' ? 'Basketball' : sp === 'all' ? 'Both' : 'Football'
        }`,
      },
      {
        key: 'risk',
        label: `Risk: ${SLIP_RISK_RULES[rl]?.label ?? 'Lower risk'}`,
      },
      {
        key: 'tier',
        label: `Tier: ${
          includeLowerTier
            ? 'Includes lower tier'
            : mt === 'HIGH'
            ? 'High only'
            : 'Medium+'
        }`,
      },
      {
        key: 'basis',
        label: `Prices: ${ob === 'model_fair' ? 'Include model fair odds' : 'Real prices only'}`,
      },
      {
        key: 'legs',
        label: exactLegs !== null ? `Exact legs: ${exactLegs}` : `Max legs: ${ml}`,
      },
    ];

    if (comps.length > 0) {
      const names = comps
        .slice(0, 2)
        .map((id) => competitionNameMap.get(id.toLowerCase()) || id.toUpperCase());
      const extra = comps.length > 2 ? ` +${comps.length - 2}` : '';
      chips.push({ key: 'leagues', label: `Leagues: ${names.join(', ')}${extra}` });
    } else {
      chips.push({ key: 'leagues', label: 'Leagues: All' });
    }

    if (mkts.length > 0) {
      const mLabels = mkts
        .slice(0, 2)
        .map((k) => SLIP_MARKET_OPTIONS.find((o) => o.key === k)?.label || k);
      const extra = mkts.length > 2 ? ` +${mkts.length - 2}` : '';
      chips.push({ key: 'markets', label: `Markets: ${mLabels.join(', ')}${extra}` });
    } else {
      chips.push({ key: 'markets', label: 'Markets: All eligible' });
    }

    return chips;
  }, [
    result?.request,
    day,
    sport,
    selectedCompetitionIds,
    selectedMarkets,
    minTier,
    riskLevel,
    oddsBasis,
    effectiveMaxLegs,
    exactLegs,
    includeLowerTier,
    competitionNameMap,
  ]);

  const realPricesTooFew =
    result?.request.oddsBasis === 'real' &&
    (result.diagnostics.realPricedMatches ?? 0) < 2;

  const pricedMetricLabel =
    result?.request.oddsBasis === 'real' ? 'Games priced' : 'Games qualified';
  const pricedMetricCount =
    result?.request.oddsBasis === 'real'
      ? result.diagnostics.realPricedMatches ?? 0
      : result?.diagnostics.qualifiedMatches ?? 0;

  return (
    <div className="space-y-3 py-1">
      {/* Page Title */}
      <div className="flex items-start justify-between gap-2.5 pt-0.5">
        <div className="space-y-0.5 min-w-0">
          <h1 className="font-display text-[22px] sm:text-[24px] font-bold leading-[1.15] text-[var(--text)] tracking-[-0.02em] flex items-center gap-2">
            <Layers className="w-5 h-5 text-[var(--accent)] shrink-0" />
            <span>Slip builder</span>
          </h1>
          <p className="text-[12px] text-[var(--text-2)] leading-[1.35]">
            Build multi leg combinations from calibrated upcoming picks within a target odds band.
          </p>
        </div>

        <Link
          href="/performance"
          className="inline-flex items-center gap-1 min-h-[38px] px-2.5 rounded-[10px] bg-[var(--surface)] border border-[var(--line)] text-[11.5px] font-semibold text-[var(--text-2)] hover:text-[var(--text)] shrink-0 whitespace-nowrap"
        >
          <span>Slip record</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>

      {!initialPolicy.enabled && (
        <div
          data-testid="slips-pro-lock"
          className="rounded-[18px] p-4 sm:p-5 bg-[var(--surface)] border border-[var(--accent)]/40 space-y-3"
        >
          <div className="flex items-start gap-3">
            <Lock className="w-5 h-5 text-[var(--accent)] shrink-0 mt-0.5" />
            <div className="space-y-1.5 min-w-0">
              <h2 className="font-display text-[16px] font-bold text-[var(--text)]">
                Pro plan required
              </h2>
              <p className="text-[12.5px] text-[var(--text-2)] leading-[1.5]">
                Slip builder with Daily best is available on Pro and Premium plans.
              </p>
              <button
                type="button"
                onClick={() => setUpgradeSheetOpen(true)}
                className="min-h-[44px] px-4 rounded-[12px] bg-[var(--accent-fill)] text-[var(--accent-ink)] text-[13px] font-bold inline-flex items-center gap-2 touch-press"
              >
                <span>Upgrade to Pro</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Manual legs sent from Market finder */}
      {manualLegs.length > 0 && (
        <section
          aria-label="Manual legs"
          className="bg-[var(--surface)] border border-[var(--accent)]/40 rounded-[18px] p-3.5 space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                <span className="text-[13px] font-bold text-[var(--text)]">
                  Manual legs ({manualLegs.length})
                </span>
                <span className="px-2 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-[10.5px] font-semibold">
                  From Market finder
                </span>
              </div>
              <p className="text-[11px] text-[var(--text-2)] tabular-nums">
                {(() => {
                  const jointProb = manualLegs.reduce(
                    (acc, l) => acc * Math.max(0.01, Math.min(0.99, l.calibratedProbability)),
                    1
                  );
                  const priced = manualLegs.filter(
                    (l) => typeof l.decimalOdds === 'number' && Number.isFinite(l.decimalOdds) && (l.decimalOdds ?? 0) > 1
                  );
                  const combinedPricedOdds =
                    priced.length === manualLegs.length
                      ? priced.reduce((acc, l) => acc * (l.decimalOdds || 1), 1)
                      : null;
                  return combinedPricedOdds !== null
                    ? `Combined stored odds ${formatOddsNumber(combinedPricedOdds)} · Joint hit ${(jointProb * 100).toFixed(1)}%`
                    : `Joint model hit ${(jointProb * 100).toFixed(1)}% (${priced.length} of ${manualLegs.length} priced)`;
                })()}
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <Link
                href={sport !== 'football' ? `/markets?sport=${sport}` : '/markets'}
                className="min-h-[38px] px-2.5 rounded-[10px] border border-[var(--line)] bg-[var(--surface-2)] text-[11.5px] font-semibold text-[var(--text)] hover:bg-[var(--bg)] inline-flex items-center whitespace-nowrap"
              >
                Add more
              </Link>
              <button
                type="button"
                onClick={() => {
                  clearManualSlipLegs();
                  setManualLegs([]);
                }}
                className="min-h-[38px] px-2.5 rounded-[10px] border border-[var(--line)] bg-[var(--surface-2)] text-[11.5px] font-semibold text-[var(--text-2)] hover:text-[var(--danger)] inline-flex items-center gap-1 whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear</span>
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            {manualLegs.map((leg) => (
              <div
                key={`${leg.matchId}_${leg.marketCode}`}
                className="rounded-[12px] bg-[var(--surface-2)] border border-[var(--line)] p-2.5 flex items-start justify-between gap-2.5"
              >
                <div className="min-w-0 space-y-0.5">
                  <Link
                    href={`/matches/${leg.matchId}`}
                    className="text-[12.5px] font-semibold text-[var(--text)] hover:text-[var(--accent)] truncate block"
                  >
                    {cleanDisplayText(leg.matchLabel)}
                  </Link>
                  <div className="text-[11.5px] text-[var(--accent)] font-semibold">
                    {cleanDisplayText(leg.selection)} · {(leg.calibratedProbability * 100).toFixed(1)}%
                    {typeof leg.decimalOdds === 'number' && Number.isFinite(leg.decimalOdds)
                      ? ` · ${leg.decimalOdds.toFixed(2)} (${cleanDisplayText(leg.bookmakerName || 'Bookmaker')})`
                      : ' · probability only'}
                  </div>
                  <div className="text-[10.5px] text-[var(--text-3)] truncate">
                    {cleanDisplayText(leg.competitionName)}
                    {leg.priceAgeLabel ? ` · ${cleanDisplayText(leg.priceAgeLabel)}` : ''}
                  </div>
                </div>

                <button
                  type="button"
                  aria-label={`Remove ${cleanDisplayText(leg.matchLabel)}`}
                  onClick={() => {
                    const updated = removeManualSlipLeg(leg.matchId, leg.marketCode);
                    setManualLegs(updated);
                  }}
                  className="min-w-[36px] min-h-[36px] rounded-[9px] border border-[var(--line)] bg-[var(--surface)] text-[var(--text-2)] hover:text-[var(--danger)] flex items-center justify-center shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Collapsed Sticky One-Line Summary Bar OR Form */}
      {isFormCollapsed ? (
        <div className="sticky top-[calc(var(--app-header-offset,calc(56px+env(safe-area-inset-top,0px)))+var(--sport-bar-offset,0px))] z-20 -mx-1 px-1 py-1 bg-[var(--bg)]/95 backdrop-blur-md">
          <button
            type="button"
            onClick={() => setIsFormCollapsed(false)}
            aria-label="Edit slip builder parameters"
            className="w-full h-[38px] px-2.5 rounded-[12px] bg-[var(--surface)] border border-[var(--line)] shadow-sm flex items-center justify-between gap-2 text-left touch-press min-w-0"
          >
            <span className="min-w-0 flex-1 text-[11.5px] sm:text-[12px] font-semibold text-[var(--text)] truncate whitespace-nowrap tabular-nums">
              {summaryLabel}
            </span>
            <span className="inline-flex items-center gap-1 px-2.5 h-[26px] rounded-[7px] bg-[var(--surface-2)] border border-[var(--line)] text-[11px] font-semibold text-[var(--accent)] shrink-0 whitespace-nowrap">
              <Pencil className="w-3 h-3 shrink-0" />
              <span>Edit</span>
            </span>
          </button>
        </div>
      ) : (
        <section
          aria-label="Slip Builder parameters"
          className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-3 space-y-2.5"
        >
          {/* Target Odds: 2 .. 10,000 + Custom */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11.5px] font-semibold text-[var(--text)]">
                Target odds ({targetOdds >= 50 ? '\u00b15% where possible' : '\u00b115%'}) &middot;{' '}
                {exactLegs !== null
                  ? `exact ${exactLegs} ${exactLegs === 1 ? 'leg' : 'legs'}`
                  : `Auto 1\u2013${effectiveMaxLegs} legs`}
              </span>
              <span className="text-[11px] font-medium text-[var(--accent)] tabular-nums whitespace-nowrap">
                {cleanDisplayText(quotaText)}
              </span>
            </div>

            <div className="grid grid-cols-4 sm:grid-cols-6 gap-1.5">
              {TARGET_CHIPS.map((val) => {
                const locked = !quota.isAdmin && val > quota.maxTargetOdds + 1e-6;
                const active = !isCustomTarget && Math.abs(targetOdds - val) < 0.01;
                return (
                  <button
                    key={val}
                    type="button"
                    onClick={() => handleSelectChip(val)}
                    className={`min-h-[36px] px-1.5 rounded-[10px] text-[12px] font-bold tabular-nums border flex items-center justify-center gap-0.5 whitespace-nowrap transition-colors touch-press ${
                      active
                        ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]'
                        : 'bg-[var(--surface-2)] border-[var(--line)] text-[var(--text)] hover:bg-[var(--bg)]'
                    }`}
                  >
                    <span>{formatTargetChip(val)}</span>
                    {locked && <Lock className="w-2.5 h-2.5 text-[var(--medium)] shrink-0" />}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={handleOpenCustomTarget}
                className={`min-h-[36px] px-1.5 rounded-[10px] text-[12px] font-semibold border flex items-center justify-center whitespace-nowrap transition-colors touch-press ${
                  isCustomTarget
                    ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]'
                    : 'bg-[var(--surface-2)] border-[var(--line)] text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
              >
                <span>Custom</span>
              </button>
            </div>

            {isCustomTarget && (
              <div className="flex items-center gap-2 pt-0.5">
                <label
                  htmlFor="custom-target-odds"
                  className="text-[11.5px] font-medium text-[var(--text-2)] whitespace-nowrap"
                >
                  Custom target
                </label>
                <input
                  ref={customInputRef}
                  id="custom-target-odds"
                  type="text"
                  inputMode="decimal"
                  value={customTargetInput}
                  onChange={(e) => handleCustomTargetChange(e.target.value)}
                  onBlur={handleCustomTargetBlur}
                  aria-label="Custom target odds"
                  className="w-32 min-h-[36px] px-2.5 rounded-[10px] bg-[var(--surface-2)] border border-[var(--line)] text-[13px] font-bold text-[var(--text)] tabular-nums focus:outline-none focus:border-[var(--accent)]"
                  placeholder="1.5 to 10,000"
                />
                <span className="text-[11px] text-[var(--text-3)]">1.5 to 10,000</span>
              </div>
            )}

            {targetLockedByTier && (
              <div className="rounded-[10px] px-2.5 py-1.5 bg-[var(--medium-soft)] border border-[var(--medium)]/35 flex items-center justify-between gap-2 text-[11px]">
                <span className="text-[var(--text)]">
                  Your plan supports targets up to {quota.maxTargetOdds.toLocaleString('en-US')} odds.
                </span>
                <Link
                  href="/pricing"
                  className="font-bold text-[var(--accent)] hover:underline shrink-0"
                >
                  Upgrade
                </Link>
              </div>
            )}
          </div>

          {/* Day, Risk Level & Sport */}
          <div className="grid grid-cols-1 md:grid-cols-[0.85fr_1.35fr_1.15fr] gap-1.5">
            {/* Day */}
            <div
              role="group"
              aria-label="Match day"
              className="grid grid-cols-3 gap-0.5 bg-[var(--surface-2)] p-0.5 rounded-[10px] border border-[var(--line)]"
            >
              {(['today', 'tomorrow', 'next_3_days'] as SlipDayFilter[]).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => {
                    setDay(d);
                    setDayAutoNote(null);
                  }}
                  className={`min-h-[34px] rounded-[8px] text-[11px] font-semibold whitespace-nowrap px-1 transition-colors ${
                    day === d
                      ? 'bg-[var(--surface)] text-[var(--accent)] shadow-sm'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                >
                  {d === 'today' ? 'Today' : d === 'tomorrow' ? 'Tomorrow' : 'Next 3d'}
                </button>
              ))}
            </div>

            {/* Risk Level: Safe (default), Balanced, Bold */}
            <div
              role="group"
              aria-label="Risk level"
              className="grid grid-cols-3 gap-0.5 bg-[var(--surface-2)] p-0.5 rounded-[10px] border border-[var(--line)]"
            >
              {(['safe', 'balanced', 'bold'] as SlipRiskLevel[]).map((rl) => {
                const allowed = quota.isAdmin || quota.allowedStyles.includes(rl);
                const rule = SLIP_RISK_RULES[rl] ?? SLIP_RISK_RULES.safe;
                return (
                  <button
                    key={rl}
                    type="button"
                    onClick={() => setRiskLevel(rl)}
                    title={rule.description}
                    className={`min-h-[34px] rounded-[8px] text-[11.5px] font-semibold whitespace-nowrap px-1 transition-colors flex items-center justify-center gap-1 ${
                      riskLevel === rl
                        ? 'bg-[var(--surface)] text-[var(--accent)] shadow-sm'
                        : 'text-[var(--text-2)] hover:text-[var(--text)]'
                    }`}
                  >
                    <span>{rule.label}</span>
                    {!allowed && <Lock className="w-2.5 h-2.5 text-[var(--medium)] shrink-0" />}
                  </button>
                );
              })}
            </div>

            {/* Sport */}
            <div
              role="group"
              aria-label="Sport filter"
              className="grid grid-cols-3 gap-0.5 bg-[var(--surface-2)] p-0.5 rounded-[10px] border border-[var(--line)]"
            >
              {(
                [
                  { id: 'football', label: 'Football' },
                  { id: 'basketball', label: 'Basketball' },
                  { id: 'all', label: 'Both' },
                ] as Array<{ id: SlipSportFilter; label: string }>
              ).map((sp) => (
                <button
                  key={sp.id}
                  type="button"
                  onClick={() => {
                    hasSyncedGlobalSportRef.current = true;
                    setSport(sp.id);
                    setGlobalSport(sp.id);
                    setSelectedCompetitionIds([]);
                    setSelectedMarkets([]);
                  }}
                  className={`min-h-[34px] rounded-[8px] text-[11.5px] font-semibold whitespace-nowrap px-1.5 transition-colors ${
                    sport === sp.id
                      ? 'bg-[var(--surface)] text-[var(--accent)] shadow-sm'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                >
                  {sp.label}
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-[12px] bg-[var(--surface-2)] border border-[var(--line)] p-2.5 space-y-1.5">
            <div className="text-[11px] text-[var(--text-2)] leading-[1.4]">
              <span className="font-semibold text-[var(--text)]">
                {activeRiskRule.label}:
              </span>{' '}
              {cleanDisplayText(activeRiskRule.description)}.{' '}
              <span className="text-[var(--text-3)]">
                Honest ceiling: {cleanDisplayText(formatTargetOddsCeilingText(targetOdds))}.
              </span>
            </div>

            {result?.modeExpectations && result.modeExpectations.length > 0 && (
              <div className="grid grid-cols-3 gap-1.5 pt-0.5">
                {result.modeExpectations.map((m) => (
                  <div
                    key={m.riskLevel}
                    className={`rounded-[8px] px-2 py-1 border text-[10.5px] ${
                      m.riskLevel === riskLevel
                        ? 'bg-[var(--surface)] border-[var(--accent)]/45 text-[var(--text)]'
                        : 'bg-[var(--bg)]/50 border-[var(--line)] text-[var(--text-2)]'
                    }`}
                  >
                    <div className="font-semibold flex items-center justify-between gap-1">
                      <span>{m.label}</span>
                      <span className="tabular-nums text-[var(--text-3)]">
                        {m.minLegProbPct}%+
                      </span>
                    </div>
                    <div className="tabular-nums text-[10px] text-[var(--text-2)]">
                      {m.predictedHitChancePct !== null
                        ? `Pred ${m.predictedHitChancePct.toFixed(1)}%`
                        : 'No band match'}{' '}
                      &middot; max {m.maxLegs}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="text-[10.5px] text-[var(--text-3)]">
              Lower risk and Balanced use 72%+ recommended Medium or High picks; Risky unlocks 50%+ Low tier, Speculative and Goal runs.
            </div>
          </div>

          {/* Options toggle + Leagues & markets sheet trigger */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-expanded={optionsOpen}
              onClick={() => setOptionsOpen((prev) => !prev)}
              className={`min-h-[40px] px-3 rounded-[10px] border text-[12px] font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors touch-press ${
                optionsOpen || hasModifiedOptions
                  ? 'bg-[var(--accent-soft)] border-[var(--accent)]/50 text-[var(--accent)]'
                  : 'bg-[var(--surface-2)] border-[var(--line)] text-[var(--text)] hover:bg-[var(--bg)]'
              }`}
            >
              <span>Options</span>
              {hasModifiedOptions && !optionsOpen && (
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)]" aria-hidden="true" />
              )}
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform ${optionsOpen ? 'rotate-180' : ''}`}
              />
            </button>

            <button
              type="button"
              onClick={() => setFiltersOpen(true)}
              className="flex-1 min-h-[40px] px-3 rounded-[10px] bg-[var(--surface-2)] border border-[var(--line)] text-[12px] font-semibold text-[var(--text)] hover:bg-[var(--bg)] flex items-center justify-center gap-1.5 whitespace-nowrap touch-press"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
              <span>
                Leagues, markets &amp; tier{activeFiltersCount > 0 ? ` (${activeFiltersCount})` : ''}
              </span>
            </button>
          </div>

          {/* Collapsible Options Panel */}
          {optionsOpen && (
            <div className="rounded-[12px] bg-[var(--surface-2)] border border-[var(--line)] p-2.5 space-y-2.5">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11.5px] font-semibold text-[var(--text-2)] whitespace-nowrap">
                    Legs
                  </span>
                  <span className="text-[11px] text-[var(--text-3)]">
                    {exactLegs !== null
                      ? `Exact ${exactLegs} ${exactLegs === 1 ? 'leg' : 'legs'}`
                      : `Auto (1\u2013${effectiveMaxLegs} legs)`}
                  </span>
                </div>
                <div className="flex items-center gap-1 flex-wrap">
                  <button
                    type="button"
                    onClick={() => {
                      setExactLegs(null);
                      setMaxLegsOverride(null);
                    }}
                    className={`h-8 px-2.5 rounded-[8px] text-[11.5px] font-bold transition-colors ${
                      exactLegs === null && maxLegsOverride === null
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent-border)]'
                        : 'bg-[var(--surface)] text-[var(--text-2)] border border-[var(--line)] hover:text-[var(--text)]'
                    }`}
                  >
                    Auto
                  </button>
                  {MAX_LEGS_PRESETS.map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => {
                        setExactLegs(n);
                        setMaxLegsOverride(n);
                      }}
                      className={`w-8 h-8 rounded-[8px] text-[12px] font-bold tabular-nums transition-colors ${
                        exactLegs === n
                          ? 'bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent-border)]'
                          : 'bg-[var(--surface)] text-[var(--text-2)] border border-[var(--line)] hover:text-[var(--text)]'
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1 bg-[var(--surface)] p-0.5 rounded-[10px] border border-[var(--line)]">
                <button
                  type="button"
                  onClick={() => setMinTier('MEDIUM')}
                  className={`min-h-[34px] rounded-[8px] text-[11px] font-semibold px-1.5 whitespace-nowrap transition-colors ${
                    minTier === 'MEDIUM'
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                >
                  Medium &amp; High tiers
                </button>
                <button
                  type="button"
                  onClick={() => setMinTier('HIGH')}
                  className={`min-h-[34px] rounded-[8px] text-[11px] font-semibold px-1.5 whitespace-nowrap transition-colors ${
                    minTier === 'HIGH'
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                >
                  High tier only
                </button>
              </div>

              <div className="grid grid-cols-2 gap-1 bg-[var(--surface)] p-0.5 rounded-[10px] border border-[var(--line)]">
                <button
                  type="button"
                  onClick={() => setOddsBasis('real')}
                  className={`min-h-[34px] rounded-[8px] text-[11px] font-semibold px-1.5 whitespace-nowrap transition-colors ${
                    oddsBasis === 'real'
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                >
                  Real prices only
                </button>
                <button
                  type="button"
                  onClick={() => setOddsBasis('model_fair')}
                  className={`min-h-[34px] rounded-[8px] text-[11px] font-semibold px-1.5 whitespace-nowrap transition-colors ${
                    oddsBasis === 'model_fair'
                      ? 'bg-[var(--medium-soft)] text-[var(--medium)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                >
                  Include model fair odds
                </button>
              </div>
            </div>
          )}

          {/* Full-width Standalone CTA */}
          <button
            type="button"
            onClick={() => handleBuild()}
            disabled={isBuilding}
            className="w-full h-[48px] px-4 rounded-[12px] bg-[var(--accent-fill)] hover:opacity-95 disabled:opacity-60 text-[var(--accent-ink)] text-[14px] font-bold flex items-center justify-center gap-1.5 whitespace-nowrap touch-press"
          >
            <Sparkles className="w-4 h-4 shrink-0" />
            <span className="whitespace-nowrap">{isBuilding ? 'Building...' : 'Build slip'}</span>
          </button>

          {basketballUpcomingCount > 0 && sport === 'football' && (
            <div className="text-[11px] text-[var(--text-3)] flex items-center gap-1.5 leading-[1.3]">
              <Info className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
              <span>
                {basketballUpcomingCount} basketball matchups available under Basketball or Both.
              </span>
            </div>
          )}

          {sport === 'basketball' && basketballUpcomingCount === 0 && (
            <div className="rounded-[12px] px-3 py-2 bg-[var(--medium-soft)] border border-[var(--medium)]/30 text-[11.5px] text-[var(--text)] flex items-center justify-between gap-2 flex-wrap">
              <span>
                {day === 'today'
                  ? basketballNextGameDate
                    ? `No basketball games today. Next games on ${basketballNextGameDate}.`
                    : 'No basketball games today.'
                  : 'No basketball games for this day.'}
              </span>
              {day === 'today' && (
                <button
                  type="button"
                  onClick={() => setDay('tomorrow')}
                  className="font-semibold text-[var(--accent)] hover:underline whitespace-nowrap"
                >
                  Check tomorrow
                </button>
              )}
            </div>
          )}
        </section>
      )}

      {/* Error / Tier Guard Notice */}
      {errorMessage && (
        <div className="rounded-[16px] p-3.5 bg-[var(--medium-soft)] border border-[var(--medium)]/40 flex items-start justify-between gap-3">
          <div className="flex items-start gap-2 text-[12.5px] text-[var(--text)]">
            <AlertTriangle className="w-4 h-4 text-[var(--medium)] shrink-0 mt-0.5" />
            <span className="leading-[1.45]">{cleanDisplayText(errorMessage)}</span>
          </div>
          {errorIsTierRestriction && !quota.isAdmin && (
            <Link
              href="/pricing"
              className="min-h-[38px] px-3 rounded-[10px] bg-[var(--surface)] border border-[var(--line)] text-[12px] font-bold text-[var(--accent)] flex items-center shrink-0 whitespace-nowrap"
            >
              View plans
            </Link>
          )}
        </div>
      )}

      {/* Results Area */}
      <section
        ref={resultsRef}
        aria-label="Slip results"
        className={`space-y-3 scroll-mt-[calc(var(--app-header-offset,calc(56px+env(safe-area-inset-top,0px)))+54px)] ${
          isFormCollapsed ? 'pt-2' : ''
        }`}
        style={{ paddingBottom: 'calc(24px + env(safe-area-inset-bottom, 0px))' }}
      >
        {/* Active Filter Chips above results */}
        {(result || isBuilding) && (
          <div
            aria-label="Active filters"
            className="flex flex-wrap items-center gap-1.5 px-0.5"
          >
            {activeFilterChips.map((chip) => (
              <span
                key={chip.key}
                className="px-2 py-0.5 rounded-[7px] text-[10.5px] font-medium bg-[var(--surface-2)] border border-[var(--line)] text-[var(--text-2)]"
              >
                {chip.label}
              </span>
            ))}
          </div>
        )}

        {isBuilding ? (
          <LoadCountdown
            active={isBuilding}
            storageKey="slipBuild"
            title="Searching calibrated slate and stored prices..."
            defaultEstimateMs={9000}
          />
        ) : result ? (
          result.slips.length > 0 ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-[11.5px] text-[var(--text-2)] px-1 flex-wrap gap-2">
                <span>
                  Showing {result.slips.length} distinct{' '}
                  {result.slips.length === 1 ? 'slip' : 'slips'} from{' '}
                  {result.diagnostics.qualifiedMatches} qualified{' '}
                  {result.diagnostics.qualifiedMatches === 1 ? 'match' : 'matches'} (
                  {result.diagnostics.eligibleAfterRiskAndTier ?? result.diagnostics.candidateLegs} eligible legs)
                </span>
                {isAdmin && result.diagnostics.phaseMs && (
                  <span className="w-full text-[var(--text-3)] tabular-nums">
                    Server time {(result.diagnostics.phaseMs.total / 1000).toFixed(1)}s: setup{' '}
                    {(result.diagnostics.phaseMs.beforeCandidates / 1000).toFixed(1)}s, games{' '}
                    {(result.diagnostics.phaseMs.candidates / 1000).toFixed(1)}s, lookup{' '}
                    {(result.diagnostics.phaseMs.abLookup / 1000).toFixed(1)}s, search{' '}
                    {(result.diagnostics.phaseMs.search / 1000).toFixed(1)}s
                  </span>
                )}
                {result.quota.bestPriceComparison && (
                  <span className="text-[var(--accent)] font-semibold">
                    Best stored bookmaker prices enabled
                  </span>
                )}
              </div>

              {result.abGate && (
                <div className="rounded-[12px] px-3 py-2 bg-[var(--surface)] border border-[var(--line)] flex items-center justify-between gap-2 flex-wrap text-[11.5px]">
                  <div className="flex items-center gap-2 flex-wrap min-w-0">
                    <span
                      className={`px-2 py-0.5 rounded-[6px] text-[10px] font-bold border whitespace-nowrap ${
                        result.abGate.passesGate
                          ? 'bg-[var(--accent-soft)] border-[var(--accent)]/40 text-[var(--accent)]'
                          : 'bg-[var(--medium-soft)] border-[var(--medium)]/40 text-[var(--medium)]'
                      }`}
                    >
                      {result.abGate.servedVariant === 'control'
                        ? 'Fixtures picks'
                        : result.abGate.passesGate
                        ? 'Builder (proven)'
                        : 'Builder (not yet proven better)'}
                    </span>
                    <span className="text-[var(--text-2)]">
                      {result.abGate.servedVariant === 'control'
                        ? 'Showing only the Fixtures headline picks.'
                        : result.abGate.passesGate
                        ? `Band ${result.abGate.bandLabel} (${result.abGate.sampleSize} settled): Builder picks beat Fixtures picks.`
                        : `Chosen from all qualified markets for the best hit chance at your odds. Not yet proven better than Fixtures picks (${result.abGate.sampleSize} of 30 settled in band ${result.abGate.bandLabel}).`}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      handleBuild({
                        selectionMode:
                          result.abGate?.servedVariant === 'control' ? 'auto' : 'fixtures',
                      })
                    }
                    className="text-[11px] font-semibold text-[var(--accent)] hover:underline whitespace-nowrap shrink-0"
                  >
                    {result.abGate.servedVariant === 'control'
                      ? 'Use Builder picks'
                      : 'Use Fixtures picks only'}
                  </button>
                </div>
              )}

              {dayAutoNote && (
                <div className="rounded-[12px] p-3 bg-[var(--accent-soft)] border border-[var(--accent-border)] flex items-start gap-2 text-[12px] text-[var(--text)]">
                  <Info className="w-4 h-4 text-[var(--accent)] shrink-0 mt-0.5" />
                  <span>{cleanDisplayText(dayAutoNote)}</span>
                </div>
              )}

              {(result.lockedCount ?? 0) > 0 && typeof result.freeVisibleLimit === 'number' && (
                <div
                  data-testid="free-plan-banner"
                  className="rounded-[12px] px-3.5 py-2.5 bg-[var(--surface)] border border-[var(--line)] flex flex-wrap items-center justify-between gap-2 text-[12px]"
                >
                  <span className="flex items-center gap-2 text-[var(--text-2)]">
                    <Lock className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" aria-hidden="true" />
                    <span>
                      Free plan: showing{' '}
                      <strong className="text-[var(--text)] tabular-nums">
                        {result.freeVisibleLimit}
                      </strong>{' '}
                      of{' '}
                      <strong className="text-[var(--text)] tabular-nums">
                        {result.freeTotalGames ?? result.slips.length}
                      </strong>{' '}
                      predictions today.
                    </span>
                  </span>
                  <Link
                    href="/pricing"
                    className="min-h-[34px] px-3 rounded-[9px] bg-[var(--accent-fill)] text-[var(--accent-ink)] text-[11.5px] font-bold inline-flex items-center shrink-0 hover:opacity-95"
                  >
                    Upgrade to unlock
                  </Link>
                </div>
              )}

              {(result.noticeMessage || result.emptyMessage) && (
                <div className="rounded-[12px] p-3 bg-[var(--medium-soft)] border border-[var(--line)] flex items-start gap-2 text-[12px] text-[var(--text)]">
                  <Info className="w-4 h-4 text-[var(--medium)] shrink-0 mt-0.5" />
                  <span>{cleanDisplayText(result.noticeMessage || result.emptyMessage || '')}</span>
                </div>
              )}

              {(result.cannotReachTarget || result.diagnostics.maxReachableMessage || result.slips.some((s) => s.isClosestFallback)) && (
                <div className="rounded-[14px] p-3.5 bg-[var(--medium-soft)] border border-[var(--line)] space-y-2.5 text-[12px] text-[var(--text)]">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-[var(--medium)] shrink-0 mt-0.5" />
                    <span className="leading-[1.45]">
                      {cleanDisplayText(
                        result.diagnostics.maxReachableMessage ||
                          `Not enough games to reach ${formatOddsNumber(result.request.targetOdds)} odds with ${
                            result.diagnostics.eligibleAfterRiskAndTier ?? result.diagnostics.candidateLegs
                          } eligible legs.`
                      )}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {typeof result.diagnostics.maxReachableOdds === 'number' &&
                      result.diagnostics.maxReachableOdds < result.request.targetOdds &&
                      result.diagnostics.maxReachableOdds >= SLIP_BUILDER_GLOBAL_BOUNDS.minTargetOdds && (
                        <button
                          type="button"
                          onClick={() =>
                            handleBuild({
                              targetOdds: Number(result.diagnostics.maxReachableOdds),
                            })
                          }
                          disabled={isBuilding}
                          className="min-h-[38px] px-3 rounded-[10px] bg-[var(--accent-fill)] text-[var(--accent-ink)] text-[11.5px] font-bold whitespace-nowrap touch-press"
                        >
                          Use {formatOddsNumber(result.diagnostics.maxReachableOdds)} instead
                        </button>
                      )}
                    {day !== 'next_3_days' && (
                      <button
                        type="button"
                        onClick={() =>
                          handleBuild({
                            day: day === 'today' ? 'next_3_days' : 'tomorrow',
                            dayAutoNote:
                              day === 'today'
                                ? `Switched to Next 3 days to widen the pool for ${formatOddsNumber(
                                    result.request.targetOdds
                                  )} odds.`
                                : null,
                          })
                        }
                        disabled={isBuilding}
                        className="min-h-[38px] px-3 rounded-[10px] bg-[var(--surface)] border border-[var(--line)] text-[var(--text)] text-[11.5px] font-semibold whitespace-nowrap touch-press"
                      >
                        Try tomorrow / next 3 days
                      </button>
                    )}
                    {!includeLowerTier && (
                      <button
                        type="button"
                        onClick={() => handleBuild({ includeLowerTier: true })}
                        disabled={isBuilding}
                        className="min-h-[38px] px-3 rounded-[10px] bg-[var(--surface)] border border-[var(--line)] text-[var(--text)] text-[11.5px] font-semibold whitespace-nowrap touch-press"
                      >
                        Include more legs (lower confidence tier, labelled)
                      </button>
                    )}
                  </div>
                </div>
              )}

              {result.bandTradeoffText && (
                <div className="rounded-[12px] px-3 py-2 bg-[var(--surface)] border border-[var(--line)] flex items-center justify-between gap-2 flex-wrap text-[12px]">
                  <span className="font-semibold text-[var(--text-2)]">Leg trade off</span>
                  <span className="font-bold text-[var(--accent)] tabular-nums">
                    {cleanDisplayText(result.bandTradeoffText)}
                  </span>
                </div>
              )}

              {result.bestByLegCount && result.bestByLegCount.length > 0 && (
                <div className="rounded-[16px] bg-[var(--surface)] border border-[var(--line)] p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-[12px] font-bold text-[var(--text)]">
                      Best combinations for target {formatOddsNumber(result.request.targetOdds)}
                    </span>
                    {selectedLegOption !== null && (
                      <button
                        type="button"
                        onClick={() => setSelectedLegOption(null)}
                        className="text-[11px] font-semibold text-[var(--accent)] hover:underline"
                      >
                        Show all ranked slips
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                    {result.bestByLegCount.map((opt: SlipLegCountOption) => {
                      const active = selectedLegOption === opt.legsCount;
                      const avail = Boolean(opt.slip);
                      return (
                        <button
                          key={opt.legsCount}
                          type="button"
                          disabled={!avail}
                          onClick={() => avail && setSelectedLegOption(opt.legsCount)}
                          className={`rounded-[10px] p-2 text-left border transition-colors ${
                            active
                              ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--text)]'
                              : opt.isBest && avail
                              ? 'bg-[var(--surface-2)] border-[var(--accent)]/60 text-[var(--text)]'
                              : avail
                              ? 'bg-[var(--surface-2)] border-[var(--line)] text-[var(--text)] hover:bg-[var(--bg)]'
                              : 'bg-[var(--bg)]/40 border-[var(--line)] text-[var(--text-3)] opacity-75'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-[11.5px] font-bold">
                              {opt.legsCount} {opt.legsCount === 1 ? 'leg' : 'legs'}
                            </span>
                            {opt.isBest && (
                              <span className="px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-[var(--accent-fill)] text-[var(--accent-ink)]">
                                Best
                              </span>
                            )}
                          </div>
                          {opt.slip ? (
                            <div className="mt-1 space-y-0.5 tabular-nums">
                              <div className="text-[13px] font-bold text-[var(--text)]">
                                {formatOddsNumber(opt.slip.combinedOdds)} odds
                              </div>
                              <div className="text-[10.5px] text-[var(--accent)] font-semibold">
                                Hit {opt.slip.estimatedHitChancePct.toFixed(1)}%
                              </div>
                            </div>
                          ) : (
                            <div className="mt-1 text-[10px] leading-[1.3] text-[var(--text-3)]">
                              {cleanDisplayText(opt.reasonIfUnavailable || 'Unavailable')}
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 3 Slip Variant Tabs: Safest | Balanced | Max odds */}
              {selectedLegOption === null &&
                result.variantSlips &&
                result.variantSlips.length > 0 && (
                  <div className="space-y-2">
                    <div
                      role="tablist"
                      aria-label="Slip options for target"
                      className="grid grid-cols-3 gap-1.5 bg-[var(--surface-2)] p-1 rounded-[14px] border border-[var(--line)]"
                    >
                      {result.variantSlips.map((tab) => {
                        const isActive = activeVariantTab === tab.variant;
                        return (
                          <button
                            key={tab.variant}
                            role="tab"
                            type="button"
                            aria-selected={isActive}
                            onClick={() => setActiveVariantTab(tab.variant)}
                            className={`rounded-[10px] px-2.5 py-2 text-left transition-colors border ${
                              isActive
                                ? 'bg-[var(--surface)] border-[var(--accent)]/45 shadow-sm'
                                : 'border-transparent hover:bg-[var(--surface)]/50'
                            }`}
                          >
                            <div
                              className={`text-[12px] font-bold ${
                                isActive ? 'text-[var(--accent)]' : 'text-[var(--text)]'
                              }`}
                            >
                              {cleanDisplayText(tab.label)}
                            </div>
                            {tab.slip ? (
                              <div className="text-[10.5px] tabular-nums text-[var(--text-2)] mt-0.5">
                                {formatOddsNumber(tab.slip.combinedOdds)} ·{' '}
                                {tab.slip.estimatedHitChancePct.toFixed(
                                  tab.slip.estimatedHitChancePct < 1 ? 2 : 1
                                )}
                                %
                              </div>
                            ) : (
                              <div className="text-[10px] text-[var(--text-3)] mt-0.5">
                                Unavailable
                              </div>
                            )}
                          </button>
                        );
                      })}
                    </div>

                    {trackFeedback && (
                      <div className="rounded-[12px] px-3 py-2 bg-[var(--accent-soft)] border border-[var(--accent)]/35 flex items-center justify-between gap-2 text-[11.5px] text-[var(--text)]">
                        <span>{cleanDisplayText(trackFeedback)}</span>
                        <Link
                          href="/performance"
                          className="font-bold text-[var(--accent)] hover:underline shrink-0"
                        >
                          View Record
                        </Link>
                      </div>
                    )}
                  </div>
                )}

              {(() => {
                if (
                  selectedLegOption === null &&
                  result.variantSlips &&
                  result.variantSlips.length > 0
                ) {
                  const activeTabEntry =
                    result.variantSlips.find((v) => v.variant === activeVariantTab) ||
                    result.variantSlips[0];
                  if (!activeTabEntry?.slip) {
                    return (
                      <div className="rounded-[16px] border border-[var(--line)] bg-[var(--surface)] p-4 text-[12.5px] text-[var(--text-2)]">
                        {cleanDisplayText(
                          activeTabEntry?.unavailableReason ||
                            'No combination available for this option.'
                        )}
                      </div>
                    );
                  }
                  const activeSlip = activeTabEntry.slip;
                  if (activeSlip.predictionLocked) {
                    return (
                      <div
                        key={`locked_${activeSlip.slipId}_${activeTabEntry.variant}`}
                        data-testid="locked-slip-card"
                        className="rounded-[16px] bg-[var(--surface)] border border-[var(--line)] p-4 space-y-3"
                      >
                        <div className="space-y-1">
                          {Array.isArray(activeSlip.legs) &&
                            activeSlip.legs.map((leg, i) => (
                              <div
                                key={`${leg.matchId || i}`}
                                className="flex items-center justify-between gap-2 text-[12px] text-[var(--text)]"
                              >
                                <span className="truncate font-semibold">{cleanDisplayText(leg.matchLabel || '')}</span>
                                <span className="text-[11px] text-[var(--text-3)] shrink-0">
                                  {cleanDisplayText(leg.competitionName || '')}
                                </span>
                              </div>
                            ))}
                        </div>
                        <div className="relative rounded-[12px] bg-[var(--surface-2)] border border-dashed border-[var(--border-strong)] p-3.5 space-y-2.5 overflow-hidden">
                          <div aria-hidden="true" className="space-y-2 blur-[5px] opacity-45 select-none pointer-events-none">
                            <div className="flex items-center justify-between gap-2">
                              <span className="h-3.5 w-28 rounded bg-[var(--text-3)]/40" />
                              <span className="h-3.5 w-10 rounded bg-[var(--accent)]/40" />
                            </div>
                            <div className="w-full h-1.5 rounded-full bg-[var(--surface)] overflow-hidden">
                              <div className="h-full w-3/5 rounded-full bg-[var(--accent-fill)]" />
                            </div>
                          </div>
                          <div className="flex items-center justify-between gap-3 pt-0.5">
                            <div className="flex items-center gap-2 min-w-0">
                              <Lock className="w-4 h-4 text-[var(--accent)] shrink-0" aria-hidden="true" />
                              <span className="text-[12.5px] font-semibold text-[var(--text)]">
                                {activeSlip.lockedLabel || 'Upgrade to unlock'}
                              </span>
                            </div>
                            <Link
                              href="/pricing"
                              className="min-h-[38px] px-3.5 rounded-[10px] bg-[var(--accent-fill)] text-[var(--accent-ink)] text-[12px] font-bold inline-flex items-center shrink-0 hover:opacity-95"
                            >
                              Upgrade to unlock
                            </Link>
                          </div>
                        </div>
                      </div>
                    );
                  }
                  const activeSig = getSlipLegSig(activeSlip);
                  return (
                    <SlipCard
                      key={`${activeSlip.slipId}_${activeTabEntry.variant}`}
                      slip={activeSlip}
                      bestPriceComparison={result.quota.bestPriceComparison}
                      isSaved={savedSlipIds.has(activeSlip.slipId)}
                      onSaveSlip={handleToggleSaveSlip}
                      isTracked={trackedSlipSigs.has(activeSig)}
                      isTracking={trackingSlipSig === activeSig}
                      onTrackSlip={handleTrackSlip}
                      fixtureAlternatives={getAlternativesForSlip(activeSlip)}
                      boldCandidates={result.boldCandidates || []}
                      calibrationRows={result.calibrationTableSummary?.byLegCount}
                      onUpdateSlip={handleSlipUpdated}
                    />
                  );
                }

                const list =
                  selectedLegOption !== null
                    ? result.bestByLegCount
                        ?.filter((o) => o.legsCount === selectedLegOption && o.slip)
                        .map((o) => o.slip as BuiltSlip) ?? result.slips
                    : result.slips;

                return list.map((slip) => {
                  if (slip.predictionLocked) {
                    return (
                      <div
                        key={`locked_${slip.slipId}`}
                        data-testid="locked-slip-card"
                        className="rounded-[16px] bg-[var(--surface)] border border-[var(--line)] p-4 space-y-3"
                      >
                        <div className="space-y-1">
                          {Array.isArray(slip.legs) &&
                            slip.legs.map((leg, i) => (
                              <div
                                key={`${leg.matchId || i}`}
                                className="flex items-center justify-between gap-2 text-[12px] text-[var(--text)]"
                              >
                                <span className="truncate font-semibold">{cleanDisplayText(leg.matchLabel || '')}</span>
                                <span className="text-[11px] text-[var(--text-3)] shrink-0">
                                  {cleanDisplayText(leg.competitionName || '')}
                                </span>
                              </div>
                            ))}
                        </div>
                        <div className="relative rounded-[12px] bg-[var(--surface-2)] border border-dashed border-[var(--border-strong)] p-3.5 space-y-2.5 overflow-hidden">
                          <div aria-hidden="true" className="space-y-2 blur-[5px] opacity-45 select-none pointer-events-none">
                            <div className="flex items-center justify-between gap-2">
                              <span className="h-3.5 w-28 rounded bg-[var(--text-3)]/40" />
                              <span className="h-3.5 w-10 rounded bg-[var(--accent)]/40" />
                            </div>
                            <div className="w-full h-1.5 rounded-full bg-[var(--surface)] overflow-hidden">
                              <div className="h-full w-3/5 rounded-full bg-[var(--accent-fill)]" />
                            </div>
                          </div>
                          <div className="flex items-center justify-between gap-3 pt-0.5">
                            <div className="flex items-center gap-2 min-w-0">
                              <Lock className="w-4 h-4 text-[var(--accent)] shrink-0" aria-hidden="true" />
                              <span className="text-[12.5px] font-semibold text-[var(--text)]">
                                {slip.lockedLabel || 'Upgrade to unlock'}
                              </span>
                            </div>
                            <Link
                              href="/pricing"
                              className="min-h-[38px] px-3.5 rounded-[10px] bg-[var(--accent-fill)] text-[var(--accent-ink)] text-[12px] font-bold inline-flex items-center shrink-0 hover:opacity-95"
                            >
                              Upgrade to unlock
                            </Link>
                          </div>
                        </div>
                      </div>
                    );
                  }
                  const sig = getSlipLegSig(slip);
                  return (
                    <SlipCard
                      key={`${slip.slipId}_${slip.legsCount}`}
                      slip={slip}
                      bestPriceComparison={result.quota.bestPriceComparison}
                      isSaved={savedSlipIds.has(slip.slipId)}
                      onSaveSlip={handleToggleSaveSlip}
                      isTracked={trackedSlipSigs.has(sig)}
                      isTracking={trackingSlipSig === sig}
                      onTrackSlip={handleTrackSlip}
                      fixtureAlternatives={getAlternativesForSlip(slip)}
                      boldCandidates={result.boldCandidates || []}
                      calibrationRows={result.calibrationTableSummary?.byLegCount}
                      onUpdateSlip={handleSlipUpdated}
                    />
                  );
                });
              })()}

              <p className="text-[11px] text-[var(--text-3)] px-1 leading-[1.45]">
                Note: bookmakers cap maximum legs and maximum payouts on large accumulators.
              </p>
            </div>
          ) : (
            <div className="border border-dashed border-[var(--border-strong)] rounded-[18px] bg-[var(--surface)] p-5 text-center space-y-3">
              <div className="w-10 h-10 rounded-[12px] bg-[var(--surface-2)] border border-[var(--line)] mx-auto flex items-center justify-center text-[var(--medium)]">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <h2 className="font-display text-[16px] font-bold text-[var(--text)]">
                {realPricesTooFew
                  ? 'Too few games have live bookmaker prices right now'
                  : typeof result.diagnostics.maxReachableOdds === 'number' &&
                    result.diagnostics.maxReachableOdds >= result.request.targetOdds
                  ? `No safe slip found near ${formatOddsNumber(result.request.targetOdds)} odds`
                  : `Not enough games for ${formatOddsNumber(result.request.targetOdds)} odds`}
              </h2>
              <p className="text-[12.5px] leading-[1.55] text-[var(--text-2)] max-w-md mx-auto">
                {realPricesTooFew
                  ? `Real prices only needs a bookmaker price saved in the last 3 hours for every leg. ${
                      result.diagnostics.realPricedMatches ?? 0
                    } of ${result.diagnostics.upcomingFixtures} upcoming games have one${
                      result.diagnostics.rejectedStalePrices > 0
                        ? ` (${result.diagnostics.rejectedStalePrices} had prices that were too old)`
                        : ''
                    }. Live prices come from a limited free feed, so only some games and markets are covered. You can try again later, or use model fair odds, which are labelled "Fair odds (no live price)".`
                  : cleanDisplayText(
                  result.diagnostics.maxReachableMessage ||
                    result.emptyMessage ||
                    `Eligible legs: ${
                      result.diagnostics.eligibleAfterRiskAndTier ?? result.diagnostics.candidateLegs
                    }${
                      typeof result.diagnostics.maxReachableOdds === 'number'
                        ? `, maximum reachable: ${formatOddsNumber(
                            result.diagnostics.maxReachableOdds
                          )} odds.`
                        : '.'
                    }`
                )}
              </p>

              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                {typeof result.diagnostics.maxReachableOdds === 'number' &&
                  result.diagnostics.maxReachableOdds < result.request.targetOdds &&
                  result.diagnostics.maxReachableOdds >= SLIP_BUILDER_GLOBAL_BOUNDS.minTargetOdds && (
                    <button
                      type="button"
                      onClick={() =>
                        handleBuild({
                          targetOdds: Number(result.diagnostics.maxReachableOdds),
                        })
                      }
                      disabled={isBuilding}
                      className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-4 rounded-[12px] bg-[var(--accent-fill)] text-[var(--accent-ink)] text-[12.5px] font-bold whitespace-nowrap touch-press"
                    >
                      <span>Use {formatOddsNumber(result.diagnostics.maxReachableOdds)} instead</span>
                    </button>
                  )}

                {day !== 'next_3_days' && (
                  <button
                    type="button"
                    onClick={() =>
                      handleBuild({
                        day: day === 'today' ? 'next_3_days' : 'tomorrow',
                        dayAutoNote:
                          day === 'today'
                            ? `Switched to Next 3 days to widen the pool for ${formatOddsNumber(
                                result.request.targetOdds
                              )} odds.`
                            : null,
                      })
                    }
                    disabled={isBuilding}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-4 rounded-[12px] bg-[var(--surface-2)] border border-[var(--line)] text-[var(--text)] text-[12.5px] font-semibold whitespace-nowrap touch-press"
                  >
                    <span>Try tomorrow / next 3 days</span>
                  </button>
                )}

                {!includeLowerTier && (
                  <button
                    type="button"
                    onClick={() => handleBuild({ includeLowerTier: true })}
                    disabled={isBuilding}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-4 rounded-[12px] bg-[var(--surface-2)] border border-[var(--line)] text-[var(--text)] text-[12.5px] font-semibold whitespace-nowrap touch-press"
                  >
                    <span>Include more legs (lower confidence tier, labelled)</span>
                  </button>
                )}

                {(result.diagnostics.canSuggestModelFair ||
                  (result.request.oddsBasis === 'real' &&
                    ((result.diagnostics.modelFairAvailableMatches ?? 0) >= 2 ||
                      realPricesTooFew))) && (
                  <button
                    type="button"
                    onClick={() => handleBuild({ oddsBasis: 'model_fair' })}
                    disabled={isBuilding}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-4 rounded-[12px] bg-[var(--surface-2)] border border-[var(--line)] text-[var(--text)] text-[12.5px] font-semibold whitespace-nowrap touch-press"
                  >
                    <Sparkles className="w-4 h-4 shrink-0 text-[var(--accent)]" />
                    <span>{result.request.oddsBasis === 'real' ? 'Use model fair odds instead' : 'Include model fair odds'}</span>
                  </button>
                )}
              </div>

              <div className="text-[11px] text-[var(--text-3)] pt-1 tabular-nums">
                Upcoming games: {result.diagnostics.upcomingFixtures} &middot; {pricedMetricLabel}:{' '}
                {pricedMetricCount} &middot; Eligible legs:{' '}
                {result.diagnostics.eligibleAfterRiskAndTier ?? result.diagnostics.candidateLegs}
                {result.diagnostics.rejectedStalePrices > 0
                  ? ` \u00b7 ${result.diagnostics.rejectedStalePrices} stale prices rejected`
                  : ''}
              </div>
            </div>
          )
        ) : (
          <div className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-4 space-y-2">
            <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--text)]">
              <ShieldCheck className="w-4 h-4 text-[var(--accent)] shrink-0" />
              <span>Strict pre match quality gates</span>
            </div>
            <p className="text-[12px] leading-[1.5] text-[var(--text-2)]">
              Slip builder maximizes joint hit probability from fresh stored pre kickoff prices (max 3 hours old), selects the best available bookmaker price, uses de margined market probabilities, applies same league day correlation discounts, and never pads weak legs.
            </p>
          </div>
        )}

        {(() => {
          const activeAb = result?.abComparison ?? abComparison;
          const minSample = activeAb?.minSamplePerBand ?? 30;
          const provenBands = (activeAb?.bands ?? []).filter((b) => b.sampleSize >= minSample);
          if (provenBands.length === 0) return null;
          return (
            <section
              aria-label="Builder vs Fixtures hit rate proof"
              className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-4 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h2 className="font-display text-[14px] font-bold text-[var(--text)]">
                  Builder vs Fixtures picks (Last {activeAb?.windowDays ?? 30} days)
                </h2>
                <span className="text-[10.5px] text-[var(--text-3)] tabular-nums">
                  {activeAb?.totalSettledComparisons ?? 0} settled pairs
                </span>
              </div>
              <div className="divide-y divide-[var(--line)] border border-[var(--line)] rounded-[12px] overflow-hidden">
                {provenBands.map((b) => (
                  <div
                    key={b.bandId}
                    className="px-3 py-2.5 bg-[var(--surface-2)]/50 flex items-center justify-between gap-2 flex-wrap text-[11.5px]"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="font-semibold text-[var(--text)] flex items-center gap-2 flex-wrap">
                        <span>Band {b.bandLabel}</span>
                        <span className="text-[10.5px] font-normal text-[var(--text-3)] tabular-nums">
                          {b.sampleSize} slips
                        </span>
                      </div>
                      <div className="text-[11px] text-[var(--text-2)] tabular-nums">
                        Builder {b.builderHitRatePct?.toFixed(1)}% vs Fixtures{' '}
                        {b.controlHitRatePct?.toFixed(1)}%
                        {b.ci90LowerPctPoints !== null && b.ci90UpperPctPoints !== null
                          ? ` · 90% CI [${b.ci90LowerPctPoints >= 0 ? '+' : ''}${b.ci90LowerPctPoints.toFixed(
                              1
                            )}%, ${b.ci90UpperPctPoints >= 0 ? '+' : ''}${b.ci90UpperPctPoints.toFixed(1)}%]`
                          : ''}
                      </div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-[6px] text-[10px] font-bold border whitespace-nowrap ${
                        b.passesGate
                          ? 'bg-[var(--accent-soft)] border-[var(--accent)]/40 text-[var(--accent)]'
                          : 'bg-[var(--medium-soft)] border-[var(--medium)]/40 text-[var(--medium)]'
                      }`}
                    >
                      {b.statusLabel}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          );
        })()}
      </section>

      <SlipFiltersSheet
        isOpen={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        sport={sport}
        competitionGroups={competitionGroups}
        selectedCompetitionIds={selectedCompetitionIds}
        onApplyCompetitionIds={setSelectedCompetitionIds}
        selectedMarkets={selectedMarkets}
        onApplyMarkets={setSelectedMarkets}
        minTier={minTier}
        onApplyMinTier={setMinTier}
      />

      <ChangePlanSheet
        open={upgradeSheetOpen}
        onClose={() => setUpgradeSheetOpen(false)}
        initialFocusPlan="pro"
      />
    </div>
  );
}
