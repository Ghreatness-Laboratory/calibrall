'use client';

import React, { useState, useMemo, useEffect } from 'react';
import { lookupTeamCrest } from '@/lib/data/teamCrests';
import { getTeamInitials, getTeamBadgeColor } from '@/lib/data/teamCrestUtils';

export { getTeamInitials, getTeamBadgeColor };

interface TeamCrestProps {
  crestUrl?: string | null;
  fallbackCrestUrl?: string | null;
  teamName: string;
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
  canonicalTeamId,
  size = 28,
  className = '',
}: TeamCrestProps) {
  // Ordered fallback chain:
  // 1) Primary crestUrl (Supabase Storage /crests/ or teams.logo_url)
  // 2) Old source fallback (fallbackCrestUrl prop / provider crest / VERIFIED_CRESTS_MAP)
  // 3) Deterministic initials circle with stable team id color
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

    const record =
      lookupTeamCrest(canonicalTeamId) ||
      lookupTeamCrest(teamName);
    if (record && record.verified && record.crestUrl) {
      addCandidate(record.crestUrl);
    }

    return candidates;
  }, [crestUrl, fallbackCrestUrl, canonicalTeamId, teamName]);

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
    () => getTeamBadgeColor(canonicalTeamId || teamName),
    [canonicalTeamId, teamName]
  );

  const activeUrl = candidateIdx < imageCandidates.length ? imageCandidates[candidateIdx] : null;

  if (!activeUrl) {
    const initials = getTeamInitials(teamName);
    return (
      <div
        style={{
          ...styleDimension,
          backgroundColor: badgeBg,
        }}
        className={`shrink-0 rounded-full border border-[var(--line)] flex items-center justify-center text-[10.5px] font-bold text-[#EEF2F0] select-none tracking-tight ${className}`}
        title={`${teamName} crest`}
        aria-label={`${teamName} crest fallback`}
      >
        {initials}
      </div>
    );
  }

  return (
    <div
      style={styleDimension}
      className={`shrink-0 rounded-full flex items-center justify-center overflow-hidden bg-[var(--surface-2)] border border-[var(--line)] ${className}`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={activeUrl}
        alt={`${teamName} crest`}
        loading="lazy"
        referrerPolicy="no-referrer"
        className="w-full h-full object-contain p-0.5"
        onError={() => setCandidateIdx((prev) => prev + 1)}
      />
    </div>
  );
}
