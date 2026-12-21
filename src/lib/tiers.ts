export type AccountTierId = 'free' | 'pro' | 'premium';
export type MarketFinderTierId = 'free' | 'basic' | 'pro' | 'premium';
export type SlipRiskLevel = 'safe' | 'balanced' | 'bold';
export type SlipBuildStyle = 'safest' | 'safe' | 'balanced' | 'bold' | string;

export const MS_PER_DAY = 24 * 60 * 60 * 1000;
export const TRIAL_DAYS = 7;
export const TRIAL_TIER: AccountTierId = 'pro';
export const PLAN_PERIOD_DAYS = 30;
export const FREE_DAILY_SUMMARY_LIMIT = 3;

export const TIER_ORDER: readonly AccountTierId[] = ['free', 'pro', 'premium'] as const;

export interface TierRuleSpec {
  id: AccountTierId;
  name: string;
  label: string;
  summary: string;
  billingLabel: string;
  priceNgn: number;
  monthlyPriceNgn: number;
  dailySummaryLimit: number | null;
  alternatePicksVisible: number;
  modelDriversVisible: boolean;
  apiWorkflowAccess: boolean;
  dailySlipBuilds: number;
  dailySlipScans: number;
  maxTargetOdds: number;
  features: string[];
  badge?: string;
  [key: string]: any;
}

export const TIER_RULES: Record<AccountTierId, TierRuleSpec> = {
  free: {
    id: 'free',
    name: 'Free',
    label: 'Free',
    summary: 'Limited preview access after trial expiry.',
    billingLabel: '₦0 / month',
    priceNgn: 0,
    monthlyPriceNgn: 0,
    dailySummaryLimit: FREE_DAILY_SUMMARY_LIMIT,
    alternatePicksVisible: 0,
    modelDriversVisible: false,
    apiWorkflowAccess: false,
    dailySlipBuilds: 0,
    dailySlipScans: 0,
    maxTargetOdds: 0,
    features: [
      '3 daily match summaries',
      'Public pre-kickoff track record',
      'Basic fixture schedule',
    ],
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    label: 'Pro',
    summary: 'Full calibrated picks, match breakdowns, and daily slip tools.',
    billingLabel: '₦2,500 / month',
    priceNgn: 2500,
    monthlyPriceNgn: 2500,
    dailySummaryLimit: null,
    alternatePicksVisible: 3,
    modelDriversVisible: true,
    apiWorkflowAccess: false,
    dailySlipBuilds: 5,
    dailySlipScans: 5,
    maxTargetOdds: 25,
    features: [
      'All football and basketball model picks',
      'Full match breakdowns & scoreline matrices',
      '5 daily slip builds & 5 daily slip scans',
      'Market Finder across active leagues',
    ],
  },
  premium: {
    id: 'premium',
    name: 'Premium',
    label: 'Premium',
    summary: 'Highest limits, extended odds bands, and full analytics.',
    billingLabel: '₦5,000 / month',
    priceNgn: 5000,
    monthlyPriceNgn: 5000,
    dailySummaryLimit: null,
    alternatePicksVisible: 6,
    modelDriversVisible: true,
    apiWorkflowAccess: true,
    dailySlipBuilds: 25,
    dailySlipScans: 25,
    maxTargetOdds: 200,
    features: [
      'Everything in Pro',
      '25 daily slip builds & 25 daily slip scans',
      'Higher target odds ceilings in Slip Builder',
      'Priority Market Finder access & full history',
    ],
  },
};

export const ADMIN_OVERRIDE_RULE = {
  id: 'admin' as const,
  name: 'Admin',
  label: 'Admin',
  effectiveTier: 'premium' as AccountTierId,
  neverExpires: true,
  description: 'Internal administrator override with unrestricted access to all tools and diagnostics.',
  dailySummaryLimit: null as number | null,
  dailySlipBuilds: 99999,
  dailySlipScans: 99999,
  maxTargetOdds: 1000,
  alternatePicksVisible: 10,
  modelDriversVisible: true,
  apiWorkflowAccess: true,
};

export const SLIP_BUILDER_GLOBAL_BOUNDS = {
  minTargetOdds: 1.2,
  maxTargetOdds: 200,
  minLegOdds: 1.05,
  maxLegOdds: 12,
  minLegs: 2,
  maxLegs: 15,
  minCalibratedProbability: 0.25,
  ultraShortOddsThreshold: 1.15,
  maxSameLeagueLegs: 4,
  maxPriceAgeMinutes: 180,
  targetToleranceRatio: 0.25,
};

export const BOLD_LEG_CONFIG = {
  minCalibratedProbability: 0.3,
  maxCalibratedProbability: 0.72,
  minEdge: -0.05,
  maxAddedBoldLegs: 2,
};

export const SLIP_RISK_RULES: Record<
  SlipRiskLevel,
  {
    id: SlipRiskLevel;
    label: string;
    minCalibratedProbability: number;
    maxLegs: number;
    minLegOdds: number;
    maxLegOdds: number;
    maxUltraShortLegs: number;
    allowLowTier: boolean;
    maxSameLeagueLegs: number;
    description: string;
    [key: string]: any;
  }
> = {
  safe: {
    id: 'safe',
    label: 'Lower risk',
    minCalibratedProbability: 0.62,
    maxLegs: 6,
    minLegOdds: 1.08,
    maxLegOdds: 1.85,
    maxUltraShortLegs: 2,
    allowLowTier: false,
    maxSameLeagueLegs: 3,
    description: 'Higher hit-chance selections with stricter calibration gates.',
  },
  balanced: {
    id: 'balanced',
    label: 'Balanced',
    minCalibratedProbability: 0.5,
    maxLegs: 8,
    minLegOdds: 1.12,
    maxLegOdds: 2.5,
    maxUltraShortLegs: 1,
    allowLowTier: false,
    maxSameLeagueLegs: 4,
    description: 'Mixes steady favorites with mid-odds value spots.',
  },
  bold: {
    id: 'bold',
    label: 'Risky',
    minCalibratedProbability: 0.3,
    maxLegs: 12,
    minLegOdds: 1.25,
    maxLegOdds: 8.0,
    maxUltraShortLegs: 0,
    allowLowTier: true,
    maxSameLeagueLegs: 5,
    description: 'Broader pool including higher-variance odds bands.',
  },
};

export const SLIP_SCANNER_CONFIG = {
  enabled: true,
  maxImageBytesClient: 8 * 1024 * 1024,
  maxImageBytesServer: 4 * 1024 * 1024,
  maxLegsPerSlip: 25,
  supportedMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/heic'],
};

export const SLIP_SCANNER_STAGE2_CONFIG = {
  minProbability: 0.38,
  keepMinProbability: 0.55,
  keepMinLift: -0.02,
  maxEdgePenalty: -0.08,
  minEvForKeep: -0.04,
  maxAlternativeCount: 3,
  minSwapProbImprovement: 0.03,
  removeBelowEv: -0.15,
  minAlternativeProbability: 0.48,
  minLiftImprovement: 0.02,
  targetOddsBandTolerance: 0.35,
  [Symbol.toStringTag]: 'SlipScannerStage2Config',
} as Record<string, any>;

export interface MarketFinderTierPolicy {
  tier: MarketFinderTierId;
  isAdmin?: boolean;
  maxResultsPerPage: number;
  showAllFamilies: boolean;
  showBookmakerOdds: boolean;
  showLiftScore: boolean;
  showExcludedReasons: boolean;
  allowSaveAndSlip: boolean;
  canViewAllPages: boolean;
  maxVisibleRows: number;
  [key: string]: any;
}

export function getMarketFinderTierPolicy(
  tier?: MarketFinderTierId | string | null,
  isAdmin: boolean = false
): MarketFinderTierPolicy {
  if (isAdmin) {
    return {
      tier: 'premium',
      isAdmin: true,
      maxResultsPerPage: 20,
      showAllFamilies: true,
      showBookmakerOdds: true,
      showLiftScore: true,
      showExcludedReasons: true,
      allowSaveAndSlip: true,
      canViewAllPages: true,
      maxVisibleRows: 1000,
    };
  }
  const t = String(tier || 'free').toLowerCase();
  if (t === 'premium') {
    return {
      tier: 'premium',
      isAdmin: false,
      maxResultsPerPage: 20,
      showAllFamilies: true,
      showBookmakerOdds: true,
      showLiftScore: true,
      showExcludedReasons: true,
      allowSaveAndSlip: true,
      canViewAllPages: true,
      maxVisibleRows: 500,
    };
  }
  if (t === 'pro') {
    return {
      tier: 'pro',
      isAdmin: false,
      maxResultsPerPage: 20,
      showAllFamilies: true,
      showBookmakerOdds: true,
      showLiftScore: true,
      showExcludedReasons: true,
      allowSaveAndSlip: true,
      canViewAllPages: true,
      maxVisibleRows: 200,
    };
  }
  if (t === 'basic') {
    return {
      tier: 'basic',
      isAdmin: false,
      maxResultsPerPage: 10,
      showAllFamilies: true,
      showBookmakerOdds: true,
      showLiftScore: false,
      showExcludedReasons: false,
      allowSaveAndSlip: true,
      canViewAllPages: false,
      maxVisibleRows: 20,
    };
  }
  return {
    tier: 'free',
    isAdmin: false,
    maxResultsPerPage: 3,
    showAllFamilies: false,
    showBookmakerOdds: false,
    showLiftScore: false,
    showExcludedReasons: false,
    allowSaveAndSlip: false,
    canViewAllPages: false,
    maxVisibleRows: 3,
  };
}

export function getSlipBuilderTierPolicy(
  tier?: AccountTierId | string | null,
  isAdmin: boolean = false
): {
  tier: AccountTierId;
  isAdmin: boolean;
  enabled: boolean;
  dailyBuildLimit: number;
  maxTargetOdds: number;
  maxLegs: number;
  allowBoldMode: boolean;
  allowedStyles: SlipRiskLevel[];
  bestPriceComparison: boolean;
} {
  if (isAdmin) {
    return {
      tier: 'premium',
      isAdmin: true,
      enabled: true,
      dailyBuildLimit: ADMIN_OVERRIDE_RULE.dailySlipBuilds,
      maxTargetOdds: SLIP_BUILDER_GLOBAL_BOUNDS.maxTargetOdds,
      maxLegs: SLIP_BUILDER_GLOBAL_BOUNDS.maxLegs,
      allowBoldMode: true,
      allowedStyles: ['safe', 'balanced', 'bold'],
      bestPriceComparison: true,
    };
  }
  const t = String(tier || 'free').toLowerCase();
  if (t === 'premium') {
    return {
      tier: 'premium',
      isAdmin: false,
      enabled: true,
      dailyBuildLimit: TIER_RULES.premium.dailySlipBuilds,
      maxTargetOdds: TIER_RULES.premium.maxTargetOdds,
      maxLegs: 15,
      allowBoldMode: true,
      allowedStyles: ['safe', 'balanced', 'bold'],
      bestPriceComparison: true,
    };
  }
  if (t === 'pro') {
    return {
      tier: 'pro',
      isAdmin: false,
      enabled: true,
      dailyBuildLimit: TIER_RULES.pro.dailySlipBuilds,
      maxTargetOdds: TIER_RULES.pro.maxTargetOdds,
      maxLegs: 10,
      allowBoldMode: true,
      allowedStyles: ['safe', 'balanced', 'bold'],
      bestPriceComparison: true,
    };
  }
  return {
    tier: 'free',
    isAdmin: false,
    enabled: false,
    dailyBuildLimit: 0,
    maxTargetOdds: 0,
    maxLegs: 0,
    allowBoldMode: false,
    allowedStyles: [],
    bestPriceComparison: false,
  };
}

export function getSlipScannerTierPolicy(
  tier?: AccountTierId | string | null,
  isAdmin: boolean = false
): {
  tier: AccountTierId;
  isAdmin: boolean;
  enabled: boolean;
  dailyScanLimit: number;
  allowStage2: boolean;
} {
  if (isAdmin) {
    return {
      tier: 'premium',
      isAdmin: true,
      enabled: true,
      dailyScanLimit: ADMIN_OVERRIDE_RULE.dailySlipScans,
      allowStage2: true,
    };
  }
  const t = String(tier || 'free').toLowerCase();
  if (t === 'premium') {
    return {
      tier: 'premium',
      isAdmin: false,
      enabled: true,
      dailyScanLimit: TIER_RULES.premium.dailySlipScans,
      allowStage2: true,
    };
  }
  if (t === 'pro') {
    return {
      tier: 'pro',
      isAdmin: false,
      enabled: true,
      dailyScanLimit: TIER_RULES.pro.dailySlipScans,
      allowStage2: true,
    };
  }
  return {
    tier: 'free',
    isAdmin: false,
    enabled: false,
    dailyScanLimit: 0,
    allowStage2: false,
  };
}

export function normalizeSlipRiskLevel(raw: unknown): SlipRiskLevel {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'bold' || s === 'risky' || s === 'high') return 'bold';
  if (s === 'balanced' || s === 'medium') return 'balanced';
  return 'safe';
}

export function getMaxLegsForTargetOdds(
  targetOdds: number,
  _tier?: AccountTierId | string | null,
  riskLevel: SlipRiskLevel = 'safe'
): number {
  const odds = Math.max(1.2, Number(targetOdds) || 2.0);
  const risk = normalizeSlipRiskLevel(riskLevel);
  if (odds <= 2.2) return risk === 'bold' ? 4 : 3;
  if (odds <= 4) return risk === 'safe' ? 4 : 5;
  if (odds <= 8) return risk === 'safe' ? 5 : 6;
  if (odds <= 20) return risk === 'bold' ? 10 : 8;
  return SLIP_RISK_RULES[risk].maxLegs;
}

export function getTargetOddsCeilingPct(
  targetOddsOrTier?: number | AccountTierId | string | null,
  isAdmin: boolean = false
): number {
  if (typeof targetOddsOrTier === 'number') {
    const o = Math.max(1.01, targetOddsOrTier);
    return Math.round((1 / o) * 100);
  }
  if (isAdmin) return 100;
  const t = String(targetOddsOrTier || 'free').toLowerCase();
  if (t === 'premium') return 100;
  if (t === 'pro') {
    return Math.round((TIER_RULES.pro.maxTargetOdds / SLIP_BUILDER_GLOBAL_BOUNDS.maxTargetOdds) * 100);
  }
  return 0;
}

export function formatTargetOddsCeilingText(
  targetOddsOrTier?: number | AccountTierId | string | null,
  isAdmin: boolean = false
): string {
  if (typeof targetOddsOrTier === 'number') {
    const pct = getTargetOddsCeilingPct(targetOddsOrTier);
    return `Up to ${pct}% implied`;
  }
  const policy = getSlipBuilderTierPolicy(targetOddsOrTier, isAdmin);
  return policy.maxTargetOdds > 0 ? `Up to ${policy.maxTargetOdds}x` : 'Upgrade required';
}

export function formatNaira(amountNgn: number): string {
  const n = Math.max(0, Number(amountNgn) || 0);
  return `₦${Math.round(n).toLocaleString('en-NG')}`;
}

export function formatMonthlyPrice(tier: AccountTierId): string {
  const price = TIER_RULES[tier]?.monthlyPriceNgn ?? TIER_RULES[tier]?.priceNgn ?? 0;
  if (price <= 0) return 'Free';
  return `${formatNaira(price)}/mo`;
}

export function calculateProToPremiumUpgradeQuote(
  tierExpiresAtOrInput: string | { tierExpiresAt?: string | null; nowMs?: number } | null | undefined,
  nowMsArg: number = Date.now()
): {
  basePriceNgn: number;
  creditNgn: number;
  amountNgn: number;
  amountKobo: number;
  chargeNgn: number;
  chargeKobo: number;
  remainingDays: number;
  remainingWholeDays: number;
  newExpiryIso: string;
} {
  const tierExpiresAt: string | null | undefined =
    typeof tierExpiresAtOrInput === 'object' && tierExpiresAtOrInput !== null
      ? tierExpiresAtOrInput.tierExpiresAt
      : typeof tierExpiresAtOrInput === 'string'
        ? tierExpiresAtOrInput
        : null;
  const nowMs =
    typeof tierExpiresAtOrInput === 'object' && tierExpiresAtOrInput !== null && typeof tierExpiresAtOrInput.nowMs === 'number'
      ? tierExpiresAtOrInput.nowMs
      : nowMsArg;
  const proPrice = TIER_RULES.pro.priceNgn;
  const premiumPrice = TIER_RULES.premium.priceNgn;
  const expMs = tierExpiresAt ? Date.parse(tierExpiresAt) : NaN;
  const remainingMs = Number.isFinite(expMs) ? Math.max(0, expMs - nowMs) : 0;
  const remainingDays = remainingMs / MS_PER_DAY;
  const remainingWholeDays = Math.ceil(remainingDays);
  const creditNgn = Math.min(
    proPrice,
    Math.round((proPrice * Math.min(PLAN_PERIOD_DAYS, remainingDays)) / PLAN_PERIOD_DAYS)
  );
  const amountNgn = Math.max(100, premiumPrice - creditNgn);
  const amountKobo = Math.round(amountNgn * 100);
  const newExpiryIso = new Date(nowMs + PLAN_PERIOD_DAYS * MS_PER_DAY).toISOString();
  return {
    basePriceNgn: premiumPrice,
    creditNgn,
    amountNgn,
    amountKobo,
    chargeNgn: amountNgn,
    chargeKobo: amountKobo,
    remainingDays,
    remainingWholeDays,
    newExpiryIso,
  };
}

export function getTrialBannerState(input: {
  entitlementStatus?: string | null;
  trialEndsAt?: string | null;
  trialDaysRemaining?: number | null;
  isAdmin?: boolean;
}): {
  visible: boolean;
  show: boolean;
  tone: 'normal' | 'amber' | 'red';
  label: string;
  title: string;
  body: string;
  isReminderDay: boolean;
  reminderStage: 'day5' | 'day7' | 'expired' | null;
} {
  if (input.isAdmin || input.entitlementStatus === 'active') {
    return {
      visible: false,
      show: false,
      tone: 'normal',
      label: '',
      title: '',
      body: '',
      isReminderDay: false,
      reminderStage: null,
    };
  }
  if (input.entitlementStatus === 'expired') {
    return {
      visible: true,
      show: true,
      tone: 'red',
      label: 'Your free trial has ended',
      title: 'Your free trial has ended',
      body: 'Choose Pro or Premium to continue accessing calibrated predictions.',
      isReminderDay: true,
      reminderStage: 'expired',
    };
  }
  if (input.entitlementStatus === 'trial') {
    const days = input.trialDaysRemaining ?? 7;
    const label = `${days} day${days === 1 ? '' : 's'} left on your free trial`;
    const isDay7 = days <= 1;
    const isDay5 = days <= 2;
    return {
      visible: true,
      show: true,
      tone: isDay7 ? 'red' : isDay5 ? 'amber' : 'normal',
      label,
      title: label,
      body: 'Full access is unlocked while your trial is active. No card required.',
      isReminderDay: isDay5,
      reminderStage: isDay7 ? 'day7' : isDay5 ? 'day5' : null,
    };
  }
  return {
    visible: false,
    show: false,
    tone: 'normal',
    label: '',
    title: '',
    body: '',
    isReminderDay: false,
    reminderStage: null,
  };
}

export function getPaidRenewalBannerState(input: {
  entitlementStatus?: string | null;
  tier?: string | null;
  tierExpiresAt?: string | null;
  cancelAtPeriodEnd?: boolean;
  isAdmin?: boolean;
  nowMs?: number;
}): {
  show: boolean;
  showRenewalBanner: boolean;
  showRenewButton: boolean;
  tone: 'normal' | 'amber' | 'red';
  daysLeft: number | null;
  label: string;
  title: string;
  body: string;
} {
  if (input.isAdmin || !input.tierExpiresAt || input.tier === 'free') {
    return {
      show: false,
      showRenewalBanner: false,
      showRenewButton: false,
      tone: 'normal',
      daysLeft: null,
      label: '',
      title: '',
      body: '',
    };
  }
  const nowMs = input.nowMs ?? Date.now();
  const expMs = Date.parse(input.tierExpiresAt);
  if (!Number.isFinite(expMs) || expMs <= nowMs) {
    return {
      show: false,
      showRenewalBanner: false,
      showRenewButton: true,
      tone: 'red',
      daysLeft: 0,
      label: '',
      title: '',
      body: '',
    };
  }
  const daysLeft = Math.ceil((expMs - nowMs) / MS_PER_DAY);
  const label = input.tier === 'premium' ? 'Premium' : 'Pro';
  const show = daysLeft <= 5 || Boolean(input.cancelAtPeriodEnd);
  const title = input.cancelAtPeriodEnd
    ? `${label} plan ends in ${daysLeft} day${daysLeft === 1 ? '' : 's'}`
    : `${label} renewal due in ${daysLeft} day${daysLeft === 1 ? '' : 's'}`;
  return {
    show,
    showRenewalBanner: show,
    showRenewButton: daysLeft <= 7 && !input.cancelAtPeriodEnd,
    tone: daysLeft <= 1 ? 'red' : 'amber',
    daysLeft,
    label: title,
    title,
    body: input.cancelAtPeriodEnd
      ? 'Renewal is off. You can resume anytime before expiry.'
      : 'Manual 30-day billing — renew when ready to keep uninterrupted access.',
  };
}
