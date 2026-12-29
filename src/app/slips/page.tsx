import React from 'react';
import dynamic from 'next/dynamic';
import LogoLoader from '@/components/LogoLoader';

const SlipBuilderView = dynamic(() => import('@/components/slips/SlipBuilderView'), {
  ssr: false,
  loading: () => (
    <LogoLoader size={56} noun="Bet Builder" />
  ),
});

export const metadata = {
  title: 'Slip Builder · Calibrall',
  description: 'Build multi leg match combinations from calibrated probabilities and stored prices.',
};

export default function SlipsPage() {
  return <SlipBuilderView />;
}
