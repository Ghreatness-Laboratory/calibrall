import React from 'react';
import LogoLoader from '@/components/LogoLoader';

export default function MatchesLoading() {
  return (
    <LogoLoader
      fullScreen
      size={56}
      noun="Fixtures"
      subtitle="Getting today's matches and picks."
    />
  );
}
