export type AccountTierId = 'free' | 'basic' | 'pro' | 'premium';
export type MarketFinderTierId = AccountTierId;
export type SlipRiskLevel = 'safe' | 'balanced' | 'bold';
export type SlipBuildStyle = 'safest' | 'safe' | 'balanced' | 'bold';

export const MS_PER_DAY = 24 * 60 * 60 * 1000;
export const PLAN_PERIOD_DAYS = 30;
export const TRIAL_DAYS = 7;
export const TRIAL_TIER: AccountTierId = 'pro';
export const FREE_DAILY_SUMMARY_LIMIT = 3;

export const TIER_ORDER: AccountTierId[] = ['free', 'pro', 'premium'];

export interface TierRule {
  id: AccountTierId;
  name: string;
  badge: string;
  summary: string;
  priceNgn: number;
  monthlyPriceNgn: number;
  amountKobo: number;
  features: string[];
  dailySummaryLimit: number | null;
  [key: string]: any;
}

export const TIER_RULES: Record<AccountTierId, TierRule> = {
  free: {
    id: 'free',
    name: 'Free',
    badge: 'Expired / Basic',
    summary: 'Limited preview after your 7-day trial ends.',
    priceNgn: 0,
    monthlyPriceNgn: 0,
    amountKobo: 0,
    dailySummaryLimit: FREE_DAILY_SUMMARY_LIMIT,
    features: [
      'Public record and methodology access',
      'Limited daily fixture summaries',
      'Upgrade anytime for full model access',
    ],
  },
  basic: {
    id: 'basic',
    name: 'Basic',
    badge: 'Expired / Basic',
    summary: 'Limited preview after your 7-day trial ends.',
    priceNgn: 0,
    monthlyPriceNgn: 0,
    amountKobo: 0,
    dailySummaryLimit: FREE_DAILY_SUMMARY_LIMIT,
    features: [
      'Public record and methodology access',
      'Limited daily fixture summaries',
      'Upgrade anytime for full model access',
    ],
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    badge: 'Most popular',
    summary: 'Full daily football & basketball predictions, Market Finder, and Slip Builder.',
    priceNgn: 5000,
    monthlyPriceNgn: 5000,
    amountKobo: 500000,
    dailySummaryLimit: null,
    features: [
      'All football & basketball fixture probabilities',
      'Full Market Finder & confidence filters',
      'Up to 10 Slip Builder runs per day',
      'Up to 5 Bet Slip Scanner checks per day',
      'Pre-kickoff verified record & lineups',
    ],
  },
  premium: {
    id: 'premium',
    name: 'Premium',
    badge: 'Unlimited research',
    summary: 'Maximum daily limits for heavy research, slip scanning, and multi-market filtering.',
    priceNgn: 12000,
    monthlyPriceNgn: 12000,
    amountKobo: 1200000,
    dailySummaryLimit: null,
    features: [
      'Everything included in Pro',
      'Unlimited Slip Builder runs',
      'Up to 25 Bet Slip Scanner checks per day',
      'Highest target odds ceiling in Slip Builder',
      'Priority access to new calibrated models',
    ],
  },
};

export const ADMIN_OVERRIDE_RULE = {
  name: 'Admin',
  badge: 'Full access',
  summary: 'Unrestricted internal access across all models, limits, and admin tools.',
  description: 'Unrestricted internal access across all models, limits, and admin tools.',
  effectiveTier: 'premium' as AccountTierId,
  neverExpires: true,
};

export function formatNaira(amountNgn: number): string {
  const n = Number.isFinite(amountNgn) ? amountNgn : 0;
  return `₦${Math.round(n).toLocaleString('en-NG')}`;
}

export function formatMonthlyPrice(tierId: AccountTierId): string {
  const rule = TIER_RULES[tierId] || TIER_RULES.free;
  if (rule.priceNgn <= 0) return '₦0 / mo';
  return `${formatNaira(rule.priceNgn)} / mo`;
}

export function calculateProToPremiumUpgradeQuote(input: {
  tierExpiresAt: string | null;
  nowMs?: number;
}): {
  basePriceNgn: number;
  creditNgn: number;
  chargeNgn: number;
  chargeKobo: number;
  remainingDays: number;
  remainingWholeDays: number;
  newExpiryIso: string;
} {
  const nowMs = input.nowMs ?? Date.now();
  const proPrice = TIER_RULES.pro.priceNgn;
  const premiumPrice = TIER_RULES.premium.priceNgn;
  const expMs = input.tierExpiresAt ? Date.parse(input.tierExpiresAt) : NaN;
  const remainingMs = Number.isFinite(expMs) && expMs > nowMs ? expMs - nowMs : 0;
  const remainingDays = Math.min(PLAN_PERIOD_DAYS, remainingMs / MS_PER_DAY);
  const remainingWholeDays = Math.ceil(remainingDays);
  const creditNgn = Math.round((remainingDays / PLAN_PERIOD_DAYS) * proPrice);
  const chargeNgn = Math.max(500, premiumPrice - creditNgn);
  const newExpiryIso = new Date(nowMs + PLAN_PERIOD_DAYS * MS_PER_DAY).toISOString();

  return {
    basePriceNgn: premiumPrice,
    creditNgn,
    chargeNgn,
    chargeKobo: Math.round(chargeNgn * 100),
    remainingDays,
    remainingWholeDays,
    newExpiryIso,
  };
}

export function getTrialBannerState(input: {
  entitlementStatus?: string | null;
  trialDaysRemaining?: number | null;
  isAdmin?: boolean;
}): {
  visible: boolean;
  tone: 'normal' | 'amber' | 'red';
  label: string;
  isReminderDay: boolean;
  reminderStage: 'day5' | 'day6' | 'day7' | 'expired' | null;
} {
  if (input.isAdmin) {
    return { visible: false, tone: 'normal', label: '', isReminderDay: false, reminderStage: null };
  }
  const status = String(input.entitlementStatus || '');
  const days = Math.max(0, Number(input.trialDaysRemaining ?? 0));

  if (status === 'expired') {
    return {
      visible: true,
      tone: 'red',
      label: 'Trial ended',
      isReminderDay: true,
      reminderStage: 'expired',
    };
  }
  if (status !== 'trial') {
    return { visible: false, tone: 'normal', label: '', isReminderDay: false, reminderStage: null };
  }
  if (days <= 1) {
    return {
      visible: true,
      tone: 'red',
      label: '1 day left in trial',
      isReminderDay: true,
      reminderStage: 'day7',
    };
  }
  if (days === 2) {
    return {
      visible: true,
      tone: 'amber',
      label: '2 days left in trial',
      isReminderDay: true,
      reminderStage: 'day6',
    };
  }
  if (days === 3) {
    return {
      visible: true,
      tone: 'amber',
      label: '3 days left in trial',
      isReminderDay: true,
      reminderStage: 'day5',
    };
  }
  return {
    visible: true,
    tone: 'normal',
    label: `${days} days left in free trial`,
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
  showRenewalBanner: boolean;
  showRenewButton: boolean;
  tone: 'amber' | 'red';
  label: string;
  daysRemaining: number;
} {
  if (input.isAdmin || (input.entitlementStatus !== 'active_paid' && input.entitlementStatus !== 'paid') || !input.tierExpiresAt) {
    return { showRenewalBanner: false, showRenewButton: false, tone: 'amber', label: '', daysRemaining: 0 };
  }
  const nowMs = input.nowMs ?? Date.now();
  const expMs = Date.parse(input.tierExpiresAt);
  if (!Number.isFinite(expMs)) {
    return { showRenewalBanner: false, showRenewButton: false, tone: 'amber', label: '', daysRemaining: 0 };
  }
  const daysRemaining = Math.max(0, Math.ceil((expMs - nowMs) / MS_PER_DAY));
  if (daysRemaining > 5) {
    return { showRenewalBanner: false, showRenewButton: false, tone: 'amber', label: '', daysRemaining };
  }
  const planName = String(input.tier || 'pro').toLowerCase() === 'premium' ? 'Premium' : 'Pro';
  const suffix = input.cancelAtPeriodEnd ? 'ends' : 'renews';
  return {
    showRenewalBanner: true,
    showRenewButton: true,
    tone: daysRemaining <= 2 ? 'red' : 'amber',
    label:
      daysRemaining <= 1
        ? `${planName} plan ${suffix} today`
        : `${planName} plan ${suffix} in ${daysRemaining} days`,
    daysRemaining,
  };
}

export const SLIP_BUILDER_GLOBAL_BOUNDS = {
  minTargetOdds: 1.2,
  maxTargetOdds: 10000,
  minLegs: 1,
  maxLegs: 20,
  minLegOdds: 1.04,
  ultraShortOddsThreshold: 1.15,
  minCalibratedProbability: 0.45,
  maxSameLeagueLegs: 4,
  targetToleranceRatio: 0.25,
  maxPriceAgeMinutes: 180,
} as const;

export const BOLD_LEG_CONFIG = {
  minCalibratedProbability: 0.5,
  maxCalibratedProbability: 0.72,
  maxAddedBoldLegs: 2,
} as const;

export interface SlipRiskRule {
  id: SlipRiskLevel;
  label: string;
  description: string;
  minCalibratedProbability: number;
  maxLegs: number;
  maxUnder60Legs: number;
}

export const SLIP_RISK_RULES: Record<SlipRiskLevel, SlipRiskRule> = {
  safe: {
    id: 'safe',
    label: 'Lower risk',
    description: 'Prioritize higher-probability legs with tighter variance.',
    minCalibratedProbability: 0.65,
    maxLegs: 8,
    maxUnder60Legs: 0,
  },
  balanced: {
    id: 'balanced',
    label: 'Balanced',
    description: 'Blend solid hit probabilities with moderate odds.',
    minCalibratedProbability: 0.58,
    maxLegs: 12,
    maxUnder60Legs: 2,
  },
  bold: {
    id: 'bold',
    label: 'Risky',
    description: 'Allow higher-odds selections to reach larger target multipliers.',
    minCalibratedProbability: 0.5,
    maxLegs: 20,
    maxUnder60Legs: 6,
  },
};

export function normalizeSlipRiskLevel(raw: unknown): SlipRiskLevel {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'bold' || val === 'risky' || val === 'aggressive') return 'bold';
  if (val === 'balanced' || val === 'medium') return 'balanced';
  return 'safe';
}

export function getMaxLegsForTargetOdds(
  targetOdds: number,
  _tier?: string | null,
  riskLevel: SlipRiskLevel = 'balanced'
): number {
  const t = Number.isFinite(targetOdds) ? targetOdds : 2;
  const baseCap = SLIP_RISK_RULES[riskLevel]?.maxLegs ?? 12;
  if (t <= 2) return Math.min(baseCap, 4);
  if (t <= 5) return Math.min(baseCap, 6);
  if (t <= 20) return Math.min(baseCap, 10);
  if (t <= 100) return Math.min(baseCap, 14);
  return Math.min(SLIP_BUILDER_GLOBAL_BOUNDS.maxLegs, Math.max(baseCap, 18));
}

export function getTargetOddsCeilingPct(
  targetOddsOrTier?: number | string | null,
  isAdmin?: boolean
): number {
  if (typeof targetOddsOrTier === 'number') {
    const odds = Number.isFinite(targetOddsOrTier) && targetOddsOrTier > 1 ? targetOddsOrTier : 1;
    return Math.min(100, Math.round((100 / odds) * 10) / 10);
  }
  if (isAdmin) return 100;
  const t = String(targetOddsOrTier || 'free').toLowerCase();
  if (t === 'premium') return 100;
  if (t === 'pro') return 65;
  return 0;
}

export function formatTargetOddsCeilingText(tierIdOrTarget?: string | number | null, isAdmin?: boolean): string {
  if (typeof tierIdOrTarget === 'number') {
    const pct = getTargetOddsCeilingPct(tierIdOrTarget, isAdmin);
    return `at ${tierIdOrTarget.toLocaleString('en-US')}x, the mathematical break-even ceiling is ${pct}%`;
  }
  const policy = getSlipBuilderTierPolicy(tierIdOrTarget, isAdmin);
  if (policy.maxTargetOdds >= SLIP_BUILDER_GLOBAL_BOUNDS.maxTargetOdds) {
    return `Up to ${SLIP_BUILDER_GLOBAL_BOUNDS.maxTargetOdds.toLocaleString('en-US')}x`;
  }
  return `Up to ${policy.maxTargetOdds.toLocaleString('en-US')}x`;
}

export interface SlipBuilderTierPolicy {
  tier: AccountTierId;
  enabled: boolean;
  dailyBuildLimit: number | null;
  maxTargetOdds: number;
  maxLegs: number;
  allowCustomMarkets: boolean;
  bestPriceComparison: boolean;
  [key: string]: any;
}

export function getSlipBuilderTierPolicy(
  tierId?: string | null,
  isAdmin?: boolean
): SlipBuilderTierPolicy {
  if (isAdmin) {
    return {
      tier: 'premium',
      enabled: true,
      dailyBuildLimit: null,
      maxTargetOdds: SLIP_BUILDER_GLOBAL_BOUNDS.maxTargetOdds,
      maxLegs: SLIP_BUILDER_GLOBAL_BOUNDS.maxLegs,
      allowCustomMarkets: true,
      bestPriceComparison: true,
    };
  }
  const t = String(tierId || 'free').toLowerCase();
  if (t === 'premium') {
    return {
      tier: 'premium',
      enabled: true,
      dailyBuildLimit: null,
      maxTargetOdds: SLIP_BUILDER_GLOBAL_BOUNDS.maxTargetOdds,
      maxLegs: 20,
      allowCustomMarkets: true,
      bestPriceComparison: true,
    };
  }
  if (t === 'pro') {
    return {
      tier: 'pro',
      enabled: true,
      dailyBuildLimit: 10,
      maxTargetOdds: 100,
      maxLegs: 12,
      allowCustomMarkets: true,
      bestPriceComparison: true,
    };
  }
  return {
    tier: 'free',
    enabled: false,
    dailyBuildLimit: 0,
    maxTargetOdds: 5,
    maxLegs: 3,
    allowCustomMarkets: false,
    bestPriceComparison: false,
  };
}

export const SLIP_SCANNER_CONFIG = {
  maxImageBytesClient: 4 * 1024 * 1024,
  maxImageBytesServer: 6 * 1024 * 1024,
  maxLegsPerSlip: 25,
} as const;

export const SLIP_SCANNER_STAGE2_CONFIG = {
  minProbability: 0.5,
  keepMinProbability: 0.6,
  keepMinLift: 0.02,
  changeMinAltLift: 0.04,
  minHistoryMatches: 5,
  staleMaxDays: 14,
  highAbstentionRatio: 0.4,
} as const;

export interface SlipScannerTierPolicy {
  tier: 'free' | 'pro' | 'premium';
  isAdmin: boolean;
  enabled: boolean;
  dailyScanLimit: number | null;
  maxLegs: number;
  [key: string]: any;
}

export function getSlipScannerTierPolicy(
  tierId?: string | null,
  isAdmin?: boolean
): SlipScannerTierPolicy {
  if (isAdmin) {
    return { tier: 'premium', isAdmin: true, enabled: true, dailyScanLimit: null, maxLegs: 25 };
  }
  const t = String(tierId || 'free').toLowerCase();
  if (t === 'premium') {
    return { tier: 'premium', isAdmin: false, enabled: true, dailyScanLimit: 25, maxLegs: 25 };
  }
  if (t === 'pro') {
    return { tier: 'pro', isAdmin: false, enabled: true, dailyScanLimit: 5, maxLegs: 15 };
  }
  return { tier: 'free', isAdmin: false, enabled: false, dailyScanLimit: 0, maxLegs: 0 };
}

export interface MarketFinderTierPolicy {
  tier: MarketFinderTierId;
  enabled: boolean;
  maxRows: number;
  allowAllMarkets: boolean;
  allowHighConfidenceFilter: boolean;
  showFullDetails: boolean;
  showPrices: boolean;
  [key: string]: any;
}

export function getMarketFinderTierPolicy(
  tierId?: string | null,
  isAdmin?: boolean
): MarketFinderTierPolicy {
  if (isAdmin) {
    return {
      tier: 'premium',
      enabled: true,
      maxRows: 500,
      allowAllMarkets: true,
      allowHighConfidenceFilter: true,
      showFullDetails: true,
      showPrices: true,
    };
  }
  const t = String(tierId || 'free').toLowerCase();
  if (t === 'premium') {
    return {
      tier: 'premium',
      enabled: true,
      maxRows: 500,
      allowAllMarkets: true,
      allowHighConfidenceFilter: true,
      showFullDetails: true,
      showPrices: true,
    };
  }
  if (t === 'pro') {
    return {
      tier: 'pro',
      enabled: true,
      maxRows: 200,
      allowAllMarkets: true,
      allowHighConfidenceFilter: true,
      showFullDetails: true,
      showPrices: true,
    };
  }
  return {
    tier: 'free',
    enabled: true,
    maxRows: 10,
    allowAllMarkets: false,
    allowHighConfidenceFilter: false,
    showFullDetails: false,
    showPrices: false,
  };
}
