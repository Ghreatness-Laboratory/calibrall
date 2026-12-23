'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import dynamic from 'next/dynamic';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import {
  Camera,
  Upload,
  FileText,
  Plus,
  Trash2,
  AlertTriangle,
  CheckCircle2,
  Lock,
  RefreshCw,
  ShieldCheck,
  ArrowRight,
  Bookmark,
  Loader2,
  Info,
  X,
  Undo2,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { useAuth } from '@/lib/context/AuthContext';
import { SLIP_SCANNER_CONFIG, TIER_RULES, getSlipScannerTierPolicy } from '@/lib/tiers';
import { compressSlipImageClient } from '@/lib/slips/clientImageCompress';
import { cachedFetchJson, bustClientFetchCache } from '@/lib/utils/clientFetchCache';
import {
  classifySlipScanResponseError,
  classifySlipScanThrownError,
  SLIP_SCAN_ERROR_MESSAGES,
} from '@/lib/slips/slipErrorClassifier';
import {
  formatSlipScopedSelectionLabel,
  mapBookmakerMarketToCanonical,
} from '@/lib/slips/marketDictionary';
import {
  ConfirmedScannedSlipLeg,
  MatchedFixtureCandidate,
  SavedScannedSlip,
  ScannedSlipLeg,
  SlipExtractionResult,
  SlipScanQuotaStatus,
  Stage2AlternativeSuggestion,
  Stage2AnalysisResult,
  Stage2SuggestionToggleMap,
  Stage2SwapSelectionMap,
} from '@/lib/slips/scannerTypes';
import { RESPONSIBLE_GAMBLING_LINE } from '@/lib/slips/slipStage2Summary';
import ChangePlanSheet from '@/components/ChangePlanSheet';

const SlipStage2Results = dynamic(() => import('./SlipStage2Results'), {
  loading: () => <div className="h-44 rounded-[18px] bg-[var(--surface)] border border-[var(--line)] animate-pulse" />,
});

type MarketDropdownKey =
  | '1X2_HOME'
  | '1X2_DRAW'
  | '1X2_AWAY'
  | 'DC_1X'
  | 'DC_X2'
  | 'DC_12'
  | 'BTTS_YES'
  | 'BTTS_NO'
  | 'DNB_HOME'
  | 'DNB_AWAY'
  | 'TOTAL_GOALS_O'
  | 'TOTAL_GOALS_U'
  | 'TEAM_GOALS_HOME_O'
  | 'TEAM_GOALS_HOME_U'
  | 'TEAM_GOALS_AWAY_O'
  | 'TEAM_GOALS_AWAY_U'
  | 'FH_GOALS_O'
  | 'FH_GOALS_U'
  | 'CORNERS_O'
  | 'CORNERS_U'
  | 'AH_HOME'
  | 'AH_AWAY'
  | 'CUSTOM';

type LineFamily = 'none' | 'goals' | 'team_goals' | 'fh_goals' | 'corners' | 'ah';

interface MarketDropdownOption {
  key: Exclude<MarketDropdownKey, 'CUSTOM'>;
  label: (home: string, away: string) => string;
  lineFamily: LineFamily;
  defaultLine: number | null;
}

const SLIP_MARKET_DROPDOWN_OPTIONS: MarketDropdownOption[] = [
  {
    key: '1X2_HOME',
    label: (h) => `${h || 'Home'} win`,
    lineFamily: 'none',
    defaultLine: null,
  },
  {
    key: '1X2_DRAW',
    label: () => 'Match result: Draw',
    lineFamily: 'none',
    defaultLine: null,
  },
  {
    key: '1X2_AWAY',
    label: (_h, a) => `${a || 'Away'} win`,
    lineFamily: 'none',
    defaultLine: null,
  },
  {
    key: 'DC_1X',
    label: (h) => `${h || 'Home'} or draw`,
    lineFamily: 'none',
    defaultLine: null,
  },
  {
    key: 'DC_X2',
    label: (_h, a) => `${a || 'Away'} or draw`,
    lineFamily: 'none',
    defaultLine: null,
  },
  {
    key: 'DC_12',
    label: (h, a) => `${h || 'Home'} or ${a || 'Away'}`,
    lineFamily: 'none',
    defaultLine: null,
  },
  {
    key: 'BTTS_YES',
    label: () => 'Both teams to score: Yes',
    lineFamily: 'none',
    defaultLine: null,
  },
  {
    key: 'BTTS_NO',
    label: () => 'Both teams to score: No',
    lineFamily: 'none',
    defaultLine: null,
  },
  {
    key: 'DNB_HOME',
    label: (h) => `${h || 'Home'} draw no bet`,
    lineFamily: 'none',
    defaultLine: null,
  },
  {
    key: 'DNB_AWAY',
    label: (_h, a) => `${a || 'Away'} draw no bet`,
    lineFamily: 'none',
    defaultLine: null,
  },
  {
    key: 'TOTAL_GOALS_O',
    label: () => 'Match goals: Over',
    lineFamily: 'goals',
    defaultLine: 2.5,
  },
  {
    key: 'TOTAL_GOALS_U',
    label: () => 'Match goals: Under',
    lineFamily: 'goals',
    defaultLine: 2.5,
  },
  {
    key: 'TEAM_GOALS_HOME_O',
    label: (h) => `${h || 'Home'} goals: Over`,
    lineFamily: 'team_goals',
    defaultLine: 0.5,
  },
  {
    key: 'TEAM_GOALS_HOME_U',
    label: (h) => `${h || 'Home'} goals: Under`,
    lineFamily: 'team_goals',
    defaultLine: 1.5,
  },
  {
    key: 'TEAM_GOALS_AWAY_O',
    label: (_h, a) => `${a || 'Away'} goals: Over`,
    lineFamily: 'team_goals',
    defaultLine: 0.5,
  },
  {
    key: 'TEAM_GOALS_AWAY_U',
    label: (_h, a) => `${a || 'Away'} goals: Under`,
    lineFamily: 'team_goals',
    defaultLine: 1.5,
  },
  {
    key: 'FH_GOALS_O',
    label: () => '1st half goals: Over',
    lineFamily: 'fh_goals',
    defaultLine: 0.5,
  },
  {
    key: 'FH_GOALS_U',
    label: () => '1st half goals: Under',
    lineFamily: 'fh_goals',
    defaultLine: 1.5,
  },
  {
    key: 'CORNERS_O',
    label: () => 'Match corners: Over',
    lineFamily: 'corners',
    defaultLine: 9.5,
  },
  {
    key: 'CORNERS_U',
    label: () => 'Match corners: Under',
    lineFamily: 'corners',
    defaultLine: 10.5,
  },
  {
    key: 'AH_HOME',
    label: (h) => `${h || 'Home'} Asian handicap`,
    lineFamily: 'ah',
    defaultLine: -0.5,
  },
  {
    key: 'AH_AWAY',
    label: (_h, a) => `${a || 'Away'} Asian handicap`,
    lineFamily: 'ah',
    defaultLine: 0.5,
  },
];

function inferDropdownKeyFromLeg(leg: Pick<ScannedSlipLeg, 'marketMapping'>): MarketDropdownKey {
  const code = String(leg.marketMapping?.marketCode || '').toUpperCase();
  if (!code) return 'CUSTOM';
  if (
    code === '1X2_HOME' ||
    code === '1X2_DRAW' ||
    code === '1X2_AWAY' ||
    code === 'DC_1X' ||
    code === 'DC_X2' ||
    code === 'DC_12' ||
    code === 'BTTS_YES' ||
    code === 'BTTS_NO' ||
    code === 'DNB_HOME' ||
    code === 'DNB_AWAY'
  ) {
    return code;
  }
  if (code.startsWith('TOTAL_GOALS_O')) return 'TOTAL_GOALS_O';
  if (code.startsWith('TOTAL_GOALS_U')) return 'TOTAL_GOALS_U';
  if (code.startsWith('TEAM_GOALS_HOME_O')) return 'TEAM_GOALS_HOME_O';
  if (code.startsWith('TEAM_GOALS_HOME_U')) return 'TEAM_GOALS_HOME_U';
  if (code.startsWith('TEAM_GOALS_AWAY_O')) return 'TEAM_GOALS_AWAY_O';
  if (code.startsWith('TEAM_GOALS_AWAY_U')) return 'TEAM_GOALS_AWAY_U';
  if (code.startsWith('FH_GOALS_O')) return 'FH_GOALS_O';
  if (code.startsWith('FH_GOALS_U')) return 'FH_GOALS_U';
  if (code.startsWith('CORNERS_O') || code.startsWith('TOTAL_CORNERS_O')) return 'CORNERS_O';
  if (code.startsWith('CORNERS_U') || code.startsWith('TOTAL_CORNERS_U')) return 'CORNERS_U';
  if (code.startsWith('AH_HOME_')) return 'AH_HOME';
  if (code.startsWith('AH_AWAY_')) return 'AH_AWAY';
  return 'CUSTOM';
}

function getLineOptionsForKey(key: MarketDropdownKey, currentLine: number | null): number[] {
  const opt = SLIP_MARKET_DROPDOWN_OPTIONS.find((o) => o.key === key);
  const family = opt?.lineFamily || 'none';
  let base: number[] = [];
  if (family === 'goals') base = [0.5, 1.5, 2.5, 3.5, 4.5, 5.5];
  else if (family === 'team_goals') base = [0.5, 1.5, 2.5, 3.5];
  else if (family === 'fh_goals') base = [0.5, 1.5, 2.5];
  else if (family === 'corners') base = [7.5, 8.5, 9.5, 10.5, 11.5, 12.5];
  else if (family === 'ah') base = [-2.5, -2.0, -1.5, -1.0, -0.5, 0, 0.5, 1.0, 1.5, 2.0, 2.5];
  else return [];

  if (typeof currentLine === 'number' && Number.isFinite(currentLine) && !base.includes(currentLine)) {
    return [...base, currentLine].sort((a, b) => a - b);
  }
  return base;
}

function formatLineChoiceLabel(key: MarketDropdownKey, val: number): string {
  if (key === 'AH_HOME' || key === 'AH_AWAY') {
    if (val > 0) return `+${val}`;
    if (val < 0) return `\u2212${Math.abs(val)}`;
    return '0';
  }
  return String(val);
}

function buildFieldsForMarketSelection(params: {
  key: Exclude<MarketDropdownKey, 'CUSTOM'>;
  line: number | null;
  homeTeam: string;
  awayTeam: string;
}): {
  rawMarketText: string;
  selection: string;
  line: number | null;
} {
  const opt = SLIP_MARKET_DROPDOWN_OPTIONS.find((o) => o.key === params.key)!;
  const resolvedLine =
    opt.lineFamily === 'none'
      ? null
      : typeof params.line === 'number' && Number.isFinite(params.line)
      ? params.line
      : opt.defaultLine;
  const h = params.homeTeam.trim();
  const a = params.awayTeam.trim();
  const lineVal = resolvedLine ?? 0;

  switch (params.key) {
    case '1X2_HOME':
      return { rawMarketText: '1X2', selection: h || 'Home', line: null };
    case '1X2_DRAW':
      return { rawMarketText: '1X2', selection: 'Draw', line: null };
    case '1X2_AWAY':
      return { rawMarketText: '1X2', selection: a || 'Away', line: null };
    case 'DC_1X':
      return { rawMarketText: 'Double Chance', selection: h ? `${h} or Draw` : '1X', line: null };
    case 'DC_X2':
      return { rawMarketText: 'Double Chance', selection: a ? `${a} or Draw` : 'X2', line: null };
    case 'DC_12':
      return { rawMarketText: 'Double Chance', selection: '12', line: null };
    case 'BTTS_YES':
      return { rawMarketText: 'Both Teams to Score', selection: 'GG', line: null };
    case 'BTTS_NO':
      return { rawMarketText: 'Both Teams to Score', selection: 'NG', line: null };
    case 'DNB_HOME':
      return { rawMarketText: 'Draw No Bet', selection: 'Home', line: null };
    case 'DNB_AWAY':
      return { rawMarketText: 'Draw No Bet', selection: 'Away', line: null };
    case 'TOTAL_GOALS_O':
      return { rawMarketText: 'Total Goals', selection: `Over ${lineVal}`, line: resolvedLine };
    case 'TOTAL_GOALS_U':
      return { rawMarketText: 'Total Goals', selection: `Under ${lineVal}`, line: resolvedLine };
    case 'TEAM_GOALS_HOME_O':
      return { rawMarketText: 'Home Team Goals', selection: `Home Over ${lineVal}`, line: resolvedLine };
    case 'TEAM_GOALS_HOME_U':
      return { rawMarketText: 'Home Team Goals', selection: `Home Under ${lineVal}`, line: resolvedLine };
    case 'TEAM_GOALS_AWAY_O':
      return { rawMarketText: 'Away Team Goals', selection: `Away Over ${lineVal}`, line: resolvedLine };
    case 'TEAM_GOALS_AWAY_U':
      return { rawMarketText: 'Away Team Goals', selection: `Away Under ${lineVal}`, line: resolvedLine };
    case 'FH_GOALS_O':
      return { rawMarketText: '1st Half Goals', selection: `1st Half Over ${lineVal}`, line: resolvedLine };
    case 'FH_GOALS_U':
      return { rawMarketText: '1st Half Goals', selection: `1st Half Under ${lineVal}`, line: resolvedLine };
    case 'CORNERS_O':
      return { rawMarketText: 'Total Corners', selection: `Over ${lineVal} Corners`, line: resolvedLine };
    case 'CORNERS_U':
      return { rawMarketText: 'Total Corners', selection: `Under ${lineVal} Corners`, line: resolvedLine };
    case 'AH_HOME':
      return {
        rawMarketText: 'Asian Handicap',
        selection: `Home (${lineVal > 0 ? `+${lineVal}` : lineVal})`,
        line: resolvedLine,
      };
    case 'AH_AWAY':
      return {
        rawMarketText: 'Asian Handicap',
        selection: `Away (${lineVal > 0 ? `+${lineVal}` : lineVal})`,
        line: resolvedLine,
      };
  }
}

function computeClientRecomputedOdds(legs: ScannedSlipLeg[]): number | null {
  const valid = legs
    .filter((l) => l.includedForAnalysis && typeof l.odds === 'number' && Number.isFinite(l.odds) && l.odds > 1)
    .map((l) => Number(l.odds));
  if (valid.length === 0) return null;
  const prod = valid.reduce((a, b) => a * b, 1);
  return Math.round(prod * 100) / 100;
}

function formatOddsVal(val: number | null | undefined): string {
  if (typeof val !== 'number' || !Number.isFinite(val)) return 'N/A';
  return val.toFixed(2);
}

function formatKickoffShort(iso: string | null | undefined): string {
  if (!iso) return 'Time N/A';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function toConfirmedLeg(leg: ScannedSlipLeg): ConfirmedScannedSlipLeg {
  return {
    id: leg.id,
    homeTeam: leg.homeTeam,
    awayTeam: leg.awayTeam,
    league: leg.league,
    kickoffDateTime: leg.kickoffDateTime,
    rawMarketText: leg.rawMarketText,
    selection: leg.selection,
    line: leg.line,
    odds: leg.odds,
    marketCode: leg.marketMapping.marketCode,
    marketFamily: leg.marketMapping.marketFamily,
    canonicalLabel: leg.marketMapping.canonicalLabel,
    marketStatus: leg.marketMapping.status,
    matchStatus: leg.matchStatus,
    matchConfidence: leg.matchConfidence,
    matchedFixtureId: leg.matchedFixture?.fixtureId ?? null,
    matchedCompetitionCode: leg.matchedFixture?.competitionCode ?? null,
    matchedKickoffTime: leg.matchedFixture?.kickoffTime ?? null,
  };
}

export default function SlipScannerClient() {
  const { user, isAuthenticated, isAdmin } = useAuth();
  const policy = getSlipScannerTierPolicy(user?.tier || 'free', isAdmin);

  const [quota, setQuota] = useState<SlipScanQuotaStatus>({
    tier: policy.tier,
    isAdmin: policy.isAdmin,
    enabled: policy.enabled,
    dailyScanLimit: policy.dailyScanLimit,
    scansUsedToday: 0,
    scansRemainingToday: policy.dailyScanLimit,
  });

  const [inputMode, setInputMode] = useState<'image' | 'text' | 'manual'>('image');
  const [upgradeSheetOpen, setUpgradeSheetOpen] = useState<boolean>(false);
  const [textInput, setTextInput] = useState<string>('');
  const [isScanning, setIsScanning] = useState<boolean>(false);
  const [isRematching, setIsRematching] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [isDeletingSaved, setIsDeletingSaved] = useState<boolean>(false);

  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSaveError, setIsSaveError] = useState<boolean>(false);
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);
  const [noticeExpanded, setNoticeExpanded] = useState<boolean>(false);
  const [deleteSheetOpen, setDeleteSheetOpen] = useState<boolean>(false);
  const [mounted, setMounted] = useState<boolean>(false);

  const [bookmakerName, setBookmakerName] = useState<string>('');
  const [totalOddsRead, setTotalOddsRead] = useState<number | null>(null);
  const [stakeRead, setStakeRead] = useState<number | null>(null);
  const [legs, setLegs] = useState<ScannedSlipLeg[]>([]);
  const [editHistory, setEditHistory] = useState<ScannedSlipLeg[][]>([]);
  const [hasScanResult, setHasScanResult] = useState<boolean>(false);
  const [editorExpandedWithResults, setEditorExpandedWithResults] = useState<boolean>(false);
  const [saveSlipChecked, setSaveSlipChecked] = useState<boolean>(false);
  const [scanAlreadyCharged, setScanAlreadyCharged] = useState<boolean>(false);
  const [isAnalysingStage2, setIsAnalysingStage2] = useState<boolean>(false);
  const [stage2Analysis, setStage2Analysis] = useState<Stage2AnalysisResult | null>(null);
  const [stage2Toggles, setStage2Toggles] = useState<Stage2SuggestionToggleMap>({});
  const [stage2Swaps, setStage2Swaps] = useState<Stage2SwapSelectionMap>({});
  const [stage2History, setStage2History] = useState<
    Array<{ toggles: Stage2SuggestionToggleMap; swaps: Stage2SwapSelectionMap }>
  >([]);
  const [confirmedLegsSnapshot, setConfirmedLegsSnapshot] = useState<ConfirmedScannedSlipLeg[]>([]);

  const [savedSlips, setSavedSlips] = useState<SavedScannedSlip[]>([]);

  // Manual add leg form state (market + line dropdowns)
  const [newHome, setNewHome] = useState<string>('');
  const [newAway, setNewAway] = useState<string>('');
  const [newLeague, setNewLeague] = useState<string>('');
  const [newMarketKey, setNewMarketKey] = useState<Exclude<MarketDropdownKey, 'CUSTOM'>>('TOTAL_GOALS_O');
  const [newLine, setNewLine] = useState<string>('2.5');
  const [newOdds, setNewOdds] = useState<string>('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const textAreaRef = useRef<HTMLTextAreaElement | null>(null);
  const inputCardRef = useRef<HTMLDivElement | null>(null);
  const focusUndoSnapshotRef = useRef<{ snapshot: ScannedSlipLeg[]; pushed: boolean } | null>(null);

  const clearTransientScanState = useCallback(() => {
    setErrorMessage(null);
    setIsSaveError(false);
    setNoticeMessage(null);
    setIsScanning(false);
    setBookmakerName('');
    setTotalOddsRead(null);
    setStakeRead(null);
    setLegs([]);
    setEditHistory([]);
    setHasScanResult(false);
    setEditorExpandedWithResults(false);
    setScanAlreadyCharged(false);
    setStage2Analysis(null);
    setStage2Toggles({});
    setStage2Swaps({});
    setStage2History([]);
    setConfirmedLegsSnapshot([]);
  }, []);

  useEffect(() => {
    setMounted(true);
    clearTransientScanState();

    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) {
        clearTransientScanState();
      }
    };
    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, [clearTransientScanState]);

  useEffect(() => {
    if (!deleteSheetOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDeleteSheetOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [deleteSheetOpen]);

  const loadQuotaAndSaved = useCallback(async () => {
    if (!isAuthenticated) return;
    try {
      const [qRes, sRes] = await Promise.all([
        cachedFetchJson<{ quota?: any }>('/api/slip-scan', { ttlMs: 15_000 }),
        cachedFetchJson<{ slips?: SavedScannedSlip[] }>('/api/slip-scan/saved', { ttlMs: 30_000 }),
      ]);
      if (qRes.ok && qRes.data?.quota) {
        setQuota(qRes.data.quota);
      }
      if (sRes.ok && Array.isArray(sRes.data?.slips)) {
        setSavedSlips(sRes.data.slips);
      }
    } catch {
      // safe fallback
    }
  }, [isAuthenticated]);

  useEffect(() => {
    void loadQuotaAndSaved();
  }, [loadQuotaAndSaved]);

  const pushUndoSnapshot = useCallback((snapshot: ScannedSlipLeg[]) => {
    setEditHistory((prev) => [...prev.slice(-24), snapshot.map((l) => ({ ...l }))]);
  }, []);

  const handleUndoLastEdit = () => {
    setEditHistory((prev) => {
      if (prev.length === 0) return prev;
      const nextHistory = prev.slice(0, -1);
      const restored = prev[prev.length - 1];
      setLegs(restored);
      setStage2Analysis(null);
      setErrorMessage(null);
      return nextHistory;
    });
  };

  const switchInputMode = useCallback((nextMode: 'image' | 'text' | 'manual') => {
    setErrorMessage(null);
    setIsSaveError(false);
    setNoticeMessage(null);
    setInputMode(nextMode);
  }, []);

  const handlePasteTextInstead = useCallback(() => {
    setErrorMessage(null);
    setIsSaveError(false);
    setNoticeMessage(null);
    setInputMode('text');
    requestAnimationFrame(() => {
      inputCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      textAreaRef.current?.focus();
    });
  }, []);

  const applyExtractionResult = (data: SlipExtractionResult) => {
    setErrorMessage(null);
    setIsSaveError(false);
    setBookmakerName(data.bookmakerName || '');
    setTotalOddsRead(data.totalOddsRead);
    setStakeRead(data.stake);
    setLegs(data.legs || []);
    setEditHistory([]);
    setHasScanResult(true);
    setEditorExpandedWithResults(false);
    setStage2Analysis(null);
    setStage2Toggles({});
    setStage2Swaps({});
    setStage2History([]);
    setConfirmedLegsSnapshot([]);
    const chargedThisScan =
      data.sourceMode !== 'manual' &&
      !data.cacheHit &&
      ((data.legs && data.legs.length > 0) || Boolean(data.containsBookingCodeNotice));
    setScanAlreadyCharged(chargedThisScan);
    if (data.quota) setQuota(data.quota);
    if (data.bookingCodeMessage) {
      setNoticeMessage(data.bookingCodeMessage);
    } else if (data.legs.length === 0) {
      if (data.sourceMode === 'image') {
        setHasScanResult(false);
        setErrorMessage(SLIP_SCAN_ERROR_MESSAGES.UNREADABLE);
      } else {
        setNoticeMessage('No readable legs found. Edit or add legs manually below.');
      }
    } else if (data.cacheHit) {
      setNoticeMessage('Loaded cached extraction (uploaded image immediately discarded).');
    } else {
      setNoticeMessage('Extracted legs ready for your review. Uploaded image has been discarded.');
    }
  };

  const handleImageBlob = useCallback(
    async (blob: Blob) => {
      setErrorMessage(null);
      setNoticeMessage(null);
      setHasScanResult(false);
      setLegs([]);
      setStage2Analysis(null);
      setStage2Toggles({});
      setStage2Swaps({});
      setStage2History([]);
      setConfirmedLegsSnapshot([]);

      if (!quota.enabled) {
        setErrorMessage(SLIP_SCAN_ERROR_MESSAGES.PREMIUM_REQUIRED);
        return;
      }
      setIsScanning(true);

      try {
        const compressed = await compressSlipImageClient(blob, SLIP_SCANNER_CONFIG.maxImageBytesClient);
        const res = await fetch('/api/slip-scan', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: 'image',
            imageBase64: compressed.base64,
            mimeType: compressed.mimeType,
          }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          if (json?.quota) setQuota(json.quota);
          setErrorMessage(
            classifySlipScanResponseError({
              status: res.status,
              code: typeof json?.code === 'string' ? json.code : null,
            })
          );
          return;
        }
        applyExtractionResult(json as SlipExtractionResult);
      } catch (err: unknown) {
        setErrorMessage(classifySlipScanThrownError(err));
      } finally {
        setIsScanning(false);
      }
    },
    [quota.enabled]
  );

  const handleTextSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setNoticeMessage(null);
    if (!textInput.trim()) {
      setErrorMessage('Paste at least one leg line first.');
      return;
    }
    setIsScanning(true);

    try {
      const res = await fetch('/api/slip-scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'text', text: textInput }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (json?.quota) setQuota(json.quota);
        setErrorMessage(
          res.status === 429
            ? SLIP_SCAN_ERROR_MESSAGES.QUOTA_OR_RATE_LIMIT
            : res.status >= 500
            ? SLIP_SCAN_ERROR_MESSAGES.SERVER_OR_NETWORK
            : 'Could not parse pasted text.'
        );
        return;
      }
      applyExtractionResult(json as SlipExtractionResult);
    } catch {
      setErrorMessage(SLIP_SCAN_ERROR_MESSAGES.SERVER_OR_NETWORK);
    } finally {
      setIsScanning(false);
    }
  };

  useEffect(() => {
    const onWindowPaste = (event: ClipboardEvent) => {
      if (!quota.enabled || isScanning) return;
      const items = event.clipboardData?.items;
      if (!items) return;

      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) {
            event.preventDefault();
            setInputMode('image');
            void handleImageBlob(blob);
            return;
          }
        }
      }
    };

    window.addEventListener('paste', onWindowPaste);
    return () => window.removeEventListener('paste', onWindowPaste);
  }, [quota.enabled, isScanning, handleImageBlob]);

  const rematchLegs = async (updatedLegs: ScannedSlipLeg[]): Promise<ScannedSlipLeg[] | null> => {
    setIsRematching(true);
    setErrorMessage(null);
    try {
      const res = await fetch('/api/slip-scan/match', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          legs: updatedLegs.map((l) => ({
            homeTeam: l.homeTeam,
            awayTeam: l.awayTeam,
            league: l.league || null,
            kickoffDateTime: l.kickoffDateTime || null,
            rawMarketText: l.rawMarketText || null,
            selection: l.selection || null,
            line: l.line,
            odds: l.odds,
            confidence: l.confidence,
          })),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(json.legs)) {
        const nextLegs = json.legs as ScannedSlipLeg[];
        setLegs(nextLegs);
        setStage2Analysis(null);
        return nextLegs;
      } else {
        setErrorMessage(json?.error || 'Failed to rematch legs.');
        return null;
      }
    } catch {
      setErrorMessage('Unable to reach fixture matching endpoint.');
      return null;
    } finally {
      setIsRematching(false);
    }
  };

  const handleReCheckStage2 = async () => {
    if (legs.length === 0) return;
    const rematched = await rematchLegs(legs);
    const activeLegs = rematched || legs;
    const unresolvedAmbiguous = activeLegs.some(
      (l) => l.includedForAnalysis && l.matchStatus === 'ambiguous' && !l.matchedFixture
    );
    if (unresolvedAmbiguous) {
      setErrorMessage('Choose the intended fixture for ambiguous matches before re-checking.');
      return;
    }
    const confirmedLegs = activeLegs.map(toConfirmedLeg);
    setIsAnalysingStage2(true);
    setErrorMessage(null);
    try {
      const res = await fetch('/api/slip-scan/analyse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookmakerName: bookmakerName.trim() || null,
          totalOddsRead,
          stake: stakeRead,
          legs: confirmedLegs,
          scanAlreadyCharged: true,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (json?.quota) setQuota(json.quota);
        setErrorMessage(json?.error || 'Unable to re-check slip legs right now.');
        return;
      }
      const analysisResult = json as Stage2AnalysisResult;
      if (analysisResult.quota) setQuota(analysisResult.quota);
      setScanAlreadyCharged(true);
      setConfirmedLegsSnapshot(confirmedLegs);
      setStage2Analysis(analysisResult);
      setStage2Toggles({});
      setStage2Swaps({});
      setStage2History([]);
      setEditorExpandedWithResults(analysisResult.counts.analysed === 0);
    } catch {
      setErrorMessage('Network error while re-checking slip legs.');
    } finally {
      setIsAnalysingStage2(false);
    }
  };

  const handleTextFieldFocus = () => {
    focusUndoSnapshotRef.current = {
      snapshot: legs.map((l) => ({ ...l })),
      pushed: false,
    };
  };

  const handleTextFieldBlur = () => {
    focusUndoSnapshotRef.current = null;
  };

  const handleLegFieldChange = (
    legId: string,
    field: 'homeTeam' | 'awayTeam' | 'odds',
    value: string
  ) => {
    if (focusUndoSnapshotRef.current && !focusUndoSnapshotRef.current.pushed) {
      pushUndoSnapshot(focusUndoSnapshotRef.current.snapshot);
      focusUndoSnapshotRef.current.pushed = true;
    } else if (!focusUndoSnapshotRef.current) {
      pushUndoSnapshot(legs);
    }
    setStage2Analysis(null);
    setLegs((prev) =>
      prev.map((leg) => {
        if (leg.id !== legId) return leg;
        if (field === 'odds') {
          const parsed = value.trim() === '' ? null : Number(value);
          return { ...leg, odds: parsed !== null && Number.isFinite(parsed) ? parsed : null };
        }
        const nextHome = field === 'homeTeam' ? value : leg.homeTeam;
        const nextAway = field === 'awayTeam' ? value : leg.awayTeam;
        const currentKey = inferDropdownKeyFromLeg(leg);
        if (currentKey !== 'CUSTOM') {
          const rebuilt = buildFieldsForMarketSelection({
            key: currentKey,
            line: leg.line,
            homeTeam: nextHome,
            awayTeam: nextAway,
          });
          const mapped = mapBookmakerMarketToCanonical({
            rawMarketText: rebuilt.rawMarketText,
            selection: rebuilt.selection,
            line: rebuilt.line,
            homeTeam: nextHome,
            awayTeam: nextAway,
            league: leg.league,
          });
          return {
            ...leg,
            [field]: value,
            rawMarketText: rebuilt.rawMarketText,
            selection: rebuilt.selection,
            line: rebuilt.line,
            marketMapping: mapped,
            includedForAnalysis: mapped.status !== 'unsupported',
          };
        }
        return { ...leg, [field]: value };
      })
    );
  };

  const handleLegMarketDropdownChange = (legId: string, newKeyRaw: string) => {
    if (newKeyRaw === 'CUSTOM') return;
    const newKey = newKeyRaw as Exclude<MarketDropdownKey, 'CUSTOM'>;
    const opt = SLIP_MARKET_DROPDOWN_OPTIONS.find((o) => o.key === newKey);
    if (!opt) return;

    pushUndoSnapshot(legs);
    setStage2Analysis(null);
    setLegs((prev) =>
      prev.map((leg) => {
        if (leg.id !== legId) return leg;
        const allowedLines = getLineOptionsForKey(newKey, null);
        const nextLine =
          opt.lineFamily === 'none'
            ? null
            : leg.line !== null && allowedLines.includes(leg.line)
            ? leg.line
            : opt.defaultLine;
        const fields = buildFieldsForMarketSelection({
          key: newKey,
          line: nextLine,
          homeTeam: leg.homeTeam,
          awayTeam: leg.awayTeam,
        });
        const mapped = mapBookmakerMarketToCanonical({
          rawMarketText: fields.rawMarketText,
          selection: fields.selection,
          line: fields.line,
          homeTeam: leg.homeTeam,
          awayTeam: leg.awayTeam,
          league: leg.league,
        });
        return {
          ...leg,
          rawMarketText: fields.rawMarketText,
          selection: fields.selection,
          line: fields.line,
          marketMapping: mapped,
          includedForAnalysis: mapped.status !== 'unsupported',
          isUnreadable: false,
          unreadableReason: null,
        };
      })
    );
  };

  const handleLegLineDropdownChange = (legId: string, newLineStr: string) => {
    const parsedLine = Number(newLineStr);
    if (!Number.isFinite(parsedLine)) return;

    pushUndoSnapshot(legs);
    setStage2Analysis(null);
    setLegs((prev) =>
      prev.map((leg) => {
        if (leg.id !== legId) return leg;
        const key = inferDropdownKeyFromLeg(leg);
        if (key === 'CUSTOM') {
          const mapped = mapBookmakerMarketToCanonical({
            rawMarketText: leg.rawMarketText,
            selection: leg.selection,
            line: parsedLine,
            homeTeam: leg.homeTeam,
            awayTeam: leg.awayTeam,
            league: leg.league,
          });
          return {
            ...leg,
            line: parsedLine,
            marketMapping: mapped,
            includedForAnalysis: mapped.status !== 'unsupported',
          };
        }
        const fields = buildFieldsForMarketSelection({
          key,
          line: parsedLine,
          homeTeam: leg.homeTeam,
          awayTeam: leg.awayTeam,
        });
        const mapped = mapBookmakerMarketToCanonical({
          rawMarketText: fields.rawMarketText,
          selection: fields.selection,
          line: fields.line,
          homeTeam: leg.homeTeam,
          awayTeam: leg.awayTeam,
          league: leg.league,
        });
        return {
          ...leg,
          rawMarketText: fields.rawMarketText,
          selection: fields.selection,
          line: fields.line,
          marketMapping: mapped,
          includedForAnalysis: mapped.status !== 'unsupported',
        };
      })
    );
  };

  const handleSelectCandidateFixture = (legId: string, fixtureId: string) => {
    pushUndoSnapshot(legs);
    setStage2Analysis(null);
    setLegs((prev) =>
      prev.map((leg) => {
        if (leg.id !== legId) return leg;
        const chosen: MatchedFixtureCandidate | undefined = leg.candidateFixtures.find(
          (c) => c.fixtureId === fixtureId
        );
        if (!chosen) return leg;
        return {
          ...leg,
          matchedFixture: chosen,
          matchConfidence: chosen.confidence,
          matchStatus: chosen.alreadyStartedOrFinished ? 'already_started_or_finished' : 'matched',
        };
      })
    );
  };

  const handleRemoveLeg = (legId: string) => {
    pushUndoSnapshot(legs);
    setStage2Analysis(null);
    setLegs((prev) => prev.filter((l) => l.id !== legId));
  };

  const handleNewMarketChange = (nextKeyRaw: string) => {
    const nextKey = nextKeyRaw as Exclude<MarketDropdownKey, 'CUSTOM'>;
    setNewMarketKey(nextKey);
    const opt = SLIP_MARKET_DROPDOWN_OPTIONS.find((o) => o.key === nextKey);
    if (!opt || opt.lineFamily === 'none') {
      setNewLine('');
    } else {
      const allowed = getLineOptionsForKey(nextKey, null);
      const curr = newLine ? Number(newLine) : null;
      const resolved = curr !== null && allowed.includes(curr) ? curr : opt.defaultLine;
      setNewLine(resolved !== null ? String(resolved) : '');
    }
  };

  const handleManualAddLeg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newHome.trim() || !newAway.trim()) {
      setErrorMessage('Home team and away team are required to add a leg.');
      return;
    }

    const lineNum = newLine.trim() !== '' && Number.isFinite(Number(newLine)) ? Number(newLine) : null;
    const oddsNum = newOdds.trim() !== '' && Number.isFinite(Number(newOdds)) ? Number(newOdds) : null;
    const built = buildFieldsForMarketSelection({
      key: newMarketKey,
      line: lineNum,
      homeTeam: newHome.trim(),
      awayTeam: newAway.trim(),
    });

    const draftLegs = [
      ...legs.map((l) => ({
        homeTeam: l.homeTeam,
        awayTeam: l.awayTeam,
        league: l.league || null,
        kickoffDateTime: l.kickoffDateTime || null,
        rawMarketText: l.rawMarketText || null,
        selection: l.selection || null,
        line: l.line,
        odds: l.odds,
        confidence: l.confidence,
      })),
      {
        homeTeam: newHome.trim(),
        awayTeam: newAway.trim(),
        league: newLeague.trim() || null,
        kickoffDateTime: null,
        rawMarketText: built.rawMarketText,
        selection: built.selection,
        line: built.line,
        odds: oddsNum,
      },
    ];

    setIsRematching(true);
    setErrorMessage(null);
    try {
      const res = await fetch('/api/slip-scan/match', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ legs: draftLegs }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(json.legs)) {
        if (legs.length > 0) pushUndoSnapshot(legs);
        setLegs(json.legs);
        setHasScanResult(true);
        setNewHome('');
        setNewAway('');
        setNewLeague('');
        setNewOdds('');
        setStage2Analysis(null);
        setScanAlreadyCharged(false);
      } else {
        setErrorMessage(json?.error || 'Could not add and match leg.');
      }
    } catch {
      setErrorMessage('Error matching added leg.');
    } finally {
      setIsRematching(false);
    }
  };

  const totalOddsRecomputed = computeClientRecomputedOdds(legs);

  const handleConfirmLooksRight = async () => {
    setErrorMessage(null);
    setIsSaveError(false);
    setNoticeMessage(null);
    if (legs.length === 0) {
      setErrorMessage('Add or scan at least one leg before confirming.');
      return;
    }

    const unresolvedAmbiguous = legs.some(
      (l) => l.includedForAnalysis && l.matchStatus === 'ambiguous' && !l.matchedFixture
    );
    if (unresolvedAmbiguous) {
      setErrorMessage('Choose the intended fixture for ambiguous matches before confirming.');
      return;
    }

    const confirmedLegs = legs.map(toConfirmedLeg);

    if (saveSlipChecked) {
      setIsSaving(true);
      try {
        const res = await fetch('/api/slip-scan/saved', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            confirmed: true,
            bookmakerName: bookmakerName.trim() || null,
            totalOddsRead,
            totalOddsRecomputed,
            stake: stakeRead,
            legs: confirmedLegs,
          }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          setNoticeMessage(null);
          setIsSaveError(true);
          setErrorMessage('Slip read, but saving failed. Your legs are still here, try Save again');
          setIsSaving(false);
          return;
        }
        if (json?.slip) {
          bustClientFetchCache('/api/slip-scan');
          setSavedSlips((prev) => [json.slip as SavedScannedSlip, ...prev]);
        }
      } catch {
        setNoticeMessage(null);
        setIsSaveError(true);
        setErrorMessage('Slip read, but saving failed. Your legs are still here, try Save again');
        setIsSaving(false);
        return;
      } finally {
        setIsSaving(false);
      }
    }

    setIsAnalysingStage2(true);
    try {
      const res = await fetch('/api/slip-scan/analyse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookmakerName: bookmakerName.trim() || null,
          totalOddsRead,
          stake: stakeRead,
          legs: confirmedLegs,
          scanAlreadyCharged,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (json?.quota) setQuota(json.quota);
        setNoticeMessage(null);
        setIsSaveError(false);
        setErrorMessage(json?.error || 'Unable to analyse slip legs right now.');
        return;
      }
      const analysisResult = json as Stage2AnalysisResult;
      if (analysisResult.quota) setQuota(analysisResult.quota);
      setScanAlreadyCharged(true);
      setConfirmedLegsSnapshot(confirmedLegs);
      setStage2Analysis(analysisResult);
      setStage2Toggles({});
      setStage2Swaps({});
      setStage2History([]);
      setEditorExpandedWithResults(analysisResult.counts.analysed === 0);
    } catch {
      setNoticeMessage(null);
      setIsSaveError(false);
      setErrorMessage('Network error while running Stage 2 slip analysis.');
    } finally {
      setIsAnalysingStage2(false);
    }
  };

  const handleChangeStage2Toggles = (nextToggles: Stage2SuggestionToggleMap) => {
    setStage2History((prev) => [
      ...prev.slice(-24),
      { toggles: { ...stage2Toggles }, swaps: { ...stage2Swaps } },
    ]);
    setStage2Toggles(nextToggles);
  };

  const handleSwapStage2Leg = (legId: string, alt: Stage2AlternativeSuggestion) => {
    setStage2History((prev) => [
      ...prev.slice(-24),
      { toggles: { ...stage2Toggles }, swaps: { ...stage2Swaps } },
    ]);
    setStage2Toggles((prev) => {
      if (!prev[legId]) return prev;
      const next = { ...prev };
      delete next[legId];
      return next;
    });
    setStage2Swaps((prev) => ({
      ...prev,
      [legId]: alt,
    }));
  };

  const handleUndoStage2LegSwap = (legId: string) => {
    if (!stage2Swaps[legId]) return;
    setStage2History((prev) => [
      ...prev.slice(-24),
      { toggles: { ...stage2Toggles }, swaps: { ...stage2Swaps } },
    ]);
    setStage2Swaps((prev) => {
      const next = { ...prev };
      delete next[legId];
      return next;
    });
  };

  const handleUndoLastStage2Action = () => {
    setStage2History((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setStage2Toggles(last.toggles);
      setStage2Swaps(last.swaps);
      return prev.slice(0, -1);
    });
  };

  const handleResetStage2Changes = () => {
    const hasToggles = Object.values(stage2Toggles).some(Boolean);
    const hasSwaps = Object.keys(stage2Swaps).length > 0;
    if (!hasToggles && !hasSwaps) return;
    setStage2History((prev) => [
      ...prev.slice(-24),
      { toggles: { ...stage2Toggles }, swaps: { ...stage2Swaps } },
    ]);
    setStage2Toggles({});
    setStage2Swaps({});
  };

  const handleRescan = () => {
    setStage2Analysis(null);
    setStage2Toggles({});
    setStage2Swaps({});
    setStage2History([]);
    setEditorExpandedWithResults(false);
    setErrorMessage(null);
    setIsSaveError(false);
    inputCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleDeleteSavedSlips = async () => {
    setIsDeletingSaved(true);
    setErrorMessage(null);
    setIsSaveError(false);
    setNoticeMessage(null);
    try {
      const res = await fetch('/api/slip-scan/saved', { method: 'DELETE' });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        bustClientFetchCache('/api/slip-scan');
        setSavedSlips([]);
        setDeleteSheetOpen(false);
        setNoticeMessage(json?.message || 'All saved slips deleted from your account.');
      } else {
        setErrorMessage(json?.error || 'Could not delete saved slips.');
      }
    } catch {
      setErrorMessage('Network error deleting saved slips.');
    } finally {
      setIsDeletingSaved(false);
    }
  };

  const quotaRemainingText = quota.dailyScanLimit === null
    ? 'Unlimited (Admin)'
    : `${quota.scansRemainingToday ?? 0} of ${quota.dailyScanLimit} scans left today`;

  const manualLineOptions = getLineOptionsForKey(
    newMarketKey,
    newLine ? Number(newLine) : null
  );

  const showEditorBody = !stage2Analysis || editorExpandedWithResults;

  return (
    <div
      className={`space-y-3.5 py-1 min-w-0 max-w-full overflow-x-clip ${
        stage2Analysis
          ? 'pb-[calc(150px+max(16px,env(safe-area-inset-bottom,0px)))] md:pb-10'
          : 'pb-4'
      }`}
    >
      {/* Header */}
      <div className="space-y-1 min-w-0">
        <div className="flex items-center gap-1.5 text-[12px] text-[var(--text-2)] min-w-0">
          <Link href="/predictions" className="hover:text-[var(--accent)] transition-colors shrink-0">
            Analysis
          </Link>
          <span>/</span>
          <span className="text-[var(--text)] font-medium truncate">Bet Slip Scanner</span>
        </div>
        <div className="flex items-center justify-between gap-2 min-w-0">
          <h1 className="font-display text-[21px] sm:text-[24px] font-bold leading-[1.2] text-[var(--text)] tracking-[-0.02em] truncate min-w-0">
            Bet slip scanner
          </h1>
          <span
            data-testid="slip-scan-quota-chip"
            className="px-2.5 py-1 rounded-full bg-[var(--surface)] border border-[var(--line)] text-[11px] font-medium text-[var(--text-2)] tabular-nums whitespace-nowrap shrink-0"
          >
            {quotaRemainingText}
          </span>
        </div>
        <p className="text-[12.5px] text-[var(--text-2)] leading-[1.45]">
          Upload a screenshot, capture with your camera, or paste legs for fixture matching and review.
        </p>
      </div>

      {/* Pro Gate */}
      {!quota.enabled && (
        <div
          data-testid="slip-scan-pro-lock"
          className="bg-[var(--surface)] border border-[var(--accent)]/40 rounded-[18px] p-4 sm:p-5 space-y-3 min-w-0"
        >
          <div className="flex items-start gap-3 min-w-0">
            <Lock className="w-5 h-5 text-[var(--accent)] shrink-0 mt-0.5" />
            <div className="space-y-1.5 min-w-0">
              <h2 className="font-display text-[16px] font-bold text-[var(--text)]">
                Paid plan required
              </h2>
              <p className="text-[13px] text-[var(--text-2)] leading-[1.5]">
                Scan a slip is available on {TIER_RULES.basic.name} ({TIER_RULES.basic.slipScannerDailyLimit} scans / day), {TIER_RULES.pro.name} ({TIER_RULES.pro.slipScannerDailyLimit} scans / day), and {TIER_RULES.premium.name} ({TIER_RULES.premium.slipScannerDailyLimit} scans / day). Upgrade to upload screenshots or parse slip legs.
              </p>
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => setUpgradeSheetOpen(true)}
                  className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-[12px] bg-[var(--accent-fill)] text-[var(--accent-ink)] text-[13px] font-bold whitespace-nowrap touch-press"
                >
                  <span>Upgrade to Pro</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Compact Collapsed Privacy Note */}
      <div
        data-testid="slip-scan-notice-box"
        className="bg-[var(--surface)] rounded-[12px] px-2.5 sm:px-3 py-2 text-[11.5px] sm:text-[12px] text-[var(--text-2)] min-w-0 max-w-full"
      >
        <div className="flex items-start justify-between gap-2 min-w-0">
          <div className="flex items-start gap-1.5 sm:gap-2 min-w-0 flex-1">
            <ShieldCheck className="w-4 h-4 text-[var(--accent)] shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1 space-y-1">
              <p className="leading-[1.4] whitespace-nowrap overflow-hidden text-ellipsis sm:whitespace-normal">
                Slip images are deleted right after reading
              </p>
              {noticeExpanded && (
                <p
                  data-testid="slip-scan-notice-details"
                  className="text-[11.5px] leading-[1.45] text-[var(--text-2)] break-words"
                >
                  Booking codes can&apos;t be read, so upload the legs view or paste the legs.
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setNoticeExpanded((v) => !v)}
            aria-expanded={noticeExpanded}
            data-testid="slip-scan-notice-toggle"
            className="text-[11.5px] font-semibold text-[var(--accent)] hover:underline shrink-0 whitespace-nowrap py-0.5 px-1"
          >
            {noticeExpanded ? 'Less' : 'More'}
          </button>
        </div>
      </div>

      {/* Input Section */}
      {quota.enabled && !stage2Analysis && (
        <div
          ref={inputCardRef}
          className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-3.5 sm:p-4 space-y-3.5 min-w-0 max-w-full"
        >
          {/* 3-Option Mode Switch inside horizontally scrollable container with fade edges */}
          <div className="relative rounded-[12px] bg-[var(--surface-2)] min-w-0 max-w-full overflow-hidden">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 left-0 w-2 z-10 bg-gradient-to-r from-[var(--surface-2)] to-transparent"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 right-0 w-2 z-10 bg-gradient-to-l from-[var(--surface-2)] to-transparent"
            />
            <div
              role="tablist"
              aria-label="Input mode"
              data-testid="slip-scan-mode-switch"
              className="grid grid-cols-3 gap-1 p-1 min-w-0 w-full overflow-x-auto scrollbar-none"
            >
              <button
                type="button"
                role="tab"
                aria-selected={inputMode === 'image'}
                onClick={() => switchInputMode('image')}
                className={`min-h-[44px] px-1.5 rounded-[9px] text-[12px] font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap min-w-0 ${
                  inputMode === 'image'
                    ? 'bg-[var(--surface)] text-[var(--accent)] shadow-sm'
                    : 'text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
              >
                <Camera className="w-3.5 h-3.5 shrink-0 hidden sm:block" />
                <span className="truncate">Photo</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={inputMode === 'text'}
                onClick={() => switchInputMode('text')}
                className={`min-h-[44px] px-1.5 rounded-[9px] text-[12px] font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap min-w-0 ${
                  inputMode === 'text'
                    ? 'bg-[var(--surface)] text-[var(--accent)] shadow-sm'
                    : 'text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
              >
                <FileText className="w-3.5 h-3.5 shrink-0 hidden sm:block" />
                <span className="truncate">Paste text</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={inputMode === 'manual'}
                onClick={() => switchInputMode('manual')}
                className={`min-h-[44px] px-1.5 rounded-[9px] text-[12px] font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap min-w-0 ${
                  inputMode === 'manual'
                    ? 'bg-[var(--surface)] text-[var(--accent)] shadow-sm'
                    : 'text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
              >
                <Plus className="w-3.5 h-3.5 shrink-0 hidden sm:block" />
                <span className="truncate">Add manually</span>
              </button>
            </div>
          </div>

          {inputMode === 'image' ? (
            <div className="space-y-3 min-w-0">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) void handleImageBlob(file);
                }}
              />
              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) void handleImageBlob(file);
                }}
              />

              <div
                role="button"
                tabIndex={0}
                onClick={() => {
                  if (!isScanning) {
                    setErrorMessage(null);
                    fileInputRef.current?.click();
                  }
                }}
                onKeyDown={(e) => {
                  if ((e.key === 'Enter' || e.key === ' ') && !isScanning) {
                    e.preventDefault();
                    setErrorMessage(null);
                    fileInputRef.current?.click();
                  }
                }}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const file = e.dataTransfer.files?.[0];
                  if (file) void handleImageBlob(file);
                }}
                data-testid="slip-scan-upload-card"
                className="border border-dashed border-[var(--border-strong)] rounded-[14px] bg-[var(--surface-2)] p-4 sm:p-6 text-center space-y-3 cursor-pointer min-w-0 max-w-full"
              >
                {isScanning ? (
                  <div className="py-2 space-y-2.5 text-left" data-testid="scan-loading-skeleton">
                    <div className="flex items-center justify-center gap-2 text-[13px] font-semibold text-[var(--text)]">
                      <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)] shrink-0" />
                      <span>Reading slip and matching fixtures...</span>
                    </div>
                    <div className="space-y-2 animate-pulse">
                      <div className="h-10 rounded-[10px] bg-[var(--surface)]" />
                      <div className="h-10 rounded-[10px] bg-[var(--surface)]" />
                    </div>
                  </div>
                ) : (
                  <>
                    <p className="text-[13.5px] font-semibold text-[var(--text)] [@media(pointer:fine)]:lg:hidden">
                      Upload a screenshot or take a photo
                    </p>
                    <p className="hidden [@media(pointer:fine)]:lg:block text-[13.5px] font-semibold text-[var(--text)]">
                      Drop PNG, JPG, or WebP slip here, or paste from clipboard (Ctrl+V / Cmd+V)
                    </p>
                    <div
                      data-testid="slip-scan-action-buttons"
                      className="grid grid-cols-1 sm:flex sm:items-center sm:justify-center gap-2.5 pt-0.5 w-full min-w-0"
                    >
                      <button
                        type="button"
                        data-testid="slip-scan-choose-image-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          setErrorMessage(null);
                          fileInputRef.current?.click();
                        }}
                        className="w-full sm:w-auto h-12 min-h-[48px] px-4 sm:px-5 rounded-[12px] bg-[var(--accent-fill)] text-[var(--accent-ink)] text-[13.5px] font-bold flex items-center justify-center gap-2 whitespace-nowrap"
                      >
                        <Upload className="w-4 h-4 shrink-0" />
                        <span>Choose image</span>
                      </button>
                      <button
                        type="button"
                        data-testid="slip-scan-take-photo-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          setErrorMessage(null);
                          cameraInputRef.current?.click();
                        }}
                        className="w-full sm:w-auto h-12 min-h-[48px] px-4 sm:px-5 rounded-[12px] bg-[var(--surface)] text-[var(--text)] hover:text-[var(--accent)] text-[13.5px] font-semibold flex items-center justify-center gap-2 whitespace-nowrap"
                      >
                        <Camera className="w-4 h-4 text-[var(--accent)] shrink-0" />
                        <span>Take photo</span>
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          ) : inputMode === 'text' ? (
            <form onSubmit={handleTextSubmit} className="space-y-3 min-w-0">
              <label className="block text-[12px] text-[var(--text-2)] break-words">
                One leg per line (for example:{' '}
                <span className="font-mono text-[var(--text)]">Arsenal vs Chelsea | Over 2.5 goals | 1.85</span>)
              </label>
              <textarea
                ref={textAreaRef}
                value={textInput}
                onChange={(e) => {
                  setTextInput(e.target.value);
                  if (errorMessage) setErrorMessage(null);
                }}
                rows={5}
                placeholder={'Arsenal vs Chelsea | Over 2.5 | 1.85\nBarcelona vs Real Madrid | GG | 1.62'}
                className="w-full min-w-0 rounded-[12px] bg-[var(--surface-2)] border border-[var(--line)] p-3 text-[13px] text-[var(--text)] placeholder:text-[var(--text-3)] focus:outline-none focus:border-[var(--accent)]"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="submit"
                  disabled={isScanning}
                  className="min-h-[44px] px-5 rounded-[12px] bg-[var(--accent-fill)] text-[var(--accent-ink)] text-[13px] font-bold flex items-center gap-2 disabled:opacity-50 whitespace-nowrap"
                >
                  {isScanning ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileText className="w-4 h-4" />}
                  <span>Parse legs</span>
                </button>
              </div>
              {isScanning && (
                <div className="space-y-2 pt-1 animate-pulse" data-testid="scan-loading-skeleton">
                  <div className="h-10 rounded-[10px] bg-[var(--surface-2)]" />
                  <div className="h-10 rounded-[10px] bg-[var(--surface-2)]" />
                </div>
              )}
            </form>
          ) : (
            <form onSubmit={handleManualAddLeg} className="space-y-3 min-w-0">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 min-w-0">
                <input
                  type="text"
                  value={newHome}
                  onChange={(e) => {
                    setNewHome(e.target.value);
                    if (errorMessage) setErrorMessage(null);
                  }}
                  placeholder="Home team (required)"
                  className="w-full min-w-0 min-h-[44px] px-3 rounded-[10px] bg-[var(--surface-2)] border border-[var(--line)] text-[13px] text-[var(--text)]"
                />
                <input
                  type="text"
                  value={newAway}
                  onChange={(e) => {
                    setNewAway(e.target.value);
                    if (errorMessage) setErrorMessage(null);
                  }}
                  placeholder="Away team (required)"
                  className="w-full min-w-0 min-h-[44px] px-3 rounded-[10px] bg-[var(--surface-2)] border border-[var(--line)] text-[13px] text-[var(--text)]"
                />
                <input
                  type="text"
                  value={newLeague}
                  onChange={(e) => {
                    setNewLeague(e.target.value);
                    if (errorMessage) setErrorMessage(null);
                  }}
                  placeholder="League (optional)"
                  className="w-full min-w-0 min-h-[44px] px-3 rounded-[10px] bg-[var(--surface-2)] border border-[var(--line)] text-[13px] text-[var(--text)]"
                />
                <select
                  aria-label="Market"
                  data-testid="manual-market-select"
                  value={newMarketKey}
                  onChange={(e) => handleNewMarketChange(e.target.value)}
                  className="w-full min-w-0 max-w-full min-h-[44px] px-3 rounded-[10px] bg-[var(--surface-2)] border border-[var(--line)] text-[13px] text-[var(--text)]"
                >
                  {SLIP_MARKET_DROPDOWN_OPTIONS.map((opt) => (
                    <option key={opt.key} value={opt.key}>
                      {opt.label(newHome.trim(), newAway.trim())}
                    </option>
                  ))}
                </select>
                <div className="grid grid-cols-2 gap-2 min-w-0">
                  <select
                    aria-label="Line"
                    data-testid="manual-line-select"
                    value={manualLineOptions.length > 0 ? newLine : ''}
                    disabled={manualLineOptions.length === 0}
                    onChange={(e) => setNewLine(e.target.value)}
                    className="w-full min-w-0 max-w-full min-h-[44px] px-3 rounded-[10px] bg-[var(--surface-2)] border border-[var(--line)] text-[13px] text-[var(--text)] font-mono tabular-nums disabled:opacity-50"
                  >
                    {manualLineOptions.length === 0 ? (
                      <option value="">No line</option>
                    ) : (
                      manualLineOptions.map((lineVal) => (
                        <option key={lineVal} value={String(lineVal)}>
                          {formatLineChoiceLabel(newMarketKey, lineVal)}
                        </option>
                      ))
                    )}
                  </select>
                  <input
                    type="number"
                    step="0.01"
                    min="1.01"
                    value={newOdds}
                    onChange={(e) => setNewOdds(e.target.value)}
                    placeholder="Odds"
                    className="w-full min-w-0 min-h-[44px] px-3 rounded-[10px] bg-[var(--surface-2)] border border-[var(--line)] text-[13px] text-[var(--text)] tabular-nums"
                  />
                </div>
              </div>
              <div className="flex items-center justify-end">
                <button
                  type="submit"
                  disabled={isRematching}
                  className="min-h-[44px] px-4 rounded-[12px] bg-[var(--accent-fill)] text-[var(--accent-ink)] text-[13px] font-bold flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
                >
                  {isRematching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                  <span>Add leg</span>
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* Alerts (single message only: error never appears next to green success banner) */}
      {errorMessage ? (
        <div
          role="alert"
          data-testid="slip-scan-error-alert"
          className="p-3.5 rounded-[12px] bg-[var(--danger-soft)] border border-[var(--danger)]/35 text-[var(--danger)] text-[13px] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 min-w-0 max-w-full"
        >
          <div className="flex items-start gap-2 min-w-0 flex-1">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="min-w-0 break-words leading-[1.45]">{errorMessage}</span>
          </div>
          {isSaveError ? (
            <button
              type="button"
              disabled={isSaving || isAnalysingStage2}
              onClick={() => void handleConfirmLooksRight()}
              data-testid="slip-scan-save-again-btn"
              className="self-start sm:self-center shrink-0 min-h-[40px] px-3.5 rounded-[10px] bg-[var(--surface)] border border-[var(--danger)]/30 text-[var(--text)] hover:text-[var(--accent)] text-[12.5px] font-semibold whitespace-nowrap disabled:opacity-50"
            >
              {isSaving ? 'Saving...' : 'Save again'}
            </button>
          ) : quota.enabled ? (
            <button
              type="button"
              onClick={handlePasteTextInstead}
              data-testid="slip-scan-error-paste-btn"
              className="self-start sm:self-center shrink-0 min-h-[40px] px-3.5 rounded-[10px] bg-[var(--surface)] border border-[var(--danger)]/30 text-[var(--text)] hover:text-[var(--accent)] text-[12.5px] font-semibold whitespace-nowrap"
            >
              Paste text instead
            </button>
          ) : null}
        </div>
      ) : noticeMessage && !stage2Analysis ? (
        <div className="p-3 rounded-[12px] bg-[var(--accent-soft)] text-[var(--accent)] text-[12.5px] flex items-start gap-2 min-w-0 max-w-full">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span className="min-w-0 break-words">{noticeMessage}</span>
        </div>
      ) : null}

      {/* Stage 2 Analysing Skeleton (zero blank areas) */}
      {isAnalysingStage2 && (
        <div
          data-testid="stage2-loading-skeleton"
          className="space-y-3 min-w-0 max-w-full"
        >
          <div className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-4 space-y-3 animate-pulse">
            <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--accent)]">
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              <span>Analysing legs against model probabilities...</span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div className="h-14 rounded-[12px] bg-[var(--surface-2)]" />
              <div className="h-14 rounded-[12px] bg-[var(--surface-2)]" />
              <div className="h-14 rounded-[12px] bg-[var(--surface-2)]" />
            </div>
          </div>
          {[0, 1, 2].map((item) => (
            <div
              key={item}
              className="bg-[var(--surface)] border border-[var(--line)] rounded-[16px] p-4 space-y-2.5 animate-pulse"
            >
              <div className="h-4 w-2/3 rounded bg-[var(--surface-2)]" />
              <div className="h-3 w-1/3 rounded bg-[var(--surface-2)]" />
              <div className="h-2.5 w-full rounded-full bg-[var(--surface-2)]" />
              <div className="h-2.5 w-4/5 rounded-full bg-[var(--surface-2)]" />
            </div>
          ))}
        </div>
      )}

      {/* Stage 2 Summary & Results (shown at top once analysed) */}
      {stage2Analysis && !isAnalysingStage2 && (
        <SlipStage2Results
          analysis={stage2Analysis}
          confirmedLegs={confirmedLegsSnapshot}
          toggles={stage2Toggles}
          swapsByLegId={stage2Swaps}
          canUndoStage2={stage2History.length > 0}
          onChangeToggles={handleChangeStage2Toggles}
          onSwapLeg={handleSwapStage2Leg}
          onUndoLegSwap={handleUndoStage2LegSwap}
          onUndoLastAction={handleUndoLastStage2Action}
          onResetSlipChanges={handleResetStage2Changes}
          onSavedSlip={(saved) => setSavedSlips((prev) => [saved, ...prev])}
          onReCheck={() => void handleReCheckStage2()}
          onRescan={handleRescan}
          isReChecking={isRematching || isAnalysingStage2}
        />
      )}

      {/* Confirmation / Editor Screen (collapsible once Stage 2 results are ready) */}
      {hasScanResult && !isAnalysingStage2 && (
        <div className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-3.5 sm:p-4 space-y-3.5 min-w-0 max-w-full overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
            <div className="min-w-0 flex-1">
              <h2 className="font-display text-[16.5px] font-bold leading-[1.25] text-[var(--text)]">
                {stage2Analysis ? `Edit slip legs (${legs.length})` : 'Review and confirm slip legs'}
              </h2>
              <p className="text-[12px] text-[var(--text-2)] break-words">
                {stage2Analysis
                  ? 'Tap to tweak teams, markets, lines, or odds.'
                  : 'Verify teams, market, line, odds, and matched fixtures.'}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {editHistory.length > 0 && showEditorBody && (
                <button
                  type="button"
                  onClick={handleUndoLastEdit}
                  data-testid="editor-undo-btn"
                  className="min-h-[44px] px-3 rounded-[10px] bg-[var(--surface-2)] text-[12.5px] font-semibold text-[var(--accent)] hover:bg-[var(--accent-soft)] flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Undo2 className="w-4 h-4 shrink-0" />
                  <span>Undo</span>
                </button>
              )}
              {showEditorBody && (
                <button
                  type="button"
                  onClick={() => void rematchLegs(legs)}
                  disabled={isRematching || legs.length === 0}
                  className="min-h-[44px] px-3 rounded-[10px] bg-[var(--surface-2)] text-[12.5px] font-medium text-[var(--text)] hover:text-[var(--accent)] flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
                >
                  <RefreshCw className={`w-4 h-4 shrink-0 ${isRematching ? 'animate-spin' : ''}`} />
                  <span>Refresh</span>
                </button>
              )}
              {stage2Analysis && (
                <button
                  type="button"
                  onClick={() => setEditorExpandedWithResults((v) => !v)}
                  data-testid="editor-toggle-collapse-btn"
                  aria-expanded={showEditorBody}
                  className="min-h-[44px] px-3 rounded-[10px] bg-[var(--surface-2)] text-[12.5px] font-semibold text-[var(--text)] flex items-center gap-1.5 whitespace-nowrap"
                >
                  <span>{showEditorBody ? 'Hide' : 'Edit legs'}</span>
                  {showEditorBody ? (
                    <ChevronUp className="w-4 h-4 shrink-0" />
                  ) : (
                    <ChevronDown className="w-4 h-4 shrink-0" />
                  )}
                </button>
              )}
            </div>
          </div>

          {showEditorBody && (
            <div className="space-y-4 min-w-0 pt-1 border-t border-[var(--line)]">
              {/* Slip Summary Metrics Bar */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 min-w-0">
                <div className="p-2.5 rounded-[12px] bg-[var(--surface-2)] min-w-0">
                  <div className="text-[11px] text-[var(--text-2)] truncate">Bookmaker</div>
                  <input
                    type="text"
                    value={bookmakerName}
                    onChange={(e) => setBookmakerName(e.target.value)}
                    placeholder="Not shown"
                    className="mt-1 w-full min-w-0 bg-transparent text-[13.5px] font-semibold text-[var(--text)] focus:outline-none"
                  />
                </div>
                <div className="p-2.5 rounded-[12px] bg-[var(--surface-2)] min-w-0">
                  <div className="text-[11px] text-[var(--text-2)] truncate">Total odds (read)</div>
                  <div className="mt-1 text-[15px] font-bold text-[var(--text)] font-mono tabular-nums truncate">
                    {formatOddsVal(totalOddsRead)}
                  </div>
                </div>
                <div className="p-2.5 rounded-[12px] bg-[var(--surface-2)] min-w-0">
                  <div className="text-[11px] text-[var(--text-2)] truncate">Total odds (calc)</div>
                  <div className="mt-1 text-[15px] font-bold text-[var(--accent)] font-mono tabular-nums truncate">
                    {formatOddsVal(totalOddsRecomputed)}
                  </div>
                </div>
                <div className="p-2.5 rounded-[12px] bg-[var(--surface-2)] min-w-0">
                  <div className="text-[11px] text-[var(--text-2)] truncate">Stake</div>
                  <div className="mt-1 text-[15px] font-bold text-[var(--text)] font-mono tabular-nums truncate">
                    {stakeRead !== null ? stakeRead.toLocaleString('en-US') : 'N/A'}
                  </div>
                </div>
              </div>

              {/* Editable Legs List */}
              {legs.length === 0 ? (
                <div className="p-6 text-center rounded-[14px] bg-[var(--surface-2)] space-y-2 min-w-0">
                  <p className="text-[13.5px] font-semibold text-[var(--text)]">No legs in list</p>
                  <p className="text-[12px] text-[var(--text-2)]">
                    Add a leg manually or upload another slip screenshot.
                  </p>
                </div>
              ) : (
                <div className="space-y-3 min-w-0">
                  {legs.map((leg, idx) => {
                    const lowTeams = leg.confidence.teams.band === 'low';
                    const lowMarket = leg.confidence.market.band === 'low' || leg.confidence.selection.band === 'low';
                    const lowOdds = leg.confidence.odds.band === 'low';
                    const isUnsupported = leg.marketMapping.status === 'unsupported';
                    const legLeagueLabel =
                      leg.matchedFixture?.competitionName ||
                      leg.inferredLeague ||
                      leg.league ||
                      'League not identified';
                    const scopedSelectionLabel = formatSlipScopedSelectionLabel({
                      marketCode: leg.marketMapping.marketCode,
                      homeTeam: leg.homeTeam,
                      awayTeam: leg.awayTeam,
                      line: leg.line,
                      rawMarketText: leg.rawMarketText,
                      selection: leg.selection,
                      canonicalLabel: leg.marketMapping.canonicalLabel,
                    });
                    const dropdownKey = inferDropdownKeyFromLeg(leg);
                    const lineOptions = getLineOptionsForKey(dropdownKey, leg.line);

                    return (
                      <div
                        key={leg.id}
                        className={`p-3.5 rounded-[14px] space-y-3 min-w-0 max-w-full overflow-hidden ${
                          isUnsupported ? 'bg-[var(--danger-soft)]/30' : 'bg-[var(--surface-2)]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2 min-w-0">
                          <div className="flex flex-col gap-1 min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                              <span className="text-[12px] font-mono font-bold text-[var(--text-2)] tabular-nums shrink-0">
                                Leg {idx + 1}
                              </span>
                              <span
                                data-testid={`editor-leg-league-${idx}`}
                                className="px-2 py-0.5 rounded-[6px] bg-[var(--surface)] text-[11px] font-medium text-[var(--text-2)] max-w-full truncate"
                              >
                                {legLeagueLabel}
                              </span>
                            </div>
                            <div className="min-w-0">
                              {isUnsupported ? (
                                <span className="inline-block px-2 py-0.5 rounded-[6px] bg-[var(--danger-soft)] text-[11px] font-semibold text-[var(--danger)] max-w-full break-words">
                                  Can&apos;t analyse ({leg.marketMapping.unsupportedReason || 'Unsupported'})
                                </span>
                              ) : leg.marketMapping.status === 'mapped' ? (
                                <span
                                  data-testid={`editor-leg-label-${idx}`}
                                  className="inline-block px-2 py-0.5 rounded-[6px] bg-[var(--accent-soft)] text-[11px] font-semibold text-[var(--accent)] max-w-full break-words"
                                >
                                  {scopedSelectionLabel}
                                </span>
                              ) : (
                                <span className="inline-block px-2 py-0.5 rounded-[6px] bg-[var(--medium-soft)] text-[11px] font-semibold text-[var(--medium)] max-w-full break-words">
                                  Unresolved market wording
                                </span>
                              )}
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => handleRemoveLeg(leg.id)}
                            className="min-h-[44px] px-3 rounded-[10px] bg-[var(--surface)] text-[12px] font-semibold text-[var(--danger)] hover:bg-[var(--danger-soft)] flex items-center gap-1 shrink-0 whitespace-nowrap"
                          >
                            <Trash2 className="w-3.5 h-3.5 shrink-0" />
                            <span>Remove</span>
                          </button>
                        </div>

                        {leg.isUnreadable && (
                          <div className="p-2.5 rounded-[8px] bg-[var(--medium-soft)] text-[11.5px] text-[var(--medium)] flex items-start gap-1.5 min-w-0">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                            <span className="min-w-0 break-words">
                              {leg.unreadableReason || 'Unreadable item left unresolved; please select market details below.'}
                            </span>
                          </div>
                        )}

                        {/* Editable Inputs Grid (Dropdowns for Market and Line, >=44px tap targets) */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 min-w-0">
                          <div className="min-w-0">
                            <label className="block text-[11px] text-[var(--text-2)] mb-1 truncate">
                              Home team {lowTeams && <span className="text-[var(--medium)] font-semibold">Check</span>}
                            </label>
                            <input
                              type="text"
                              value={leg.homeTeam}
                              onFocus={handleTextFieldFocus}
                              onBlur={handleTextFieldBlur}
                              onChange={(e) => handleLegFieldChange(leg.id, 'homeTeam', e.target.value)}
                              className={`w-full min-w-0 max-w-full min-h-[44px] px-3 rounded-[10px] bg-[var(--surface)] border text-[13px] text-[var(--text)] ${
                                lowTeams ? 'border-[var(--medium)]' : 'border-[var(--line)]'
                              }`}
                            />
                          </div>

                          <div className="min-w-0">
                            <label className="block text-[11px] text-[var(--text-2)] mb-1 truncate">
                              Away team {lowTeams && <span className="text-[var(--medium)] font-semibold">Check</span>}
                            </label>
                            <input
                              type="text"
                              value={leg.awayTeam}
                              onFocus={handleTextFieldFocus}
                              onBlur={handleTextFieldBlur}
                              onChange={(e) => handleLegFieldChange(leg.id, 'awayTeam', e.target.value)}
                              className={`w-full min-w-0 max-w-full min-h-[44px] px-3 rounded-[10px] bg-[var(--surface)] border text-[13px] text-[var(--text)] ${
                                lowTeams ? 'border-[var(--medium)]' : 'border-[var(--line)]'
                              }`}
                            />
                          </div>

                          <div className="min-w-0">
                            <label className="block text-[11px] text-[var(--text-2)] mb-1 truncate">
                              Market {lowMarket && <span className="text-[var(--medium)] font-semibold">Check</span>}
                            </label>
                            <select
                              aria-label={`Leg ${idx + 1} market`}
                              data-testid={`editor-leg-market-${idx}`}
                              value={dropdownKey}
                              onChange={(e) => handleLegMarketDropdownChange(leg.id, e.target.value)}
                              className={`w-full min-w-0 max-w-full min-h-[44px] px-3 rounded-[10px] bg-[var(--surface)] border text-[13px] text-[var(--text)] ${
                                lowMarket ? 'border-[var(--medium)]' : 'border-[var(--line)]'
                              }`}
                            >
                              {dropdownKey === 'CUSTOM' && (
                                <option value="CUSTOM">{scopedSelectionLabel}</option>
                              )}
                              {SLIP_MARKET_DROPDOWN_OPTIONS.map((opt) => (
                                <option key={opt.key} value={opt.key}>
                                  {opt.label(leg.homeTeam, leg.awayTeam)}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="min-w-0">
                            <label className="block text-[11px] text-[var(--text-2)] mb-1 truncate">Line</label>
                            <select
                              aria-label={`Leg ${idx + 1} line`}
                              data-testid={`editor-leg-line-${idx}`}
                              value={lineOptions.length > 0 && leg.line !== null ? String(leg.line) : ''}
                              disabled={lineOptions.length === 0}
                              onChange={(e) => handleLegLineDropdownChange(leg.id, e.target.value)}
                              className="w-full min-w-0 max-w-full min-h-[44px] px-3 rounded-[10px] bg-[var(--surface)] border border-[var(--line)] text-[13px] text-[var(--text)] font-mono tabular-nums disabled:opacity-50"
                            >
                              {lineOptions.length === 0 ? (
                                <option value="">No line</option>
                              ) : (
                                lineOptions.map((lineVal) => (
                                  <option key={lineVal} value={String(lineVal)}>
                                    {formatLineChoiceLabel(dropdownKey, lineVal)}
                                  </option>
                                ))
                              )}
                            </select>
                          </div>

                          <div className="min-w-0">
                            <label className="block text-[11px] text-[var(--text-2)] mb-1 truncate">
                              Odds {lowOdds && <span className="text-[var(--medium)] font-semibold">Check</span>}
                            </label>
                            <input
                              type="number"
                              step="0.01"
                              min="1.01"
                              value={leg.odds ?? ''}
                              onFocus={handleTextFieldFocus}
                              onBlur={handleTextFieldBlur}
                              onChange={(e) => handleLegFieldChange(leg.id, 'odds', e.target.value)}
                              className={`w-full min-w-0 max-w-full min-h-[44px] px-3 rounded-[10px] bg-[var(--surface)] border text-[13px] text-[var(--text)] font-mono tabular-nums ${
                                lowOdds ? 'border-[var(--medium)]' : 'border-[var(--line)]'
                              }`}
                            />
                          </div>
                        </div>

                        {/* Fixture Matching Status Row */}
                        {!isUnsupported && (
                          <div className="pt-2 border-t border-[var(--line)] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[12px] min-w-0">
                            {leg.matchStatus === 'matched' && leg.matchedFixture && (
                              <div className="flex items-start gap-2 text-[var(--text)] min-w-0">
                                <CheckCircle2 className="w-4 h-4 text-[var(--accent)] shrink-0 mt-0.5" />
                                <span className="min-w-0 break-words">
                                  Matched: <strong>{leg.matchedFixture.homeTeamName} vs {leg.matchedFixture.awayTeamName}</strong> · {leg.matchedFixture.competitionName} ·{' '}
                                  <span className="font-mono tabular-nums">{formatKickoffShort(leg.matchedFixture.kickoffTime)}</span>{' '}
                                  <span className="text-[11px] text-[var(--accent)] font-mono tabular-nums">
                                    ({Math.round(leg.matchConfidence * 100)}%)
                                  </span>
                                </span>
                              </div>
                            )}

                            {leg.matchStatus === 'already_started_or_finished' && leg.matchedFixture && (
                              <div className="flex items-start gap-2 text-[var(--medium)] min-w-0">
                                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                                <span className="min-w-0 break-words">
                                  Already kicked off or finished: <strong>{leg.matchedFixture.homeTeamName} vs {leg.matchedFixture.awayTeamName}</strong> ({leg.matchedFixture.competitionName}, {leg.matchedFixture.status})
                                </span>
                              </div>
                            )}

                            {leg.matchStatus === 'no_data' && (
                              <div className="flex items-start gap-2 text-[var(--text-2)] min-w-0">
                                <Info className="w-4 h-4 text-[var(--medium)] shrink-0 mt-0.5" />
                                <span className="min-w-0 break-words">
                                  {leg.inferredLeagueCovered && leg.inferredLeague
                                    ? `${leg.inferredLeague} is covered, but no upcoming ${leg.homeTeam} vs ${leg.awayTeam} fixture is in the current schedule.`
                                    : leg.inferredLeague || leg.league
                                    ? `${leg.inferredLeague || leg.league}: no upcoming fixture found in the active schedule.`
                                    : 'No upcoming fixture found in the active schedule.'}
                                </span>
                              </div>
                            )}

                            {leg.matchStatus === 'ambiguous' && (
                              <div className="w-full min-w-0 space-y-1.5">
                                <div className="flex items-start gap-1.5 text-[var(--medium)] font-medium min-w-0">
                                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                                  <span className="min-w-0 break-words">Multiple possible fixtures found. Choose the exact match:</span>
                                </div>
                                <select
                                  value={leg.matchedFixture?.fixtureId || ''}
                                  onChange={(e) => handleSelectCandidateFixture(leg.id, e.target.value)}
                                  className="w-full min-w-0 max-w-full min-h-[44px] px-3 rounded-[10px] bg-[var(--surface)] border border-[var(--medium)] text-[13px] text-[var(--text)]"
                                >
                                  <option value="">Select matching fixture...</option>
                                  {leg.candidateFixtures.map((c) => (
                                    <option key={c.fixtureId} value={c.fixtureId}>
                                      {c.homeTeamName} vs {c.awayTeamName} · {c.competitionName} · {formatKickoffShort(c.kickoffTime)} ({Math.round(c.confidence * 100)}%)
                                    </option>
                                  ))}
                                </select>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Save Option + Confirm CTA */}
              <div className="pt-3 border-t border-[var(--line)] flex flex-col sm:flex-row sm:items-center justify-between gap-3 min-w-0">
                <label className="inline-flex items-start sm:items-center gap-2 text-[12.5px] text-[var(--text)] cursor-pointer select-none min-h-[44px] min-w-0">
                  <input
                    type="checkbox"
                    checked={saveSlipChecked}
                    onChange={(e) => setSaveSlipChecked(e.target.checked)}
                    className="w-4 h-4 shrink-0 mt-0.5 sm:mt-0 accent-[var(--accent-fill)]"
                  />
                  <span className="min-w-0 break-words">Save confirmed legs to my account (no image or booking code stored)</span>
                </label>

                <button
                  type="button"
                  onClick={() => void handleConfirmLooksRight()}
                  disabled={legs.length === 0 || isSaving || isAnalysingStage2}
                  className="w-full sm:w-auto min-h-[44px] px-5 rounded-[12px] bg-[var(--accent-fill)] text-[var(--accent-ink)] text-[13.5px] font-bold flex items-center justify-center gap-2 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {isSaving || isAnalysingStage2 ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4" />
                  )}
                  <span>{isAnalysingStage2 ? 'Analysing legs...' : 'Looks right, analyse'}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Saved Confirmed Slips & Privacy Delete */}
      <div
        className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-4 space-y-2.5 min-w-0 max-w-full"
        data-testid="saved-slips-section"
      >
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <Bookmark className="w-4 h-4 text-[var(--accent)] shrink-0" />
            <h3 className="font-display text-[15px] font-semibold text-[var(--text)] truncate">
              Saved confirmed slips
            </h3>
          </div>
          {savedSlips.length > 0 && (
            <button
              type="button"
              onClick={() => setDeleteSheetOpen(true)}
              data-testid="delete-saved-slips-trigger"
              className="min-h-[44px] px-3 rounded-[10px] bg-[var(--danger-soft)]/50 text-[var(--danger)] text-[12px] font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete saved slips</span>
            </button>
          )}
        </div>

        {savedSlips.length === 0 ? (
          <p className="text-[12px] text-[var(--text-3)]" data-testid="no-saved-slips-text">
            No saved slips yet
          </p>
        ) : (
          <div className="space-y-2 min-w-0">
            {savedSlips.map((slip) => (
              <div
                key={slip.id}
                className="p-3 rounded-[12px] bg-[var(--surface-2)] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[12.5px] min-w-0"
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="font-semibold text-[var(--text)] truncate">
                    {slip.bookmakerName ? `${slip.bookmakerName} · ` : ''}
                    {slip.legs.length} {slip.legs.length === 1 ? 'leg' : 'legs'}
                  </div>
                  <div className="text-[11.5px] text-[var(--text-2)] truncate">
                    {slip.legs.map((l) => `${l.homeTeam} vs ${l.awayTeam}`).join(' · ')}
                  </div>
                </div>
                <div className="text-left sm:text-right shrink-0 font-mono tabular-nums text-[12px]">
                  <span className="text-[var(--accent)] font-bold">
                    {formatOddsVal(slip.totalOddsRecomputed ?? slip.totalOddsRead)}
                  </span>
                  <div className="text-[11px] text-[var(--text-3)]">
                    {formatKickoffShort(slip.createdAt)}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Delete Confirmation Sheet */}
      {mounted &&
        deleteSheetOpen &&
        createPortal(
          <div
            className="fixed inset-x-0 top-0 bottom-[calc(62px+max(16px,env(safe-area-inset-bottom,0px)))] z-[110] bg-black/60 backdrop-blur-[2px] flex items-end justify-center md:bottom-0 md:items-center md:p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Delete saved slips"
            data-testid="delete-saved-slips-sheet"
            onClick={() => !isDeletingSaved && setDeleteSheetOpen(false)}
          >
            <div
              className="w-full max-w-[430px] md:max-w-[420px] bg-[var(--surface)] border-t md:border border-[var(--line)] rounded-t-[20px] md:rounded-[20px] shadow-2xl overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="md:hidden pt-2 pb-1 flex justify-center">
                <span className="w-9 h-1 rounded-full bg-[var(--border-strong)]" />
              </div>
              <div className="px-4 py-3 border-b border-[var(--line)] flex items-center justify-between gap-2">
                <h2 className="font-display text-[16px] font-semibold text-[var(--text)]">
                  Delete saved slips
                </h2>
                <button
                  type="button"
                  onClick={() => setDeleteSheetOpen(false)}
                  disabled={isDeletingSaved}
                  aria-label="Close confirmation"
                  className="w-9 h-9 rounded-[10px] bg-[var(--surface-2)] text-[var(--text-2)] flex items-center justify-center shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="px-4 py-4 space-y-2 text-[13px] text-[var(--text-2)] leading-[1.5]">
                <p>
                  Delete all {savedSlips.length} saved {savedSlips.length === 1 ? 'slip' : 'slips'} from your account? This cannot be undone.
                </p>
              </div>
              <div className="px-4 py-3 border-t border-[var(--line)] flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setDeleteSheetOpen(false)}
                  disabled={isDeletingSaved}
                  className="flex-1 min-h-[44px] px-4 rounded-[12px] bg-[var(--surface-2)] text-[13px] font-medium text-[var(--text)]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleDeleteSavedSlips()}
                  disabled={isDeletingSaved}
                  data-testid="confirm-delete-saved-slips"
                  className="flex-1 min-h-[44px] px-4 rounded-[12px] bg-[var(--danger)] text-white text-[13px] font-bold flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  {isDeletingSaved ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Trash2 className="w-4 h-4" />
                  )}
                  <span>Delete all</span>
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      <ChangePlanSheet
        open={upgradeSheetOpen}
        onClose={() => setUpgradeSheetOpen(false)}
        initialFocusPlan="pro"
      />

      <p className="text-center text-[11.5px] text-[var(--text-3)] pt-1">
        {RESPONSIBLE_GAMBLING_LINE}
      </p>
    </div>
  );
}
