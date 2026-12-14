import React from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { creators, getSocialUrl } from '@/lib/creators';
import CompanyProductsList from '@/components/creators/CompanyProductsList';

export const metadata: Metadata = {
  title: 'Company | Ghreatness Labs | Calibrall',
  description:
    'Ghreatness Labs is a technology holding group and IT solutions provider based in Nigeria.',
  alternates: {
    canonical: 'https://calibrall.vercel.app/company',
  },
  openGraph: {
    title: 'Company | Ghreatness Labs | Calibrall',
    description:
      'Ghreatness Labs is a technology holding group and IT solutions provider based in Nigeria.',
    url: 'https://calibrall.vercel.app/company',
    type: 'website',
  },
  twitter: {
    card: 'summary',
    title: 'Company | Ghreatness Labs | Calibrall',
    description:
      'Ghreatness Labs is a technology holding group and IT solutions provider based in Nigeria.',
  },
};

export default function CompanyPage() {
  const socialPlatforms: {
    key: 'x' | 'instagram' | 'linkedin' | 'telegram' | 'github' | 'youtube' | 'tiktok';
    name: string;
  }[] = [
    { key: 'x', name: 'X' },
    { key: 'instagram', name: 'Instagram' },
    { key: 'linkedin', name: 'LinkedIn' },
    { key: 'telegram', name: 'Telegram' },
    { key: 'github', name: 'GitHub' },
    { key: 'youtube', name: 'YouTube' },
    { key: 'tiktok', name: 'TikTok' },
  ];

  const activeSocials = socialPlatforms
    .map((p) => {
      const handle = creators.social[p.key];
      const url = getSocialUrl(p.key, handle);
      return { ...p, handle, url };
    })
    .filter((item) => Boolean(item.handle && item.url));

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: creators.company.name,
    foundingDate: creators.company.founded || undefined,
    description: creators.company.description || undefined,
    url: 'https://calibrall.vercel.app/company',
    sameAs: activeSocials.map((s) => s.url),
    brand: creators.products
      .filter((p) => Boolean(p.name))
      .map((p) => ({
        '@type': 'Brand',
        name: p.name,
        url: p.url || undefined,
      })),
  };

  const facts = [
    { label: 'Founded', value: creators.company.founded || '2024' },
    { label: 'Based in', value: creators.company.location || 'Nigeria' },
    { label: 'Focus', value: 'Software products and IT services' },
  ];

  return (
    <div className="max-w-2xl mx-auto space-y-7 py-3 min-w-0 pb-12">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      <div>
        <Link
          href="/"
          className="inline-flex items-center gap-1 min-h-[44px] text-[12.5px] font-medium text-[var(--text-2)] hover:text-[var(--text)] transition-colors touch-press"
        >
          <ChevronLeft className="w-4 h-4" />
          <span>Home</span>
        </Link>
      </div>

      <header className="space-y-2.5 text-left min-w-0">
        <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--accent)] block">
          Company
        </span>
        <h1 className="font-display text-[28px] sm:text-[32px] font-bold leading-[1.15] text-[var(--text)] tracking-[-0.02em]">
          {creators.company.name}
        </h1>
        {creators.company.description && (
          <p className="text-[13.5px] leading-[1.6] text-[var(--text-2)]">
            {creators.company.description}
          </p>
        )}
      </header>

      {/* Hairline fact list */}
      <section aria-label="Company details" className="border-y border-[var(--line)] divide-y divide-[var(--line)]">
        {facts.map((fact) => (
          <div
            key={fact.label}
            className="py-3 flex items-baseline justify-between gap-4 text-[13px]"
          >
            <span className="text-[var(--text-2)] shrink-0">{fact.label}</span>
            <span className="text-[var(--text)] font-medium text-right tabular-nums">
              {fact.value}
            </span>
          </div>
        ))}
      </section>

      {/* Products list */}
      <section aria-label="Products" className="space-y-2.5 min-w-0">
        <h2 className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-2)]">
          Products
        </h2>
        <CompanyProductsList products={creators.products} />
      </section>

      {/* Follow row of plain text links */}
      {activeSocials.length > 0 && (
        <section aria-label="Follow" className="space-y-2.5 min-w-0">
          <h2 className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-2)]">
            Follow
          </h2>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            {activeSocials.map((platform) => (
              <a
                key={platform.key}
                href={platform.url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[13px] font-medium text-[var(--text)] hover:text-[var(--accent)] hover:underline transition-colors py-1"
              >
                {platform.name}
              </a>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
