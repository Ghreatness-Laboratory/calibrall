'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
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
} from 'lucide-react';
import { useAuth } from '@/lib/context/AuthContext';
import { SLIP_SCANNER_CONFIG, getSlipScannerTierPolicy } from '@/lib/tiers';
import { compressSlipImageClient } from '@/lib/slips/clientImageCompress';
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

  const [inputMode, setInputMode] = useState<'image' | 'text'>('image');
  const [textInput, setTextInput] = useState<string>('');
  const [isScanning, setIsScanning] = useState<boolean>(false);
  const [isRematching, setIsRematching] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [isDeletingSaved, setIsDeletingSaved] = useState<boolean>(false);

  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);
  const [compressionNote, setCompressionNote] = useState<string | null>(null);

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
  const [showAddForm, setShowAddForm] = useState<boolean>(false);
  const [newHome, setNewHome] = useState<string>('');
  const [newAway, setNewAway] = useState<string>('');
  const [newLeague, setNewLeague] = useState<string>('');
  const [newMarket, setNewMarket] = useState<string>('');
  const [newSelection, setNewSelection] = useState<string>('');
  const [newLine, setNewLine] = useState<string>('');
  const [newOdds, setNewOdds] = useState<string>('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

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

  const rematchLegs = async (updatedLegs: ScannedSlipLeg[]) => {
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
        setLegs(json.legs);
        setStage2Analysis(null);
      } else {
        setErrorMessage(json?.error || 'Failed to rematch legs.');
      }
    } catch {
      setErrorMessage('Unable to reach fixture matching endpoint.');
    } finally {
      setIsRematching(false);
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
        setShowAddForm(false);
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
    <div className="space-y-4 py-1">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 text-[12px] text-[var(--text-2)]">
            <Link href="/predictions" className="hover:text-[var(--accent)] transition-colors">
              Analysis
            </Link>
            <span>/</span>
            <span className="text-[var(--text)] font-medium">Bet Slip Scanner</span>
          </div>
          <h1 className="font-display text-[26px] font-bold leading-[1.15] text-[var(--text)] tracking-[-0.02em]">
            Bet slip scanner
          </h1>
          <p className="text-[12.5px] text-[var(--text-2)] leading-[1.5]">
            Upload a screenshot, capture with your camera, or paste legs for fixture matching and review.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="px-3 py-2 rounded-[12px] bg-[var(--surface)] border border-[var(--line)] text-[12px] font-medium text-[var(--text)] tabular-nums whitespace-nowrap">
            {quotaRemainingText}
          </span>
        </div>
      </div>

      {/* Premium Gate */}
      {!quota.enabled && (
        <div className="bg-[var(--surface)] border border-[var(--medium)]/40 rounded-[18px] p-5 space-y-3">
          <div className="flex items-start gap-3">
            <Lock className="w-5 h-5 text-[var(--medium)] shrink-0 mt-0.5" />
            <div className="space-y-1.5">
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

      {/* Privacy & Booking Code Notice */}
      <div className="bg-[var(--surface)] border border-[var(--line)] rounded-[14px] p-3.5 text-[12px] text-[var(--text-2)] space-y-1.5">
        <div className="flex items-start gap-2">
          <ShieldCheck className="w-4 h-4 text-[var(--accent)] shrink-0 mt-0.5" />
          <span>
            Privacy: Uploaded slip images are discarded immediately after extraction. Account numbers, balances, names, and booking codes are never stored.
          </span>
        </div>
        <div className="flex items-start gap-2">
          <Info className="w-4 h-4 text-[var(--medium)] shrink-0 mt-0.5" />
          <span>
            Booking codes cannot be resolved because there is no bookmaker API. Upload the legs view or type/paste the legs directly.
          </span>
        </div>
      </div>

      {/* Input Section */}
      {quota.enabled && (
        <div className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-4 space-y-4">
          {/* Mode Tabs */}
          <div className="flex items-center justify-between gap-2 flex-wrap border-b border-[var(--line)] pb-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setInputMode('image')}
                className={`min-h-[44px] px-4 rounded-[12px] text-[13px] font-semibold flex items-center gap-2 border transition-colors whitespace-nowrap ${
                  inputMode === 'image'
                    ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]'
                    : 'bg-[var(--surface-2)] border-[var(--line)] text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
              >
                <Upload className="w-4 h-4" />
                <span>Screenshot or photo</span>
              </button>
              <button
                type="button"
                onClick={() => setInputMode('text')}
                className={`min-h-[44px] px-4 rounded-[12px] text-[13px] font-semibold flex items-center gap-2 border transition-colors whitespace-nowrap ${
                  inputMode === 'text'
                    ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]'
                    : 'bg-[var(--surface-2)] border-[var(--line)] text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
              >
                <FileText className="w-4 h-4" />
                <span>Type or paste the legs</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowAddForm((v) => !v)}
              className="min-h-[44px] px-3.5 rounded-[12px] border border-[var(--line)] bg-[var(--surface-2)] text-[12.5px] font-medium text-[var(--text)] hover:border-[var(--accent)] flex items-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-4 h-4 text-[var(--accent)]" />
              <span>Manual add leg</span>
            </button>
          </div>

          {inputMode === 'image' ? (
            <div className="space-y-3">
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
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const file = e.dataTransfer.files?.[0];
                  if (file) void handleImageBlob(file);
                }}
                className="border border-dashed border-[var(--border-strong)] rounded-[14px] bg-[var(--surface-2)] p-6 text-center space-y-3"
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
                    <p className="text-[13.5px] font-semibold text-[var(--text)]">
                      Drop PNG, JPG, or WebP slip here, or paste from clipboard (Ctrl+V / Cmd+V)
                    </p>
                    <p className="text-[12px] text-[var(--text-2)]">
                      Images are compressed client side under 1.5 MB before upload.
                    </p>
                    <div className="flex items-center justify-center gap-2.5 flex-wrap pt-1">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="min-h-[44px] px-4 rounded-[12px] bg-[var(--accent-fill)] text-[var(--accent-ink)] text-[13px] font-bold flex items-center gap-2 whitespace-nowrap"
                      >
                        <Upload className="w-4 h-4" />
                        <span>Choose image</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => cameraInputRef.current?.click()}
                        className="min-h-[44px] px-4 rounded-[12px] bg-[var(--surface)] border border-[var(--line)] text-[var(--text)] hover:border-[var(--accent)] text-[13px] font-semibold flex items-center gap-2 whitespace-nowrap"
                      >
                        <Camera className="w-4 h-4 text-[var(--accent)]" />
                        <span>Take photo</span>
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          ) : (
            <form onSubmit={handleTextSubmit} className="space-y-3">
              <label className="block text-[12px] text-[var(--text-2)]">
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
          )}

          {/* Manual Add Leg Form */}
          {showAddForm && (
            <form
              onSubmit={handleManualAddLeg}
              className="border-t border-[var(--line)] pt-4 space-y-3"
            >
              <div className="text-[13px] font-semibold text-[var(--text)]">Add leg manually</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                <input
                  type="text"
                  value={newHome}
                  onChange={(e) => setNewHome(e.target.value)}
                  placeholder="Home team (required)"
                  className="min-h-[44px] px-3 rounded-[10px] bg-[var(--surface-2)] border border-[var(--line)] text-[13px] text-[var(--text)]"
                />
                <input
                  type="text"
                  value={newAway}
                  onChange={(e) => setNewAway(e.target.value)}
                  placeholder="Away team (required)"
                  className="min-h-[44px] px-3 rounded-[10px] bg-[var(--surface-2)] border border-[var(--line)] text-[13px] text-[var(--text)]"
                />
                <input
                  type="text"
                  value={newLeague}
                  onChange={(e) => setNewLeague(e.target.value)}
                  placeholder="League (optional)"
                  className="min-h-[44px] px-3 rounded-[10px] bg-[var(--surface-2)] border border-[var(--line)] text-[13px] text-[var(--text)]"
                />
                <input
                  type="text"
                  value={newMarket}
                  onChange={(e) => setNewMarket(e.target.value)}
                  placeholder="Market label (e.g. O/U 2.5, 1X2, GG)"
                  className="min-h-[44px] px-3 rounded-[10px] bg-[var(--surface-2)] border border-[var(--line)] text-[13px] text-[var(--text)]"
                />
                <input
                  type="text"
                  value={newSelection}
                  onChange={(e) => setNewSelection(e.target.value)}
                  placeholder="Selection (required, e.g. Over 2.5)"
                  className="min-h-[44px] px-3 rounded-[10px] bg-[var(--surface-2)] border border-[var(--line)] text-[13px] text-[var(--text)]"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    step="0.25"
                    value={newLine}
                    onChange={(e) => setNewLine(e.target.value)}
                    placeholder="Line"
                    className="min-h-[44px] px-3 rounded-[10px] bg-[var(--surface-2)] border border-[var(--line)] text-[13px] text-[var(--text)] tabular-nums"
                  />
                  <input
                    type="number"
                    step="0.01"
                    min="1.01"
                    value={newOdds}
                    onChange={(e) => setNewOdds(e.target.value)}
                    placeholder="Odds"
                    className="min-h-[44px] px-3 rounded-[10px] bg-[var(--surface-2)] border border-[var(--line)] text-[13px] text-[var(--text)] tabular-nums"
                  />
                </div>
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddForm(false)}
                  className="min-h-[40px] px-3.5 rounded-[10px] border border-[var(--line)] text-[12.5px] text-[var(--text-2)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isRematching}
                  className="min-h-[40px] px-4 rounded-[10px] bg-[var(--accent-fill)] text-[var(--accent-ink)] text-[12.5px] font-bold flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  <span>Add leg</span>
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* Alerts */}
      {errorMessage && (
        <div className="p-3.5 rounded-[12px] bg-[var(--danger-soft)] border border-[var(--danger)]/35 text-[var(--danger)] text-[13px] flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMessage}</span>
        </div>
      )}

      {noticeMessage && (
        <div className="p-3.5 rounded-[12px] bg-[var(--accent-soft)] border border-[var(--accent)]/30 text-[var(--accent)] text-[12.5px] flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{noticeMessage}</span>
        </div>
      )}

      {/* Confirmation Screen */}
      {hasScanResult && (
        <div className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-4 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[var(--line)] pb-3">
            <div>
              <h2 className="font-display text-[17px] font-bold text-[var(--text)]">
                Review and confirm slip legs
              </h2>
              <p className="text-[12px] text-[var(--text-2)]">
                Verify teams, market, line, odds, and matched fixtures before Stage 2 analysis.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void rematchLegs(legs)}
                disabled={isRematching || legs.length === 0}
                className="min-h-[40px] px-3 rounded-[10px] border border-[var(--line)] bg-[var(--surface-2)] text-[12px] font-medium text-[var(--text)] hover:border-[var(--accent)] flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isRematching ? 'animate-spin' : ''}`} />
                <span>Refresh matches</span>
              </button>
              <button
                type="button"
                onClick={() => setShowAddForm(true)}
                className="min-h-[40px] px-3 rounded-[10px] border border-[var(--line)] bg-[var(--surface-2)] text-[12px] font-medium text-[var(--text)] hover:border-[var(--accent)] flex items-center gap-1.5 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5 text-[var(--accent)]" />
                <span>Add leg</span>
              </button>
            </div>
          </div>

          {/* Slip Summary Metrics Bar */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="p-3 rounded-[12px] bg-[var(--surface-2)] border border-[var(--line)]">
              <div className="text-[11px] text-[var(--text-2)]">Bookmaker</div>
              <input
                type="text"
                value={bookmakerName}
                onChange={(e) => setBookmakerName(e.target.value)}
                placeholder="Not shown"
                className="mt-1 w-full bg-transparent text-[13.5px] font-semibold text-[var(--text)] focus:outline-none"
              />
            </div>
            <div className="p-3 rounded-[12px] bg-[var(--surface-2)] border border-[var(--line)]">
              <div className="text-[11px] text-[var(--text-2)]">Total odds (as read)</div>
              <div className="mt-1 text-[15px] font-bold text-[var(--text)] font-mono tabular-nums">
                {formatOddsVal(totalOddsRead)}
              </div>
            </div>
            <div className="p-3 rounded-[12px] bg-[var(--surface-2)] border border-[var(--line)]">
              <div className="text-[11px] text-[var(--text-2)]">Total odds (recomputed)</div>
              <div className="mt-1 text-[15px] font-bold text-[var(--accent)] font-mono tabular-nums">
                {formatOddsVal(totalOddsRecomputed)}
              </div>
            </div>
            <div className="p-3 rounded-[12px] bg-[var(--surface-2)] border border-[var(--line)]">
              <div className="text-[11px] text-[var(--text-2)]">Stake (if visible)</div>
              <div className="mt-1 text-[15px] font-bold text-[var(--text)] font-mono tabular-nums">
                {stakeRead !== null ? stakeRead.toLocaleString('en-US') : 'N/A'}
              </div>
            </div>
          </div>

          {/* Editable Legs List */}
          {legs.length === 0 ? (
            <div className="p-6 text-center rounded-[14px] bg-[var(--surface-2)] border border-[var(--line)] space-y-2">
              <p className="text-[13.5px] font-semibold text-[var(--text)]">No legs in list</p>
              <p className="text-[12px] text-[var(--text-2)]">
                Add a leg manually or upload another slip screenshot.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {legs.map((leg, idx) => {
                const lowTeams = leg.confidence.teams.band === 'low';
                const lowMarket = leg.confidence.market.band === 'low' || leg.confidence.selection.band === 'low';
                const lowOdds = leg.confidence.odds.band === 'low';
                const isUnsupported = leg.marketMapping.status === 'unsupported';

                return (
                  <div
                    key={leg.id}
                    className={`p-3.5 rounded-[14px] border space-y-3 ${
                      isUnsupported
                        ? 'bg-[var(--danger-soft)]/40 border-[var(--danger)]/40'
                        : 'bg-[var(--surface-2)] border-[var(--line)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2">
                        <span className="text-[12px] font-mono font-bold text-[var(--text-2)] tabular-nums">
                          Leg {idx + 1}
                        </span>
                        {isUnsupported ? (
                          <span className="px-2 py-0.5 rounded-[6px] bg-[var(--danger-soft)] border border-[var(--danger)]/40 text-[11px] font-semibold text-[var(--danger)]">
                            Can&apos;t analyse ({leg.marketMapping.unsupportedReason || 'Unsupported'})
                          </span>
                        ) : leg.marketMapping.status === 'mapped' ? (
                          <span className="px-2 py-0.5 rounded-[6px] bg-[var(--accent-soft)] border border-[var(--accent)]/30 text-[11px] font-semibold text-[var(--accent)]">
                            {leg.marketMapping.canonicalLabel} · {leg.marketMapping.marketCode}
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-[6px] bg-[var(--medium-soft)] border border-[var(--medium)]/30 text-[11px] font-semibold text-[var(--medium)]">
                            Unresolved market wording
                          </span>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => handleRemoveLeg(leg.id)}
                        className="min-h-[36px] px-2.5 rounded-[8px] border border-[var(--line)] text-[12px] text-[var(--danger)] hover:bg-[var(--danger-soft)] flex items-center gap-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Remove leg</span>
                      </button>
                    </div>

                    {leg.isUnreadable && (
                      <div className="p-2 rounded-[8px] bg-[var(--medium-soft)] border border-[var(--medium)]/30 text-[11.5px] text-[var(--medium)] flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {leg.unreadableReason || 'Unreadable item left unresolved; please enter details manually.'}
                        </span>
                      </div>
                    )}

                    {/* Editable Inputs Grid */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
                      <div>
                        <label className="block text-[11px] text-[var(--text-2)] mb-1">
                          Home team {lowTeams && <span className="text-[var(--medium)] font-semibold">Low confidence</span>}
                        </label>
                        <input
                          type="text"
                          value={leg.homeTeam}
                          onChange={(e) => handleLegFieldChange(leg.id, 'homeTeam', e.target.value)}
                          className={`w-full min-h-[40px] px-2.5 rounded-[10px] bg-[var(--surface)] border text-[12.5px] text-[var(--text)] ${
                            lowTeams ? 'border-[var(--medium)]' : 'border-[var(--line)]'
                          }`}
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] text-[var(--text-2)] mb-1">
                          Away team {lowTeams && <span className="text-[var(--medium)] font-semibold">Low confidence</span>}
                        </label>
                        <input
                          type="text"
                          value={leg.awayTeam}
                          onChange={(e) => handleLegFieldChange(leg.id, 'awayTeam', e.target.value)}
                          className={`w-full min-h-[40px] px-2.5 rounded-[10px] bg-[var(--surface)] border text-[12.5px] text-[var(--text)] ${
                            lowTeams ? 'border-[var(--medium)]' : 'border-[var(--line)]'
                          }`}
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] text-[var(--text-2)] mb-1">
                          Printed market {lowMarket && <span className="text-[var(--medium)] font-semibold">Low confidence</span>}
                        </label>
                        <input
                          type="text"
                          value={leg.rawMarketText}
                          onChange={(e) => handleLegFieldChange(leg.id, 'rawMarketText', e.target.value)}
                          className={`w-full min-h-[40px] px-2.5 rounded-[10px] bg-[var(--surface)] border text-[12.5px] text-[var(--text)] ${
                            lowMarket ? 'border-[var(--medium)]' : 'border-[var(--line)]'
                          }`}
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] text-[var(--text-2)] mb-1">
                          Selection {lowMarket && <span className="text-[var(--medium)] font-semibold">Check</span>}
                        </label>
                        <input
                          type="text"
                          value={leg.selection}
                          onChange={(e) => handleLegFieldChange(leg.id, 'selection', e.target.value)}
                          className={`w-full min-h-[40px] px-2.5 rounded-[10px] bg-[var(--surface)] border text-[12.5px] text-[var(--text)] ${
                            lowMarket ? 'border-[var(--medium)]' : 'border-[var(--line)]'
                          }`}
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] text-[var(--text-2)] mb-1">Line</label>
                        <input
                          type="number"
                          step="0.25"
                          value={leg.line ?? ''}
                          onChange={(e) => handleLegFieldChange(leg.id, 'line', e.target.value)}
                          className="w-full min-h-[40px] px-2.5 rounded-[10px] bg-[var(--surface)] border border-[var(--line)] text-[12.5px] text-[var(--text)] font-mono tabular-nums"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] text-[var(--text-2)] mb-1">
                          Odds {lowOdds && <span className="text-[var(--medium)] font-semibold">Low confidence</span>}
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="1.01"
                          value={leg.odds ?? ''}
                          onChange={(e) => handleLegFieldChange(leg.id, 'odds', e.target.value)}
                          className={`w-full min-h-[40px] px-2.5 rounded-[10px] bg-[var(--surface)] border text-[12.5px] text-[var(--text)] font-mono tabular-nums ${
                            lowOdds ? 'border-[var(--medium)]' : 'border-[var(--line)]'
                          }`}
                        />
                      </div>
                    </div>

                    {/* Fixture Matching Status Row */}
                    {!isUnsupported && (
                      <div className="pt-2 border-t border-[var(--line)] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[12px]">
                        {leg.matchStatus === 'matched' && leg.matchedFixture && (
                          <div className="flex items-center gap-2 text-[var(--text)]">
                            <CheckCircle2 className="w-4 h-4 text-[var(--accent)] shrink-0" />
                            <span>
                              Matched: <strong>{leg.matchedFixture.homeTeamName} vs {leg.matchedFixture.awayTeamName}</strong> · {leg.matchedFixture.competitionName} ·{' '}
                              <span className="font-mono tabular-nums">{formatKickoffShort(leg.matchedFixture.kickoffTime)}</span>
                            </span>
                            <span className="text-[11px] text-[var(--accent)] font-mono tabular-nums">
                              ({Math.round(leg.matchConfidence * 100)}%)
                            </span>
                          </div>
                        )}

                        {leg.matchStatus === 'already_started_or_finished' && leg.matchedFixture && (
                          <div className="flex items-center gap-2 text-[var(--medium)]">
                            <AlertTriangle className="w-4 h-4 shrink-0" />
                            <span>
                              Already kicked off or finished: <strong>{leg.matchedFixture.homeTeamName} vs {leg.matchedFixture.awayTeamName}</strong> ({leg.matchedFixture.status})
                            </span>
                          </div>
                        )}

                        {leg.matchStatus === 'no_data' && (
                          <div className="flex items-center gap-2 text-[var(--text-2)]">
                            <Info className="w-4 h-4 text-[var(--medium)] shrink-0" />
                            <span>No data: fixture or league is not covered in current stored matches.</span>
                          </div>
                        )}

                        {leg.matchStatus === 'ambiguous' && (
                          <div className="w-full space-y-1.5">
                            <div className="flex items-center gap-1.5 text-[var(--medium)] font-medium">
                              <AlertTriangle className="w-4 h-4 shrink-0" />
                              <span>Multiple possible fixtures found. Choose the exact match:</span>
                            </div>
                            <select
                              value={leg.matchedFixture?.fixtureId || ''}
                              onChange={(e) => handleSelectCandidateFixture(leg.id, e.target.value)}
                              className="w-full min-h-[40px] px-2.5 rounded-[10px] bg-[var(--surface)] border border-[var(--medium)] text-[12.5px] text-[var(--text)]"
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
          <div className="pt-3 border-t border-[var(--line)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 text-[12.5px] text-[var(--text)] cursor-pointer select-none min-h-[44px]">
              <input
                type="checkbox"
                checked={saveSlipChecked}
                onChange={(e) => setSaveSlipChecked(e.target.checked)}
                className="w-4 h-4 accent-[var(--accent-fill)]"
              />
              <span>Save confirmed legs to my account (no image or booking code stored)</span>
            </label>

            <button
              type="button"
              onClick={() => void handleConfirmLooksRight()}
              disabled={legs.length === 0 || isSaving || isAnalysingStage2}
              className="min-h-[44px] px-5 rounded-[12px] bg-[var(--accent-fill)] text-[var(--accent-ink)] text-[13.5px] font-bold flex items-center justify-center gap-2 disabled:opacity-50 whitespace-nowrap"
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
        />
      )}

      {/* Saved Confirmed Slips & Privacy Delete */}
      <div className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bookmark className="w-4 h-4 text-[var(--accent)]" />
            <h3 className="font-display text-[15px] font-semibold text-[var(--text)]">
              Saved confirmed slips
            </h3>
          </div>
          <button
            type="button"
            onClick={() => void handleDeleteSavedSlips()}
            disabled={savedSlips.length === 0 || isDeletingSaved}
            className="min-h-[40px] px-3.5 rounded-[10px] border border-[var(--danger)]/40 bg-[var(--danger-soft)]/50 text-[var(--danger)] text-[12px] font-semibold flex items-center gap-1.5 disabled:opacity-40 whitespace-nowrap"
          >
            {isDeletingSaved ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
            <span>Delete my saved slips</span>
          </button>
        </div>

        {savedSlips.length === 0 ? (
          <p className="text-[12.5px] text-[var(--text-2)]">
            No saved scanned slips on your account.
          </p>
        ) : (
          <div className="space-y-2.5">
            {savedSlips.map((slip) => (
              <div
                key={slip.id}
                className="p-3 rounded-[12px] bg-[var(--surface-2)] border border-[var(--line)] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[12.5px]"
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
                <div className="text-right shrink-0 font-mono tabular-nums text-[12px]">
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

      <p className="text-center text-[11.5px] text-[var(--text-3)] pt-1">
        {RESPONSIBLE_GAMBLING_LINE}
      </p>
    </div>
  );
}
