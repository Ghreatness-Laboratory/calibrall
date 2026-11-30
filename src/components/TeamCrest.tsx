'use client';

import React, { useState, useMemo, useEffect } from 'react';
import { lookupTeamCrest } from '@/lib/data/teamCrests';

import { getTeamInitials, getTeamBadgeColor } from '@/lib/data/teamCrestUtils';

export { getTeamInitials, getTeamBadgeColor };

interface TeamCrestProps {
  crestUrl?: string | null;
  teamName: string;
  canonicalTeamId?: string;
  size?: number;
  className?: string;
}

function isApprovedStoredLogoUrl(url?: string | null): url is string {
  if (!url || typeof url !== 'string') return false;
  const clean = url.trim();
  if (!clean) return false;
  if (clean.startsWith('/crests/')) return true;
  if (clean.startsWith('data:image/')) return true;
  if (clean.includes('/storage/v1/object/public/crests/')) return true;
  return false;
}

export default function TeamCrest({
  crestUrl,
  teamName,
  canonicalTeamId,
  size = 28,
  className = '',
}: TeamCrestProps) {
  const effectiveCrestUrl = useMemo(() => {
    if (isApprovedStoredLogoUrl(crestUrl)) {
      return crestUrl.trim();
    }
    const targetId = canonicalTeamId || teamName;
    const record = lookupTeamCrest(targetId);
    if (record && record.verified && isApprovedStoredLogoUrl(record.crestUrl)) {
      return record.crestUrl;
    }
    return null;
  }, [crestUrl, canonicalTeamId, teamName]);

  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setHasError(false);
  }, [effectiveCrestUrl]);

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

  if (!effectiveCrestUrl || hasError) {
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
        src={effectiveCrestUrl}
        alt={`${teamName} crest`}
        loading="lazy"
        className="w-full h-full object-contain p-0.5"
        onError={() => setHasError(true)}
      />
    </div>
  );
}
