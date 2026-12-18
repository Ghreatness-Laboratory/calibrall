import React from 'react';
import LogoLoader from '@/components/LogoLoader';

export default function DashboardLoading() {
  return (
    <LogoLoader
      fullScreen
      size={52}
      noun="Dashboard"
      subtitle="Getting today's slate and league summaries."
    />
  );
}
