import React from 'react';
import nextDynamic from 'next/dynamic';
import LogoLoader from '@/components/LogoLoader';

const AccountSettingsView = nextDynamic(() => import('@/components/AccountSettingsView'), {
  ssr: false,
  loading: () => <LogoLoader fullScreen size={44} label="Loading account" />,
});

export default function AccountPage() {
  return <AccountSettingsView />;
}
