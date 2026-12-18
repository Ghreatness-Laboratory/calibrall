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
  badge?: string;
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

const PRO_PRICE_NGN = 2500;
const PREMIUM_PRICE_NGN = 5000;

export const TIER_RULES: Record<AccountTierId, TierRuleConfig> = {
  free: {
    id: 'free',
    name: 'Free (Expired trial)',
    badge: 'Read only',
    monthlyPriceNgn: 0,
    amountKobo: 0,
    periodDays: 0,
    billingLabel: '₦0 / month',
    summary: 'Post-trial read-only landing access and public track record summary.',
    dailySummaryLimit: FREE_DAILY_SUMMARY_LIMIT,
    alternatePicksVisible: 0,
    modelDriversVisible: false,
    apiWorkflowAccess: false,
    features: [
      'Public record overview',
      'Up to 3 summary lines per day',
      'Upgrade anytime to restore model access',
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
    summary: 'Full match probabilities, explanations, Market Finder, and daily Slip Builder.',
    dailySummaryLimit: null,
    alternatePicksVisible: 3,
    modelDriversVisible: true,
    apiWorkflowAccess: false,
    features: [
      'Unlimited football & basketball match models',
      'Full match explanations, drivers & score matrices',
      'Market Finder & Slip Builder (up to 10 builds/day)',
    ],
  },
  premium: {
    id: 'premium',
    name: 'Premium',
    badge: 'Full access',
    monthlyPriceNgn: PREMIUM_PRICE_NGN,
    amountKobo: PREMIUM_PRICE_NGN * 100,
    periodDays: PLAN_PERIOD_DAYS,
    billingLabel: `₦${PREMIUM_PRICE_NGN.toLocaleString('en-NG')} / 30 days`,
    summary: 'Everything in Pro plus AI Bet Slip Scanner, unlimited Slip Builder, and priority tools.',
    dailySummaryLimit: null,
    alternatePicksVisible: 6,
    modelDriversVisible: true,
    apiWorkflowAccess: true,
    features: [
      'Everything in Pro',
      'AI Bet Slip Scanner (photo & text slip check)',
      'Unlimited Slip Builder & full Market Finder board',
    ],
  },
};

export const ADMIN_OVERRIDE_RULE = {
  effectiveTier: 'premium' as AccountTierId,
  neverExpires: true,
  description: 'Admin accounts automatically receive full Premium access without expiry.',
};

export function formatNaira(amountNgn: number): string {
  const safe = Number.isFinite(amountNgn) ? Math.round(amountNgn) : 0;
  return `₦${safe.toLocaleString('en-NG')}`;
}

export function formatMonthlyPrice(tier: 'pro' | 'premium' | AccountTierId): string {
  const rule = TIER_RULES[tier === 'premium' ? 'premium' : tier === 'pro' ? 'pro' : 'free'];
  return `${formatNaira(rule.monthlyPriceNgn)} / 30d`;
}

export function calculateProToPremiumUpgradeQuote(params: {
  tierExpiresAt: string | null | undefined;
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
  const nowMs = params.nowMs ?? Date.now();
  const basePriceNgn = TIER_RULES.premium.monthlyPriceNgn;
  const expMs = params.tierExpiresAt ? Date.parse(params.tierExpiresAt) : NaN;
  const remainingDays =
    Number.isFinite(expMs) && expMs > nowMs
      ? Math.min(PLAN_PERIOD_DAYS, Math.max(0, (expMs - nowMs) / MS_PER_DAY))
      : 0;
  const remainingWholeDays = Math.ceil(remainingDays);
  const dailyProRate = TIER_RULES.pro.monthlyPriceNgn / PLAN_PERIOD_DAYS;
  const creditNgn = Math.min(
    TIER_RULES.pro.monthlyPriceNgn,
    Math.max(0, Math.round(remainingDays * dailyProRate))
  );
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
  isReminderDay: boolean;
  reminderStage: 'day5' | 'day7' | null;
  tone: 'normal' | 'amber' | 'red';
  label: string;
} {
  if (input.isAdmin) {
    return {
      visible: false,
      isReminderDay: false,
      reminderStage: null,
      tone: 'normal',
      label: '',
    };
  }
  if (input.entitlementStatus === 'expired') {
    return {
      visible: true,
      isReminderDay: true,
      reminderStage: 'day7',
      tone: 'red',
      label: '7-day free trial ended',
    };
  }
  if (input.entitlementStatus !== 'trial') {
    return {
      visible: false,
      isReminderDay: false,
      reminderStage: null,
      tone: 'normal',
      label: '',
    };
  }
  const days = Math.max(0, Math.round(Number(input.trialDaysRemaining ?? 0)));
  if (days <= 1) {
    return {
      visible: true,
      isReminderDay: true,
      reminderStage: 'day7',
      tone: 'red',
      label: 'Last day of your 7-day free trial.',
    };
  }
  if (days <= 3) {
    return {
      visible: true,
      isReminderDay: true,
      reminderStage: 'day5',
      tone: 'amber',
      label: `${days} days left in your 7-day free trial.`,
    };
  }
  return {
    visible: true,
    isReminderDay: false,
    reminderStage: null,
    tone: 'normal',
    label: `7-day free trial · ${days} days remaining`,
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
  daysLeft: number;
} {
  if (input.isAdmin || input.entitlementStatus !== 'paid' || !input.tierExpiresAt) {
    return {
      showRenewalBanner: false,
      showRenewButton: false,
      tone: 'amber',
      label: '',
      daysLeft: 999,
    };
  }
  const expMs = Date.parse(input.tierExpiresAt);
  const nowMs = input.nowMs ?? Date.now();
  if (!Number.isFinite(expMs)) {
    return {
      showRenewalBanner: false,
      showRenewButton: false,
      tone: 'amber',
      label: '',
      daysLeft: 999,
    };
  }
  const daysLeft = Math.ceil((expMs - nowMs) / MS_PER_DAY);
  if (daysLeft > 5) {
    return {
      showRenewalBanner: false,
      showRenewButton: false,
      tone: 'amber',
      label: '',
      daysLeft,
    };
  }
  const planName = String(input.tier || '').toLowerCase() === 'premium' ? 'Premium' : 'Pro';
  if (daysLeft <= 1) {
    return {
      showRenewalBanner: true,
      showRenewButton: !input.cancelAtPeriodEnd,
      tone: 'red',
      label: input.cancelAtPeriodEnd
        ? `${planName} access ends within 24 hours.`
        : `${planName} plan expires within 24 hours. Renew to keep access.`,
      daysLeft: Math.max(0, daysLeft),
    };
  }
  return {
    showRenewalBanner: true,
    showRenewButton: !input.cancelAtPeriodEnd,
    tone: 'amber',
    label: input.cancelAtPeriodEnd
      ? `${planName} access ends in ${daysLeft} days.`
      : `${planName} plan expires in ${daysLeft} days.`,
    daysLeft,
  };
}

export const SLIP_BUILDER_GLOBAL_BOUNDS = {
  minTargetOdds: 1.2,
  maxTargetOdds: 1000,
  minLegs: 1,
  maxLegs: 15,
  minLegOdds: 1.08,
  ultraShortOddsThreshold: 1.15,
  minCalibratedProbability: 0.45,
  maxSameLeagueLegs: 3,
  targetToleranceRatio: 0.18,
  maxPriceAgeMinutes: 180,
} as const;

export const BOLD_LEG_CONFIG = {
  maxAddedBoldLegs: 2,
  minCalibratedProbability: 0.50,
  maxCalibratedProbability: 0.62,
} as const;

export const SLIP_RISK_RULES: Record<
  SlipRiskLevel,
  {
    label: string;
    description: string;
    maxLegs: number;
    maxUnder60Legs: number;
    minCalibratedProbability: number;
  }
> = {
  safe: {
    label: 'Lower risk',
    description: 'Prioritizes highest-probability picks with strict quality gates',
    maxLegs: 6,
    maxUnder60Legs: 0,
    minCalibratedProbability: 0.62,
  },
  balanced: {
    label: 'Balanced',
    description: 'Mixes high-confidence anchors with selective mid-range prices',
    maxLegs: 10,
    maxUnder60Legs: 2,
    minCalibratedProbability: 0.54,
  },
  bold: {
    label: 'Risky',
    description: 'Allows higher-odds angles and speculative markets to reach target odds',
    maxLegs: 15,
    maxUnder60Legs: 5,
    minCalibratedProbability: 0.45,
  },
};

export function normalizeSlipRiskLevel(raw: unknown): SlipRiskLevel {
  const s = String(raw || '').toLowerCase().trim();
  if (s === 'safe' || s === 'safest' || s === 'conservative' || s === 'lower_risk') return 'safe';
  if (s === 'risky' || s === 'bold' || s === 'high') return 'bold';
  return 'balanced';
}

export function getTargetOddsCeilingPct(targetOdds: number): number {
  const odds = Number.isFinite(targetOdds) && targetOdds > 1 ? targetOdds : 2;
  return Math.min(95, Math.max(0.1, (1 / odds) * 100));
}

export function formatTargetOddsCeilingText(targetOdds: number): string {
  const pct = getTargetOddsCeilingPct(targetOdds);
  return `No slip at ${Number(targetOdds).toFixed(2)} odds can hit more than ~${pct.toFixed(1)}% long term`;
}

export function getMaxLegsForTargetOdds(
  targetOdds: number,
  _explicitMax?: number,
  riskLevel: SlipRiskLevel = 'balanced'
): number {
  const rule = SLIP_RISK_RULES[normalizeSlipRiskLevel(riskLevel)];
  if (!Number.isFinite(targetOdds) || targetOdds <= 1.6) return Math.min(rule.maxLegs, 4);
  if (targetOdds <= 3.0) return Math.min(rule.maxLegs, 6);
  if (targetOdds <= 10.0) return Math.min(rule.maxLegs, 10);
  return rule.maxLegs;
}

export interface SlipBuilderTierPolicy {
  tier: AccountTierId;
  isAdmin: boolean;
  dailyBuildLimit: number | null;
  maxLegsAllowed: number;
  maxTargetOdds: number;
  allowedStyles: SlipRiskLevel[];
  bestPriceComparison: boolean;
}

export function getSlipBuilderTierPolicy(
  tier?: string | null,
  isAdmin: boolean = false
): SlipBuilderTierPolicy {
  if (isAdmin) {
    return {
      tier: 'premium',
      isAdmin: true,
      dailyBuildLimit: null,
      maxLegsAllowed: 15,
      maxTargetOdds: 1000,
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
      maxLegsAllowed: 15,
      maxTargetOdds: 1000,
      allowedStyles: ['safe', 'balanced', 'bold'],
      bestPriceComparison: true,
    };
  }
  if (norm === 'pro') {
    return {
      tier: 'pro',
      isAdmin: false,
      dailyBuildLimit: 10,
      maxLegsAllowed: 12,
      maxTargetOdds: 250,
      allowedStyles: ['safe', 'balanced', 'bold'],
      bestPriceComparison: true,
    };
  }
  return {
    tier: 'free',
    isAdmin: false,
    dailyBuildLimit: 0,
    maxLegsAllowed: 4,
    maxTargetOdds: 10,
    allowedStyles: ['safe'],
    bestPriceComparison: false,
  };
}

export const SLIP_SCANNER_CONFIG = {
  maxImageBytesClient: 4 * 1024 * 1024,
  maxImageBytesServer: 6 * 1024 * 1024,
} as const;

export const SLIP_SCANNER_STAGE2_CONFIG = {
  minProbability: 0.5,
  keepMinProbability: 0.56,
  keepMinLift: 0.01,
  changeMinAltLift: 0.03,
  minHistoryMatches: 10,
  staleMaxDays: 21,
  highAbstentionRatio: 0.5,
} as const;

export interface SlipScannerTierPolicy {
  tier: AccountTierId;
  isAdmin: boolean;
  enabled: boolean;
  dailyScanLimit: number | null;
}

export function getSlipScannerTierPolicy(
  tier?: string | null,
  isAdmin: boolean = false
): SlipScannerTierPolicy {
  if (isAdmin) {
    return { tier: 'premium', isAdmin: true, enabled: true, dailyScanLimit: null };
  }
  const norm = String(tier || 'free').toLowerCase();
  if (norm === 'premium') {
    return { tier: 'premium', isAdmin: false, enabled: true, dailyScanLimit: 25 };
  }
  if (norm === 'pro') {
    return { tier: 'pro', isAdmin: false, enabled: true, dailyScanLimit: 5 };
  }
  return { tier: 'free', isAdmin: false, enabled: false, dailyScanLimit: 0 };
}

export interface MarketFinderTierPolicy {
  tier: MarketFinderTierId;
  isAdmin: boolean;
  maxPerLeague: number | null;
  showAlternatives: boolean;
  showBestOdds: boolean;
  showOneLineWhy: boolean;
  showPrices: boolean;
  showScorecard: boolean;
}

export function getMarketFinderTierPolicy(
  tier?: MarketFinderTierId | string | null,
  isAdmin: boolean = false
): MarketFinderTierPolicy {
  if (isAdmin) {
    return {
      tier: 'premium',
      isAdmin: true,
      maxPerLeague: null,
      showAlternatives: true,
      showBestOdds: true,
      showOneLineWhy: true,
      showPrices: true,
      showScorecard: true,
    };
  }
  const norm = String(tier || 'free').toLowerCase();
  if (norm === 'premium') {
    return {
      tier: 'premium',
      isAdmin: false,
      maxPerLeague: null,
      showAlternatives: true,
      showBestOdds: true,
      showOneLineWhy: true,
      showPrices: true,
      showScorecard: true,
    };
  }
  if (norm === 'pro' || norm === 'basic') {
    return {
      tier: norm === 'basic' ? 'basic' : 'pro',
      isAdmin: false,
      maxPerLeague: null,
      showAlternatives: true,
      showBestOdds: true,
      showOneLineWhy: true,
      showPrices: true,
      showScorecard: true,
    };
  }
  return {
    tier: 'free',
    isAdmin: false,
    maxPerLeague: 2,
    showAlternatives: false,
    showBestOdds: false,
    showOneLineWhy: false,
    showPrices: false,
    showScorecard: false,
  };
}
