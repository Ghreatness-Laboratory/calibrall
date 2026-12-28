'use client';

import React, { useState, useMemo, useEffect } from 'react';
import Image from 'next/image';
import { lookupTeamCrest } from '@/lib/data/teamCrests';
import { getTeamInitials, getTeamBadgeColor } from '@/lib/data/teamCrestUtils';
import {
  isInternalBasketballTeamId,
  resolveBasketballTeamDisplayName,
  resolveBasketballTeamLogoUrl,
} from '@/lib/basketball/teamDisplay';

export { getTeamInitials, getTeamBadgeColor };

interface TeamCrestProps {
  crestUrl?: string | null;
  fallbackCrestUrl?: string | null;
  teamName: string;
  teamAbbr?: string | null;
  canonicalTeamId?: string;
  size?: number;
  className?: string;
}

function isUsableCrestImageUrl(url?: string | null): url is string {
  if (!url || typeof url !== 'string') return false;
  const clean = url.trim();
  if (!clean) return false;
  if (clean.startsWith('/crests/')) return true;
  if (clean.startsWith('data:image/')) return true;
  if (clean.startsWith('https://') || clean.startsWith('http://')) return true;
  return false;
}

export default function TeamCrest({
  crestUrl,
  fallbackCrestUrl,
  teamName,
  teamAbbr,
  canonicalTeamId,
  size = 28,
  className = '',
}: TeamCrestProps) {
  const resolvedName = useMemo(() => {
    if (isInternalBasketballTeamId(teamName)) {
      return resolveBasketballTeamDisplayName(teamName);
    }
    if (!teamName && isInternalBasketballTeamId(canonicalTeamId)) {
      return resolveBasketballTeamDisplayName(canonicalTeamId);
    }
    return teamName;
  }, [teamName, canonicalTeamId]);

  // Ordered fallback chain:
  // 1) Primary crestUrl (provider / DB-cached logo_url / Supabase Storage /crests/)
  // 2) Old source fallback (fallbackCrestUrl prop)
  // 3) Verified bundled local crest asset (public/crests/bbt_*.webp or football VERIFIED_CRESTS_MAP)
  // 4) Deterministic initials circle with stable team id color
  const imageCandidates = useMemo(() => {
    const candidates: string[] = [];
    const seen = new Set<string>();
    const addCandidate = (raw?: string | null) => {
      if (!isUsableCrestImageUrl(raw)) return;
      const trimmed = raw.trim();
      if (!seen.has(trimmed)) {
        seen.add(trimmed);
        candidates.push(trimmed);
      }
    };

    addCandidate(crestUrl);
    addCandidate(fallbackCrestUrl);

    if (isInternalBasketballTeamId(canonicalTeamId)) {
      addCandidate(resolveBasketballTeamLogoUrl(canonicalTeamId));
    }

    const record =
      lookupTeamCrest(canonicalTeamId) ||
      lookupTeamCrest(resolvedName);
    if (record && record.verified && record.crestUrl) {
      addCandidate(record.crestUrl);
    }

    return candidates;
  }, [crestUrl, fallbackCrestUrl, canonicalTeamId, resolvedName]);

  const candidatesKey = imageCandidates.join('|');
  const [candidateIdx, setCandidateIdx] = useState(0);

  useEffect(() => {
    setCandidateIdx(0);
  }, [candidatesKey]);

  const styleDimension = {
    width: `${size}px`,
    height: `${size}px`,
    minWidth: `${size}px`,
    minHeight: `${size}px`,
    maxWidth: `${size}px`,
    maxHeight: `${size}px`,
  };

  const badgeBg = useMemo(
    () => getTeamBadgeColor(canonicalTeamId || resolvedName),
    [canonicalTeamId, resolvedName]
  );

  const activeUrl = candidateIdx < imageCandidates.length ? imageCandidates[candidateIdx] : null;

  if (!activeUrl) {
    const cleanAbbr =
      teamAbbr && typeof teamAbbr === 'string'
        ? teamAbbr.trim().toUpperCase().replace(/[^A-Z0-9]/g, '')
        : '';
    // Provider abbreviations are sometimes the whole team name (e.g. TAMWORTH);
    // only trust short ones, otherwise derive 2-3 letter initials from the name.
    const initials = cleanAbbr && cleanAbbr.length <= 4 ? cleanAbbr : getTeamInitials(resolvedName);
    const fontPx = Math.max(7, Math.round(size * (initials.length >= 4 ? 0.28 : 0.34)));
    return (
      <div
        style={{
          ...styleDimension,
          backgroundColor: badgeBg,
          fontSize: `${fontPx}px`,
          lineHeight: 1,
        }}
        className={`shrink-0 rounded-full overflow-hidden border border-[var(--line)] flex items-center justify-center font-bold text-[#EEF2F0] select-none tracking-tight ${className}`}
        title={`${resolvedName} logo`}
        aria-label={`${resolvedName} logo fallback`}
      >
        {initials}
      </div>
    );
  }

  return (
    <div
      style={styleDimension}
      className={`shrink-0 rounded-full flex items-center justify-center overflow-hidden bg-[var(--surface-2)] border border-[var(--line)] relative ${className}`}
    >
      <Image
        src={activeUrl}
        alt={`${resolvedName} logo`}
        width={size}
        height={size}
        unoptimized
        loading="lazy"
        className="w-full h-full object-contain p-0.5"
        onError={() => setCandidateIdx((prev) => prev + 1)}
      />
    </div>
  );
}
