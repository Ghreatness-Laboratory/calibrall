// CALIBRALL: Client-Safe Basketball Team Display Name & Logo Resolver
// Pure module (zero Node/DB imports) so cards, analysis, search, saved picks, and slips share one source of truth.
// Never exposes internal IDs like 'bbt_ncaab_william_mary_tribe'.

import catalogData from './canonicalCatalogData.json';
import bundledCrestsList from './bundledCrests.json';

export interface BasketballTeamInput {
  id?: string | null;
  name?: string | null;
  shortName?: string | null;
  displayName?: string | null;
  tla?: string | null;
  abbreviation?: string | null;
  crestUrl?: string | null;
  crest?: string | null;
  logo?: string | null;
  logoUrl?: string | null;
}

export interface ResolvedBasketballTeamDisplay {
  id: string;
  displayName: string;
  shortName: string;
  logoUrl: string | null;
  hasBundledLogo: boolean;
}

const BUNDLED_CREST_SET: ReadonlySet<string> = new Set(
  Array.isArray(bundledCrestsList) ? (bundledCrestsList as string[]) : []
);

/**
 * Exact display-name overrides for acronyms, punctuation, state qualifiers, and special cases.
 * Keys are normalized canonical IDs ('bbt_ncaab_william_mary_tribe') or stripped slugs ('william_mary_tribe').
 */
export const BASKETBALL_TEAM_DISPLAY_OVERRIDES: Readonly<Record<string, string>> = {
  // Special NCAAB names, acronyms, punctuation, & state qualifiers
  william_mary_tribe: 'William & Mary Tribe',
  texas_am_aggies: 'Texas A&M Aggies',
  texas_am_corpus_christi_islanders: 'Texas A&M-Corpus Christi Islanders',
  alabama_am_bulldogs: 'Alabama A&M Bulldogs',
  florida_am_rattlers: 'Florida A&M Rattlers',
  prairie_view_am_panthers: 'Prairie View A&M Panthers',
  north_carolina_at_aggies: 'North Carolina A&T Aggies',
  nc_state_wolfpack: 'NC State Wolfpack',
  ucf_knights: 'UCF Knights',
  ucla_bruins: 'UCLA Bruins',
  uconn_huskies: 'UConn Huskies',
  unlv_rebels: 'UNLV Rebels',
  usc_trojans: 'USC Trojans',
  smu_mustangs: 'SMU Mustangs',
  tcu_horned_frogs: 'TCU Horned Frogs',
  vcu_rams: 'VCU Rams',
  lsu_tigers: 'LSU Tigers',
  byu_cougars: 'BYU Cougars',
  ole_miss_rebels: 'Ole Miss Rebels',
  miami_hurricanes: 'Miami (FL) Hurricanes',
  miami_oh_redhawks: 'Miami (OH) RedHawks',
  mount_st_marys_mountaineers: "Mount St. Mary's Mountaineers",
  st_johns_red_storm: "St. John's Red Storm",
  st_bonaventure_bonnies: 'St. Bonaventure Bonnies',
  st_thomas_tommies: 'St. Thomas Tommies',
  saint_marys_gaels: "Saint Mary's Gaels",
  saint_josephs_hawks: "Saint Joseph's Hawks",
  saint_peters_peacocks: "Saint Peter's Peacocks",
  njit_highlanders: 'NJIT Highlanders',
  umbc_retrievers: 'UMBC Retrievers',
  uab_blazers: 'UAB Blazers',
  uic_flames: 'UIC Flames',
  utep_miners: 'UTEP Miners',
  utsa_roadrunners: 'UTSA Roadrunners',
  vmi_keydets: 'VMI Keydets',
  siu_edwardsville_cougars: 'SIU Edwardsville Cougars',
  se_louisiana_lions: 'SE Louisiana Lions',
  liu_sharks: 'LIU Sharks',
  long_island_university_sharks: 'LIU Sharks',
  uc_davis_aggies: 'UC Davis Aggies',
  uc_irvine_anteaters: 'UC Irvine Anteaters',
  uc_riverside_highlanders: 'UC Riverside Highlanders',
  uc_san_diego_tritons: 'UC San Diego Tritons',
  uc_santa_barbara_gauchos: 'UC Santa Barbara Gauchos',
  ut_arlington_mavericks: 'UT Arlington Mavericks',
  ut_martin_skyhawks: 'UT Martin Skyhawks',
  ut_rio_grande_valley_vaqueros: 'UT Rio Grande Valley Vaqueros',
  ul_monroe_warhawks: 'UL Monroe Warhawks',
  unc_asheville_bulldogs: 'UNC Asheville Bulldogs',
  unc_greensboro_spartans: 'UNC Greensboro Spartans',
  unc_wilmington_seahawks: 'UNC Wilmington Seahawks',
  umass_lowell_river_hawks: 'UMass Lowell River Hawks',
  iu_indianapolis_jaguars: 'IU Indianapolis Jaguars',
  stephen_f_austin_lumberjacks: 'Stephen F. Austin Lumberjacks',
  gardner_webb_runnin_bulldogs: "Gardner-Webb Runnin' Bulldogs",
  the_citadel_bulldogs: 'The Citadel Bulldogs',
  // NBA canonical slugs
  bbt_nba_atl: 'Atlanta Hawks',
  bbt_nba_bkn: 'Brooklyn Nets',
  bbt_nba_bos: 'Boston Celtics',
  bbt_nba_cha: 'Charlotte Hornets',
  bbt_nba_chi: 'Chicago Bulls',
  bbt_nba_cle: 'Cleveland Cavaliers',
  bbt_nba_dal: 'Dallas Mavericks',
  bbt_nba_den: 'Denver Nuggets',
  bbt_nba_det: 'Detroit Pistons',
  bbt_nba_gsw: 'Golden State Warriors',
  bbt_nba_hou: 'Houston Rockets',
  bbt_nba_ind: 'Indiana Pacers',
  bbt_nba_lac: 'LA Clippers',
  bbt_nba_lal: 'Los Angeles Lakers',
  bbt_nba_mem: 'Memphis Grizzlies',
  bbt_nba_mia: 'Miami Heat',
  bbt_nba_mil: 'Milwaukee Bucks',
  bbt_nba_min: 'Minnesota Timberwolves',
  bbt_nba_nop: 'New Orleans Pelicans',
  bbt_nba_nyk: 'New York Knicks',
  bbt_nba_okc: 'Oklahoma City Thunder',
  bbt_nba_orl: 'Orlando Magic',
  bbt_nba_phi: 'Philadelphia 76ers',
  bbt_nba_phx: 'Phoenix Suns',
  bbt_nba_por: 'Portland Trail Blazers',
  bbt_nba_sac: 'Sacramento Kings',
  bbt_nba_sas: 'San Antonio Spurs',
  bbt_nba_tor: 'Toronto Raptors',
  bbt_nba_uta: 'Utah Jazz',
  bbt_nba_was: 'Washington Wizards',
};

/**
 * Short display-name overrides for tight mobile cards.
 */
export const BASKETBALL_TEAM_SHORT_OVERRIDES: Readonly<Record<string, string>> = {
  william_mary_tribe: 'William & Mary',
  texas_am_aggies: 'Texas A&M',
  texas_am_corpus_christi_islanders: 'Texas A&M-CC',
  alabama_am_bulldogs: 'Alabama A&M',
  florida_am_rattlers: 'Florida A&M',
  prairie_view_am_panthers: 'Prairie View',
  north_carolina_at_aggies: 'NC A&T',
  nc_state_wolfpack: 'NC State',
  ucf_knights: 'UCF',
  ucla_bruins: 'UCLA',
  uconn_huskies: 'UConn',
  unlv_rebels: 'UNLV',
  usc_trojans: 'USC',
  smu_mustangs: 'SMU',
  tcu_horned_frogs: 'TCU',
  vcu_rams: 'VCU',
  lsu_tigers: 'LSU',
  byu_cougars: 'BYU',
  ole_miss_rebels: 'Ole Miss',
  miami_hurricanes: 'Miami (FL)',
  miami_oh_redhawks: 'Miami (OH)',
  mount_st_marys_mountaineers: "Mt. St. Mary's",
  st_johns_red_storm: "St. John's",
  st_bonaventure_bonnies: 'St. Bonaventure',
  st_thomas_tommies: 'St. Thomas',
  saint_marys_gaels: "Saint Mary's",
  saint_josephs_hawks: "Saint Joseph's",
  saint_peters_peacocks: "Saint Peter's",
  siu_edwardsville_cougars: 'SIUE',
  se_louisiana_lions: 'SE Louisiana',
  ut_rio_grande_valley_vaqueros: 'UTRGV',
  stephen_f_austin_lumberjacks: 'SF Austin',
  bbt_nba_gsw: 'GS Warriors',
  bbt_nba_lac: 'LA Clippers',
  bbt_nba_lal: 'LA Lakers',
  bbt_nba_nop: 'NO Pelicans',
  bbt_nba_nyk: 'NY Knicks',
  bbt_nba_okc: 'OKC Thunder',
  bbt_nba_phi: '76ers',
  bbt_nba_por: 'Trail Blazers',
  bbt_nba_sas: 'SA Spurs',
  bbt_nba_min: 'Timberwolves',
  bbt_nba_was: 'Wizards',
};

// Index official real names from canonicalCatalogData.json (zero invented teams)
const CATALOG_NAME_BY_ID: Map<string, string> = new Map();
const CATALOG_SHORT_BY_ID: Map<string, string> = new Map();

try {
  const ncaab = (catalogData as any)?.ncaab as Array<{ slug?: string; name?: string }> | undefined;
  if (Array.isArray(ncaab)) {
    for (const t of ncaab) {
      if (t?.slug && t?.name) {
        const id = `bbt_ncaab_${String(t.slug).toLowerCase()}`;
        CATALOG_NAME_BY_ID.set(id, String(t.name));
      }
    }
  }
  const euro = (catalogData as any)?.euroleague as Array<{ code?: string; name?: string }> | undefined;
  if (Array.isArray(euro)) {
    for (const t of euro) {
      if (t?.code && t?.name) {
        const id = `bbt_euroleague_${String(t.code).toLowerCase()}`;
        CATALOG_NAME_BY_ID.set(id, String(t.name));
      }
    }
  }
} catch {
  // Safe fallback to overrides + rule formatter
}

const TOKEN_MAP: Readonly<Record<string, string>> = {
  am: 'A&M',
  at: 'A&T',
  st: 'St.',
  nc: 'NC',
  sc: 'SC',
  uc: 'UC',
  ut: 'UT',
  ul: 'UL',
  ucf: 'UCF',
  ucla: 'UCLA',
  uconn: 'UConn',
  unlv: 'UNLV',
  usc: 'USC',
  smu: 'SMU',
  tcu: 'TCU',
  vcu: 'VCU',
  lsu: 'LSU',
  byu: 'BYU',
  unc: 'UNC',
  iu: 'IU',
  siu: 'SIU',
  se: 'SE',
  uab: 'UAB',
  uic: 'UIC',
  umbc: 'UMBC',
  njit: 'NJIT',
  utep: 'UTEP',
  utsa: 'UTSA',
  vmi: 'VMI',
  liu: 'LIU',
  fl: 'FL',
  oh: 'OH',
  ny: 'NY',
  la: 'LA',
  okc: 'OKC',
};

const LOWERCASE_WORDS = new Set(['of', 'the', 'and', 'at', 'for', 'in', 'on']);

export function isInternalBasketballTeamId(raw: string | null | undefined): boolean {
  if (!raw || typeof raw !== 'string') return false;
  return /^bbt_(?:nba|ncaab|euroleague|[a-z0-9]+)_/i.test(raw.trim()) || /^bbt_[a-z0-9_]+$/i.test(raw.trim());
}

export function stripBasketballTeamIdPrefix(rawId: string): string {
  return rawId
    .trim()
    .toLowerCase()
    .replace(/^bbt_(?:ncaab|nba|euroleague|[a-z0-9]+)_/, '')
    .replace(/^bbt_/, '')
    .replace(/^_+/, '');
}

function titleCaseBasketballSlug(slug: string): string {
  const words = slug
    .replace(/[_-]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  return words
    .map((word, idx) => {
      const lower = word.toLowerCase();
      if (TOKEN_MAP[lower]) return TOKEN_MAP[lower];
      if (idx > 0 && idx < words.length - 1 && LOWERCASE_WORDS.has(lower)) {
        return lower;
      }
      if (lower.endsWith('s') && lower.length > 3 && idx > 0 && words[idx - 1].toLowerCase() === 'st') {
        return lower[0].toUpperCase() + lower.slice(1, -1) + "'s";
      }
      return lower[0].toUpperCase() + lower.slice(1);
    })
    .join(' ');
}

function deriveShortNameFromFull(fullName: string, maxLen: number = 18): string {
  const clean = fullName.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  // Drop trailing mascot words for college-style names if it still keeps >= 1 word
  const parts = clean.split(' ');
  if (parts.length >= 3) {
    const withoutLast = parts.slice(0, -1).join(' ');
    if (withoutLast.length <= maxLen) return withoutLast;
    if (parts.length >= 4) {
      const withoutLastTwo = parts.slice(0, -2).join(' ');
      if (withoutLastTwo.length >= 4 && withoutLastTwo.length <= maxLen) return withoutLastTwo;
    }
  }
  return clean.slice(0, maxLen - 1).trimEnd() + '…';
}

export function resolveBasketballTeamDisplayName(
  input: BasketballTeamInput | string | null | undefined
): string {
  if (!input) return '';

  let rawId = '';
  let explicitName = '';
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!trimmed) return '';
    if (isInternalBasketballTeamId(trimmed)) {
      rawId = trimmed.toLowerCase();
    } else {
      return trimmed;
    }
  } else {
    rawId = String(input.id || '').trim().toLowerCase();
    const candidateName = String(input.displayName || input.name || input.shortName || '').trim();
    if (candidateName && !isInternalBasketballTeamId(candidateName)) {
      explicitName = candidateName;
    } else if (!rawId && candidateName) {
      rawId = candidateName.toLowerCase();
    }
  }

  // Exact ID override always wins (ensures Miami (FL) vs Miami (OH) distinction, etc.)
  if (rawId) {
    if (BASKETBALL_TEAM_DISPLAY_OVERRIDES[rawId]) {
      return BASKETBALL_TEAM_DISPLAY_OVERRIDES[rawId];
    }
    const slug = stripBasketballTeamIdPrefix(rawId);
    if (BASKETBALL_TEAM_DISPLAY_OVERRIDES[slug]) {
      return BASKETBALL_TEAM_DISPLAY_OVERRIDES[slug];
    }
    if (explicitName) {
      return explicitName;
    }
    const catalogName = CATALOG_NAME_BY_ID.get(rawId);
    if (catalogName) return catalogName;
    if (slug) return titleCaseBasketballSlug(slug);
  }

  return explicitName;
}

export function resolveBasketballTeamShortName(
  input: BasketballTeamInput | string | null | undefined,
  maxLen: number = 18
): string {
  if (!input) return '';
  const rawId =
    typeof input === 'string'
      ? isInternalBasketballTeamId(input)
        ? input.trim().toLowerCase()
        : ''
      : String(input.id || '').trim().toLowerCase();

  if (rawId) {
    if (BASKETBALL_TEAM_SHORT_OVERRIDES[rawId]) {
      return BASKETBALL_TEAM_SHORT_OVERRIDES[rawId];
    }
    const slug = stripBasketballTeamIdPrefix(rawId);
    if (BASKETBALL_TEAM_SHORT_OVERRIDES[slug]) {
      return BASKETBALL_TEAM_SHORT_OVERRIDES[slug];
    }
    const cached = CATALOG_SHORT_BY_ID.get(rawId);
    if (cached) return cached;
  }

  const full = resolveBasketballTeamDisplayName(input);
  if (!full) return '';
  const short = deriveShortNameFromFull(full, maxLen);
  if (rawId) CATALOG_SHORT_BY_ID.set(rawId, short);
  return short;
}

function isUsableLogoUrl(url: string | null | undefined): url is string {
  if (!url || typeof url !== 'string') return false;
  const clean = url.trim();
  return (
    clean.startsWith('/crests/') ||
    clean.startsWith('https://') ||
    clean.startsWith('http://') ||
    clean.startsWith('data:image/')
  );
}

/**
 * Resolves basketball team logo URL:
 * 1) Data provider / DB-cached logo URL if valid
 * 2) Verified bundled local crest asset in /crests/bbt_*.webp (zero invented URLs)
 * 3) null -> TeamCrest renders deterministic initials badge fallback
 */
export function resolveBasketballTeamLogoUrl(
  input: BasketballTeamInput | string | null | undefined,
  providerLogoUrl?: string | null
): string | null {
  if (isUsableLogoUrl(providerLogoUrl)) {
    return providerLogoUrl.trim();
  }

  if (input && typeof input !== 'string') {
    const candidates = [input.crestUrl, input.crest, input.logoUrl, input.logo];
    for (const c of candidates) {
      if (isUsableLogoUrl(c)) return c.trim();
    }
  }

  const rawId =
    typeof input === 'string'
      ? input.trim().toLowerCase()
      : String(input?.id || '').trim().toLowerCase();

  if (rawId && BUNDLED_CREST_SET.has(rawId)) {
    return `/crests/${rawId}.webp`;
  }

  return null;
}

export function resolveBasketballTeamDisplay(
  input: BasketballTeamInput | string | null | undefined,
  providerLogoUrl?: string | null
): ResolvedBasketballTeamDisplay {
  const rawId =
    typeof input === 'string'
      ? input.trim().toLowerCase()
      : String(input?.id || '').trim().toLowerCase();
  const displayName = resolveBasketballTeamDisplayName(input);
  const shortName = resolveBasketballTeamShortName(input);
  const logoUrl = resolveBasketballTeamLogoUrl(input, providerLogoUrl);
  return {
    id: rawId,
    displayName,
    shortName,
    logoUrl,
    hasBundledLogo: Boolean(rawId && BUNDLED_CREST_SET.has(rawId)),
  };
}

/**
 * Replaces any embedded internal basketball team IDs (bbt_*) inside match labels,
 * saved picks, slips, or performance rows with resolved human display names.
 */
export function formatMatchLabelDisplayNames(label: string | null | undefined): string {
  if (!label || typeof label !== 'string') return '';
  if (!label.includes('bbt_')) return label;
  return label.replace(/\bbbt_[a-z0-9_]+\b/gi, (match) =>
    resolveBasketballTeamDisplayName(match)
  );
}
