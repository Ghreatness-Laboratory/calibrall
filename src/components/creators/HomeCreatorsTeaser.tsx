import React from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { ChevronRight, Globe, Layers, Rocket, ServerCog } from 'lucide-react';
import { creators, getInitials, getSocialUrl } from '@/lib/creators';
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

function getWhatWeDoIcon(iconName: string) {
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
}

export default function HomeCreatorsTeaser() {
  const { company, audiences, whatWeDo, team, products, social } = creators;
  if (!company.name) return null;

  const availableSocials = TEASER_SOCIALS.map((s) => {
    const handle = social[s.key];
    const url = getSocialUrl(s.key, handle);
    return { ...s, handle, url };
  }).filter((s) => Boolean(s.handle && s.url));

  const companyInitials = getInitials(company.name);
  const highlightedProducts = products
    .filter((p) => Boolean(p.name))
    .slice(0, 3)
    .map((p) => p.name);

  return (
    <section
      id="meet-the-creators"
      data-testid="meet-the-creators-section"
      className="bg-[var(--surface)] border border-[var(--line)] rounded-[20px] p-4 sm:p-6 space-y-4 min-w-0 max-w-full"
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

      {/* Primary Company + Team Grid (stacks on mobile, 2 cols on wide screens when team present) */}
      <div
        className={`grid grid-cols-1 gap-3 min-w-0 ${
          team.length > 0 ? 'md:grid-cols-2' : ''
        }`}
      >
        <div className="p-4 rounded-[16px] bg-[var(--surface-2)] space-y-3 min-w-0">
          <div className="flex items-center justify-between gap-3 min-w-0">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              {company.logo ? (
                <div className="w-12 h-12 aspect-square rounded-[12px] overflow-hidden bg-[var(--surface)] flex items-center justify-center shrink-0">
                  <Image
                    src={company.logo}
                    alt={company.name}
                    width={48}
                    height={48}
                    className="w-full h-full object-contain"
                    referrerPolicy="no-referrer"
                  />
                </div>
              ) : (
                <div
                  aria-hidden="true"
                  className="w-12 h-12 aspect-square rounded-[12px] bg-[var(--surface)] text-[var(--accent)] font-display text-[15px] font-bold flex items-center justify-center shrink-0"
                >
                  {companyInitials}
                </div>
              )}
              <div className="min-w-0">
                <span className="text-[11px] text-[var(--text-2)] block leading-tight">
                  Built by
                </span>
                <h3 className="font-display text-[16px] font-bold text-[var(--text)] leading-tight break-words mt-0.5">
                  {company.name}
                </h3>
                {company.location && (
                  <p className="text-[11.5px] text-[var(--text-2)] mt-0.5 break-words">
                    {company.location}
                  </p>
                )}
              </div>
            </div>

            {company.founded && (
              <span className="px-2.5 py-1 rounded-full bg-[var(--surface)] text-[11px] font-medium text-[var(--text-2)] shrink-0 whitespace-nowrap tabular-nums">
                Est. {company.founded}
              </span>
            )}
          </div>

          {company.tagline && (
            <p className="text-[13px] font-semibold text-[var(--accent)] leading-snug break-words">
              {company.tagline}
            </p>
          )}

          {company.description && (
            <p className="text-[12.5px] text-[var(--text-2)] leading-[1.55] break-words">
              {company.description}
            </p>
          )}

          {audiences.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5 min-w-0">
              {audiences.map((audience) => (
                <span
                  key={audience}
                  className="px-2.5 py-0.5 rounded-full bg-[var(--surface)] text-[11px] font-medium text-[var(--text-2)]"
                >
                  {audience}
                </span>
              ))}
            </div>
          )}

          {highlightedProducts.length > 0 && (
            <p className="text-[12px] text-[var(--text-2)] leading-normal pt-0.5 break-words">
              Also from us: {highlightedProducts.join(', ')}{' '}
              <Link
                href="/creators#more-from-us"
                className="text-[var(--accent)] font-semibold hover:underline whitespace-nowrap"
              >
                and more
              </Link>
            </p>
          )}

          {(availableSocials.length > 0 || company.website || social.website) && (
            <div className="flex items-center gap-2 pt-0.5 flex-wrap min-w-0">
              {availableSocials.map((platform) => (
                <a
                  key={platform.key}
                  href={platform.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`${company.name} on ${platform.name}`}
                  className="w-[44px] h-[44px] rounded-[12px] bg-[var(--surface)] text-[var(--text-2)] hover:text-[var(--text)] flex items-center justify-center transition-colors touch-press shrink-0"
                >
                  <SocialIcon platform={platform.key} size={18} />
                </a>
              ))}
              {(company.website || social.website) && (
                <a
                  href={company.website || social.website}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`${company.name} website`}
                  className="w-[44px] h-[44px] rounded-[12px] bg-[var(--surface)] text-[var(--text-2)] hover:text-[var(--text)] flex items-center justify-center transition-colors touch-press shrink-0"
                >
                  <Globe className="w-[18px] h-[18px]" strokeWidth={1.8} />
                </a>
              )}
            </div>
          )}
        </div>

        {/* Optional Team Member Cards (populated whenever entries exist in src/lib/creators.ts) */}
        {team.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-1 gap-3 min-w-0">
            {team.map((member) => {
              const memberInitials = getInitials(member.name);
              const memberSocialEntries = member.socials
                ? Object.entries(member.socials).filter(([, href]) => Boolean(href))
                : [];
              return (
                <div
                  key={member.name}
                  className="p-4 rounded-[16px] bg-[var(--surface-2)] space-y-2.5 min-w-0"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {member.photo ? (
                      <div className="w-12 h-12 aspect-square rounded-full overflow-hidden bg-[var(--surface)] shrink-0">
                        <Image
                          src={member.photo}
                          alt={member.name}
                          width={48}
                          height={48}
                          className="w-full h-full object-cover"
                          referrerPolicy="no-referrer"
                        />
                      </div>
                    ) : (
                      <div className="w-12 h-12 aspect-square rounded-full bg-[var(--surface)] text-[var(--accent)] font-display text-[14px] font-bold flex items-center justify-center shrink-0">
                        {memberInitials}
                      </div>
                    )}
                    <div className="min-w-0">
                      <h3 className="text-[14px] font-semibold text-[var(--text)] break-words">
                        {member.name}
                      </h3>
                      {member.role && (
                        <p className="text-[12px] text-[var(--text-2)] break-words">
                          {member.role}
                        </p>
                      )}
                    </div>
                  </div>
                  {member.bio && (
                    <p className="text-[12px] text-[var(--text-2)] leading-[1.5] break-words">
                      {member.bio}
                    </p>
                  )}
                  {memberSocialEntries.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      {memberSocialEntries.map(([label, href]) => (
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
        )}
      </div>

      {/* What We Do Cards (1 col stacked on phones, 3 col grid on wide screens) */}
      {whatWeDo.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 min-w-0">
          {whatWeDo.map((item) => {
            const Icon = getWhatWeDoIcon(item.icon);
            return (
              <div
                key={item.title}
                className="p-3.5 rounded-[14px] bg-[var(--surface-2)] space-y-1.5 min-w-0"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-8 h-8 rounded-[10px] bg-[var(--surface)] text-[var(--accent)] flex items-center justify-center shrink-0">
                    <Icon className="w-4 h-4" strokeWidth={1.8} />
                  </div>
                  <h3 className="text-[13px] font-semibold text-[var(--text)] leading-snug break-words min-w-0">
                    {item.title}
                  </h3>
                </div>
                {item.description && (
                  <p className="text-[12px] text-[var(--text-2)] leading-[1.5] break-words">
                    {item.description}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
