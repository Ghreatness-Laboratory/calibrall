import React from 'react';
import type { Metadata } from 'next';
import { MessageCircle, Megaphone, Users, ArrowUpRight } from 'lucide-react';
import SocialIcon from '@/components/creators/SocialIcon';
import { COMMUNITY_LINK_DEFS, loadPublicCommunityLinks } from '@/lib/community/communityLinks';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Community | Calibrall',
  description: 'Join the Calibrall community on WhatsApp, Telegram and X.',
};

function LinkIcon({ k }: { k: string }) {
  if (k === 'telegram_channel') return <SocialIcon platform="telegram" size={20} />;
  if (k === 'x_account') return <SocialIcon platform="x" size={18} />;
  if (k === 'whatsapp_channel') return <Megaphone className="w-5 h-5" strokeWidth={2} />;
  return <MessageCircle className="w-5 h-5" strokeWidth={2} />;
}

export default async function CommunityPage() {
  const links = await loadPublicCommunityLinks();

  return (
    <main className="max-w-[640px] mx-auto px-4 py-8 space-y-6">
      <header className="space-y-2">
        <div className="inline-flex items-center gap-2 text-[11.5px] font-semibold uppercase tracking-[0.08em] text-[var(--accent)]">
          <Users className="w-4 h-4" strokeWidth={2} aria-hidden="true" />
          Community
        </div>
        <h1 className="font-display text-[26px] leading-tight font-bold text-[var(--text)]">
          Join the Calibrall community
        </h1>
        <p className="text-[14px] leading-[1.6] text-[var(--text-2)] max-w-[52ch]">
          Follow us and talk with other members. Every call is on record, and this is where we share updates.
        </p>
      </header>

      {links.length === 0 ? (
        <div className="rounded-[18px] border border-[var(--line)] bg-[var(--surface)] p-5 text-[13.5px] text-[var(--text-2)]">
          Our community links are being set up. Please check back soon.
        </div>
      ) : (
        <ul className="space-y-3" aria-label="Community links">
          {links.map((link) => {
            const def = COMMUNITY_LINK_DEFS.find((d) => d.key === link.key)!;
            return (
              <li key={link.key}>
                <a
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group flex items-center gap-4 rounded-[18px] border border-[var(--line)] bg-[var(--surface)] p-4 min-h-[72px] transition-colors hover:bg-[var(--surface-2)] touch-press"
                >
                  <span className="w-11 h-11 shrink-0 rounded-[12px] bg-[var(--accent-soft)] border border-[var(--accent-border)] text-[var(--accent)] flex items-center justify-center">
                    <LinkIcon k={link.key} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14.5px] font-semibold text-[var(--text)]">{def.label}</span>
                    <span className="block text-[12.5px] text-[var(--text-2)] leading-[1.5]">{def.blurb}</span>
                  </span>
                  <span className="shrink-0 inline-flex items-center gap-1 text-[12.5px] font-semibold text-[var(--accent)]">
                    {def.cta}
                    <ArrowUpRight className="w-3.5 h-3.5" strokeWidth={2} aria-hidden="true" />
                  </span>
                </a>
              </li>
            );
          })}
        </ul>
      )}

      <p className="text-[11.5px] leading-[1.6] text-[var(--text-3)]">
        Links open in a new tab. Calibrall shares model estimates from past data, not certainties. Never share your
        password or payment details in any group.
      </p>
    </main>
  );
}
