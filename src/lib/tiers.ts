export type AccountTierId = 'free' | 'pro' | 'premium';
export type MarketFinderTierId = AccountTierId | 'basic';
export type SlipRiskLevel = 'safe' | 'balanced' | 'bold';
export type SlipBuildStyle = 'safest' | SlipRiskLevel;

export const TRIAL_DAYS = 7;
export const TRIAL_TIER: AccountTierId = 'pro';
export const PLAN_PERIOD_DAYS = 30;
export const MS_PER_DAY = 86_400_000;
export const FREE_DAILY_SUMMARY_LIMIT = 3;

export const TIER_ORDER: AccountTierId[] = ['free', 'pro', 'premium'];

export interface TierRule {
  id: AccountTierId;
  name: string;
  badge: string;
  billingLabel: string;
  summary: string;
  monthlyPriceNgn: number;
  amountKobo: number;
  periodDays: number;
  dailySummaryLimit: number | null;
  alternatePicksVisible: number;
  modelDriversVisible: boolean;
  apiWorkflowAccess: boolean;
  features: string[];
}

export const TIER_RULES: Record<AccountTierId, TierRule> = {
  free: {
    id: 'free',
    name: 'Free Trial',
    badge: '7-day trial',
    billingLabel: 'Free / 7d trial',
    summary: 'Start free with 3 daily match summaries and public track record verification.',
    monthlyPriceNgn: 0,
    amountKobo: 0,
    periodDays: TRIAL_DAYS,
    dailySummaryLimit: FREE_DAILY_SUMMARY_LIMIT,
    alternatePicksVisible: 0,
    modelDriversVisible: false,
    apiWorkflowAccess: false,
    features: [
      '3 daily match summaries',
      'Public pre-kickoff track record',
      'Football & basketball fixture boards',
    ],
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    badge: 'Most popular',
    billingLabel: '₦4,500 / 30d',
    summary: 'Full match probabilities, Market Finder, and daily Slip Builder access.',
    monthlyPriceNgn: 4500,
    amountKobo: 450000,
    periodDays: PLAN_PERIOD_DAYS,
    dailySummaryLimit: null,
    alternatePicksVisible: 2,
    modelDriversVisible: true,
    apiWorkflowAccess: false,
    features: [
      'Unlimited match probabilities & explanations',
      'Market Finder with calibrated edge ranking',
      'Slip Builder up to 50x target odds',
      'Lineup comparison & pre-kickoff alerts',
    ],
  },
  premium: {
    id: 'premium',
    name: 'Premium',
    badge: 'Full access',
    billingLabel: '₦9,500 / 30d',
    summary: 'Everything in Pro plus Bet Slip Scanner, high-odds slips, and best-price comparisons.',
    monthlyPriceNgn: 9500,
    amountKobo: 950000,
    periodDays: PLAN_PERIOD_DAYS,
    dailySummaryLimit: null,
    alternatePicksVisible: 5,
    modelDriversVisible: true,
    apiWorkflowAccess: true,
    features: [
      'Everything in Pro',
      'Bet Slip Scanner (AI extraction & verification)',
      'Unlimited Slip Builder up to 10,000x target odds',
      'Multi-bookmaker best-price comparison',
    ],
  },
};

export const ADMIN_OVERRIDE_RULE = {
  name: 'Admin: full access',
  badge: 'Admin',
  effectiveTier: 'premium' as AccountTierId,
  neverExpires: true,
  summary: 'Unrestricted internal access across all models, scanners, and admin diagnostics.',
  description: 'Unrestricted internal access across all models, scanners, and admin diagnostics.',
};

export function formatNaira(amountNgn: number): string {
  const n = Math.round(Number(amountNgn) || 0);
  return `₦${n.toLocaleString('en-NG')}`;
}

export function formatMonthlyPrice(tier: AccountTierId): string {
  if (tier === 'free') return 'Free';
  return `${formatNaira(TIER_RULES[tier].monthlyPriceNgn)}/mo`;
}

export const SLIP_BUILDER_GLOBAL_BOUNDS = {
  minTargetOdds: 1.2,
  maxTargetOdds: 10000,
  minLegs: 1,
  maxLegs: 20,
  minCalibratedProbability: 0.35,
  minLegOdds: 1.08,
  ultraShortOddsThreshold: 1.15,
  maxSameLeagueLegs: 4,
  maxPriceAgeMinutes: 180,
  targetToleranceRatio: 0.25,
};

export const BOLD_LEG_CONFIG = {
  maxAddedBoldLegs: 2,
  minCalibratedProbability: 0.35,
  maxCalibratedProbability: 0.65,
};

export interface SlipRiskRule {
  id: SlipRiskLevel;
  label: string;
  description: string;
  minCalibratedProbability: number;
  maxUnder60Legs: number;
  maxLegs: number;
}

export const SLIP_RISK_RULES: Record<SlipRiskLevel, SlipRiskRule> = {
  safe: {
    id: 'safe',
    label: 'Lower risk',
    description: 'High-probability legs with strict calibration floors',
    minCalibratedProbability: 0.65,
    maxUnder60Legs: 0,
    maxLegs: 8,
  },
  balanced: {
    id: 'balanced',
    label: 'Balanced',
    description: 'Mix of core calibrated picks and moderate value lines',
    minCalibratedProbability: 0.55,
    maxUnder60Legs: 2,
    maxLegs: 12,
  },
  bold: {
    id: 'bold',
    label: 'Risky',
    description: 'Allows higher-variance legs to reach larger target odds',
    minCalibratedProbability: 0.4,
    maxUnder60Legs: 6,
    maxLegs: 20,
  },
};

export function normalizeSlipRiskLevel(raw: unknown): SlipRiskLevel {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'bold' || s === 'risky') return 'bold';
  if (s === 'balanced' || s === 'medium') return 'balanced';
  return 'safe';
}

export function getMaxLegsForTargetOdds(
  targetOdds: number,
  maxAllowedLegs: number = SLIP_BUILDER_GLOBAL_BOUNDS.maxLegs,
  riskLevel: SlipRiskLevel = 'safe'
): number {
  const cap = Math.min(maxAllowedLegs, SLIP_RISK_RULES[riskLevel].maxLegs);
  if (!Number.isFinite(targetOdds) || targetOdds <= 1.5) return Math.min(3, cap);
  if (targetOdds <= 3) return Math.min(4, cap);
  if (targetOdds <= 6) return Math.min(6, cap);
  if (targetOdds <= 15) return Math.min(8, cap);
  if (targetOdds <= 50) return Math.min(12, cap);
  if (targetOdds <= 250) return Math.min(16, cap);
  return cap;
}

export function getTargetOddsCeilingPct(targetOdds: number): number {
  if (!Number.isFinite(targetOdds) || targetOdds <= 1.05) return 90;
  return Math.max(0.1, Math.min(95, (1 / targetOdds) * 100));
}

export function formatTargetOddsCeilingText(targetOdds: number): string {
  const pct = getTargetOddsCeilingPct(targetOdds);
  if (pct < 1) return `<1% (1 in ${Math.round(targetOdds)})`;
  return `${pct.toFixed(1)}% implied ceiling`;
}

export interface SlipBuilderTierPolicy {
  tier: AccountTierId;
  isAdmin: boolean;
  dailyBuildLimit: number | null;
  maxTargetOdds: number;
  allowedStyles: SlipRiskLevel[];
  bestPriceComparison: boolean;
}

export function getSlipBuilderTierPolicy(
  tierRaw: unknown,
  isAdmin: boolean = false
): SlipBuilderTierPolicy {
  if (isAdmin) {
    return {
      tier: 'premium',
      isAdmin: true,
      dailyBuildLimit: null,
      maxTargetOdds: SLIP_BUILDER_GLOBAL_BOUNDS.maxTargetOdds,
      allowedStyles: ['safe', 'balanced', 'bold'],
      bestPriceComparison: true,
    };
  }
  const t = String(tierRaw || 'free').toLowerCase();
  if (t === 'premium') {
    return {
      tier: 'premium',
      isAdmin: false,
      dailyBuildLimit: null,
      maxTargetOdds: SLIP_BUILDER_GLOBAL_BOUNDS.maxTargetOdds,
      allowedStyles: ['safe', 'balanced', 'bold'],
      bestPriceComparison: true,
    };
  }
  if (t === 'pro') {
    return {
      tier: 'pro',
      isAdmin: false,
      dailyBuildLimit: 10,
      maxTargetOdds: 50,
      allowedStyles: ['safe', 'balanced'],
      bestPriceComparison: false,
    };
  }
  return {
    tier: 'free',
    isAdmin: false,
    dailyBuildLimit: 1,
    maxTargetOdds: 5,
    allowedStyles: ['safe'],
    bestPriceComparison: false,
  };
}

export const SLIP_SCANNER_CONFIG = {
  maxImageBytesClient: 1_500_000,
  maxImageBytesServer: 4_500_000,
};

export const SLIP_SCANNER_STAGE2_CONFIG = {
  minProbability: 0.52,
  keepMinProbability: 0.55,
  keepMinLift: 0.02,
  changeMinAltLift: 0.04,
  minHistoryMatches: 6,
  staleMaxDays: 21,
  highAbstentionRatio: 0.5,
};

export interface SlipScannerTierPolicy {
  tier: AccountTierId;
  isAdmin: boolean;
  enabled: boolean;
  dailyScanLimit: number | null;
}

export function getSlipScannerTierPolicy(
  tierRaw: unknown,
  isAdmin: boolean = false
): SlipScannerTierPolicy {
  if (isAdmin) {
    return {
      tier: 'premium',
      isAdmin: true,
      enabled: true,
      dailyScanLimit: null,
    };
  }
  const t = String(tierRaw || 'free').toLowerCase();
  if (t === 'premium') {
    return {
      tier: 'premium',
      isAdmin: false,
      enabled: true,
      dailyScanLimit: 25,
    };
  }
  if (t === 'pro') {
    return {
      tier: 'pro',
      isAdmin: false,
      enabled: true,
      dailyScanLimit: 3,
    };
  }
  return {
    tier: 'free',
    isAdmin: false,
    enabled: false,
    dailyScanLimit: 0,
  };
}

export interface MarketFinderTierPolicy {
  tier: MarketFinderTierId;
  isAdmin: boolean;
  showPrices: boolean;
  showBestOdds: boolean;
  showOneLineWhy: boolean;
  showScorecard: boolean;
  showAlternatives: boolean;
  maxPerLeague: number | null;
}

export function getMarketFinderTierPolicy(
  tierRaw: MarketFinderTierId | string,
  isAdmin: boolean = false
): MarketFinderTierPolicy {
  if (isAdmin) {
    return {
      tier: 'premium',
      isAdmin: true,
      showPrices: true,
      showBestOdds: true,
      showOneLineWhy: true,
      showScorecard: true,
      showAlternatives: true,
      maxPerLeague: null,
    };
  }
  const t = String(tierRaw || 'free').toLowerCase();
  if (t === 'premium') {
    return {
      tier: 'premium',
      isAdmin: false,
      showPrices: true,
      showBestOdds: true,
      showOneLineWhy: true,
      showScorecard: true,
      showAlternatives: true,
      maxPerLeague: null,
    };
  }
  if (t === 'pro') {
    return {
      tier: 'pro',
      isAdmin: false,
      showPrices: true,
      showBestOdds: false,
      showOneLineWhy: true,
      showScorecard: true,
      showAlternatives: true,
      maxPerLeague: null,
    };
  }
  if (t === 'basic') {
    return {
      tier: 'basic',
      isAdmin: false,
      showPrices: true,
      showBestOdds: false,
      showOneLineWhy: true,
      showScorecard: false,
      showAlternatives: false,
      maxPerLeague: 3,
    };
  }
  return {
    tier: 'free',
    isAdmin: false,
    showPrices: false,
    showBestOdds: false,
    showOneLineWhy: true,
    showScorecard: false,
    showAlternatives: false,
    maxPerLeague: 2,
  };
}

export function calculateProToPremiumUpgradeQuote(params: {
  tierExpiresAt: string | null | undefined;
  nowMs?: number;
}) {
  const nowMs = params.nowMs ?? Date.now();
  const basePriceNgn = TIER_RULES.premium.monthlyPriceNgn;
  const proPriceNgn = TIER_RULES.pro.monthlyPriceNgn;
  const expMs = params.tierExpiresAt ? Date.parse(params.tierExpiresAt) : NaN;
  const remainingMs = Number.isFinite(expMs) ? Math.max(0, expMs - nowMs) : 0;
  const remainingDays = remainingMs / MS_PER_DAY;
  const remainingWholeDays = Math.min(PLAN_PERIOD_DAYS, Math.floor(remainingDays));
  const dailyProValue = proPriceNgn / PLAN_PERIOD_DAYS;
  const creditNgn = Math.min(basePriceNgn, Math.round(remainingWholeDays * dailyProValue));
  const chargeNgn = Math.max(0, basePriceNgn - creditNgn);
  const chargeKobo = chargeNgn * 100;
  const newExpiryIso = new Date(nowMs + PLAN_PERIOD_DAYS * MS_PER_DAY).toISOString();

  return {
    basePriceNgn,
    creditNgn,
    chargeNgn,
    chargeKobo,
    remainingDays,
    remainingWholeDays,
    newExpiryIso,
  };
}

export function getTrialBannerState(input: {
  entitlementStatus?: string;
  trialDaysRemaining?: number;
  isAdmin?: boolean;
}): {
  visible: boolean;
  tone: 'normal' | 'amber' | 'red';
  label: string;
  isReminderDay: boolean;
  reminderStage: 'day5' | 'day7' | 'expired' | null;
} {
  if (input.isAdmin || input.entitlementStatus === 'paid' || input.entitlementStatus === 'admin') {
    return { visible: false, tone: 'normal', label: '', isReminderDay: false, reminderStage: null };
  }
  if (input.entitlementStatus === 'expired') {
    return {
      visible: true,
      tone: 'red',
      label: 'Trial ended',
      isReminderDay: true,
      reminderStage: 'expired',
    };
  }
  if (input.entitlementStatus === 'trial') {
    const days = Math.max(1, Number(input.trialDaysRemaining || 1));
    if (days <= 1) {
      return {
        visible: true,
        tone: 'amber',
        label: 'Trial ends today',
        isReminderDay: true,
        reminderStage: 'day7',
      };
    }
    if (days <= 2) {
      return {
        visible: true,
        tone: 'amber',
        label: `Trial: ${days} days left`,
        isReminderDay: true,
        reminderStage: 'day5',
      };
    }
    return {
      visible: true,
      tone: 'normal',
      label: `Trial: ${days} days left`,
      isReminderDay: false,
      reminderStage: null,
    };
  }
  return { visible: false, tone: 'normal', label: '', isReminderDay: false, reminderStage: null };
}

export function getPaidRenewalBannerState(input: {
  entitlementStatus?: string;
  tier?: string;
  tierExpiresAt?: string | null;
  cancelAtPeriodEnd?: boolean;
  isAdmin?: boolean;
  nowMs?: number;
}): {
  showRenewalBanner: boolean;
  showRenewButton: boolean;
  tone: 'amber' | 'red';
  label: string;
  daysLeft: number | null;
} {
  if (input.isAdmin || input.entitlementStatus !== 'paid' || !input.tierExpiresAt) {
    return { showRenewalBanner: false, showRenewButton: false, tone: 'amber', label: '', daysLeft: null };
  }
  const nowMs = input.nowMs ?? Date.now();
  const expMs = Date.parse(input.tierExpiresAt);
  if (!Number.isFinite(expMs)) {
    return { showRenewalBanner: false, showRenewButton: false, tone: 'amber', label: '', daysLeft: null };
  }
  const daysLeft = Math.ceil((expMs - nowMs) / MS_PER_DAY);
  if (daysLeft <= 0) {
    return {
      showRenewalBanner: true,
      showRenewButton: true,
      tone: 'red',
      label: 'Plan period ended — renew to keep model access',
      daysLeft: 0,
    };
  }
  if (daysLeft <= 5) {
    return {
      showRenewalBanner: true,
      showRenewButton: true,
      tone: daysLeft <= 1 ? 'red' : 'amber',
      label: input.cancelAtPeriodEnd
        ? `Plan ends in ${daysLeft} ${daysLeft === 1 ? 'day' : 'days'} (not renewing)`
        : `Plan renews in ${daysLeft} ${daysLeft === 1 ? 'day' : 'days'}`,
      daysLeft,
    };
  }
  return {
    showRenewalBanner: false,
    showRenewButton: false,
    tone: 'amber',
    label: '',
    daysLeft,
  };
}
