export type AccountTierId = 'free' | 'pro' | 'premium';
export type MarketFinderTierId = 'free' | 'basic' | 'pro' | 'premium';
export type SlipRiskLevel = 'safe' | 'balanced' | 'bold';
export type SlipBuildStyle = 'safest' | 'safe' | 'balanced' | 'bold' | 'daily_best';

export const MS_PER_DAY = 86_400_000;
export const PLAN_PERIOD_DAYS = 30;
export const TRIAL_DAYS = 7;
export const TRIAL_TIER: AccountTierId = 'pro';
export const FREE_DAILY_SUMMARY_LIMIT = 3;

export const TIER_ORDER: AccountTierId[] = ['free', 'pro', 'premium'];

export interface TierRuleConfig {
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

export const TIER_RULES: Record<AccountTierId, TierRuleConfig> = {
  free: {
    id: 'free',
    name: 'Free',
    badge: 'Starter',
    billingLabel: 'Expired / Basic',
    summary: 'Limited preview after trial expiration.',
    monthlyPriceNgn: 0,
    amountKobo: 0,
    periodDays: PLAN_PERIOD_DAYS,
    dailySummaryLimit: FREE_DAILY_SUMMARY_LIMIT,
    alternatePicksVisible: 0,
    modelDriversVisible: false,
    apiWorkflowAccess: false,
    features: [
      'Up to 3 daily summaries',
      'Public record and methodology access',
      'Upgrade anytime to restore full model access',
    ],
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    badge: 'Most Popular',
    billingLabel: '₦5,000 / 30 days',
    summary: 'Full football & basketball model probabilities, drivers, and slip builder.',
    monthlyPriceNgn: 5000,
    amountKobo: 500_000,
    periodDays: PLAN_PERIOD_DAYS,
    dailySummaryLimit: null,
    alternatePicksVisible: 3,
    modelDriversVisible: true,
    apiWorkflowAccess: false,
    features: [
      'Unlimited match summaries & calibrated probabilities',
      'Full factor breakdown & scoreline matrices',
      'Daily Slip Builder (up to 15x target odds)',
      'Market Finder probabilities & scorecards',
    ],
  },
  premium: {
    id: 'premium',
    name: 'Premium',
    badge: 'Full Suite',
    billingLabel: '₦12,000 / 30 days',
    summary: 'Everything in Pro plus Bet Slip Scanner, live bookmaker prices, and extended slip limits.',
    monthlyPriceNgn: 12000,
    amountKobo: 1_200_000,
    periodDays: PLAN_PERIOD_DAYS,
    dailySummaryLimit: null,
    alternatePicksVisible: 10,
    modelDriversVisible: true,
    apiWorkflowAccess: true,
    features: [
      'Everything in Pro',
      'Bet Slip Scanner with Gemini Vision & Stage 2 audit',
      'Live bookmaker price comparisons in Market Finder',
      'Extended Slip Builder up to 1,000x target odds',
    ],
  },
};

export const ADMIN_OVERRIDE_RULE = {
  effectiveTier: 'premium' as AccountTierId,
  neverExpires: true,
  description:
    'Admin accounts always receive unrestricted Premium-level access without billing expiration.',
};

export function formatNaira(ngn: number): string {
  const clean = Number.isFinite(ngn) ? Math.round(ngn) : 0;
  return `₦${clean.toLocaleString('en-NG')}`;
}

export function formatMonthlyPrice(tierId: AccountTierId): string {
  const price = TIER_RULES[tierId]?.monthlyPriceNgn ?? 0;
  if (price <= 0) return 'Free';
  return `${formatNaira(price)} / mo`;
}

export function calculateProToPremiumUpgradeQuote(input: {
  tierExpiresAt: string | null;
  nowMs?: number;
}): {
  basePriceNgn: number;
  chargeNgn: number;
  chargeKobo: number;
  creditNgn: number;
  remainingDays: number;
  remainingWholeDays: number;
  newExpiryIso: string;
} {
  const nowMs = input.nowMs ?? Date.now();
  const basePriceNgn = TIER_RULES.premium.monthlyPriceNgn;
  const proPriceNgn = TIER_RULES.pro.monthlyPriceNgn;
  const expMs = input.tierExpiresAt ? Date.parse(input.tierExpiresAt) : NaN;
  const remainingDays =
    Number.isFinite(expMs) && expMs > nowMs
      ? Math.min(PLAN_PERIOD_DAYS, Math.max(0, (expMs - nowMs) / MS_PER_DAY))
      : 0;
  const remainingWholeDays = Math.ceil(remainingDays);
  const creditNgn = Math.round((remainingDays / PLAN_PERIOD_DAYS) * proPriceNgn);
  const chargeNgn = Math.max(500, basePriceNgn - creditNgn);
  const chargeKobo = chargeNgn * 100;
  const newExpiryIso = new Date(nowMs + PLAN_PERIOD_DAYS * MS_PER_DAY).toISOString();

  return {
    basePriceNgn,
    chargeNgn,
    chargeKobo,
    creditNgn,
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
  reminderStage: 'day5' | 'day7' | 'expired' | null;
} {
  if (input.isAdmin || input.entitlementStatus === 'admin' || input.entitlementStatus === 'paid') {
    return {
      visible: false,
      tone: 'normal',
      label: '',
      isReminderDay: false,
      reminderStage: null,
    };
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
    const daysLeft = Math.max(0, Math.round(Number(input.trialDaysRemaining ?? 0)));
    if (daysLeft <= 1) {
      return {
        visible: true,
        tone: 'amber',
        label: '1 day left in free trial',
        isReminderDay: true,
        reminderStage: 'day7',
      };
    }
    if (daysLeft <= 2) {
      return {
        visible: true,
        tone: 'amber',
        label: `${daysLeft} days left in free trial`,
        isReminderDay: true,
        reminderStage: 'day5',
      };
    }
    return {
      visible: true,
      tone: 'normal',
      label: `${daysLeft} days left in free trial`,
      isReminderDay: false,
      reminderStage: null,
    };
  }

  return {
    visible: false,
    tone: 'normal',
    label: '',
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
  if (input.isAdmin || input.entitlementStatus !== 'paid' || !input.tierExpiresAt) {
    return {
      showRenewalBanner: false,
      showRenewButton: false,
      tone: 'amber',
      label: '',
      daysRemaining: 0,
    };
  }

  const nowMs = input.nowMs ?? Date.now();
  const expMs = Date.parse(input.tierExpiresAt);
  if (!Number.isFinite(expMs)) {
    return {
      showRenewalBanner: false,
      showRenewButton: false,
      tone: 'amber',
      label: '',
      daysRemaining: 0,
    };
  }

  const daysRemaining = Math.max(0, Math.ceil((expMs - nowMs) / MS_PER_DAY));
  const tierLabel = String(input.tier || 'pro').toLowerCase() === 'premium' ? 'Premium' : 'Pro';

  if (daysRemaining <= 3) {
    return {
      showRenewalBanner: true,
      showRenewButton: !input.cancelAtPeriodEnd,
      tone: daysRemaining <= 1 ? 'red' : 'amber',
      label:
        daysRemaining <= 1
          ? `${tierLabel} expires within 24 hours`
          : `${tierLabel} expires in ${daysRemaining} days`,
      daysRemaining,
    };
  }

  return {
    showRenewalBanner: false,
    showRenewButton: daysRemaining <= 7 && !input.cancelAtPeriodEnd,
    tone: 'amber',
    label: '',
    daysRemaining,
  };
}

export interface MarketFinderTierPolicy {
  tier: MarketFinderTierId;
  isAdmin: boolean;
  showPrices: boolean;
  showBestOdds: boolean;
  showScorecard: boolean;
  showOneLineWhy: boolean;
  showAlternatives: boolean;
  maxPerLeague: number | null;
}

export function getMarketFinderTierPolicy(
  rawTier: string | null | undefined,
  isAdmin: boolean = false
): MarketFinderTierPolicy {
  if (isAdmin) {
    return {
      tier: 'premium',
      isAdmin: true,
      showPrices: true,
      showBestOdds: true,
      showScorecard: true,
      showOneLineWhy: true,
      showAlternatives: true,
      maxPerLeague: null,
    };
  }

  const norm = String(rawTier || 'free').toLowerCase();
  if (norm === 'premium') {
    return {
      tier: 'premium',
      isAdmin: false,
      showPrices: true,
      showBestOdds: true,
      showScorecard: true,
      showOneLineWhy: true,
      showAlternatives: true,
      maxPerLeague: null,
    };
  }
  if (norm === 'pro') {
    return {
      tier: 'pro',
      isAdmin: false,
      showPrices: false,
      showBestOdds: false,
      showScorecard: true,
      showOneLineWhy: true,
      showAlternatives: true,
      maxPerLeague: null,
    };
  }
  if (norm === 'basic') {
    return {
      tier: 'basic',
      isAdmin: false,
      showPrices: false,
      showBestOdds: false,
      showScorecard: false,
      showOneLineWhy: true,
      showAlternatives: false,
      maxPerLeague: 4,
    };
  }
  return {
    tier: 'free',
    isAdmin: false,
    showPrices: false,
    showBestOdds: false,
    showScorecard: false,
    showOneLineWhy: false,
    showAlternatives: false,
    maxPerLeague: 2,
  };
}

export function normalizeSlipRiskLevel(raw: unknown): SlipRiskLevel {
  const s = String(raw || '').toLowerCase();
  if (s === 'balanced') return 'balanced';
  if (s === 'bold' || s === 'risky') return 'bold';
  return 'safe';
}

export const SLIP_BUILDER_GLOBAL_BOUNDS = {
  minTargetOdds: 1.2,
  maxTargetOdds: 1000,
  minLegs: 1,
  maxLegs: 10,
  minLegOdds: 1.05,
  ultraShortOddsThreshold: 1.15,
  minCalibratedProbability: 0.5,
  maxSameLeagueLegs: 2,
  maxPriceAgeMinutes: 180,
  targetToleranceRatio: 0.25,
};

export const SLIP_RISK_RULES: Record<
  SlipRiskLevel,
  {
    label: string;
    description: string;
    minCalibratedProbability: number;
    maxLegs: number;
    maxUnder60Legs: number;
    minConfidenceTier: 'HIGH' | 'MEDIUM' | 'LOW';
  }
> = {
  safe: {
    label: 'Lower risk',
    description: 'Favors higher-probability calibrated legs with tighter correlation guards',
    minCalibratedProbability: 0.62,
    maxLegs: 5,
    maxUnder60Legs: 0,
    minConfidenceTier: 'MEDIUM',
  },
  balanced: {
    label: 'Balanced',
    description: 'Balances hit rate and combined target odds across validated markets',
    minCalibratedProbability: 0.56,
    maxLegs: 7,
    maxUnder60Legs: 1,
    minConfidenceTier: 'MEDIUM',
  },
  bold: {
    label: 'Risky',
    description: 'Allows lower-probability legs and higher odds combinations to reach larger targets',
    minCalibratedProbability: 0.5,
    maxLegs: 10,
    maxUnder60Legs: 4,
    minConfidenceTier: 'LOW',
  },
};

export const BOLD_LEG_CONFIG = {
  maxAddedBoldLegs: 1,
  minCalibratedProbability: 0.5,
  maxCalibratedProbability: 0.62,
};

export function getMaxLegsForTargetOdds(
  targetOdds: number,
  _tier?: string,
  riskLevel?: SlipRiskLevel | string
): number {
  const risk = normalizeSlipRiskLevel(riskLevel);
  const baseMax = SLIP_RISK_RULES[risk].maxLegs;
  if (targetOdds <= 2.2) return Math.min(baseMax, 3);
  if (targetOdds <= 5) return Math.min(baseMax, 5);
  if (targetOdds <= 15) return Math.min(baseMax, 7);
  return Math.min(SLIP_BUILDER_GLOBAL_BOUNDS.maxLegs, Math.max(baseMax, 8));
}

export function formatTargetOddsCeilingText(targetOdds: number): string {
  if (!Number.isFinite(targetOdds) || targetOdds <= 0) {
    return 'Realistic combined odds depend on upcoming slate liquidity';
  }
  if (targetOdds >= 100) {
    return 'High target odds carry very low hit probability; keep leg count disciplined';
  }
  if (targetOdds >= 15) {
    return 'Multi-leg targets above 15x require strong slate coverage and variance tolerance';
  }
  return `Targeting ~${Number(targetOdds).toFixed(2)}x with calibrated leg quality filters`;
}

export function getSlipBuilderTierPolicy(
  rawTier: string | null | undefined,
  isAdmin: boolean = false
): {
  tier: AccountTierId;
  isAdmin: boolean;
  dailyBuildLimit: number | null;
  maxTargetOdds: number;
  allowedStyles: SlipRiskLevel[];
  bestPriceComparison: boolean;
} {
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
  const norm = String(rawTier || 'free').toLowerCase();
  if (norm === 'premium') {
    return {
      tier: 'premium',
      isAdmin: false,
      dailyBuildLimit: null,
      maxTargetOdds: SLIP_BUILDER_GLOBAL_BOUNDS.maxTargetOdds,
      allowedStyles: ['safe', 'balanced', 'bold'],
      bestPriceComparison: true,
    };
  }
  if (norm === 'pro') {
    return {
      tier: 'pro',
      isAdmin: false,
      dailyBuildLimit: 15,
      maxTargetOdds: 25,
      allowedStyles: ['safe', 'balanced', 'bold'],
      bestPriceComparison: false,
    };
  }
  return {
    tier: 'free',
    isAdmin: false,
    dailyBuildLimit: 0,
    maxTargetOdds: 5,
    allowedStyles: ['safe', 'balanced'],
    bestPriceComparison: false,
  };
}

export const SLIP_SCANNER_CONFIG = {
  maxImageBytesClient: 1_500_000,
  maxImageBytesServer: 4_000_000,
  maxLegsPerSlip: 25,
};

export const SLIP_SCANNER_STAGE2_CONFIG = {
  minProbability: 0.52,
  keepMinProbability: 0.55,
  keepMinLift: 0.02,
  changeMinAltLift: 0.03,
  minHistoryMatches: 5,
  staleMaxDays: 120,
  highAbstentionRatio: 0.5,
};

export function getSlipScannerTierPolicy(
  rawTier: string | null | undefined,
  isAdmin: boolean = false
): {
  tier: AccountTierId;
  isAdmin: boolean;
  enabled: boolean;
  dailyScanLimit: number | null;
} {
  if (isAdmin) {
    return {
      tier: 'premium',
      isAdmin: true,
      enabled: true,
      dailyScanLimit: null,
    };
  }
  const norm = String(rawTier || 'free').toLowerCase();
  if (norm === 'premium') {
    return {
      tier: 'premium',
      isAdmin: false,
      enabled: true,
      dailyScanLimit: 25,
    };
  }
  if (norm === 'pro') {
    return {
      tier: 'pro',
      isAdmin: false,
      enabled: false,
      dailyScanLimit: 0,
    };
  }
  return {
    tier: 'free',
    isAdmin: false,
    enabled: false,
    dailyScanLimit: 0,
  };
}
