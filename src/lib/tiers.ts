export type AccountTierId = 'free' | 'pro' | 'premium';
export type MarketFinderTierId = AccountTierId | 'basic';
export type SlipRiskLevel = 'safe' | 'balanced' | 'bold';
export type SlipBuildStyle = 'safest' | 'daily_best' | SlipRiskLevel;

export const MS_PER_DAY = 86_400_000;
export const PLAN_PERIOD_DAYS = 30;
export const TRIAL_DAYS = 7;
export const TRIAL_TIER: AccountTierId = 'pro';
export const FREE_DAILY_SUMMARY_LIMIT = 3;

export interface TierRuleConfig {
  id: AccountTierId;
  name: string;
  badge: string;
  monthlyPriceNgn: number;
  amountKobo: number;
  periodDays: number;
  billingLabel: string;
  summary: string;
  dailySummaryLimit: number | null;
  alternatePicksVisible: number;
  modelDriversVisible: boolean;
  apiWorkflowAccess: boolean;
  features: string[];
}

export const TIER_ORDER: AccountTierId[] = ['free', 'pro', 'premium'];

const PRO_PRICE_NGN = Number(process.env.NEXT_PUBLIC_PRO_PRICE_NGN || 3500) || 3500;
const PREMIUM_PRICE_NGN = Number(process.env.NEXT_PUBLIC_PREMIUM_PRICE_NGN || 7500) || 7500;

export const TIER_RULES: Record<AccountTierId, TierRuleConfig> = {
  free: {
    id: 'free',
    name: 'Free',
    badge: 'Starter',
    monthlyPriceNgn: 0,
    amountKobo: 0,
    periodDays: PLAN_PERIOD_DAYS,
    billingLabel: '₦0 / month',
    summary: 'Limited preview after trial expiry with capped daily summaries.',
    dailySummaryLimit: FREE_DAILY_SUMMARY_LIMIT,
    alternatePicksVisible: 0,
    modelDriversVisible: false,
    apiWorkflowAccess: false,
    features: [
      `${FREE_DAILY_SUMMARY_LIMIT} match summaries per day`,
      'Public pre-kickoff forward record',
      'Market Finder top picks preview',
    ],
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    badge: 'Most popular',
    monthlyPriceNgn: PRO_PRICE_NGN,
    amountKobo: PRO_PRICE_NGN * 100,
    periodDays: PLAN_PERIOD_DAYS,
    billingLabel: `₦${PRO_PRICE_NGN.toLocaleString('en-NG')} / 30 days`,
    summary: 'Full model probabilities, drivers, and Slip Builder access.',
    dailySummaryLimit: null,
    alternatePicksVisible: 3,
    modelDriversVisible: true,
    apiWorkflowAccess: false,
    features: [
      'Unlimited fixture & market probabilities',
      'Full driver breakdown & alternate lines',
      'Slip Builder up to 100.00 odds (15 builds/day)',
    ],
  },
  premium: {
    id: 'premium',
    name: 'Premium',
    badge: 'Full suite',
    monthlyPriceNgn: PREMIUM_PRICE_NGN,
    amountKobo: PREMIUM_PRICE_NGN * 100,
    periodDays: PLAN_PERIOD_DAYS,
    billingLabel: `₦${PREMIUM_PRICE_NGN.toLocaleString('en-NG')} / 30 days`,
    summary: 'Everything in Pro plus Bet Slip Scanner, best-price comparison, and unlimited builds.',
    dailySummaryLimit: null,
    alternatePicksVisible: 5,
    modelDriversVisible: true,
    apiWorkflowAccess: true,
    features: [
      'Everything in Pro with unlimited Slip Builder',
      'Bet Slip Scanner (OCR + Stage 2 audit)',
      'Best bookmaker price comparison across markets',
    ],
  },
};

export const ADMIN_OVERRIDE_RULE = {
  effectiveTier: 'premium' as AccountTierId,
  neverExpires: true,
  description: 'Admin accounts automatically receive full Premium access without billing or expiry.',
};

export function formatNaira(amountNgn: number): string {
  const n = Math.round(Number(amountNgn) || 0);
  return `₦${n.toLocaleString('en-NG')}`;
}

export function formatMonthlyPrice(tier: AccountTierId): string {
  const rule = TIER_RULES[tier];
  if (!rule || rule.monthlyPriceNgn <= 0) return 'Free';
  return `₦${rule.monthlyPriceNgn.toLocaleString('en-NG')}`;
}

export function calculateProToPremiumUpgradeQuote(params: {
  tierExpiresAt: string | null | undefined;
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
  const nowMs = params.nowMs ?? Date.now();
  const basePriceNgn = TIER_RULES.premium.monthlyPriceNgn;
  const proPriceNgn = TIER_RULES.pro.monthlyPriceNgn;
  const expMs = params.tierExpiresAt ? Date.parse(params.tierExpiresAt) : NaN;
  const remainingDays =
    Number.isFinite(expMs) && expMs > nowMs
      ? Math.min(PLAN_PERIOD_DAYS, Math.max(0, (expMs - nowMs) / MS_PER_DAY))
      : 0;
  const remainingWholeDays = Math.ceil(remainingDays);
  const creditNgn = Math.round((proPriceNgn * remainingDays) / PLAN_PERIOD_DAYS);
  const chargeNgn = Math.max(100, basePriceNgn - creditNgn);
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
  entitlementStatus?: 'admin' | 'paid' | 'trial' | 'expired' | null;
  trialDaysRemaining?: number | null;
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
      label: '7-day free trial ended',
      isReminderDay: true,
      reminderStage: 'expired',
    };
  }
  if (input.entitlementStatus === 'trial') {
    const days = Math.max(1, Math.round(Number(input.trialDaysRemaining) || 1));
    if (days <= 1) {
      return {
        visible: true,
        tone: 'amber',
        label: '1 day left in your free trial',
        isReminderDay: true,
        reminderStage: 'day7',
      };
    }
    if (days <= 2) {
      return {
        visible: true,
        tone: 'amber',
        label: `${days} days left in your free trial`,
        isReminderDay: true,
        reminderStage: 'day5',
      };
    }
    return {
      visible: true,
      tone: 'normal',
      label: `${days} days left in your free trial`,
      isReminderDay: false,
      reminderStage: null,
    };
  }
  return { visible: false, tone: 'normal', label: '', isReminderDay: false, reminderStage: null };
}

export function getPaidRenewalBannerState(input: {
  entitlementStatus?: 'admin' | 'paid' | 'trial' | 'expired' | null;
  tier?: AccountTierId | string | null;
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
    return {
      showRenewalBanner: false,
      showRenewButton: false,
      tone: 'amber',
      label: '',
      daysLeft: null,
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
      daysLeft: null,
    };
  }
  const daysLeft = Math.ceil((expMs - nowMs) / MS_PER_DAY);
  if (daysLeft <= 0) {
    return {
      showRenewalBanner: true,
      showRenewButton: true,
      tone: 'red',
      label: 'Plan period ended — renew to keep access',
      daysLeft: 0,
    };
  }
  if (daysLeft <= 5 && !input.cancelAtPeriodEnd) {
    return {
      showRenewalBanner: true,
      showRenewButton: true,
      tone: daysLeft <= 1 ? 'red' : 'amber',
      label:
        daysLeft === 1
          ? 'Your plan ends tomorrow'
          : `Your plan ends in ${daysLeft} days`,
      daysLeft,
    };
  }
  return {
    showRenewalBanner: false,
    showRenewButton: daysLeft <= 7,
    tone: 'amber',
    label: '',
    daysLeft,
  };
}

export interface MarketFinderTierPolicy {
  tier: MarketFinderTierId;
  isAdmin: boolean;
  maxPerLeague: number | null;
  showPrices: boolean;
  showBestOdds: boolean;
  showOneLineWhy: boolean;
  showScorecard: boolean;
  showAlternatives: boolean;
}

export function getMarketFinderTierPolicy(
  tier: MarketFinderTierId | string | null | undefined,
  isAdmin: boolean = false
): MarketFinderTierPolicy {
  if (isAdmin) {
    return {
      tier: 'premium',
      isAdmin: true,
      maxPerLeague: null,
      showPrices: true,
      showBestOdds: true,
      showOneLineWhy: true,
      showScorecard: true,
      showAlternatives: true,
    };
  }
  const norm = String(tier || 'free').toLowerCase();
  if (norm === 'premium') {
    return {
      tier: 'premium',
      isAdmin: false,
      maxPerLeague: null,
      showPrices: true,
      showBestOdds: true,
      showOneLineWhy: true,
      showScorecard: true,
      showAlternatives: true,
    };
  }
  if (norm === 'pro' || norm === 'basic') {
    return {
      tier: norm === 'basic' ? 'basic' : 'pro',
      isAdmin: false,
      maxPerLeague: null,
      showPrices: true,
      showBestOdds: norm !== 'basic',
      showOneLineWhy: true,
      showScorecard: true,
      showAlternatives: true,
    };
  }
  return {
    tier: 'free',
    isAdmin: false,
    maxPerLeague: 2,
    showPrices: false,
    showBestOdds: false,
    showOneLineWhy: true,
    showScorecard: false,
    showAlternatives: false,
  };
}

export const SLIP_BUILDER_GLOBAL_BOUNDS = {
  minTargetOdds: 1.25,
  maxTargetOdds: 10000,
  minLegOdds: 1.08,
  ultraShortOddsThreshold: 1.15,
  minCalibratedProbability: 0.50,
  minLegs: 1,
  maxLegs: 20,
  maxSameLeagueLegs: 4,
  maxPriceAgeMinutes: 180,
  targetToleranceRatio: 0.18,
};

export const BOLD_LEG_CONFIG = {
  minCalibratedProbability: 0.50,
  maxCalibratedProbability: 0.62,
  maxAddedBoldLegs: 3,
};

export interface SlipRiskRule {
  level: SlipRiskLevel;
  label: string;
  minCalibratedProbability: number;
  maxUnder60Legs: number;
  maxLegs: number;
  description: string;
}

export const SLIP_RISK_RULES: Record<SlipRiskLevel, SlipRiskRule> = {
  safe: {
    level: 'safe',
    label: 'Lower risk',
    minCalibratedProbability: 0.65,
    maxUnder60Legs: 0,
    maxLegs: 10,
    description: 'Higher-probability legs (>= 65%) with strict variance limits.',
  },
  balanced: {
    level: 'balanced',
    label: 'Balanced',
    minCalibratedProbability: 0.58,
    maxUnder60Legs: 2,
    maxLegs: 14,
    description: 'Mix of core picks and selective value legs (>= 58%).',
  },
  bold: {
    level: 'bold',
    label: 'Risky',
    minCalibratedProbability: 0.50,
    maxUnder60Legs: 6,
    maxLegs: 20,
    description: 'Allows higher-variance legs (>= 50%) for larger target odds.',
  },
};

export function normalizeSlipRiskLevel(raw: unknown): SlipRiskLevel {
  const s = String(raw || '').toLowerCase();
  if (s === 'bold' || s === 'risky') return 'bold';
  if (s === 'balanced' || s === 'moderate') return 'balanced';
  return 'safe';
}

export function getTargetOddsCeilingPct(targetOdds: number): number {
  const t = Math.max(1.05, Number(targetOdds) || 2);
  return Math.min(95, (1 / t) * 100);
}

export function formatTargetOddsCeilingText(targetOdds: number): string {
  const pct = getTargetOddsCeilingPct(targetOdds);
  return `At ${targetOdds.toFixed(2)} combined odds, implied ceiling is roughly ${pct.toFixed(1)}% before bookmaker margin.`;
}

export function getMaxLegsForTargetOdds(
  targetOdds: number,
  explicitMaxLegs?: number,
  riskLevel: SlipRiskLevel = 'safe'
): number {
  if (typeof explicitMaxLegs === 'number' && Number.isFinite(explicitMaxLegs) && explicitMaxLegs > 0) {
    return Math.max(
      SLIP_BUILDER_GLOBAL_BOUNDS.minLegs,
      Math.min(SLIP_BUILDER_GLOBAL_BOUNDS.maxLegs, Math.round(explicitMaxLegs))
    );
  }
  const t = Math.max(1.2, Number(targetOdds) || 2);
  const riskMax = SLIP_RISK_RULES[riskLevel]?.maxLegs ?? 12;
  if (t <= 2.5) return Math.min(riskMax, 4);
  if (t <= 5) return Math.min(riskMax, 6);
  if (t <= 15) return Math.min(riskMax, 10);
  if (t <= 100) return Math.min(riskMax, 14);
  return Math.min(SLIP_BUILDER_GLOBAL_BOUNDS.maxLegs, riskMax);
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
  tier: AccountTierId | string | null | undefined,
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
  const norm = String(tier || 'free').toLowerCase();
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
      maxTargetOdds: 100,
      allowedStyles: ['safe', 'balanced', 'bold'],
      bestPriceComparison: false,
    };
  }
  return {
    tier: 'free',
    isAdmin: false,
    dailyBuildLimit: 0,
    maxTargetOdds: 5,
    allowedStyles: ['safe'],
    bestPriceComparison: false,
  };
}

export const SLIP_SCANNER_CONFIG = {
  maxImageBytesClient: 5 * 1024 * 1024,
  maxImageBytesServer: 4 * 1024 * 1024,
};

export const SLIP_SCANNER_STAGE2_CONFIG = {
  minProbability: 0.52,
  keepMinProbability: 0.62,
  keepMinLift: 0.03,
  changeMinAltLift: 0.02,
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
  tier: AccountTierId | string | null | undefined,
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
  const norm = String(tier || 'free').toLowerCase();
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
