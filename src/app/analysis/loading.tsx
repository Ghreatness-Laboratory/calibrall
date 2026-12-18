import React from 'react';
import LogoLoader from '@/components/LogoLoader';

export default function AnalysisLoading() {
  return (
    <LogoLoader
      fullScreen
      size={56}
      noun="Analysis"
      subtitle="Getting today's model picks and probabilities."
    />
  );
}
