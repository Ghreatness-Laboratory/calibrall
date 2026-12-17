export type AccountTierId = 'free' | 'pro' | 'premium';
export type MarketFinderTierId = AccountTierId | 'basic';
export type SlipBuildStyle = 'safest' | 'safe' | 'balanced' | 'bold' | 'daily_best';
export type SlipRiskLevel = 'safe' | 'balanced' | 'bold';

export const PLAN_PERIOD_DAYS = 30;
export const MS_PER_DAY = 86_400_000;
export const TRIAL_DAYS = 7;
export const TRIAL_TIER: AccountTierId = 'pro';
export const FREE_DAILY_SUMMARY_LIMIT = 3;

export const TIER_ORDER: AccountTierId[] = ['free', 'pro', 'premium'];

export interface TierRuleConfig {
  id: AccountTierId;
  name: string;
  badge?: string;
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
    billingLabel: '7-day trial',
    summary: 'Includes a 7-day Pro trial on signup, then limited daily match summaries.',
    monthlyPriceNgn: 0,
    amountKobo: 0,
    periodDays: PLAN_PERIOD_DAYS,
    dailySummaryLimit: FREE_DAILY_SUMMARY_LIMIT,
    alternatePicksVisible: 0,
    modelDriversVisible: false,
    apiWorkflowAccess: false,
    features: [
      '7-day Pro trial after signup',
      '3 daily match summaries after trial',
      'Pre-kickoff timestamped public record',
      'Scoreboard and league schedules',
    ],
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    badge: 'Most popular',
    billingLabel: 'NGN 1,500 / 30 days',
    summary: 'Full match probabilities, model drivers, alternate picks, and daily Slip Builder access.',
    monthlyPriceNgn: 1500,
    amountKobo: 150_000,
    periodDays: PLAN_PERIOD_DAYS,
    dailySummaryLimit: null,
    alternatePicksVisible: 3,
    modelDriversVisible: true,
    apiWorkflowAccess: false,
    features: [
      'Unlimited match probabilities and driver breakdowns',
      'Up to 3 alternate market picks per fixture',
      'Slip Builder up to 50x target odds (15 builds/day)',
      'Market Finder qualifying picks without cap',
    ],
  },
  premium: {
    id: 'premium',
    name: 'Premium',
    badge: 'Full suite',
    billingLabel: 'NGN 3,000 / 30 days',
    summary: 'Full Slip Scanner AI audit, best bookmaker price comparison, and unrestricted Slip Builder.',
    monthlyPriceNgn: 3000,
    amountKobo: 300_000,
    periodDays: PLAN_PERIOD_DAYS,
    dailySummaryLimit: null,
    alternatePicksVisible: 5,
    modelDriversVisible: true,
    apiWorkflowAccess: true,
    features: [
      'Everything in Pro',
      'Bet Slip Scanner (image upload + text audit + weak-leg swaps)',
      'Unlimited Slip Builder target odds up to 10,000x',
      'Live multi-bookmaker best price comparison',
    ],
  },
};

export const ADMIN_OVERRIDE_RULE = {
  effectiveTier: 'premium' as AccountTierId,
  neverExpires: true,
  description: 'Admin accounts automatically receive full Premium capabilities across all modules.',
};

export const SLIP_BUILDER_GLOBAL_BOUNDS = {
  minTargetOdds: 1.5,
  maxTargetOdds: 10000,
  targetToleranceRatio: 0.2,
  minLegs: 1,
  maxLegs: 20,
  maxSameLeagueLegs: 2,
  minLegOdds: 1.1,
  ultraShortOddsThreshold: 1.1,
  minCalibratedProbability: 0.5,
  maxPriceAgeMinutes: 120,
} as const;

export interface SlipRiskRuleConfig {
  id: SlipRiskLevel;
  label: string;
  description: string;
  minCalibratedProbability: number;
  maxLegs: number;
  maxUnder60Legs: number;
  style: SlipBuildStyle;
}

export const SLIP_RISK_RULES: Record<SlipRiskLevel, SlipRiskRuleConfig> = {
  safe: {
    id: 'safe',
    label: 'Lower risk',
    description: 'High-probability legs (62%+ floor) prioritizing hit rate over extreme odds',
    minCalibratedProbability: 0.62,
    maxLegs: 8,
    maxUnder60Legs: 0,
    style: 'safest',
  },
  balanced: {
    id: 'balanced',
    label: 'Balanced',
    description: 'Mix of core picks and medium-tier value options (55%+ floor)',
    minCalibratedProbability: 0.55,
    maxLegs: 12,
    maxUnder60Legs: 3,
    style: 'balanced',
  },
  bold: {
    id: 'bold',
    label: 'Risky',
    description: 'Includes higher-odds legs down to 50% calibrated probability and goal-run options',
    minCalibratedProbability: 0.5,
    maxLegs: 20,
    maxUnder60Legs: 12,
    style: 'bold',
  },
};

export const BOLD_LEG_CONFIG = {
  maxAddedBoldLegs: 2,
  minCalibratedProbability: 0.5,
  maxCalibratedProbability: 0.62,
} as const;

export const SLIP_SCANNER_CONFIG = {
  maxImageBytesClient: 2_000_000,
  maxImageBytesServer: 4_000_000,
} as const;

export const SLIP_SCANNER_STAGE2_CONFIG = {
  minProbability: 0.5,
  keepMinProbability: 0.6,
  keepMinLift: 0.02,
  changeMinAltLift: 0.02,
  minHistoryMatches: 5,
  staleMaxDays: 14,
  highAbstentionRatio: 0.5,
} as const;

export function formatNaira(amountNgn: number): string {
  const n = Math.round(Number(amountNgn) || 0);
  return `\u20a6${n.toLocaleString('en-NG')}`;
}

export function formatMonthlyPrice(tierId: AccountTierId): string {
  const rule = TIER_RULES[tierId];
  if (!rule || rule.monthlyPriceNgn <= 0) return 'Free';
  return `${formatNaira(rule.monthlyPriceNgn)}/mo`;
}

export function normalizeSlipRiskLevel(raw: string | null | undefined): SlipRiskLevel {
  const v = String(raw || '').toLowerCase();
  if (v === 'bold' || v === 'risky') return 'bold';
  if (v === 'balanced') return 'balanced';
  return 'safe';
}

export function getMaxLegsForTargetOdds(
  targetOdds: number,
  explicitMaxLegs?: number,
  riskLevel: SlipRiskLevel = 'safe'
): number {
  const riskCfg = SLIP_RISK_RULES[normalizeSlipRiskLevel(riskLevel)];
  if (typeof explicitMaxLegs === 'number' && Number.isFinite(explicitMaxLegs) && explicitMaxLegs >= 1) {
    return Math.min(SLIP_BUILDER_GLOBAL_BOUNDS.maxLegs, Math.max(1, Math.round(explicitMaxLegs)));
  }
  const t = Math.max(1.5, Number(targetOdds) || 2);
  let base: number;
  if (t <= 2.5) base = 3;
  else if (t <= 5) base = 5;
  else if (t <= 15) base = 8;
  else if (t <= 60) base = 12;
  else if (t <= 500) base = 16;
  else base = 20;
  return Math.min(SLIP_BUILDER_GLOBAL_BOUNDS.maxLegs, Math.max(base, Math.min(riskCfg.maxLegs, base)));
}

export function formatTargetOddsCeilingText(targetOdds: number): string {
  const t = Math.max(1.01, Number(targetOdds) || 2);
  const fairCeilingPct = (1 / t) * 100;
  const formattedPct = fairCeilingPct < 1 ? fairCeilingPct.toFixed(2) : fairCeilingPct.toFixed(1);
  return `No real-money slip at ${t >= 100 ? Math.round(t).toLocaleString('en-US') : t.toFixed(2)} odds can reliably exceed ~${formattedPct}% fair win probability`;
}

export function calculateProToPremiumUpgradeQuote(params: {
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
  const nowMs = params.nowMs ?? Date.now();
  const basePriceNgn = TIER_RULES.premium.monthlyPriceNgn;
  const proPriceNgn = TIER_RULES.pro.monthlyPriceNgn;
  const expMs = params.tierExpiresAt ? Date.parse(params.tierExpiresAt) : NaN;
  const remainingDays =
    Number.isFinite(expMs) && expMs > nowMs
      ? Math.min(PLAN_PERIOD_DAYS, Math.max(0, (expMs - nowMs) / MS_PER_DAY))
      : 0;
  const remainingWholeDays = Math.ceil(remainingDays);
  const creditNgn = Math.min(
    basePriceNgn - 100,
    Math.max(0, Math.round((proPriceNgn / PLAN_PERIOD_DAYS) * remainingDays))
  );
  const chargeNgn = Math.max(100, basePriceNgn - creditNgn);
  return {
    basePriceNgn,
    chargeNgn,
    chargeKobo: chargeNgn * 100,
    creditNgn,
    remainingDays,
    remainingWholeDays,
    newExpiryIso: new Date(nowMs + PLAN_PERIOD_DAYS * MS_PER_DAY).toISOString(),
  };
}

export interface TrialBannerState {
  visible: boolean;
  tone: 'normal' | 'amber' | 'red';
  label: string;
  isReminderDay: boolean;
  reminderStage: 'day5' | 'day7' | 'expired' | null;
}

export function getTrialBannerState(params: {
  entitlementStatus?: 'admin' | 'paid' | 'trial' | 'expired';
  trialDaysRemaining?: number;
  isAdmin?: boolean;
}): TrialBannerState {
  if (params.isAdmin || params.entitlementStatus === 'admin' || params.entitlementStatus === 'paid') {
    return { visible: false, tone: 'normal', label: '', isReminderDay: false, reminderStage: null };
  }
  if (params.entitlementStatus === 'expired') {
    return {
      visible: true,
      tone: 'red',
      label: 'Trial ended',
      isReminderDay: true,
      reminderStage: 'expired',
    };
  }
  if (params.entitlementStatus === 'trial') {
    const days = Math.max(1, Number(params.trialDaysRemaining) || 1);
    const dayWord = days === 1 ? 'day' : 'days';
    if (days <= 1) {
      return {
        visible: true,
        tone: 'amber',
        label: `Trial: ${days} ${dayWord} left`,
        isReminderDay: true,
        reminderStage: 'day7',
      };
    }
    if (days <= 2) {
      return {
        visible: true,
        tone: 'amber',
        label: `Trial: ${days} ${dayWord} left`,
        isReminderDay: true,
        reminderStage: 'day5',
      };
    }
    return {
      visible: true,
      tone: 'normal',
      label: `Pro trial: ${days} ${dayWord} left`,
      isReminderDay: false,
      reminderStage: null,
    };
  }
  return { visible: false, tone: 'normal', label: '', isReminderDay: false, reminderStage: null };
}

export interface PaidRenewalBannerState {
  showRenewalBanner: boolean;
  showRenewButton: boolean;
  tone: 'amber' | 'red';
  label: string;
  daysRemaining: number | null;
}

export function getPaidRenewalBannerState(params: {
  entitlementStatus?: 'admin' | 'paid' | 'trial' | 'expired';
  tier?: AccountTierId;
  tierExpiresAt?: string | null;
  cancelAtPeriodEnd?: boolean;
  isAdmin?: boolean;
  nowMs?: number;
}): PaidRenewalBannerState {
  if (params.isAdmin || params.entitlementStatus !== 'paid' || !params.tierExpiresAt) {
    return {
      showRenewalBanner: false,
      showRenewButton: false,
      tone: 'amber',
      label: '',
      daysRemaining: null,
    };
  }

  const nowMs = params.nowMs ?? Date.now();
  const expMs = Date.parse(params.tierExpiresAt);
  if (!Number.isFinite(expMs)) {
    return {
      showRenewalBanner: false,
      showRenewButton: false,
      tone: 'amber',
      label: '',
      daysRemaining: null,
    };
  }

  const daysRemaining = Math.max(0, Math.ceil((expMs - nowMs) / MS_PER_DAY));
  const planName = params.tier === 'premium' ? 'Premium' : 'Pro';
  const showRenewButton = daysRemaining <= 7;
  const showRenewalBanner = daysRemaining <= 5;
  const tone: 'amber' | 'red' = daysRemaining <= 2 ? 'red' : 'amber';
  const dayWord = daysRemaining === 1 ? 'day' : 'days';
  const label = params.cancelAtPeriodEnd
    ? `${planName} ends in ${daysRemaining} ${dayWord} (not renewing)`
    : `${planName} expires in ${daysRemaining} ${dayWord}`;

  return {
    showRenewalBanner,
    showRenewButton,
    tone,
    label,
    daysRemaining,
  };
}

export interface SlipBuilderTierPolicy {
  tier: AccountTierId;
  isAdmin: boolean;
  enabled: boolean;
  dailyBuildLimit: number | null;
  maxTargetOdds: number;
  allowedStyles: SlipRiskLevel[];
  bestPriceComparison: boolean;
}

export function getSlipBuilderTierPolicy(
  tier?: AccountTierId | null,
  isAdmin: boolean = false
): SlipBuilderTierPolicy {
  if (isAdmin) {
    return {
      tier: 'premium',
      isAdmin: true,
      enabled: true,
      dailyBuildLimit: null,
      maxTargetOdds: SLIP_BUILDER_GLOBAL_BOUNDS.maxTargetOdds,
      allowedStyles: ['safe', 'balanced', 'bold'],
      bestPriceComparison: true,
    };
  }
  if (tier === 'premium') {
    return {
      tier: 'premium',
      isAdmin: false,
      enabled: true,
      dailyBuildLimit: null,
      maxTargetOdds: SLIP_BUILDER_GLOBAL_BOUNDS.maxTargetOdds,
      allowedStyles: ['safe', 'balanced', 'bold'],
      bestPriceComparison: true,
    };
  }
  if (tier === 'pro') {
    return {
      tier: 'pro',
      isAdmin: false,
      enabled: true,
      dailyBuildLimit: 15,
      maxTargetOdds: 50,
      allowedStyles: ['safe', 'balanced', 'bold'],
      bestPriceComparison: false,
    };
  }
  return {
    tier: 'free',
    isAdmin: false,
    enabled: false,
    dailyBuildLimit: 0,
    maxTargetOdds: 5,
    allowedStyles: ['safe'],
    bestPriceComparison: false,
  };
}

export interface SlipScannerTierPolicy {
  tier: AccountTierId;
  isAdmin: boolean;
  enabled: boolean;
  dailyScanLimit: number | null;
}

export function getSlipScannerTierPolicy(
  tier?: AccountTierId | null,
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
  if (tier === 'premium') {
    return {
      tier: 'premium',
      isAdmin: false,
      enabled: true,
      dailyScanLimit: 25,
    };
  }
  if (tier === 'pro') {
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
  tier?: MarketFinderTierId | null,
  isAdmin: boolean = false
): MarketFinderTierPolicy {
  if (isAdmin || tier === 'premium') {
    return {
      tier: 'premium',
      isAdmin,
      maxPerLeague: null,
      showPrices: true,
      showBestOdds: true,
      showOneLineWhy: true,
      showScorecard: true,
      showAlternatives: true,
    };
  }
  if (tier === 'pro' || tier === 'basic') {
    return {
      tier,
      isAdmin: false,
      maxPerLeague: null,
      showPrices: true,
      showBestOdds: false,
      showOneLineWhy: true,
      showScorecard: true,
      showAlternatives: true,
    };
  }
  return {
    tier: 'free',
    isAdmin: false,
    maxPerLeague: 3,
    showPrices: false,
    showBestOdds: false,
    showOneLineWhy: false,
    showScorecard: false,
    showAlternatives: false,
  };
}
