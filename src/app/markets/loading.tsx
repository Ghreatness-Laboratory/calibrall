import React from 'react';
import LogoLoader from '@/components/LogoLoader';

export default function MarketsLoading() {
  return (
    <LogoLoader
      fullScreen
      size={56}
      noun="Markets"
      subtitle="Finding qualifying games for each market."
    />
  );
}
