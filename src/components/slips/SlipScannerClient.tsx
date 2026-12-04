'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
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
} from 'lucide-react';
import { useAuth } from '@/lib/context/AuthContext';
import { SLIP_SCANNER_CONFIG, getSlipScannerTierPolicy } from '@/lib/tiers';
import { compressSlipImageClient } from '@/lib/slips/clientImageCompress';
import { formatSlipScopedSelectionLabel } from '@/lib/slips/marketDictionary';
import {
  ConfirmedScannedSlipLeg,
  MatchedFixtureCandidate,
  SavedScannedSlip,
  ScannedSlipLeg,
  SlipExtractionResult,
  SlipScanQuotaStatus,
  Stage2AnalysisResult,
  Stage2SuggestionToggleMap,
} from '@/lib/slips/scannerTypes';
import { buildDefaultToggles, RESPONSIBLE_GAMBLING_LINE } from '@/lib/slips/slipStage2Summary';
import SlipStage2Results from './SlipStage2Results';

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
  const [textInput, setTextInput] = useState<string>('');
  const [isScanning, setIsScanning] = useState<boolean>(false);
  const [isRematching, setIsRematching] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [isDeletingSaved, setIsDeletingSaved] = useState<boolean>(false);

  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);
  const [compressionNote, setCompressionNote] = useState<string | null>(null);
  const [noticeExpanded, setNoticeExpanded] = useState<boolean>(false);
  const [deleteSheetOpen, setDeleteSheetOpen] = useState<boolean>(false);
  const [mounted, setMounted] = useState<boolean>(false);

  const [bookmakerName, setBookmakerName] = useState<string>('');
  const [totalOddsRead, setTotalOddsRead] = useState<number | null>(null);
  const [stakeRead, setStakeRead] = useState<number | null>(null);
  const [legs, setLegs] = useState<ScannedSlipLeg[]>([]);
  const [hasScanResult, setHasScanResult] = useState<boolean>(false);
  const [saveSlipChecked, setSaveSlipChecked] = useState<boolean>(false);
  const [scanAlreadyCharged, setScanAlreadyCharged] = useState<boolean>(false);
  const [isAnalysingStage2, setIsAnalysingStage2] = useState<boolean>(false);
  const [stage2Analysis, setStage2Analysis] = useState<Stage2AnalysisResult | null>(null);
  const [stage2Toggles, setStage2Toggles] = useState<Stage2SuggestionToggleMap>({});
  const [confirmedLegsSnapshot, setConfirmedLegsSnapshot] = useState<ConfirmedScannedSlipLeg[]>([]);

  const [savedSlips, setSavedSlips] = useState<SavedScannedSlip[]>([]);

  // Manual add leg form state
  const [newHome, setNewHome] = useState<string>('');
  const [newAway, setNewAway] = useState<string>('');
  const [newLeague, setNewLeague] = useState<string>('');
  const [newMarket, setNewMarket] = useState<string>('');
  const [newSelection, setNewSelection] = useState<string>('');
  const [newLine, setNewLine] = useState<string>('');
  const [newOdds, setNewOdds] = useState<string>('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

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
        fetch('/api/slip-scan', { cache: 'no-store' }),
        fetch('/api/slip-scan/saved', { cache: 'no-store' }),
      ]);
      if (qRes.ok) {
        const qJson = await qRes.json();
        if (qJson?.quota) setQuota(qJson.quota);
      }
      if (sRes.ok) {
        const sJson = await sRes.json();
        if (Array.isArray(sJson?.slips)) setSavedSlips(sJson.slips);
      }
    } catch {
      // safe fallback
    }
  }, [isAuthenticated]);

  useEffect(() => {
    void loadQuotaAndSaved();
  }, [loadQuotaAndSaved]);

  const applyExtractionResult = (data: SlipExtractionResult) => {
    setBookmakerName(data.bookmakerName || '');
    setTotalOddsRead(data.totalOddsRead);
    setStakeRead(data.stake);
    setLegs(data.legs || []);
    setHasScanResult(true);
    setStage2Analysis(null);
    setStage2Toggles({});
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
      setNoticeMessage('No readable legs found. Edit or add legs manually below.');
    } else if (data.cacheHit) {
      setNoticeMessage('Loaded cached extraction (uploaded image immediately discarded).');
    } else {
      setNoticeMessage('Extracted legs ready for your review. Uploaded image has been discarded.');
    }
  };

  const handleImageBlob = useCallback(
    async (blob: Blob) => {
      if (!quota.enabled) {
        setErrorMessage('Bet Slip Scanner requires Premium access.');
        return;
      }
      setErrorMessage(null);
      setNoticeMessage(null);
      setCompressionNote(null);
      setIsScanning(true);

      try {
        const compressed = await compressSlipImageClient(blob, SLIP_SCANNER_CONFIG.maxImageBytesClient);
        const kb = Math.round(compressed.byteLength / 1024);
        setCompressionNote(
          compressed.wasCompressed
            ? `Compressed to ${kb} KB (${compressed.width}×${compressed.height}) before upload`
            : `Image size ${kb} KB (${compressed.width}×${compressed.height})`
        );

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
          setErrorMessage(json?.error || `Scan failed (${res.status}).`);
          return;
        }
        applyExtractionResult(json as SlipExtractionResult);
      } catch (err: any) {
        setErrorMessage(err?.message || 'Unable to process uploaded image.');
      } finally {
        setIsScanning(false);
      }
    },
    [quota.enabled]
  );

  const handleTextSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!textInput.trim()) {
      setErrorMessage('Paste at least one leg line first.');
      return;
    }
    setErrorMessage(null);
    setNoticeMessage(null);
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
        setErrorMessage(json?.error || 'Could not parse pasted text.');
        return;
      }
      applyExtractionResult(json as SlipExtractionResult);
    } catch {
      setErrorMessage('Network error while parsing pasted slip text.');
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
      setStage2Toggles(buildDefaultToggles(analysisResult.legs, 'safer'));
    } catch {
      setErrorMessage('Network error while re-checking slip legs.');
    } finally {
      setIsAnalysingStage2(false);
    }
  };

  const handleLegFieldChange = (
    legId: string,
    field: 'homeTeam' | 'awayTeam' | 'league' | 'rawMarketText' | 'selection' | 'line' | 'odds',
    value: string
  ) => {
    setStage2Analysis(null);
    setLegs((prev) =>
      prev.map((leg) => {
        if (leg.id !== legId) return leg;
        if (field === 'line') {
          const parsed = value.trim() === '' ? null : Number(value);
          return { ...leg, line: parsed !== null && Number.isFinite(parsed) ? parsed : null };
        }
        if (field === 'odds') {
          const parsed = value.trim() === '' ? null : Number(value);
          return { ...leg, odds: parsed !== null && Number.isFinite(parsed) ? parsed : null };
        }
        return { ...leg, [field]: value };
      })
    );
  };

  const handleSelectCandidateFixture = (legId: string, fixtureId: string) => {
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
    setStage2Analysis(null);
    setLegs((prev) => prev.filter((l) => l.id !== legId));
  };

  const handleManualAddLeg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newHome.trim() || !newAway.trim() || !newSelection.trim()) {
      setErrorMessage('Home team, away team, and selection are required to add a leg.');
      return;
    }

    const lineNum = newLine.trim() !== '' && Number.isFinite(Number(newLine)) ? Number(newLine) : null;
    const oddsNum = newOdds.trim() !== '' && Number.isFinite(Number(newOdds)) ? Number(newOdds) : null;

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
        rawMarketText: newMarket.trim() || newSelection.trim(),
        selection: newSelection.trim(),
        line: lineNum,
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
        setLegs(json.legs);
        setHasScanResult(true);
        setNewHome('');
        setNewAway('');
        setNewLeague('');
        setNewMarket('');
        setNewSelection('');
        setNewLine('');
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
          setErrorMessage(json?.error || 'Unable to save confirmed slip.');
          setIsSaving(false);
          return;
        }
        if (json?.slip) {
          setSavedSlips((prev) => [json.slip as SavedScannedSlip, ...prev]);
        }
      } catch {
        setErrorMessage('Error saving confirmed slip.');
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
        setErrorMessage(json?.error || 'Unable to analyse slip legs right now.');
        return;
      }
      const analysisResult = json as Stage2AnalysisResult;
      if (analysisResult.quota) setQuota(analysisResult.quota);
      setScanAlreadyCharged(true);
      setConfirmedLegsSnapshot(confirmedLegs);
      setStage2Analysis(analysisResult);
      setStage2Toggles(buildDefaultToggles(analysisResult.legs, 'safer'));
    } catch {
      setErrorMessage('Network error while running Stage 2 slip analysis.');
    } finally {
      setIsAnalysingStage2(false);
    }
  };

  const handleDeleteSavedSlips = async () => {
    setIsDeletingSaved(true);
    setErrorMessage(null);
    try {
      const res = await fetch('/api/slip-scan/saved', { method: 'DELETE' });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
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

  return (
    <div className="space-y-3.5 py-1 min-w-0 max-w-full overflow-x-clip">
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

      {/* Premium Gate */}
      {!quota.enabled && (
        <div className="bg-[var(--surface)] border border-[var(--medium)]/40 rounded-[18px] p-4 sm:p-5 space-y-3 min-w-0">
          <div className="flex items-start gap-3 min-w-0">
            <Lock className="w-5 h-5 text-[var(--medium)] shrink-0 mt-0.5" />
            <div className="space-y-1.5 min-w-0">
              <h2 className="font-display text-[16px] font-bold text-[var(--text)]">
                Premium access required
              </h2>
              <p className="text-[13px] text-[var(--text-2)] leading-[1.5]">
                Bet Slip Scanner is available on Premium (5 scans per day; Admin unlimited). Upgrade your plan to upload screenshots or parse slip legs.
              </p>
              <div className="pt-1">
                <Link
                  href="/pricing?feature=slip_scanner"
                  className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-[12px] bg-[var(--accent-fill)] text-[var(--accent-ink)] text-[13px] font-bold whitespace-nowrap"
                >
                  <span>Upgrade to Premium</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Compact Merged Privacy & Booking Code Notice */}
      <div
        data-testid="slip-scan-notice-box"
        className="bg-[var(--surface)] border border-[var(--line)] rounded-[12px] px-3 py-2 text-[12px] text-[var(--text-2)] min-w-0 max-w-full"
      >
        <div className="flex items-start justify-between gap-2 min-w-0">
          <div className="flex items-start gap-2 min-w-0 flex-1">
            <ShieldCheck className="w-4 h-4 text-[var(--accent)] shrink-0 mt-0.5" />
            <span className={noticeExpanded ? 'leading-[1.45] break-words' : 'truncate leading-[1.45]'}>
              Slip images are deleted right after reading. Booking codes can&apos;t be read, so upload the legs view or paste the legs.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setNoticeExpanded((v) => !v)}
            data-testid="slip-scan-notice-toggle"
            className="text-[11.5px] font-semibold text-[var(--accent)] hover:underline shrink-0 whitespace-nowrap py-0.5 px-1"
          >
            {noticeExpanded ? 'Less' : 'More'}
          </button>
        </div>
      </div>

      {/* Input Section */}
      {quota.enabled && (
        <div className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-3.5 sm:p-4 space-y-3.5 min-w-0 max-w-full">
          {/* 3-Option Equal-Width Segmented Control */}
          <div
            role="tablist"
            aria-label="Input mode"
            data-testid="slip-scan-mode-switch"
            className="grid grid-cols-3 gap-1 p-1 rounded-[12px] bg-[var(--surface-2)] border border-[var(--line)] min-w-0 w-full"
          >
            <button
              type="button"
              role="tab"
              aria-selected={inputMode === 'image'}
              onClick={() => setInputMode('image')}
              className={`min-h-[40px] px-1.5 rounded-[9px] text-[12px] font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap min-w-0 ${
                inputMode === 'image'
                  ? 'bg-[var(--surface)] text-[var(--accent)] shadow-sm border border-[var(--line)]'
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
              onClick={() => setInputMode('text')}
              className={`min-h-[40px] px-1.5 rounded-[9px] text-[12px] font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap min-w-0 ${
                inputMode === 'text'
                  ? 'bg-[var(--surface)] text-[var(--accent)] shadow-sm border border-[var(--line)]'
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
              onClick={() => setInputMode('manual')}
              className={`min-h-[40px] px-1.5 rounded-[9px] text-[12px] font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap min-w-0 ${
                inputMode === 'manual'
                  ? 'bg-[var(--surface)] text-[var(--accent)] shadow-sm border border-[var(--line)]'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
            >
              <Plus className="w-3.5 h-3.5 shrink-0 hidden sm:block" />
              <span className="truncate">Add manually</span>
            </button>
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
                  if (!isScanning) fileInputRef.current?.click();
                }}
                onKeyDown={(e) => {
                  if ((e.key === 'Enter' || e.key === ' ') && !isScanning) {
                    e.preventDefault();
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
                  <div className="flex flex-col items-center gap-2 py-4">
                    <Loader2 className="w-7 h-7 animate-spin text-[var(--accent)]" />
                    <p className="text-[13.5px] font-semibold text-[var(--text)]">
                      Extracting bet slip legs and matching fixtures...
                    </p>
                    {compressionNote && (
                      <p className="text-[11.5px] text-[var(--text-2)] tabular-nums">{compressionNote}</p>
                    )}
                  </div>
                ) : (
                  <>
                    <p className="text-[13.5px] font-semibold text-[var(--text)] [@media(pointer:fine)]:lg:hidden">
                      Upload a screenshot or take a photo
                    </p>
                    <p className="hidden [@media(pointer:fine)]:lg:block text-[13.5px] font-semibold text-[var(--text)]">
                      Drop PNG, JPG, or WebP slip here, or paste from clipboard (Ctrl+V / Cmd+V)
                    </p>
                    <div className="grid grid-cols-2 sm:flex sm:items-center sm:justify-center gap-2.5 pt-0.5 min-w-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          fileInputRef.current?.click();
                        }}
                        className="min-h-[44px] px-3 sm:px-4 rounded-[12px] bg-[var(--accent-fill)] text-[var(--accent-ink)] text-[13px] font-bold flex items-center justify-center gap-1.5 whitespace-nowrap min-w-0"
                      >
                        <Upload className="w-4 h-4 shrink-0" />
                        <span className="truncate">Choose image</span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          cameraInputRef.current?.click();
                        }}
                        className="min-h-[44px] px-3 sm:px-4 rounded-[12px] bg-[var(--surface)] border border-[var(--line)] text-[var(--text)] hover:border-[var(--accent)] text-[13px] font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap min-w-0"
                      >
                        <Camera className="w-4 h-4 text-[var(--accent)] shrink-0" />
                        <span className="truncate">Take photo</span>
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          ) : inputMode === 'text' ? (
            <form onSubmit={handleTextSubmit} className="space-y-3 min-w-0">
              <label className="block text-[12px] text-[var(--text-2)] break-words">
                One leg per line (for example: <span className="font-mono text-[var(--text)]">Arsenal vs Chelsea | Over 2.5 goals | 1.85</span>)
              </label>
              <textarea
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                rows={5}
                placeholder={'Arsenal vs Chelsea | Over 2.5 | 1.85\nBarcelona vs Real Madrid | GG | 1.62'}
                className="w-full rounded-[12px] bg-[var(--surface-2)] border border-[var(--line)] p-3 text-[13px] text-[var(--text)] placeholder:text-[var(--text-3)] focus:outline-none focus:border-[var(--accent)]"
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
            </form>
          ) : (
            <form onSubmit={handleManualAddLeg} className="space-y-3 min-w-0">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 min-w-0">
                <input
                  type="text"
                  value={newHome}
                  onChange={(e) => setNewHome(e.target.value)}
                  placeholder="Home team (required)"
                  className="w-full min-w-0 min-h-[44px] px-3 rounded-[10px] bg-[var(--surface-2)] border border-[var(--line)] text-[13px] text-[var(--text)]"
                />
                <input
                  type="text"
                  value={newAway}
                  onChange={(e) => setNewAway(e.target.value)}
                  placeholder="Away team (required)"
                  className="w-full min-w-0 min-h-[44px] px-3 rounded-[10px] bg-[var(--surface-2)] border border-[var(--line)] text-[13px] text-[var(--text)]"
                />
                <input
                  type="text"
                  value={newLeague}
                  onChange={(e) => setNewLeague(e.target.value)}
                  placeholder="League (optional)"
                  className="w-full min-w-0 min-h-[44px] px-3 rounded-[10px] bg-[var(--surface-2)] border border-[var(--line)] text-[13px] text-[var(--text)]"
                />
                <input
                  type="text"
                  value={newMarket}
                  onChange={(e) => setNewMarket(e.target.value)}
                  placeholder="Market label (e.g. O/U 2.5, 1X2, GG)"
                  className="w-full min-w-0 min-h-[44px] px-3 rounded-[10px] bg-[var(--surface-2)] border border-[var(--line)] text-[13px] text-[var(--text)]"
                />
                <input
                  type="text"
                  value={newSelection}
                  onChange={(e) => setNewSelection(e.target.value)}
                  placeholder="Selection (required, e.g. Over 2.5)"
                  className="w-full min-w-0 min-h-[44px] px-3 rounded-[10px] bg-[var(--surface-2)] border border-[var(--line)] text-[13px] text-[var(--text)]"
                />
                <div className="grid grid-cols-2 gap-2 min-w-0">
                  <input
                    type="number"
                    step="0.25"
                    value={newLine}
                    onChange={(e) => setNewLine(e.target.value)}
                    placeholder="Line"
                    className="w-full min-w-0 min-h-[44px] px-3 rounded-[10px] bg-[var(--surface-2)] border border-[var(--line)] text-[13px] text-[var(--text)] tabular-nums"
                  />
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

      {/* Alerts */}
      {errorMessage && (
        <div className="p-3.5 rounded-[12px] bg-[var(--danger-soft)] border border-[var(--danger)]/35 text-[var(--danger)] text-[13px] flex items-start gap-2 min-w-0 max-w-full">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span className="min-w-0 break-words">{errorMessage}</span>
        </div>
      )}

      {noticeMessage && (
        <div className="p-3.5 rounded-[12px] bg-[var(--accent-soft)] border border-[var(--accent)]/30 text-[var(--accent)] text-[12.5px] flex items-start gap-2 min-w-0 max-w-full">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span className="min-w-0 break-words">{noticeMessage}</span>
        </div>
      )}

      {/* Confirmation Screen */}
      {hasScanResult && (
        <div className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-3.5 sm:p-4 space-y-4 min-w-0 max-w-full overflow-hidden">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[var(--line)] pb-3 min-w-0">
            <div className="min-w-0">
              <h2 className="font-display text-[17px] font-bold text-[var(--text)]">
                Review and confirm slip legs
              </h2>
              <p className="text-[12px] text-[var(--text-2)] break-words">
                Verify teams, market, line, odds, and matched fixtures before Stage 2 analysis.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void rematchLegs(legs)}
                disabled={isRematching || legs.length === 0}
                className="min-h-[40px] px-3 rounded-[10px] border border-[var(--line)] bg-[var(--surface-2)] text-[12px] font-medium text-[var(--text)] hover:border-[var(--accent)] flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isRematching ? 'animate-spin' : ''}`} />
                <span>Refresh matches</span>
              </button>
            </div>
          </div>

          {/* Slip Summary Metrics Bar */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 min-w-0">
            <div className="p-3 rounded-[12px] bg-[var(--surface-2)] border border-[var(--line)] min-w-0">
              <div className="text-[11px] text-[var(--text-2)] truncate">Bookmaker</div>
              <input
                type="text"
                value={bookmakerName}
                onChange={(e) => setBookmakerName(e.target.value)}
                placeholder="Not shown"
                className="mt-1 w-full min-w-0 bg-transparent text-[13.5px] font-semibold text-[var(--text)] focus:outline-none"
              />
            </div>
            <div className="p-3 rounded-[12px] bg-[var(--surface-2)] border border-[var(--line)] min-w-0">
              <div className="text-[11px] text-[var(--text-2)] truncate">Total odds (as read)</div>
              <div className="mt-1 text-[15px] font-bold text-[var(--text)] font-mono tabular-nums truncate">
                {formatOddsVal(totalOddsRead)}
              </div>
            </div>
            <div className="p-3 rounded-[12px] bg-[var(--surface-2)] border border-[var(--line)] min-w-0">
              <div className="text-[11px] text-[var(--text-2)] truncate">Total odds (recomputed)</div>
              <div className="mt-1 text-[15px] font-bold text-[var(--accent)] font-mono tabular-nums truncate">
                {formatOddsVal(totalOddsRecomputed)}
              </div>
            </div>
            <div className="p-3 rounded-[12px] bg-[var(--surface-2)] border border-[var(--line)] min-w-0">
              <div className="text-[11px] text-[var(--text-2)] truncate">Stake (if visible)</div>
              <div className="mt-1 text-[15px] font-bold text-[var(--text)] font-mono tabular-nums truncate">
                {stakeRead !== null ? stakeRead.toLocaleString('en-US') : 'N/A'}
              </div>
            </div>
          </div>

          {/* Editable Legs List */}
          {legs.length === 0 ? (
            <div className="p-6 text-center rounded-[14px] bg-[var(--surface-2)] border border-[var(--line)] space-y-2 min-w-0">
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

                return (
                  <div
                    key={leg.id}
                    className={`p-3.5 rounded-[14px] border space-y-3 min-w-0 max-w-full overflow-hidden ${
                      isUnsupported
                        ? 'bg-[var(--danger-soft)]/40 border-[var(--danger)]/40'
                        : 'bg-[var(--surface-2)] border-[var(--line)]'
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
                            className="px-2 py-0.5 rounded-[6px] bg-[var(--surface)] border border-[var(--line)] text-[11px] font-medium text-[var(--text-2)] max-w-full truncate"
                          >
                            {legLeagueLabel}
                          </span>
                        </div>
                        <div className="min-w-0">
                          {isUnsupported ? (
                            <span className="inline-block px-2 py-0.5 rounded-[6px] bg-[var(--danger-soft)] border border-[var(--danger)]/40 text-[11px] font-semibold text-[var(--danger)] max-w-full break-words">
                              Can&apos;t analyse ({leg.marketMapping.unsupportedReason || 'Unsupported'})
                            </span>
                          ) : leg.marketMapping.status === 'mapped' ? (
                            <span
                              data-testid={`editor-leg-label-${idx}`}
                              className="inline-block px-2 py-0.5 rounded-[6px] bg-[var(--accent-soft)] border border-[var(--accent)]/30 text-[11px] font-semibold text-[var(--accent)] max-w-full break-words"
                            >
                              {scopedSelectionLabel}
                            </span>
                          ) : (
                            <span className="inline-block px-2 py-0.5 rounded-[6px] bg-[var(--medium-soft)] border border-[var(--medium)]/30 text-[11px] font-semibold text-[var(--medium)] max-w-full break-words">
                              Unresolved market wording
                            </span>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleRemoveLeg(leg.id)}
                        className="min-h-[36px] px-2.5 rounded-[8px] border border-[var(--line)] text-[12px] text-[var(--danger)] hover:bg-[var(--danger-soft)] flex items-center gap-1 shrink-0 whitespace-nowrap"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Remove leg</span>
                        <span className="sm:hidden">Remove</span>
                      </button>
                    </div>

                    {leg.isUnreadable && (
                      <div className="p-2 rounded-[8px] bg-[var(--medium-soft)] border border-[var(--medium)]/30 text-[11.5px] text-[var(--medium)] flex items-start gap-1.5 min-w-0">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span className="min-w-0 break-words">
                          {leg.unreadableReason || 'Unreadable item left unresolved; please enter details manually.'}
                        </span>
                      </div>
                    )}

                    {/* Editable Inputs Grid */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 min-w-0">
                      <div className="min-w-0">
                        <label className="block text-[11px] text-[var(--text-2)] mb-1 truncate">
                          Home team {lowTeams && <span className="text-[var(--medium)] font-semibold">Low confidence</span>}
                        </label>
                        <input
                          type="text"
                          value={leg.homeTeam}
                          onChange={(e) => handleLegFieldChange(leg.id, 'homeTeam', e.target.value)}
                          className={`w-full min-w-0 max-w-full min-h-[40px] px-2.5 rounded-[10px] bg-[var(--surface)] border text-[12.5px] text-[var(--text)] ${
                            lowTeams ? 'border-[var(--medium)]' : 'border-[var(--line)]'
                          }`}
                        />
                      </div>

                      <div className="min-w-0">
                        <label className="block text-[11px] text-[var(--text-2)] mb-1 truncate">
                          Away team {lowTeams && <span className="text-[var(--medium)] font-semibold">Low confidence</span>}
                        </label>
                        <input
                          type="text"
                          value={leg.awayTeam}
                          onChange={(e) => handleLegFieldChange(leg.id, 'awayTeam', e.target.value)}
                          className={`w-full min-w-0 max-w-full min-h-[40px] px-2.5 rounded-[10px] bg-[var(--surface)] border text-[12.5px] text-[var(--text)] ${
                            lowTeams ? 'border-[var(--medium)]' : 'border-[var(--line)]'
                          }`}
                        />
                      </div>

                      <div className="min-w-0">
                        <label className="block text-[11px] text-[var(--text-2)] mb-1 truncate">
                          Printed market {lowMarket && <span className="text-[var(--medium)] font-semibold">Low confidence</span>}
                        </label>
                        <input
                          type="text"
                          value={leg.rawMarketText}
                          onChange={(e) => handleLegFieldChange(leg.id, 'rawMarketText', e.target.value)}
                          className={`w-full min-w-0 max-w-full min-h-[40px] px-2.5 rounded-[10px] bg-[var(--surface)] border text-[12.5px] text-[var(--text)] ${
                            lowMarket ? 'border-[var(--medium)]' : 'border-[var(--line)]'
                          }`}
                        />
                      </div>

                      <div className="min-w-0">
                        <label className="block text-[11px] text-[var(--text-2)] mb-1 truncate">
                          Selection {lowMarket && <span className="text-[var(--medium)] font-semibold">Check</span>}
                        </label>
                        <input
                          type="text"
                          value={leg.selection}
                          onChange={(e) => handleLegFieldChange(leg.id, 'selection', e.target.value)}
                          className={`w-full min-w-0 max-w-full min-h-[40px] px-2.5 rounded-[10px] bg-[var(--surface)] border text-[12.5px] text-[var(--text)] ${
                            lowMarket ? 'border-[var(--medium)]' : 'border-[var(--line)]'
                          }`}
                        />
                      </div>

                      <div className="min-w-0">
                        <label className="block text-[11px] text-[var(--text-2)] mb-1 truncate">Line</label>
                        <input
                          type="number"
                          step="0.25"
                          value={leg.line ?? ''}
                          onChange={(e) => handleLegFieldChange(leg.id, 'line', e.target.value)}
                          className="w-full min-w-0 max-w-full min-h-[40px] px-2.5 rounded-[10px] bg-[var(--surface)] border border-[var(--line)] text-[12.5px] text-[var(--text)] font-mono tabular-nums"
                        />
                      </div>

                      <div className="min-w-0">
                        <label className="block text-[11px] text-[var(--text-2)] mb-1 truncate">
                          Odds {lowOdds && <span className="text-[var(--medium)] font-semibold">Low confidence</span>}
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="1.01"
                          value={leg.odds ?? ''}
                          onChange={(e) => handleLegFieldChange(leg.id, 'odds', e.target.value)}
                          className={`w-full min-w-0 max-w-full min-h-[40px] px-2.5 rounded-[10px] bg-[var(--surface)] border text-[12.5px] text-[var(--text)] font-mono tabular-nums ${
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
                              className="w-full min-w-0 max-w-full min-h-[40px] px-2.5 rounded-[10px] bg-[var(--surface)] border border-[var(--medium)] text-[12.5px] text-[var(--text)]"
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

      {/* Stage 2 Analysis & Improved Slips */}
      {stage2Analysis && (
        <SlipStage2Results
          analysis={stage2Analysis}
          confirmedLegs={confirmedLegsSnapshot}
          toggles={stage2Toggles}
          onChangeToggles={setStage2Toggles}
          onSavedSlip={(saved) => setSavedSlips((prev) => [saved, ...prev])}
          onReCheck={() => void handleReCheckStage2()}
          isReChecking={isRematching || isAnalysingStage2}
        />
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
              className="min-h-[36px] px-3 rounded-[10px] border border-[var(--danger)]/40 bg-[var(--danger-soft)]/50 text-[var(--danger)] text-[12px] font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0"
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
          <div className="space-y-2.5 min-w-0">
            {savedSlips.map((slip) => (
              <div
                key={slip.id}
                className="p-3 rounded-[12px] bg-[var(--surface-2)] border border-[var(--line)] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[12.5px] min-w-0"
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
                  className="w-9 h-9 rounded-[10px] border border-[var(--line)] bg-[var(--surface-2)] text-[var(--text-2)] flex items-center justify-center shrink-0"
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
                  className="flex-1 min-h-[44px] px-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface-2)] text-[13px] font-medium text-[var(--text)]"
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

      <p className="text-center text-[11.5px] text-[var(--text-3)] pt-1">
        {RESPONSIBLE_GAMBLING_LINE}
      </p>
    </div>
  );
}
