import React from 'react';
import LogoLoader from '@/components/LogoLoader';

export default function PerformanceLoading() {
  return (
    <LogoLoader
      fullScreen
      size={56}
      noun="Your record"
      subtitle="Getting settled picks and calibration stats."
    />
  );
}
