import React from 'react';
import LogoLoader from '@/components/LogoLoader';

// These used to draw grey placeholder cards. They now show the Calibrall logo, a status line
// and a seconds counter, so people can see the app is working and how long it has been.

export function FixtureListSkeleton(_props: { cards?: number } = {}) {
  return <LogoLoader size={56} noun="Fixtures" />;
}

export function MarketsListSkeleton(_props: { rows?: number } = {}) {
  return <LogoLoader size={56} noun="Markets" />;
}

export function RecordSkeleton(_props: { rows?: number } = {}) {
  return <LogoLoader size={56} noun="Record" />;
}
