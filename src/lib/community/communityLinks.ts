import { supabase, isSupabaseConfigured } from '@/lib/supabase/client';

export type CommunityKey = 'whatsapp_group' | 'telegram_channel' | 'whatsapp_channel' | 'x_account';

export interface CommunityLinkDef {
  key: CommunityKey;
  label: string;
  blurb: string;
  cta: string;
  /** Hosts this link may point to. Anything else is rejected so the page can never send people elsewhere. */
  hosts: string[];
  placeholder: string;
}

export const COMMUNITY_LINK_DEFS: CommunityLinkDef[] = [
  {
    key: 'whatsapp_group',
    label: 'WhatsApp group chat',
    blurb: 'Talk to other members, share slips and ask questions.',
    cta: 'Join the group',
    hosts: ['chat.whatsapp.com'],
    placeholder: 'https://chat.whatsapp.com/...',
  },
  {
    key: 'telegram_channel',
    label: 'Telegram channel',
    blurb: 'Updates, model notes and announcements.',
    cta: 'Join on Telegram',
    hosts: ['t.me', 'telegram.me'],
    placeholder: 'https://t.me/...',
  },
  {
    key: 'whatsapp_channel',
    label: 'WhatsApp channel',
    blurb: 'Follow for updates without the chat noise.',
    cta: 'Follow the channel',
    hosts: ['whatsapp.com', 'www.whatsapp.com'],
    placeholder: 'https://whatsapp.com/channel/...',
  },
  {
    key: 'x_account',
    label: 'X (Twitter)',
    blurb: 'Follow us for news and results.',
    cta: 'Follow on X',
    hosts: ['x.com', 'www.x.com', 'twitter.com', 'www.twitter.com', 'mobile.twitter.com'],
    placeholder: 'https://x.com/...',
  },
];

export interface CommunityLink {
  key: CommunityKey;
  label: string;
  url: string;
  enabled: boolean;
  sortOrder: number;
}

export function getCommunityDef(key: string): CommunityLinkDef | undefined {
  return COMMUNITY_LINK_DEFS.find((d) => d.key === key);
}

/**
 * Returns a clean https URL if it is allowed for this link type, otherwise null.
 * An empty string is valid and means "no link set".
 */
export function sanitizeCommunityUrl(key: string, raw: unknown): string | null {
  const def = getCommunityDef(key);
  if (!def) return null;
  const text = typeof raw === 'string' ? raw.trim() : '';
  if (!text) return '';
  if (text.length > 300) return null;
  let parsed: URL;
  try {
    parsed = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  if (parsed.username || parsed.password) return null;
  const host = parsed.hostname.toLowerCase();
  if (!def.hosts.includes(host)) return null;
  if (key === 'whatsapp_channel' && !parsed.pathname.toLowerCase().startsWith('/channel/')) return null;
  if (parsed.pathname === '/' && !parsed.search && key !== 'whatsapp_channel') return null;
  parsed.protocol = 'https:';
  parsed.hash = '';
  return parsed.toString();
}

function rowsToLinks(rows: any[]): CommunityLink[] {
  const byKey = new Map<string, any>();
  for (const r of rows || []) byKey.set(String(r.key), r);
  return COMMUNITY_LINK_DEFS.map((def, i) => {
    const r = byKey.get(def.key);
    return {
      key: def.key,
      label: def.label,
      url: typeof r?.url === 'string' ? r.url : '',
      enabled: r?.enabled === true,
      sortOrder: i + 1,
    };
  });
}

/** All four links, in a fixed order, for the admin editor. Empty when the table is not created yet. */
export async function loadAllCommunityLinks(): Promise<{ links: CommunityLink[]; tableReady: boolean }> {
  if (!isSupabaseConfigured) return { links: rowsToLinks([]), tableReady: false };
  try {
    const { data, error } = await supabase.from('community_links').select('key,url,enabled');
    if (error) return { links: rowsToLinks([]), tableReady: false };
    return { links: rowsToLinks(data || []), tableReady: true };
  } catch {
    return { links: rowsToLinks([]), tableReady: false };
  }
}

/** Only links that are switched on and have a valid address. What visitors see. */
export async function loadPublicCommunityLinks(): Promise<CommunityLink[]> {
  const { links } = await loadAllCommunityLinks();
  return links.filter((l) => l.enabled && !!sanitizeCommunityUrl(l.key, l.url));
}
