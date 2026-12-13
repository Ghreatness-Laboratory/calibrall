import React from 'react';
import LogoLoader from '@/components/LogoLoader';

export default function PredictionsLoading() {
  return (
    <LogoLoader
      fullScreen
      size={56}
      noun="Picks"
      subtitle="Getting today's model picks and probabilities."
    />
  );
}
