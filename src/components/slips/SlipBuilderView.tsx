'use client';

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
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
  Pencil,
  Trash2,
  X,
} from 'lucide-react';
import LogoLoader, { InlineUpdatingLoader } from '@/components/LogoLoader';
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
  DailyBestResponse,
  SLIP_MARKET_OPTIONS,
  SlipAbComparisonSummary,
  SlipBandRecordCard,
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
import SlipCard, { formatLocalKickoffWithTz } from './SlipCard';
import {
  formatTargetRangeMessage,
  parseTargetOddsInput,
} from '@/lib/slips/targetOddsInput';

const SlipFiltersSheet = dynamic(() => import('./SlipFiltersSheet'), {
  ssr: false,
});

const TARGET_CHIPS = [2, 3, 4, 5, 10, 20, 50, 100, 500, 1000, 10000] as const;
const MAX_LEGS_PRESETS = [1, 2, 3, 4, 5, 6, 8, 10, 15, 20, 25] as const;
const BAND_150_LEGS_PRESETS = [1, 2, 3] as const;

function parseTargetInput(raw: string): number {
  return parseTargetOddsInput(raw);
}

function formatTargetChip(val: number): string {
  return val >= 1000 ? val.toLocaleString('en-US') : String(val);
}

function formatCustomInputDisplay(val: number): string {
  if (!Number.isFinite(val)) return '2';
  if (val >= 100) return Math.round(val).toLocaleString('en-US');
  if (Number.isInteger(val)) return String(val);
  return String(Number(val.toFixed(2)));
}

export default function SlipBuilderView() {
  const { sport: globalSport } = useSport();
  const { user, isAdmin } = useAuth();

  const initialPolicy = useMemo(
    () => getSlipBuilderTierPolicy(user?.tier || 'free', isAdmin),
    [user?.tier, isAdmin]
  );

  const [targetOdds, setTargetOdds] = useState<number>(2);
  const [bandId, setBandId] = useState<'1.50_to_1.55' | '1.55_to_1.60' | null>(null);
  const [isCustomTarget, setIsCustomTarget] = useState<boolean>(false);
  const [customTargetInput, setCustomTargetInput] = useState<string>('2');
  const [day, setDay] = useState<SlipDayFilter>('today');
  const [sport, setSport] = useState<SlipSportFilter>(
    globalSport === 'basketball' ? 'basketball' : globalSport === 'all' ? 'all' : 'football'
  );
  const [selectedCompetitionIds, setSelectedCompetitionIds] = useState<string[]>([]);
  const [selectedMarkets, setSelectedMarkets] = useState<SlipMarketGroupKey[]>([]);
  const [minTier, setMinTier] = useState<SlipMinTierFilter>('MEDIUM');
  const [maxLegsOverride, setMaxLegsOverride] = useState<number | null>(null);
  const [riskLevel, setRiskLevel] = useState<SlipRiskLevel>('safe');
  const [oddsBasis, setOddsBasis] = useState<SlipOddsBasis>('real');

  const [optionsOpen, setOptionsOpen] = useState<boolean>(false);
  const [isFormCollapsed, setIsFormCollapsed] = useState<boolean>(false);
  const [competitionGroups, setCompetitionGroups] = useState<CountryCompetitionGroup[]>([]);
  const [basketballUpcomingCount, setBasketballUpcomingCount] = useState<number>(0);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const customInputRef = useRef<HTMLInputElement | null>(null);
  const bandBarRef = useRef<HTMLDivElement | null>(null);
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
  const [dailyBest, setDailyBest] = useState<DailyBestResponse | null>(null);
  const [dailyBestN, setDailyBestN] = useState<number | null>(null);
  const [dailyBestLoading, setDailyBestLoading] = useState<boolean>(true);
  const [dailyBestBacktestOpen, setDailyBestBacktestOpen] = useState<boolean>(false);
  const [bandRecords, setBandRecords] = useState<SlipBandRecordCard[]>([]);
  const [selectionMode, setSelectionMode] = useState<SlipSelectionMode>('auto');
  const [selectedLegOption, setSelectedLegOption] = useState<1 | 2 | 3 | 4 | null>(null);
  const [activeVariantTab, setActiveVariantTab] = useState<SlipVariantKey>('safest');
  const [isBuilding, setIsBuilding] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [savedSlipIds, setSavedSlipIds] = useState<Set<string>>(new Set());
  const [trackedSlipSigs, setTrackedSlipSigs] = useState<Set<string>>(new Set());
  const [trackingSlipSig, setTrackingSlipSig] = useState<string | null>(null);
  const [trackFeedback, setTrackFeedback] = useState<string | null>(null);
  const [manualLegs, setManualLegs] = useState<StoredManualSlipLeg[]>([]);

  const isBand150 = bandId === '1.50_to_1.55';
  const isBand155 = bandId === '1.55_to_1.60';
  const isLowBand = isBand150 || isBand155;
  const effectiveMaxLegs = isLowBand
    ? Math.min(3, maxLegsOverride ?? 3)
    : maxLegsOverride ?? getMaxLegsForTargetOdds(targetOdds, undefined, riskLevel);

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
      const sp = new URLSearchParams(window.location.search);
      const basisParam = sp.get('oddsBasis');
      if (basisParam === 'model_fair' || basisParam === 'real') {
        setOddsBasis(basisParam);
      }
      const riskParam = sp.get('riskLevel');
      if (riskParam === 'safe' || riskParam === 'balanced' || riskParam === 'bold') {
        setRiskLevel(riskParam);
      }
      const rawParam = sp.get('targetOdds');
      if (rawParam) {
        const parsed = parseTargetInput(rawParam);
        if (Number.isFinite(parsed) && parsed > 0) {
          const clamped = Math.max(
            SLIP_BUILDER_GLOBAL_BOUNDS.minTargetOdds,
            Math.min(SLIP_BUILDER_GLOBAL_BOUNDS.maxTargetOdds, parsed)
          );
          const matchedChip = TARGET_CHIPS.find((c) => Math.abs(c - clamped) < 0.005);
          if (matchedChip !== undefined) {
            setBandId(null);
            setIsCustomTarget(false);
            setTargetOdds(matchedChip);
            setCustomTargetInput(formatCustomInputDisplay(matchedChip));
          } else {
            setBandId(null);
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
    setDailyBestLoading(true);
    try {
      const qs = new URLSearchParams();
      qs.set('sport', sport);
      if (dailyBestN !== null) {
        qs.set('dailyBestN', String(dailyBestN));
      }
      const [quotaRes, compAllRes] = await Promise.all([
        cachedFetchJson<{
          quota?: any;
          abComparison?: SlipAbComparisonSummary;
          dailyBest?: DailyBestResponse;
          bandRecords?: SlipBandRecordCard[];
        }>(`/api/v1/slips/build?${qs.toString()}`, { ttlMs: 15_000 }),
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
      if (quotaRes.ok && quotaRes.data?.dailyBest) {
        setDailyBest(quotaRes.data.dailyBest);
      }
      if (quotaRes.ok && Array.isArray(quotaRes.data?.bandRecords)) {
        setBandRecords(quotaRes.data.bandRecords);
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
    } finally {
      setDailyBestLoading(false);
    }
  }, [day, sport, dailyBestN]);

  useEffect(() => {
    loadInitialContext();
  }, [loadInitialContext]);

  const handleSelectBand150 = () => {
    setBandId('1.50_to_1.55');
    setIsCustomTarget(false);
    setTargetOdds(1.53);
    setCustomTargetInput('1.53');
    setMaxLegsOverride((prev) => (prev !== null && prev <= 3 ? prev : null));
    setErrorMessage(null);
  };

  const handleSelectBand155 = () => {
    setBandId('1.55_to_1.60');
    setIsCustomTarget(false);
    setTargetOdds(1.58);
    setCustomTargetInput('1.58');
    setMaxLegsOverride((prev) => (prev !== null && prev <= 3 ? prev : null));
    setErrorMessage(null);
  };

  const handleSelectChip = (val: number) => {
    setBandId(null);
    setIsCustomTarget(false);
    setTargetOdds(val);
    setCustomTargetInput(formatCustomInputDisplay(val));
    setErrorMessage(null);
  };

  const handleOpenCustomTarget = () => {
    setBandId(null);
    setIsCustomTarget(true);
    setCustomTargetInput(formatCustomInputDisplay(targetOdds));
    setErrorMessage(null);
    requestAnimationFrame(() => {
      customInputRef.current?.focus();
      customInputRef.current?.select();
    });
  };

  const handleCustomTargetChange = (raw: string) => {
    setBandId(null);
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
    if (
      Number.isFinite(parsed) &&
      parsed >= SLIP_BUILDER_GLOBAL_BOUNDS.minTargetOdds &&
      parsed <= SLIP_BUILDER_GLOBAL_BOUNDS.maxTargetOdds
    ) {
      const rounded = Math.round(parsed * 100) / 100;
      setTargetOdds(rounded);
      setCustomTargetInput(formatCustomInputDisplay(rounded));
    }
  };

  const scrollResultsIntoView = () => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const targetEl = bandBarRef.current || resultsRef.current;
        targetEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });
  };

  const [errorIsTierRestriction, setErrorIsTierRestriction] = useState(false);

  const handleBuild = async (overrides?: {
    oddsBasis?: SlipOddsBasis;
    selectionMode?: SlipSelectionMode;
  }) => {
    const activeBandId = bandId;
    const isActiveLowBand =
      activeBandId === '1.50_to_1.55' || activeBandId === '1.55_to_1.60';
    const activeOddsBasis = overrides?.oddsBasis ?? oddsBasis;
    if (overrides?.oddsBasis && overrides.oddsBasis !== oddsBasis) {
      setOddsBasis(overrides.oddsBasis);
    }
    const activeSelectionMode = overrides?.selectionMode ?? selectionMode;
    if (overrides?.selectionMode && overrides.selectionMode !== selectionMode) {
      setSelectionMode(overrides.selectionMode);
    }

    setErrorMessage(null);
    setErrorIsTierRestriction(false);
    const parsedTarget =
      activeBandId === '1.50_to_1.55'
        ? 1.53
        : activeBandId === '1.55_to_1.60'
        ? 1.58
        : isCustomTarget
        ? parseTargetInput(customTargetInput)
        : Number(targetOdds);
    if (
      !isActiveLowBand &&
      (!Number.isFinite(parsedTarget) ||
        parsedTarget < SLIP_BUILDER_GLOBAL_BOUNDS.minTargetOdds ||
        parsedTarget > SLIP_BUILDER_GLOBAL_BOUNDS.maxTargetOdds)
    ) {
      setErrorMessage(formatTargetRangeMessage());
      return;
    }

    const requestMaxLegs = isActiveLowBand
      ? Math.min(3, maxLegsOverride ?? 3)
      : maxLegsOverride ?? getMaxLegsForTargetOdds(parsedTarget, undefined, riskLevel);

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
          bandId: activeBandId,
          day,
          sport,
          competitionIds: selectedCompetitionIds,
          markets: selectedMarkets,
          maxLegs: requestMaxLegs,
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
      setResult(data);
      const firstAvailVariant = data.variantSlips?.find((v) => v.slip)?.variant ?? 'safest';
      setActiveVariantTab(firstAvailVariant);
      if (data.quota) setQuota(data.quota);
      if (data.abComparison) setAbComparison(data.abComparison);
      if (data.dailyBest) setDailyBest(data.dailyBest);
      if (Array.isArray(data.bandRecords)) setBandRecords(data.bandRecords);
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
    if (slip.includesModelFairOdds || slip.isBookable === false) {
      setTrackFeedback('Fair odds slips are not bookable and cannot be recorded.');
      return;
    }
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
    maxLegsOverride !== null || oddsBasis !== 'real' || minTier !== 'MEDIUM';
  const targetLockedByTier = !quota.isAdmin && targetOdds > quota.maxTargetOdds + 1e-6;

  const dayLabel = day === 'tomorrow' ? 'Tomorrow' : 'Today';
  const sportLabel =
    sport === 'basketball' ? 'Basketball' : sport === 'all' ? 'Both sports' : 'Football';
  const lowBandDisplayLabel = isBand150
    ? '1.50–1.55'
    : isBand155
    ? '1.55–1.60'
    : null;
  const summaryLabel = lowBandDisplayLabel
    ? `${lowBandDisplayLabel} \u00b7 ${dayLabel} \u00b7 ${sportLabel}`
    : `Target ${formatOddsNumber(targetOdds)} \u00b7 ${dayLabel} \u00b7 ${sportLabel}`;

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
    const effectiveBandId = req?.bandId ?? (result === null ? bandId : null);
    const bandChipLabel =
      effectiveBandId === '1.50_to_1.55'
        ? '1.50 to 1.55'
        : effectiveBandId === '1.55_to_1.60'
        ? '1.55 to 1.60'
        : null;
    const d = req?.day ?? day;
    const sp = req?.sport ?? sport;
    const comps = req?.competitionIds ?? selectedCompetitionIds;
    const mkts = req?.markets ?? selectedMarkets;
    const mt = req?.minTier ?? minTier;
    const rl = req?.riskLevel ?? riskLevel;
    const ob = req?.oddsBasis ?? oddsBasis;
    const ml = req?.maxLegs ?? effectiveMaxLegs;

    const chips: Array<{ key: string; label: string }> = [
      ...(bandChipLabel ? [{ key: 'band', label: `Band: ${bandChipLabel}` }] : []),
      { key: 'day', label: `Day: ${d === 'tomorrow' ? 'Tomorrow' : 'Today'}` },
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
        label: `Tier: ${mt === 'HIGH' ? 'High only' : 'Medium+'}`,
      },
      {
        key: 'basis',
        label: `Prices: ${ob === 'model_fair' ? 'Fair odds (model)' : 'Real preferred (fair fill)'}`,
      },
      {
        key: 'legs',
        label: `Max legs: ${ml}`,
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
    result,
    bandId,
    day,
    sport,
    selectedCompetitionIds,
    selectedMarkets,
    minTier,
    riskLevel,
    oddsBasis,
    effectiveMaxLegs,
    competitionNameMap,
  ]);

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
                href="/markets"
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

      {/* Daily best picks */}
      <section
        aria-label="Daily best picks"
        className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-3.5 space-y-2.5"
      >
        <div className="flex items-start justify-between gap-2 flex-wrap">
          <div className="space-y-0.5 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="font-display text-[14px] font-bold text-[var(--text)]">
                Daily best
              </h2>
              {dailyBest && (
                <>
                  <span className="px-2 py-0.5 rounded-[7px] bg-[var(--accent-soft)] border border-[var(--accent)]/40 text-[var(--accent)] text-[10.5px] font-bold tabular-nums">
                    Default top {dailyBest.defaultN}
                  </span>
                  {dailyBest.savedToRecord && (
                    <span className="px-2 py-0.5 rounded-[7px] bg-[var(--surface-2)] border border-[var(--line)] text-[var(--text-2)] text-[10.5px] font-semibold">
                      Saved to record
                    </span>
                  )}
                </>
              )}
            </div>
            <p className="text-[11px] text-[var(--text-2)] leading-[1.35]">
              {dailyBest
                ? `Top ${dailyBest.picks.length} of ${dailyBest.totalQualifyingToday} qualifying Medium or High upcoming picks ranked by hit probability, then lift over base rate. Never padded.`
                : 'Top qualifying Medium or High upcoming picks ranked by calibrated probability.'}
            </p>
          </div>

          {dailyBest && dailyBest.backtestRows.length > 0 && (
            <button
              type="button"
              onClick={() => setDailyBestBacktestOpen((prev) => !prev)}
              className="min-h-[32px] px-2.5 rounded-[9px] bg-[var(--surface-2)] border border-[var(--line)] text-[11px] font-semibold text-[var(--accent)] hover:bg-[var(--bg)] inline-flex items-center gap-1 shrink-0"
            >
              <span>{dailyBestBacktestOpen ? 'Hide N backtest' : 'Backtest by N'}</span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform ${
                  dailyBestBacktestOpen ? 'rotate-180' : ''
                }`}
              />
            </button>
          )}
        </div>

        {dailyBest && dailyBest.backtestRows.length > 0 && (
          <div className="flex items-center gap-1 flex-wrap" role="group" aria-label="Daily best list size">
            {dailyBest.backtestRows.map((row) => {
              const active = dailyBest.selectedN === row.n;
              return (
                <button
                  key={row.n}
                  type="button"
                  onClick={() => setDailyBestN(row.n)}
                  className={`min-h-[30px] px-2 rounded-[8px] text-[11px] font-bold tabular-nums border transition-colors ${
                    active
                      ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]'
                      : 'bg-[var(--surface-2)] border-[var(--line)] text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                >
                  Top {row.n}
                  {row.n === dailyBest.defaultN ? ' (Default)' : ''}
                </button>
              );
            })}
          </div>
        )}

        {dailyBest && dailyBestBacktestOpen && dailyBest.backtestRows.length > 0 && (
          <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface-2)]/60 overflow-hidden">
            <div className="px-2.5 py-1.5 border-b border-[var(--line)] flex items-center justify-between gap-2 text-[10.5px] text-[var(--text-2)]">
              <span className="font-semibold text-[var(--text)]">
                Walk forward settled backtest ({cleanDisplayText(dailyBest.oosWindowLabel)})
              </span>
              <span className="tabular-nums">{dailyBest.oosMatchdays} matchdays</span>
            </div>
            <div className="divide-y divide-[var(--line)] text-[11px] tabular-nums">
              {dailyBest.backtestRows.map((row) => (
                <div
                  key={row.n}
                  className={`px-2.5 py-1.5 flex items-center justify-between gap-2 flex-wrap ${
                    row.n === dailyBest.defaultN ? 'bg-[var(--accent-soft)]/30' : ''
                  }`}
                >
                  <span className="font-bold text-[var(--text)]">
                    N = {row.n}
                    {row.n === dailyBest.defaultN ? ' · Default' : ''}
                  </span>
                  <div className="flex items-center gap-2.5 text-[var(--text-2)] flex-wrap">
                    <span className="font-semibold text-[var(--accent)]">
                      {row.hitRatePct !== null ? `${row.hitRatePct.toFixed(1)}%` : 'N/A'}
                    </span>
                    {row.ci90LowerPct !== null && row.ci90UpperPct !== null && (
                      <span>
                        90% CI {row.ci90LowerPct.toFixed(1)}% to {row.ci90UpperPct.toFixed(1)}%
                      </span>
                    )}
                    <span>{row.picksPerDay.toFixed(2)} picks per day</span>
                    <span className="text-[var(--text-3)]">n = {row.settledPicks}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {dailyBestLoading && !dailyBest ? (
          <LogoLoader
            size={56}
            noun="Slips"
            subtitle="Getting today's top picks and slip options."
            onRetry={loadInitialContext}
            className="py-8"
          />
        ) : dailyBest && dailyBest.picks.length > 0 ? (
          <div className="space-y-2">
            {dailyBestLoading && <InlineUpdatingLoader label="Updating top picks..." />}
            <div
              className={`divide-y divide-[var(--line)] border border-[var(--line)] rounded-[12px] overflow-hidden ${
                dailyBestLoading
                  ? 'opacity-50 pointer-events-none transition-opacity duration-150'
                  : 'transition-opacity duration-150'
              }`}
              aria-busy={dailyBestLoading || undefined}
            >
              {dailyBest.picks.map((pick, idx) => (
                <div
                  key={`${pick.matchId}_${pick.marketCode}`}
                  className="px-3 py-2 bg-[var(--surface-2)]/50 flex items-center justify-between gap-2.5"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[11px] font-bold text-[var(--accent)] tabular-nums">
                        #{idx + 1}
                      </span>
                      <Link
                        href={`/matches/${pick.matchId}`}
                        className="text-[12.5px] font-semibold text-[var(--text)] hover:text-[var(--accent)] truncate"
                      >
                        {cleanDisplayText(pick.matchLabel)}
                      </Link>
                      <span
                        className={`px-1.5 py-0.5 rounded-[5px] text-[9.5px] font-bold border ${
                          pick.confidenceTier === 'HIGH'
                            ? 'bg-[var(--accent-soft)] border-[var(--accent)]/40 text-[var(--accent)]'
                            : 'bg-[var(--surface)] border-[var(--line)] text-[var(--text-2)]'
                        }`}
                      >
                        {pick.confidenceTier === 'HIGH' ? 'High' : 'Medium'}
                      </span>
                    </div>
                    <div className="text-[11.5px] font-semibold text-[var(--accent)]">
                      {cleanDisplayText(pick.selection)}{' '}
                      <span className="font-normal text-[var(--text-3)]">
                        ·{' '}
                        {cleanDisplayText(
                          pick.marketGroup === 'match_result'
                            ? 'Match result'
                            : SLIP_MARKET_OPTIONS.find((o) => o.key === pick.marketGroup)?.label ||
                                pick.marketScope ||
                                pick.marketName
                        )}
                      </span>
                    </div>
                    <div className="text-[10.5px] text-[var(--text-3)] truncate">
                      {cleanDisplayText(pick.competitionName)} ·{' '}
                      {formatLocalKickoffWithTz(pick.kickoffTime)}
                      {pick.oddsSourceType === 'real_bookmaker' && pick.decimalOdds !== null
                        ? ` · ${pick.decimalOdds.toFixed(2)} (${cleanDisplayText(
                            pick.bookmakerName || 'Bookmaker'
                          )})`
                        : ''}
                    </div>
                  </div>

                  <div className="text-right shrink-0 space-y-0.5 tabular-nums">
                    <div className="text-[13px] font-bold text-[var(--accent)]">
                      {(pick.calibratedProbability * 100).toFixed(1)}%
                    </div>
                    <div className="text-[10px] text-[var(--text-2)]">
                      +{(pick.liftOverBaseRate * 100).toFixed(1)} pts lift
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="rounded-[10px] bg-[var(--surface-2)] border border-[var(--line)] px-3 py-2.5 text-[11.5px] text-[var(--text-2)]">
            {cleanDisplayText(
              dailyBest?.emptyMessage ||
                '0 picks today, 0 reached Medium or High after the evidence gates.'
            )}
          </div>
        )}
      </section>

      {/* Collapsed Compact One-Line Band Bar (non-covering flow above results) OR Form */}
      {isFormCollapsed ? (
        <div
          ref={bandBarRef}
          className="scroll-mt-[calc(var(--app-header-offset,calc(56px+env(safe-area-inset-top,0px)))+12px)] pb-1"
        >
          <button
            type="button"
            onClick={() => setIsFormCollapsed(false)}
            aria-label="Edit slip builder parameters"
            className="w-full min-h-[40px] px-3 rounded-[12px] bg-[var(--surface)] border border-[var(--line)] shadow-sm flex items-center justify-between gap-2 text-left touch-press min-w-0"
          >
            <span className="min-w-0 text-[12px] font-semibold text-[var(--text)] whitespace-nowrap tabular-nums">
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
          {/* Target Odds: 1.50 to 1.55 band, 2 .. 10,000 + Custom */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11.5px] font-semibold text-[var(--text)]">
                {lowBandDisplayLabel
                  ? `${lowBandDisplayLabel} band · 1 to ${effectiveMaxLegs} legs · real prices preferred`
                  : `Target odds (\u00b18%) \u00b7 up to ${effectiveMaxLegs} legs`}
              </span>
              <span className="text-[11px] font-medium text-[var(--accent)] tabular-nums whitespace-nowrap">
                {cleanDisplayText(quotaText)}
              </span>
            </div>

            <div className="grid grid-cols-4 sm:grid-cols-6 gap-1.5">
              <button
                type="button"
                onClick={handleSelectBand150}
                className={`col-span-2 min-h-[36px] px-2 rounded-[10px] text-[12px] font-bold tabular-nums border flex items-center justify-center whitespace-nowrap transition-colors touch-press ${
                  isBand150
                    ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]'
                    : 'bg-[var(--surface-2)] border-[var(--line)] text-[var(--text)] hover:bg-[var(--bg)]'
                }`}
              >
                <span>1.50 to 1.55</span>
              </button>

              <button
                type="button"
                onClick={handleSelectBand155}
                className={`col-span-2 min-h-[36px] px-2 rounded-[10px] text-[12px] font-bold tabular-nums border flex items-center justify-center whitespace-nowrap transition-colors touch-press ${
                  isBand155
                    ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]'
                    : 'bg-[var(--surface-2)] border-[var(--line)] text-[var(--text)] hover:bg-[var(--bg)]'
                }`}
              >
                <span>1.55 to 1.60</span>
              </button>

              {TARGET_CHIPS.map((val) => {
                const locked = !quota.isAdmin && val > quota.maxTargetOdds + 1e-6;
                const active = !isLowBand && !isCustomTarget && Math.abs(targetOdds - val) < 0.01;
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
                  !isLowBand && isCustomTarget
                    ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]'
                    : 'bg-[var(--surface-2)] border-[var(--line)] text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
              >
                <span>Custom</span>
              </button>
            </div>

            {!isLowBand && isCustomTarget && (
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
                  placeholder="1.50 to 10,000.00"
                />
                <span className="text-[11px] text-[var(--text-3)]">1.50 to 10,000.00</span>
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
              className="grid grid-cols-2 gap-0.5 bg-[var(--surface-2)] p-0.5 rounded-[10px] border border-[var(--line)]"
            >
              {(['today', 'tomorrow'] as SlipDayFilter[]).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDay(d)}
                  className={`min-h-[34px] rounded-[8px] text-[11.5px] font-semibold whitespace-nowrap px-1 transition-colors ${
                    day === d
                      ? 'bg-[var(--surface)] text-[var(--accent)] shadow-sm'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                >
                  {d === 'today' ? 'Today' : 'Tomorrow'}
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
                const rule = SLIP_RISK_RULES[rl];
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
                    setSport(sp.id);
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
            {lowBandDisplayLabel ? (
              <div className="text-[11px] text-[var(--text-2)] leading-[1.4]">
                <span className="font-semibold text-[var(--text)]">{lowBandDisplayLabel} band:</span>{' '}
                1 to 3 legs built from your best eligible picks, preferring stored bookmaker prices and filling missing prices with model fair odds (clearly labelled and never marked bookable).
              </div>
            ) : (
              <>
                <div className="text-[11px] text-[var(--text-2)] leading-[1.4]">
                  <span className="font-semibold text-[var(--text)]">
                    {SLIP_RISK_RULES[riskLevel].label}:
                  </span>{' '}
                  {cleanDisplayText(SLIP_RISK_RULES[riskLevel].description)}.{' '}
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
              </>
            )}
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
                    Max legs
                  </span>
                  <span className="text-[11px] text-[var(--text-3)]">
                    {maxLegsOverride === null
                      ? `Auto (${effectiveMaxLegs} for ${formatOddsNumber(targetOdds)})`
                      : `Up to ${maxLegsOverride} legs`}
                  </span>
                </div>
                <div className="flex items-center gap-1 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setMaxLegsOverride(null)}
                    className={`h-8 px-2.5 rounded-[8px] text-[11.5px] font-bold transition-colors ${
                      maxLegsOverride === null
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent)]/40'
                        : 'bg-[var(--surface)] text-[var(--text-2)] border border-[var(--line)] hover:text-[var(--text)]'
                    }`}
                  >
                    Auto
                  </button>
                  {(isLowBand ? BAND_150_LEGS_PRESETS : MAX_LEGS_PRESETS).map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setMaxLegsOverride(n)}
                      className={`w-8 h-8 rounded-[8px] text-[12px] font-bold tabular-nums transition-colors ${
                        maxLegsOverride === n
                          ? 'bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent)]/40'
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
                  Real prices preferred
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
                  Fair odds (model)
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
        className={`space-y-3 scroll-mt-[calc(var(--app-header-offset,calc(56px+env(safe-area-inset-top,0px)))+64px)] ${
          isFormCollapsed ? 'pt-3' : ''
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

        {isBuilding && !result ? (
          <div className="border border-[var(--line)] rounded-[18px] bg-[var(--surface)]">
            <LogoLoader
              size={56}
              noun="Slips"
              subtitle="Searching calibrated slate and stored prices."
              onRetry={() => handleBuild()}
              className="py-10"
            />
          </div>
        ) : result ? (
          <div className="space-y-3">
            {isBuilding && <InlineUpdatingLoader label="Building slips..." />}
            <div
              className={
                isBuilding
                  ? 'opacity-50 pointer-events-none transition-opacity duration-150'
                  : 'transition-opacity duration-150'
              }
              aria-busy={isBuilding || undefined}
            >
              {result.slips.length > 0 ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-[11.5px] text-[var(--text-2)] px-1 flex-wrap gap-2">
                <span>
                  Showing {result.slips.length} distinct{' '}
                  {result.slips.length === 1 ? 'slip' : 'slips'} from{' '}
                  {result.diagnostics.qualifiedMatches} qualified{' '}
                  {result.diagnostics.qualifiedMatches === 1 ? 'match' : 'matches'} (
                  {result.diagnostics.eligibleAfterRiskAndTier ?? result.diagnostics.candidateLegs} eligible legs)
                </span>
                {result.request.bandId === '1.50_to_1.55' ||
                result.request.bandId === '1.55_to_1.60' ? (
                  <span
                    className={`font-semibold ${
                      result.slips.some((s) => s.isBookable && !s.includesModelFairOdds)
                        ? 'text-[var(--accent)]'
                        : 'text-[var(--medium)]'
                    }`}
                  >
                    {result.request.bandId === '1.55_to_1.60' ? '1.55–1.60' : '1.50–1.55'} ·{' '}
                    {result.slips.some((s) => s.isBookable && !s.includesModelFairOdds)
                      ? 'live prices auto saved to record'
                      : 'fair odds shown'}
                  </span>
                ) : (
                  result.quota.bestPriceComparison && (
                    <span className="text-[var(--accent)] font-semibold">
                      Best stored bookmaker prices enabled
                    </span>
                  )
                )}
              </div>

              {result.abGate && (
                <div className="rounded-[12px] px-3 py-2 bg-[var(--surface)] border border-[var(--line)] flex items-center justify-between gap-2 flex-wrap text-[11.5px]">
                  <div className="flex items-center gap-2 flex-wrap min-w-0">
                    <span
                      className={`px-2 py-0.5 rounded-[6px] text-[10px] font-bold border whitespace-nowrap ${
                        result.abGate.reverted
                          ? 'bg-[var(--medium-soft)] border-[var(--medium)]/40 text-[var(--medium)]'
                          : 'bg-[var(--accent-soft)] border-[var(--accent)]/40 text-[var(--accent)]'
                      }`}
                    >
                      {result.abGate.reverted && result.abGate.servedVariant === 'control'
                        ? 'Reverted: not better in our record'
                        : result.abGate.reverted && result.abGate.servedVariant === 'builder'
                        ? 'Previewing Builder picks'
                        : result.abGate.servedVariant === 'control'
                        ? 'Fixtures picks preview'
                        : result.abGate.statusLabel}
                    </span>
                    <span className="text-[var(--text-2)]">
                      {result.abGate.reverted && result.abGate.servedVariant === 'control'
                        ? `Band ${result.abGate.bandLabel} (${result.abGate.sampleSize} settled): switched back to Fixtures picks.`
                        : result.abGate.reverted && result.abGate.servedVariant === 'builder'
                        ? `Previewing Builder picks for band ${result.abGate.bandLabel} (default reverted to Fixtures picks).`
                        : result.abGate.servedVariant === 'control'
                        ? `Comparing Fixtures picks for band ${result.abGate.bandLabel}.`
                        : `Band ${result.abGate.bandLabel}: choosing best market per fixture across all families.`}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      handleBuild({
                        selectionMode:
                          result.abGate?.servedVariant === 'builder' ? 'fixtures' : 'builder',
                      })
                    }
                    className="text-[11px] font-semibold text-[var(--accent)] hover:underline whitespace-nowrap shrink-0"
                  >
                    {result.abGate.reverted
                      ? result.abGate.servedVariant === 'builder'
                        ? 'Back to Fixtures default'
                        : 'Preview Builder picks'
                      : result.abGate.servedVariant === 'control'
                      ? 'Back to Builder default'
                      : 'Compare Fixtures picks'}
                  </button>
                </div>
              )}

              {(result.noticeMessage || result.emptyMessage) && (
                <div className="rounded-[12px] p-3 bg-[var(--medium-soft)] border border-[var(--medium)]/35 flex items-start gap-2 text-[12px] text-[var(--text)]">
                  <Info className="w-4 h-4 text-[var(--medium)] shrink-0 mt-0.5" />
                  <span>{cleanDisplayText(result.noticeMessage || result.emptyMessage || '')}</span>
                </div>
              )}

              {result.diagnostics.maxReachableMessage &&
                cleanDisplayText(result.diagnostics.maxReachableMessage) !==
                  cleanDisplayText(result.noticeMessage || '') && (
                  <div className="rounded-[12px] p-3 bg-[var(--medium-soft)] border border-[var(--medium)]/35 flex items-start gap-2 text-[12px] text-[var(--text)]">
                    <Info className="w-4 h-4 text-[var(--medium)] shrink-0 mt-0.5" />
                    <span>{cleanDisplayText(result.diagnostics.maxReachableMessage)}</span>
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
                      Best 1, 2, 3 and 4 leg combinations for target {formatOddsNumber(result.request.targetOdds)}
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
                Not available
              </h2>
              <p className="text-[12.5px] leading-[1.55] text-[var(--text-2)] max-w-md mx-auto">
                {result.emptyMessage
                  ? cleanDisplayText(result.emptyMessage)
                  : `No eligible picks match the active filters today (upcoming: ${result.diagnostics.upcomingFixtures}, qualified: ${result.diagnostics.qualifiedMatches}).`}
              </p>

              <div className="text-[11px] text-[var(--text-3)] pt-1 tabular-nums">
                Upcoming games: {result.diagnostics.upcomingFixtures} &middot; {pricedMetricLabel}:{' '}
                {pricedMetricCount} &middot; Eligible legs:{' '}
                {result.diagnostics.eligibleAfterRiskAndTier ?? result.diagnostics.candidateLegs}
              </div>
            </div>
          )}
            </div>
          </div>
        ) : (
          <div className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-4 space-y-2">
            <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--text)]">
              <ShieldCheck className="w-4 h-4 text-[var(--accent)] shrink-0" />
              <span>Strict pre match quality gates</span>
            </div>
            <p className="text-[12px] leading-[1.5] text-[var(--text-2)]">
              Slip builder maximizes joint hit probability from stored pre kickoff prices (fresh within 6 hours; older prices marked stale) and fills any unpriced legs with clearly labelled model fair odds. Applies same league day correlation discounts and never pads weak legs.
            </p>
          </div>
        )}

        {(() => {
          const activeBandRecords = result?.bandRecords ?? bandRecords;
          const visibleBands = activeBandRecords.filter((b) => !b.hiddenSmallSample && b.sampleSize >= 30);
          if (visibleBands.length === 0) return null;
          return (
            <section
              aria-label="Band record"
              className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-4 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h2 className="font-display text-[14px] font-bold text-[var(--text)]">
                  Band record
                </h2>
                <span className="text-[10.5px] text-[var(--text-3)]">
                  Shown for bands with 30+ settled slips
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {visibleBands.map((b) => (
                  <div
                    key={b.bandId}
                    className="rounded-[12px] bg-[var(--surface-2)]/60 border border-[var(--line)] p-3 space-y-1 text-[11.5px] tabular-nums"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-[var(--text)]">
                        {cleanDisplayText(b.bandLabel)}
                      </span>
                      <span className="font-bold text-[var(--accent)]">
                        {b.hitRatePct !== null ? `${b.hitRatePct.toFixed(1)}%` : 'Pending'}
                      </span>
                    </div>
                    <div className="text-[11px] text-[var(--text-2)] flex items-center justify-between gap-2 flex-wrap">
                      <span>
                        Slips {b.slips} · Hits {b.hits}
                      </span>
                      <span>Sample {b.sampleSize} settled</span>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          );
        })()}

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
                        !b.reverted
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
    </div>
  );
}
