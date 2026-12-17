export type AccountTierId = 'free' | 'pro' | 'premium';
export type MarketFinderTierId = AccountTierId | 'basic';
export type SlipRiskLevel = 'safe' | 'balanced' | 'bold';
export type SlipBuildStyle = 'safest' | 'safe' | 'balanced' | 'bold' | 'daily_best';

export const TRIAL_DAYS = 7;
export const TRIAL_TIER: AccountTierId = 'pro';
export const PLAN_PERIOD_DAYS = 30;
export const MS_PER_DAY = 86_400_000;
export const FREE_DAILY_SUMMARY_LIMIT = 3;

export const TIER_ORDER: AccountTierId[] = ['free', 'pro', 'premium'];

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

export const TIER_RULES: Record<AccountTierId, TierRuleConfig> = {
  free: {
    id: 'free',
    name: 'Free',
    badge: 'Free tier',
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
      'Up to 3 short daily match summaries',
      'Public pre-kickoff track record access',
      'Saved watchlist on this device',
    ],
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    badge: 'Most popular',
    monthlyPriceNgn: 4500,
    amountKobo: 450000,
    periodDays: PLAN_PERIOD_DAYS,
    billingLabel: '₦4,500 / 30 days',
    summary: 'Full football & basketball predictions, driver breakdowns, and daily slip builder.',
    dailySummaryLimit: null,
    alternatePicksVisible: 2,
    modelDriversVisible: true,
    apiWorkflowAccess: false,
    features: [
      'Unlimited match probabilities & driver breakdowns',
      '2 alternate market angles per fixture',
      'Slip Builder up to 8.00x target odds (5 builds/day)',
      'Bet Slip Scanner (3 scans/day)',
    ],
  },
  premium: {
    id: 'premium',
    name: 'Premium',
    badge: 'Full access',
    monthlyPriceNgn: 9500,
    amountKobo: 950000,
    periodDays: PLAN_PERIOD_DAYS,
    billingLabel: '₦9,500 / 30 days',
    summary: 'Live bookmaker odds benchmarks, unlimited Slip Builder & Scanner, and Market Finder prices.',
    dailySummaryLimit: null,
    alternatePicksVisible: 5,
    modelDriversVisible: true,
    apiWorkflowAccess: true,
    features: [
      'Everything in Pro plus live stored odds & best-price view',
      'Unlimited Slip Builder up to 25.00x target odds',
      'Unlimited Bet Slip Scanner with Stage 2 swap analysis',
      'Full Market Finder scorecards & alternates',
    ],
  },
};

export const ADMIN_OVERRIDE_RULE = {
  effectiveTier: 'premium' as AccountTierId,
  neverExpires: true,
  description: 'Admin accounts automatically receive permanent Premium privileges with zero payment gates.',
};

export function formatNaira(amountNgn: number): string {
  const rounded = Math.round(Number(amountNgn) || 0);
  return `₦${rounded.toLocaleString('en-NG')}`;
}

export function formatMonthlyPrice(tierId: AccountTierId): string {
  const rule = TIER_RULES[tierId] || TIER_RULES.pro;
  if (rule.monthlyPriceNgn <= 0) return 'Free';
  return `${formatNaira(rule.monthlyPriceNgn)}/mo`;
}

export function calculateProToPremiumUpgradeQuote(params: {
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
  const nowMs = params.nowMs ?? Date.now();
  const basePriceNgn = TIER_RULES.premium.monthlyPriceNgn;
  const proDailyRate = TIER_RULES.pro.monthlyPriceNgn / PLAN_PERIOD_DAYS;
  const expMs = params.tierExpiresAt ? Date.parse(params.tierExpiresAt) : NaN;
  const remainingMs = Number.isFinite(expMs) && expMs > nowMs ? expMs - nowMs : 0;
  const remainingDays = Math.max(0, Math.min(PLAN_PERIOD_DAYS, remainingMs / MS_PER_DAY));
  const remainingWholeDays = Math.floor(remainingDays);
  const creditNgn = Math.min(basePriceNgn - 500, Math.round(remainingWholeDays * proDailyRate));
  const chargeNgn = Math.max(500, basePriceNgn - creditNgn);
  const chargeKobo = Math.round(chargeNgn * 100);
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
  entitlementStatus?: string | null;
  trialDaysRemaining?: number | null;
  isAdmin?: boolean;
}): {
  visible: boolean;
  label: string;
  tone: 'normal' | 'amber' | 'red';
  isReminderDay: boolean;
  reminderStage: 'day5' | 'day6' | 'day7' | 'expired' | null;
} {
  if (input.isAdmin) {
    return { visible: false, label: '', tone: 'normal', isReminderDay: false, reminderStage: null };
  }
  const status = String(input.entitlementStatus || '').toLowerCase();
  if (status === 'expired') {
    return {
      visible: true,
      label: 'Free trial ended',
      tone: 'red',
      isReminderDay: true,
      reminderStage: 'expired',
    };
  }
  if (status !== 'trial') {
    return { visible: false, label: '', tone: 'normal', isReminderDay: false, reminderStage: null };
  }
  const daysLeft = Math.max(1, Number(input.trialDaysRemaining) || 1);
  if (daysLeft <= 1) {
    return {
      visible: true,
      label: '1 day left in free trial',
      tone: 'red',
      isReminderDay: true,
      reminderStage: 'day7',
    };
  }
  if (daysLeft === 2) {
    return {
      visible: true,
      label: '2 days left in free trial',
      tone: 'amber',
      isReminderDay: true,
      reminderStage: 'day6',
    };
  }
  if (daysLeft === 3) {
    return {
      visible: true,
      label: '3 days left in free trial',
      tone: 'amber',
      isReminderDay: true,
      reminderStage: 'day5',
    };
  }
  return {
    visible: true,
    label: `${daysLeft} days left in free trial`,
    tone: 'normal',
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
  label: string;
  tone: 'amber' | 'red';
  daysRemaining: number | null;
} {
  if (input.isAdmin || input.entitlementStatus !== 'paid' || !input.tierExpiresAt) {
    return { showRenewalBanner: false, showRenewButton: false, label: '', tone: 'amber', daysRemaining: null };
  }
  const expMs = Date.parse(input.tierExpiresAt);
  if (!Number.isFinite(expMs)) {
    return { showRenewalBanner: false, showRenewButton: false, label: '', tone: 'amber', daysRemaining: null };
  }
  const nowMs = input.nowMs ?? Date.now();
  const daysRemaining = Math.max(0, Math.ceil((expMs - nowMs) / MS_PER_DAY));
  if (daysRemaining > 5) {
    return { showRenewalBanner: false, showRenewButton: false, label: '', tone: 'amber', daysRemaining };
  }
  const planName = String(input.tier || '').toLowerCase() === 'premium' ? 'Premium' : 'Pro';
  const suffix = input.cancelAtPeriodEnd ? ' (cancellation scheduled)' : '';
  const tone = daysRemaining <= 1 ? 'red' : 'amber';
  const label =
    daysRemaining <= 1
      ? `${planName} plan ends within 24 hours${suffix}`
      : `${planName} plan ends in ${daysRemaining} days${suffix}`;
  return { showRenewalBanner: true, showRenewButton: true, label, tone, daysRemaining };
}

export interface MarketFinderTierPolicy {
  tier: MarketFinderTierId;
  isAdmin: boolean;
  showPrices: boolean;
  showBestOdds: boolean;
  showScorecard: boolean;
  showAlternatives: boolean;
  showOneLineWhy: boolean;
  maxResults: number | null;
  maxPerLeague: number | null;
}

export function getMarketFinderTierPolicy(
  tier: MarketFinderTierId | string | undefined,
  isAdmin: boolean = false
): MarketFinderTierPolicy {
  if (isAdmin || tier === 'premium') {
    return {
      tier: 'premium',
      isAdmin,
      showPrices: true,
      showBestOdds: true,
      showScorecard: true,
      showAlternatives: true,
      showOneLineWhy: true,
      maxResults: null,
      maxPerLeague: null,
    };
  }
  if (tier === 'pro') {
    return {
      tier: 'pro',
      isAdmin: false,
      showPrices: false,
      showBestOdds: false,
      showScorecard: true,
      showAlternatives: true,
      showOneLineWhy: true,
      maxResults: null,
      maxPerLeague: null,
    };
  }
  if (tier === 'basic') {
    return {
      tier: 'basic',
      isAdmin: false,
      showPrices: false,
      showBestOdds: false,
      showScorecard: false,
      showAlternatives: false,
      showOneLineWhy: true,
      maxResults: 20,
      maxPerLeague: 3,
    };
  }
  return {
    tier: 'free',
    isAdmin: false,
    showPrices: false,
    showBestOdds: false,
    showScorecard: false,
    showAlternatives: false,
    showOneLineWhy: false,
    maxResults: 10,
    maxPerLeague: 2,
  };
}

export const SLIP_BUILDER_GLOBAL_BOUNDS = {
  minLegs: 1,
  maxLegs: 8,
  minLegOdds: 1.08,
  minTargetOdds: 1.2,
  maxTargetOdds: 25.0,
  minCalibratedProbability: 0.45,
  maxPriceAgeMinutes: 180,
  maxSameLeagueLegs: 3,
  targetToleranceRatio: 0.25,
  ultraShortOddsThreshold: 1.15,
};

export interface SlipRiskRuleConfig {
  id: SlipRiskLevel;
  label: string;
  description: string;
  minCalibratedProbability: number;
  maxUnder60Legs: number;
  maxLegs: number;
}

export const SLIP_RISK_RULES: Record<SlipRiskLevel, SlipRiskRuleConfig> = {
  safe: {
    id: 'safe',
    label: 'Lower risk',
    description: 'High probability legs only with strict drawdown controls',
    minCalibratedProbability: 0.62,
    maxUnder60Legs: 0,
    maxLegs: 5,
  },
  balanced: {
    id: 'balanced',
    label: 'Balanced',
    description: 'Mixes steady anchor legs with selective moderate odds value',
    minCalibratedProbability: 0.54,
    maxUnder60Legs: 1,
    maxLegs: 6,
  },
  bold: {
    id: 'bold',
    label: 'Risky',
    description: 'Allows higher odds longshot legs to reach bigger multipliers',
    minCalibratedProbability: 0.46,
    maxUnder60Legs: 3,
    maxLegs: 8,
  },
};

export const BOLD_LEG_CONFIG = {
  minCalibratedProbability: 0.42,
  maxCalibratedProbability: 0.65,
  maxAddedBoldLegs: 2,
};

export function normalizeSlipRiskLevel(raw: unknown): SlipRiskLevel {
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
  if (typeof explicitMaxLegs === 'number' && Number.isFinite(explicitMaxLegs) && explicitMaxLegs > 0) {
    return Math.min(SLIP_BUILDER_GLOBAL_BOUNDS.maxLegs, Math.max(1, Math.round(explicitMaxLegs)));
  }
  const rule = SLIP_RISK_RULES[normalizeSlipRiskLevel(riskLevel)];
  if (!Number.isFinite(targetOdds) || targetOdds <= 2.2) return Math.min(rule.maxLegs, 3);
  if (targetOdds <= 5) return Math.min(rule.maxLegs, 4);
  if (targetOdds <= 10) return Math.min(rule.maxLegs, 6);
  return rule.maxLegs;
}

export function formatTargetOddsCeilingText(maxTargetOdds: number | null): string {
  if (maxTargetOdds === null) return `${SLIP_BUILDER_GLOBAL_BOUNDS.maxTargetOdds.toFixed(2)}x`;
  return `${maxTargetOdds.toFixed(2)}x`;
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
  tier: AccountTierId | string | undefined,
  isAdmin: boolean = false
): SlipBuilderTierPolicy {
  if (isAdmin || tier === 'premium') {
    return {
      tier: 'premium',
      isAdmin,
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
      dailyBuildLimit: 5,
      maxTargetOdds: 8.0,
      allowedStyles: ['safe', 'balanced'],
      bestPriceComparison: false,
    };
  }
  return {
    tier: 'free',
    isAdmin: false,
    dailyBuildLimit: 0,
    maxTargetOdds: 3.0,
    allowedStyles: ['safe'],
    bestPriceComparison: false,
  };
}

export const SLIP_SCANNER_CONFIG = {
  maxImageBytesClient: 2_500_000,
  maxImageBytesServer: 4_500_000,
};

export const SLIP_SCANNER_STAGE2_CONFIG = {
  minProbability: 0.5,
  keepMinProbability: 0.56,
  keepMinLift: 0.01,
  changeMinAltLift: 0.03,
  minHistoryMatches: 8,
  staleMaxDays: 21,
  highAbstentionRatio: 0.4,
};

export interface SlipScannerTierPolicy {
  tier: AccountTierId;
  isAdmin: boolean;
  enabled: boolean;
  dailyScanLimit: number | null;
}

export function getSlipScannerTierPolicy(
  tier: AccountTierId | string | undefined,
  isAdmin: boolean = false
): SlipScannerTierPolicy {
  if (isAdmin || tier === 'premium') {
    return {
      tier: 'premium',
      isAdmin,
      enabled: true,
      dailyScanLimit: null,
    };
  }
  if (tier === 'pro') {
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
