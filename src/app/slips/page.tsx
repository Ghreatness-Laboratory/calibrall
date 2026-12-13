import React from 'react';
import nextDynamic from 'next/dynamic';
import LogoLoader from '@/components/LogoLoader';

const SlipBuilderView = nextDynamic(() => import('@/components/slips/SlipBuilderView'), {
  ssr: false,
  loading: () => (
    <LogoLoader
      fullScreen
      size={56}
      noun="Slips"
      subtitle="Getting today's top picks and slip options."
    />
  ),
});

export const metadata = {
  title: 'Slip Builder · Calibrall',
  description: 'Build multi leg match combinations from calibrated probabilities and stored prices.',
};

export default function SlipsPage() {
  return <SlipBuilderView />;
}
