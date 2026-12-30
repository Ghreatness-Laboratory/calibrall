export interface CompanyInfo {
  name: string;
  tagline: string;
  descriptor: string;
  description: string;
  founded: string;
  location: string;
  website: string;
  logo: string;
  /** Headline counts shown in the company card. Set by the owner; may exceed the cards listed below. */
  productCount?: number;
  serviceCount?: number;
}

export interface WhatWeDoItem {
  icon: string;
  title: string;
  description: string;
}

export interface TeamMember {
  name: string;
  role?: string;
  bio?: string;
  photo?: string;
  socials?: Record<string, string>;
}

export interface ProductItem {
  name: string;
  description: string;
  url: string;
  logo?: string;
  status?: 'live' | 'beta' | 'coming-soon';
  current?: boolean;
}

export interface SocialLinks {
  handle: string;
  x: string;
  instagram: string;
  linkedin: string;
  telegram: string;
  github: string;
  youtube: string;
  tiktok: string;
  website: string;
  email: string;
}

export interface CreatorsConfig {
  company: CompanyInfo;
  audiences: string[];
  whatWeDo: WhatWeDoItem[];
  team: TeamMember[];
  products: ProductItem[];
  social: SocialLinks;
}

/**
 * Single source of truth for Meet the creators.
 * Edit this file to update company details, team members, photos, bios, or social handles.
 * Any field left empty ("") is omitted automatically in the UI.
 */
export const creators: CreatorsConfig = {
  company: {
    name: 'Ghreatness Labs',
    tagline: 'One platform. Multiple ventures. Infinite possibilities.',
    descriptor:
      'Holding Group for Technology-Driven Brands. IT Solutions Provider for Growing Businesses.',
    description:
      'Ghreatness Labs is a technology holding group and IT solutions provider. Through one unified platform, we give businesses a full suite of digital and IT services, and we incubate and scale technology brands with shared infrastructure and strategic leadership.',
    founded: '2024',
    location: '',
    website: '',
    logo: '/assets/ghreatnesslabs-logo.png',
    productCount: 13,
    serviceCount: 18,
  },
  audiences: ['Tech startups', 'Small businesses', 'Companies'],
  whatWeDo: [
    {
      icon: 'layers',
      title: 'Platform as a Service',
      description:
        'A unified PaaS model giving businesses a full suite of digital and IT services under one roof, scalable, seamless and built for long-term growth.',
    },
    {
      icon: 'server-cog',
      title: 'IT solutions for growing businesses',
      description:
        'Technology services for startups, small businesses and companies that want to simplify digital transformation.',
    },
    {
      icon: 'rocket',
      title: 'Venture incubation',
      description:
        'We incubate and scale technology brands with shared infrastructure, strategic leadership and modern execution.',
    },
  ],
  team: [], // Optional entries: { name, role?, bio?, photo?, socials? }
  products: [
    {
      name: 'Calibrall',
      description:
        'Football analytics with Dixon-Coles probabilities, expected value and an audited track record.',
      url: 'https://calibrall.vercel.app',
      current: true,
    },
    { name: 'Gbedu Games', description: '', url: '' },
    {
      name: 'FragNaija',
      description: 'A digital ecosystem for esports athletes.',
      url: '',
    },
    { name: 'Frag Africa', description: '', url: '' },
    {
      name: 'Univyx',
      description: 'A private university hub and social platform.',
      url: '',
    },
    { name: 'Univyx Arena', description: '', url: '' },
    { name: 'MisplaceMe', description: '', url: '' },
    { name: 'Sonariq Sounds', description: '', url: '' },
    { name: 'Athlegame Esports', description: '', url: '' },
  ],
  social: {
    handle: 'ghreatnesslabs',
    x: 'ghreatnesslabs',
    instagram: 'ghreatnesslabs',
    linkedin: 'ghreatnesslabs',
    telegram: 'ghreatnesslabs',
    github: 'ghreatnesslabs',
    youtube: 'ghreatnesslabs',
    tiktok: 'ghreatnesslabs',
    website: '',
    email: '',
  },
};

export function isValidRealUrl(url?: string | null): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  if (!trimmed || trimmed === '#' || /^javascript:/i.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    if (!host || host === 'example.com' || host.endsWith('.example') || host.includes('placeholder')) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function getInitials(name: string): string {
  const words = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return '';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0] || ''}${words[words.length - 1][0] || ''}`.toUpperCase();
}

export function getSocialUrl(
  platform: keyof Omit<SocialLinks, 'handle' | 'website' | 'email'>,
  handleOrUrl: string
): string {
  const value = String(handleOrUrl || '').trim();
  if (!value || value === '#' || /placeholder|example\.com/i.test(value)) return '';
  if (/^https?:\/\//i.test(value)) {
    return isValidRealUrl(value) ? value : '';
  }
  const handle = value.replace(/^@+/, '');
  if (!handle) return '';
  switch (platform) {
    case 'x':
      return `https://x.com/${handle}`;
    case 'instagram':
      return `https://instagram.com/${handle}`;
    case 'linkedin':
      return `https://linkedin.com/company/${handle}`;
    case 'telegram':
      return `https://t.me/${handle}`;
    case 'github':
      return `https://github.com/${handle}`;
    case 'youtube':
      return `https://youtube.com/@${handle}`;
    case 'tiktok':
      return `https://tiktok.com/@${handle}`;
    default:
      return '';
  }
}
