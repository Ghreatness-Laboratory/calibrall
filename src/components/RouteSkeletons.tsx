import React from 'react';
import LogoLoader from '@/components/LogoLoader';

export function FixtureListSkeleton(_props?: { cards?: number }) {
  return (
    <LogoLoader
      fullScreen
      size={56}
      noun="Fixtures"
      subtitle="Getting today's matches and picks."
    />
  );
}

export function MarketsListSkeleton(_props?: { rows?: number }) {
  return (
    <LogoLoader
      fullScreen
      size={56}
      noun="Markets"
      subtitle="Finding qualifying games for each market."
    />
  );
}

export function RecordSkeleton(_props?: { rows?: number }) {
  return (
    <LogoLoader
      fullScreen
      size={56}
      noun="Your record"
      subtitle="Getting settled picks and calibration stats."
    />
  );
}
