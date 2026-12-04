import React from 'react';
import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import {
  Layers,
  ServerCog,
  Rocket,
  ArrowUpRight,
  ChevronRight,
  ChevronLeft,
  Mail,
  Globe,
} from 'lucide-react';
import { creators, getInitials, getSocialUrl } from '@/lib/creators';
import SocialIcon from '@/components/creators/SocialIcon';

export const metadata: Metadata = {
  title: 'Meet the creators | Ghreatness Labs | Calibrall',
  description:
    'Ghreatness Labs is a technology holding group and IT solutions provider that builds and scales technology-driven brands.',
  alternates: {
    canonical: 'https://calibrall.vercel.app/creators',
  },
  openGraph: {
    title: 'Meet the creators | Ghreatness Labs | Calibrall',
    description:
      'Ghreatness Labs is a technology holding group and IT solutions provider that builds and scales technology-driven brands.',
    url: 'https://calibrall.vercel.app/creators',
    type: 'website',
  },
  twitter: {
    card: 'summary',
    title: 'Meet the creators | Ghreatness Labs | Calibrall',
    description:
      'Ghreatness Labs is a technology holding group and IT solutions provider that builds and scales technology-driven brands.',
  },
};

export default function CreatorsPage() {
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
    url: 'https://calibrall.vercel.app/creators',
    logo: creators.company.logo || undefined,
    sameAs: activeSocials.map((s) => s.url),
    brand: creators.products
      .filter((p) => Boolean(p.name))
      .map((p) => ({
        '@type': 'Brand',
        name: p.name,
        url: p.url || undefined,
      })),
  };

  const getWhatWeDoIcon = (iconName: string) => {
    switch (iconName) {
      case 'layers':
        return Layers;
      case 'server-cog':
        return ServerCog;
      case 'rocket':
        return Rocket;
      default:
        return Layers;
    }
  };

  const iconTints = ['text-[var(--accent)]', 'text-[var(--info)]', 'text-[var(--medium)]'];
  const companyInitials = getInitials(creators.company.name);
  const companyWebsite = creators.company.website || creators.social.website;

  return (
    <div className="max-w-3xl mx-auto space-y-5 py-3 min-w-0 pb-10">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      <div>
        <Link
          href="/"
          className="inline-flex items-center gap-1 min-h-[44px] text-[12.5px] font-[500] text-[var(--text-2)] hover:text-[var(--text)] transition-colors touch-press"
        >
          <ChevronLeft className="w-4 h-4" />
          <span>Home</span>
        </Link>
      </div>

      <header className="space-y-1 text-left min-w-0">
        <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--accent)] block">
          Meet the creators
        </span>
        <h1 className="font-display text-[26px] sm:text-[30px] font-[700] leading-[1.18] text-[var(--text)] tracking-[-0.02em] break-words">
          Built by {creators.company.name}
        </h1>
        {creators.company.descriptor && (
          <p className="text-[13px] font-[400] leading-[1.5] text-[var(--text-2)] max-w-2xl break-words">
            {creators.company.descriptor}
          </p>
        )}
      </header>

      {/* Company Card */}
      <section className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-4 sm:p-5 space-y-3.5 min-w-0">
        <div className="flex items-center gap-3 min-w-0">
          {creators.company.logo ? (
            <div className="w-12 h-12 aspect-square rounded-[12px] overflow-hidden bg-[var(--surface-2)] flex items-center justify-center shrink-0">
              <Image
                src={creators.company.logo}
                alt={creators.company.name}
                width={48}
                height={48}
                referrerPolicy="no-referrer"
                className="w-full h-full object-contain"
              />
            </div>
          ) : (
            <div className="w-12 h-12 aspect-square rounded-[12px] bg-[var(--surface-2)] text-[var(--accent)] font-display text-[15px] font-bold flex items-center justify-center shrink-0">
              {companyInitials}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-[16px] font-[600] text-[var(--text)] leading-tight break-words">
              {creators.company.name}
            </h2>
            {creators.company.location && (
              <p className="text-[12px] text-[var(--text-2)] leading-tight mt-0.5 break-words">
                {creators.company.location}
              </p>
            )}
          </div>
          {creators.company.founded && (
            <span className="px-2.5 py-1 rounded-full bg-[var(--surface-2)] text-[11px] font-medium text-[var(--text-2)] shrink-0 whitespace-nowrap tabular-nums">
              Est. {creators.company.founded}
            </span>
          )}
        </div>

        {creators.company.description && (
          <p className="text-[12.5px] sm:text-[13px] text-[var(--text-2)] leading-[1.55] break-words">
            {creators.company.description}
          </p>
        )}

        {creators.audiences && creators.audiences.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5 min-w-0">
            {creators.audiences.map((audience) => (
              <span
                key={audience}
                className="px-2.5 py-0.5 rounded-full text-[11px] font-[500] text-[var(--text-2)] bg-[var(--surface-2)]"
              >
                {audience}
              </span>
            ))}
          </div>
        )}

        <div className="border-t border-[var(--line)] pt-3 grid grid-cols-3 divide-x divide-[var(--line)] text-center">
          {creators.company.founded && (
            <div className="px-1 min-w-0">
              <div className="font-display text-[14px] font-[700] text-[var(--text)] tabular-nums">
                {creators.company.founded}
              </div>
              <div className="text-[11px] text-[var(--text-2)] mt-0.5">Established</div>
            </div>
          )}
          <div className="px-1 min-w-0">
            <div className="font-display text-[14px] font-[700] text-[var(--text)] tabular-nums">
              {creators.products.length}
            </div>
            <div className="text-[11px] text-[var(--text-2)] mt-0.5">Products</div>
          </div>
          <div className="px-1 min-w-0">
            <div className="font-display text-[14px] font-[700] text-[var(--text)] tabular-nums">
              {creators.whatWeDo.length}
            </div>
            <div className="text-[11px] text-[var(--text-2)] mt-0.5">Services</div>
          </div>
        </div>
      </section>

      {creators.company.tagline && (
        <p className="font-display text-[14px] font-[600] text-[var(--accent)] leading-relaxed break-words">
          &ldquo;{creators.company.tagline}&rdquo;
        </p>
      )}

      {creators.whatWeDo && creators.whatWeDo.length > 0 && (
        <section className="space-y-2.5 min-w-0">
          <h2 className="font-display text-[15px] font-[600] text-[var(--text)]">What we do</h2>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 min-w-0">
            {creators.whatWeDo.map((item, index) => {
              const IconComponent = getWhatWeDoIcon(item.icon);
              const tint = iconTints[index % iconTints.length];
              return (
                <div
                  key={item.title}
                  className="p-4 rounded-[16px] bg-[var(--surface)] border border-[var(--line)] space-y-2 min-w-0"
                >
                  <div
                    className={`w-[38px] h-[38px] aspect-square rounded-[12px] bg-[var(--surface-2)] flex items-center justify-center shrink-0 ${tint}`}
                  >
                    <IconComponent className="w-[18px] h-[18px]" strokeWidth={1.7} />
                  </div>
                  <h3 className="text-[13.5px] font-[600] text-[var(--text)] leading-tight break-words">
                    {item.title}
                  </h3>
                  {item.description && (
                    <p className="text-[12px] text-[var(--text-2)] leading-[1.5] break-words">
                      {item.description}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {creators.team && creators.team.length > 0 && (
        <section className="space-y-2.5 min-w-0">
          <h2 className="font-display text-[15px] font-[600] text-[var(--text)]">About the team</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 min-w-0">
            {creators.team.map((member) => {
              const memberSocials = member.socials
                ? Object.entries(member.socials).filter(([, href]) => Boolean(href))
                : [];
              return (
                <div
                  key={member.name}
                  className="bg-[var(--surface)] border border-[var(--line)] rounded-[18px] p-4 space-y-2.5 min-w-0"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {member.photo ? (
                      <div className="w-[52px] h-[52px] aspect-square rounded-full overflow-hidden shrink-0">
                        <Image
                          src={member.photo}
                          alt={member.name}
                          width={52}
                          height={52}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      </div>
                    ) : (
                      <div className="w-[52px] h-[52px] aspect-square rounded-full bg-[var(--surface-2)] text-[var(--accent)] text-[14px] font-[700] flex items-center justify-center shrink-0">
                        {getInitials(member.name)}
                      </div>
                    )}
                    <div className="min-w-0">
                      <h3 className="text-[14px] font-[600] text-[var(--text)] break-words">
                        {member.name}
                      </h3>
                      {member.role && (
                        <p className="text-[12px] text-[var(--text-2)] break-words">{member.role}</p>
                      )}
                    </div>
                  </div>
                  {member.bio && (
                    <p className="text-[12px] text-[var(--text-2)] leading-[1.5] break-words">
                      {member.bio}
                    </p>
                  )}
                  {memberSocials.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      {memberSocials.map(([label, href]) => (
                        <a
                          key={label}
                          href={href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[11.5px] font-medium text-[var(--accent)] hover:underline"
                        >
                          {label}
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* More from us */}
      <section id="more-from-us" className="space-y-2.5 scroll-mt-20 min-w-0">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-[15px] font-[600] text-[var(--text)]">More from us</h2>
          <span className="text-[11px] font-medium text-[var(--text-2)] tabular-nums">
            {creators.products.length} products
          </span>
        </div>
        <p className="text-[12px] text-[var(--text-2)]">
          Brands and platforms built and scaled under {creators.company.name}.
        </p>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 min-w-0">
          {creators.products.map((product) => {
            const hasUrl = Boolean(product.url);
            const hasDesc = Boolean(product.description);
            const isCurrent = Boolean(product.current);
            const initials = getInitials(product.name);

            const rowContent = (
              <div
                className={`h-full min-h-[56px] p-3.5 rounded-[14px] border flex items-center justify-between gap-3 transition-colors min-w-0 ${
                  isCurrent
                    ? 'bg-[var(--accent-soft)] border-[var(--accent)]/35'
                    : hasUrl
                    ? 'bg-[var(--surface)] border-[var(--line)] hover:bg-[var(--surface-2)] cursor-pointer touch-press'
                    : 'bg-[var(--surface)] border-[var(--line)]'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  {product.logo ? (
                    <div className="w-[36px] h-[36px] aspect-square rounded-[10px] overflow-hidden bg-[var(--surface-2)] flex items-center justify-center shrink-0">
                      <Image
                        src={product.logo}
                        alt={product.name}
                        width={36}
                        height={36}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-contain"
                      />
                    </div>
                  ) : (
                    <div className="w-[36px] h-[36px] aspect-square rounded-[10px] bg-[var(--surface-2)] flex items-center justify-center text-[12px] font-[700] text-[var(--text)] shrink-0">
                      {initials}
                    </div>
                  )}

                  <div className="min-w-0 flex-1">
                    <span className="text-[13.5px] font-[600] text-[var(--text)] leading-tight break-words block">
                      {product.name}
                    </span>
                    {hasDesc && (
                      <p className="text-[12px] text-[var(--text-2)] leading-normal break-words mt-0.5">
                        {product.description}
                      </p>
                    )}
                  </div>
                </div>

                <div className="shrink-0 flex items-center pl-2">
                  {isCurrent ? (
                    <span className="text-[11px] font-medium text-[var(--accent)] bg-[var(--accent-soft)] px-2.5 py-0.5 rounded-full whitespace-nowrap">
                      You are here
                    </span>
                  ) : hasUrl ? (
                    <ArrowUpRight className="w-4 h-4 text-[var(--accent)]" strokeWidth={1.7} />
                  ) : hasDesc ? (
                    <ChevronRight className="w-4 h-4 text-[var(--text-3)]" strokeWidth={1.7} />
                  ) : null}
                </div>
              </div>
            );

            if (hasUrl && !isCurrent) {
              return (
                <a
                  key={product.name}
                  href={product.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Open ${product.name}`}
                  className="block min-w-0"
                >
                  {rowContent}
                </a>
              );
            }

            return (
              <div key={product.name} className="min-w-0">
                {rowContent}
              </div>
            );
          })}
        </div>
      </section>

      {(activeSocials.length > 0 || companyWebsite) && (
        <section className="space-y-2 pt-1 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-[15px] font-[600] text-[var(--text)]">Find us</h2>
            {creators.social.handle && (
              <span className="text-[12px] font-medium text-[var(--accent)]">
                @{creators.social.handle}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeSocials.map((platform) => (
              <a
                key={platform.key}
                href={platform.url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`${creators.company.name} on ${platform.name}`}
                className="w-[44px] h-[44px] rounded-[12px] border border-[var(--line)] bg-[var(--surface)] hover:bg-[var(--surface-2)] text-[var(--text-2)] hover:text-[var(--text)] flex items-center justify-center transition-colors touch-press"
              >
                <SocialIcon platform={platform.key} size={18} />
              </a>
            ))}
            {companyWebsite && (
              <a
                href={companyWebsite}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`${creators.company.name} website`}
                className="w-[44px] h-[44px] rounded-[12px] border border-[var(--line)] bg-[var(--surface)] hover:bg-[var(--surface-2)] text-[var(--text-2)] hover:text-[var(--text)] flex items-center justify-center transition-colors touch-press"
              >
                <Globe className="w-[18px] h-[18px]" strokeWidth={1.8} />
              </a>
            )}
          </div>
        </section>
      )}

      {creators.social.email && (
        <div className="pt-1">
          <a
            href={`mailto:${creators.social.email}`}
            className="w-full min-h-[44px] rounded-[12px] bg-[var(--accent-fill)] hover:opacity-90 text-[var(--accent-ink)] font-[600] text-[13px] flex items-center justify-center gap-2 transition-opacity touch-press"
          >
            <Mail className="w-4 h-4" strokeWidth={1.7} />
            <span>Contact us</span>
          </a>
        </div>
      )}

      <footer className="pt-3 border-t border-[var(--line)] text-left">
        <p className="text-[11px] text-[var(--text-3)] leading-relaxed">
          Calibrall is a product of {creators.company.name}. Statistical analysis, not financial or betting advice. 18+. Gamble responsibly.
        </p>
      </footer>
    </div>
  );
}
