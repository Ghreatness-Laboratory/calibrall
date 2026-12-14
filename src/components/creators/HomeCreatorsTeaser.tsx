import React from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { ArrowUpRight, ChevronRight, Globe, Mail } from 'lucide-react';
import { creators, getInitials, getSocialUrl, isValidRealUrl } from '@/lib/creators';
import SocialIcon from '@/components/creators/SocialIcon';

const TEASER_SOCIALS: Array<{
  key: 'x' | 'instagram' | 'linkedin' | 'telegram' | 'github' | 'youtube' | 'tiktok';
  name: string;
}> = [
  { key: 'x', name: 'X' },
  { key: 'instagram', name: 'Instagram' },
  { key: 'linkedin', name: 'LinkedIn' },
  { key: 'telegram', name: 'Telegram' },
  { key: 'github', name: 'GitHub' },
  { key: 'youtube', name: 'YouTube' },
  { key: 'tiktok', name: 'TikTok' },
];

const FEATURED_PRODUCT_NAMES = ['Calibrall', 'Gbedu Games', 'FragNaija'];

export default function HomeCreatorsTeaser() {
  const { company, audiences, products, social } = creators;
  if (!company.name) return null;

  const availableSocials = TEASER_SOCIALS.map((s) => {
    const handle = social[s.key];
    const url = getSocialUrl(s.key, handle);
    return { ...s, url };
  }).filter((s) => isValidRealUrl(s.url));

  const websiteUrl = company.website || social.website;
  const hasWebsite = isValidRealUrl(websiteUrl);
  const hasEmail = Boolean(social.email && social.email.includes('@'));

  const companyInitials = getInitials(company.name);

  const featuredProducts = FEATURED_PRODUCT_NAMES.map((name) =>
    products.find((p) => p.name.toLowerCase() === name.toLowerCase())
  ).filter((p): p is NonNullable<typeof p> => Boolean(p && isValidRealUrl(p.url)));

  return (
    <section
      id="meet-the-creators"
      data-testid="meet-the-creators-section"
      className="space-y-3 min-w-0 max-w-full"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
        <div className="min-w-0 space-y-0.5">
          <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--accent)] block">
            Creators
          </span>
          <h2 className="font-display text-[18px] sm:text-[20px] font-bold text-[var(--text)] leading-tight">
            Meet the creators
          </h2>
        </div>

        <Link
          href="/creators"
          className="min-h-[44px] px-3.5 rounded-[12px] bg-[var(--accent-fill)] hover:opacity-95 text-[var(--accent-ink)] font-bold text-[12.5px] inline-flex items-center justify-center gap-1 transition-opacity touch-press whitespace-nowrap shrink-0"
        >
          <span>Meet the creators</span>
          <ChevronRight className="w-4 h-4 shrink-0" strokeWidth={2.3} />
        </Link>
      </div>

      <div className="rounded-[20px] bg-[var(--surface)] p-4 sm:p-6 space-y-3.5 min-w-0">
        {/* Top Row: Logo Tile + Name + Est. 2024 Pill */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 min-w-0">
          <div className="flex items-center gap-3 min-w-0">
            {company.logo ? (
              <div className="w-11 h-11 aspect-square rounded-[12px] overflow-hidden bg-[var(--surface-2)] flex items-center justify-center shrink-0">
                <Image
                  src={company.logo}
                  alt={company.name}
                  width={44}
                  height={44}
                  className="w-full h-full object-contain"
                  referrerPolicy="no-referrer"
                />
              </div>
            ) : (
              <div
                aria-hidden="true"
                className="w-11 h-11 aspect-square rounded-[12px] bg-[var(--surface-2)] text-[var(--accent)] font-display text-[15px] font-bold flex items-center justify-center shrink-0"
              >
                {companyInitials}
              </div>
            )}
            <div className="min-w-0">
              <span className="text-[11px] text-[var(--text-2)] block leading-tight">
                Built by
              </span>
              <h3 className="font-display text-[16px] sm:text-[17px] font-bold text-[var(--text)] leading-tight mt-0.5">
                {company.name}
              </h3>
            </div>
          </div>

          {company.founded && (
            <span className="px-2.5 py-1 rounded-full bg-[var(--surface-2)] text-[11px] font-medium text-[var(--text-2)] shrink-0 whitespace-nowrap tabular-nums">
              Est. {company.founded}
            </span>
          )}
        </div>

        {/* Tagline in accent colour */}
        {company.tagline && (
          <p className="text-[13px] font-semibold text-[var(--accent)] leading-snug">
            {company.tagline}
          </p>
        )}

        {/* Short description in comfortable line length */}
        {company.description && (
          <p className="text-[13px] text-[var(--text-2)] leading-[1.6] max-w-[60ch]">
            {company.description}
          </p>
        )}

        {/* Audience tags as one tidy row */}
        {audiences.length > 0 && (
          <div className="flex flex-wrap items-center gap-1 sm:gap-1.5 min-w-0">
            {audiences.map((audience) => (
              <span
                key={audience}
                className="px-1.5 sm:px-2.5 py-0.5 rounded-full bg-[var(--surface-2)] text-[10.5px] sm:text-[11px] font-medium text-[var(--text-2)] whitespace-nowrap"
              >
                {audience}
              </span>
            ))}
          </div>
        )}

        {/* Clear divider */}
        <hr className="border-0 border-t border-[var(--line)]" />

        {/* Also from us */}
        {featuredProducts.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-[12px] text-[var(--text-2)] min-w-0">
            <span className="font-medium shrink-0">Also from us:</span>
            {featuredProducts.map((product) => (
              <a
                key={product.name}
                href={product.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1 min-h-[32px] rounded-[8px] bg-[var(--surface-2)] text-[12px] font-semibold text-[var(--text)] hover:text-[var(--accent)] transition-colors touch-press whitespace-nowrap"
              >
                <span>{product.name}</span>
                <ArrowUpRight className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" strokeWidth={2} />
              </a>
            ))}
            <span className="text-[var(--text-2)] whitespace-nowrap">and more</span>
          </div>
        )}

        {/* Social links: two-column grid with labels and 44px tap targets */}
        {(availableSocials.length > 0 || hasWebsite || hasEmail) && (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:flex md:flex-wrap gap-2 min-w-0">
            {availableSocials.map((platform) => (
              <a
                key={platform.key}
                href={platform.url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={platform.name}
                className="min-h-[44px] px-3 rounded-[12px] bg-[var(--surface-2)] text-[var(--text-2)] hover:text-[var(--text)] flex items-center gap-2.5 text-[12.5px] font-medium transition-colors touch-press min-w-0"
              >
                <SocialIcon platform={platform.key} size={17} className="shrink-0" />
                <span className="truncate">{platform.name}</span>
              </a>
            ))}
            {hasWebsite && (
              <a
                href={websiteUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Website"
                className="min-h-[44px] px-3 rounded-[12px] bg-[var(--surface-2)] text-[var(--text-2)] hover:text-[var(--text)] flex items-center gap-2.5 text-[12.5px] font-medium transition-colors touch-press min-w-0"
              >
                <Globe className="w-[17px] h-[17px] shrink-0" strokeWidth={1.8} />
                <span className="truncate">Website</span>
              </a>
            )}
            {hasEmail && (
              <a
                href={`mailto:${social.email}`}
                aria-label="Email"
                className="min-h-[44px] px-3 rounded-[12px] bg-[var(--surface-2)] text-[var(--text-2)] hover:text-[var(--text)] flex items-center gap-2.5 text-[12.5px] font-medium transition-colors touch-press min-w-0"
              >
                <Mail className="w-[17px] h-[17px] shrink-0" strokeWidth={1.8} />
                <span className="truncate">Email</span>
              </a>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
