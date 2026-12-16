export type AccountTierId = 'free' | 'pro' | 'premium';
export type MarketFinderTierId = AccountTierId | 'basic';

export const TIER_ORDER = ['free', 'pro', 'premium'] as const;
export const TRIAL_DAYS = 7;
export const TRIAL_TIER: AccountTierId = 'pro';
export const PLAN_PERIOD_DAYS = 30;
export const MS_PER_DAY = 86_400_000;
export const FREE_DAILY_SUMMARY_LIMIT = 3;

export interface TierRuleConfig {
  id: AccountTierId;
  badge: string;
  name: string;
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
    badge: 'Starter',
    name: 'Free',
    monthlyPriceNgn: 0,
    amountKobo: 0,
    periodDays: PLAN_PERIOD_DAYS,
    billingLabel: 'Free',
    summary: '3 daily match summaries during your 7 day trial period.',
    dailySummaryLimit: FREE_DAILY_SUMMARY_LIMIT,
    alternatePicksVisible: 0,
    modelDriversVisible: false,
    apiWorkflowAccess: false,
    features: [
      'Up to 3 daily match summaries',
      'Core Top Pick view',
      'Up to 3 daily slip builds (5 odds max)',
      '2 qualifying Market Finder picks per league',
    ],
  },
  pro: {
    id: 'pro',
    badge: 'Most popular',
    name: 'Pro',
    monthlyPriceNgn: 10_000,
    amountKobo: 1_000_000,
    periodDays: PLAN_PERIOD_DAYS,
    billingLabel: '₦10,000 / 30 days',
    summary: 'Full match explanations, Market Finder pricing, and Daily Slip Builder up to 50 odds.',
    dailySummaryLimit: null,
    alternatePicksVisible: 2,
    modelDriversVisible: true,
    apiWorkflowAccess: false,
    features: [
      'Unlimited match summaries and full model drivers',
      'Up to 2 alternate market picks per fixture',
      'Full Market Finder table with bookmaker prices',
      'Slip Builder up to 50 odds (25 builds per day)',
    ],
  },
  premium: {
    id: 'premium',
    badge: 'Full suite',
    name: 'Premium',
    monthlyPriceNgn: 25_000,
    amountKobo: 2_500_000,
    periodDays: PLAN_PERIOD_DAYS,
    billingLabel: '₦25,000 / 30 days',
    summary: 'Unlimited Slip Builder targets, Bet Slip Scanner OCR, and best bookmaker comparison.',
    dailySummaryLimit: null,
    alternatePicksVisible: 3,
    modelDriversVisible: true,
    apiWorkflowAccess: true,
    features: [
      'Everything in Pro plus unlimited Slip Builder builds',
      'Target odds up to 10,000 with Balanced and Bold risk modes',
      'Bet Slip Scanner image OCR and Stage 2 leg audit',
      'Best bookmaker odds comparison across stored prices',
    ],
  },
};

export const ADMIN_OVERRIDE_RULE = {
  effectiveTier: 'premium' as AccountTierId,
  neverExpires: true,
  description: 'Admin accounts automatically unlock Premium capabilities with no expiry or daily caps.',
};

export type SlipRiskLevel = 'safe' | 'balanced' | 'bold';
export type SlipBuildStyle = 'safest' | 'daily_best' | SlipRiskLevel;

export interface SlipRiskRule {
  label: string;
  description: string;
  maxLegs: number;
  minCalibratedProbability: number;
  maxUnder60Legs: number;
}

export const SLIP_RISK_RULES: Record<SlipRiskLevel, SlipRiskRule> = {
  safe: {
    label: 'Lower risk',
    description: 'High confidence picks calibrated at 65% or above',
    maxLegs: 6,
    minCalibratedProbability: 0.65,
    maxUnder60Legs: 0,
  },
  balanced: {
    label: 'Balanced',
    description: 'Blends High and Medium confidence legs for mid range targets',
    maxLegs: 10,
    minCalibratedProbability: 0.55,
    maxUnder60Legs: 2,
  },
  bold: {
    label: 'Bold',
    description: 'Permits higher variance legs when targeting large accumulator odds',
    maxLegs: 15,
    minCalibratedProbability: 0.45,
    maxUnder60Legs: 6,
  },
};

export const BOLD_LEG_CONFIG = {
  maxAddedBoldLegs: 2,
  minCalibratedProbability: 0.4,
  maxCalibratedProbability: 0.64,
};

export const SLIP_BUILDER_GLOBAL_BOUNDS = {
  minTargetOdds: 1.3,
  maxTargetOdds: 10_000,
  minLegs: 1,
  maxLegs: 20,
  targetToleranceRatio: 0.25,
  minLegOdds: 1.05,
  minCalibratedProbability: 0.45,
  ultraShortOddsThreshold: 1.15,
  maxSameLeagueLegs: 3,
  maxPriceAgeMinutes: 180,
};

export const SLIP_SCANNER_CONFIG = {
  maxImageBytesClient: 1_500_000,
  maxImageBytesServer: 2_621_440,
};

export const SLIP_SCANNER_STAGE2_CONFIG = {
  minProbability: 0.5,
  keepMinProbability: 0.6,
  keepMinLift: 0.02,
  changeMinAltLift: 0.03,
  minHistoryMatches: 10,
  staleMaxDays: 21,
  highAbstentionRatio: 0.5,
};

export interface MarketFinderTierPolicy {
  tier: MarketFinderTierId;
  isAdmin: boolean;
  maxPerLeague: number;
  showPrices: boolean;
  showBestOdds: boolean;
  showOneLineWhy: boolean;
  showScorecard: boolean;
  showAlternatives: boolean;
}

export function getMarketFinderTierPolicy(
  tier?: string | null,
  isAdmin: boolean = false
): MarketFinderTierPolicy {
  if (isAdmin) {
    return {
      tier: 'premium',
      isAdmin: true,
      maxPerLeague: 999,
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
      maxPerLeague: 999,
      showPrices: true,
      showBestOdds: true,
      showOneLineWhy: true,
      showScorecard: true,
      showAlternatives: true,
    };
  }
  if (norm === 'pro') {
    return {
      tier: 'pro',
      isAdmin: false,
      maxPerLeague: 999,
      showPrices: true,
      showBestOdds: false,
      showOneLineWhy: true,
      showScorecard: true,
      showAlternatives: true,
    };
  }
  if (norm === 'basic') {
    return {
      tier: 'basic',
      isAdmin: false,
      maxPerLeague: 6,
      showPrices: true,
      showBestOdds: false,
      showOneLineWhy: true,
      showScorecard: false,
      showAlternatives: false,
    };
  }
  return {
    tier: 'free',
    isAdmin: false,
    maxPerLeague: 2,
    showPrices: false,
    showBestOdds: false,
    showOneLineWhy: false,
    showScorecard: false,
    showAlternatives: false,
  };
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
  tier?: string | null,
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
      dailyBuildLimit: 25,
      maxTargetOdds: 50,
      allowedStyles: ['safe', 'balanced'],
      bestPriceComparison: false,
    };
  }
  return {
    tier: 'free',
    isAdmin: false,
    dailyBuildLimit: 3,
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
  tier?: string | null,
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
      dailyScanLimit: 20,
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

export function formatNaira(amountNgn: number): string {
  const safe = Math.max(0, Math.round(Number(amountNgn) || 0));
  return `\u20a6${safe.toLocaleString('en-NG')}`;
}

export function formatMonthlyPrice(tierId: AccountTierId): string {
  const rule = TIER_RULES[tierId];
  if (!rule || rule.monthlyPriceNgn <= 0) return 'Free';
  return `${formatNaira(rule.monthlyPriceNgn)} / 30d`;
}

export function normalizeSlipRiskLevel(raw?: string | null): SlipRiskLevel {
  const v = String(raw || '').toLowerCase();
  if (v === 'bold') return 'bold';
  if (v === 'balanced') return 'balanced';
  return 'safe';
}

export function getMaxLegsForTargetOdds(
  targetOdds: number,
  explicitMaxLegs?: number | null,
  riskLevel: SlipRiskLevel = 'safe'
): number {
  if (typeof explicitMaxLegs === 'number' && Number.isFinite(explicitMaxLegs) && explicitMaxLegs >= 1) {
    return Math.min(SLIP_BUILDER_GLOBAL_BOUNDS.maxLegs, Math.max(1, Math.round(explicitMaxLegs)));
  }
  const baseCap = SLIP_RISK_RULES[riskLevel]?.maxLegs ?? 6;
  if (targetOdds <= 2.5) return Math.min(baseCap, 3);
  if (targetOdds <= 5) return Math.min(baseCap, 4);
  if (targetOdds <= 15) return Math.min(baseCap, 6);
  if (targetOdds <= 100) return Math.min(SLIP_BUILDER_GLOBAL_BOUNDS.maxLegs, Math.max(baseCap, 10));
  return SLIP_BUILDER_GLOBAL_BOUNDS.maxLegs;
}

export function formatTargetOddsCeilingText(targetOdds: number): string {
  if (targetOdds <= 2.5) {
    return 'Short target odds keep leg count low for stronger combined hit probability';
  }
  if (targetOdds <= 15) {
    return 'Moderate target requires 3 to 6 calibrated legs depending on available prices';
  }
  if (targetOdds <= 100) {
    return 'Ambitious target odds carry compounding accumulator variance across legs';
  }
  return 'Extreme accumulator target odds have very low hit rates even with calibrated legs';
}

export function calculateProToPremiumUpgradeQuote(params: {
  tierExpiresAt?: string | null;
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
  const proPrice = TIER_RULES.pro.monthlyPriceNgn;
  const premPrice = TIER_RULES.premium.monthlyPriceNgn;
  const expMs = params.tierExpiresAt ? Date.parse(params.tierExpiresAt) : NaN;
  const remainingDays =
    Number.isFinite(expMs) && expMs > nowMs
      ? Math.min(PLAN_PERIOD_DAYS, Math.max(0, (expMs - nowMs) / MS_PER_DAY))
      : 0;
  const remainingWholeDays = Math.ceil(remainingDays);
  const creditNgn = Math.min(
    premPrice,
    Math.round((remainingDays / PLAN_PERIOD_DAYS) * proPrice)
  );
  const chargeNgn = Math.max(100, premPrice - creditNgn);
  const newExpiryIso = new Date(nowMs + PLAN_PERIOD_DAYS * MS_PER_DAY).toISOString();

  return {
    basePriceNgn: premPrice,
    creditNgn,
    chargeNgn,
    chargeKobo: chargeNgn * 100,
    remainingDays,
    remainingWholeDays,
    newExpiryIso,
  };
}

export function getTrialBannerState(params: {
  entitlementStatus?: string | null;
  trialDaysRemaining?: number | null;
  isAdmin?: boolean;
}): {
  visible: boolean;
  tone: 'normal' | 'amber' | 'red';
  label: string;
  isReminderDay: boolean;
  reminderStage: 'day5' | 'day7' | null;
} {
  if (params.isAdmin) {
    return { visible: false, tone: 'normal', label: '', isReminderDay: false, reminderStage: null };
  }
  const status = String(params.entitlementStatus || '').toLowerCase();
  if (status === 'expired') {
    return {
      visible: true,
      tone: 'red',
      label: 'Trial or plan ended',
      isReminderDay: true,
      reminderStage: 'day7',
    };
  }
  if (status !== 'trial') {
    return { visible: false, tone: 'normal', label: '', isReminderDay: false, reminderStage: null };
  }

  const days = Math.max(1, Number(params.trialDaysRemaining ?? TRIAL_DAYS));
  if (days <= 1) {
    return {
      visible: true,
      tone: 'amber',
      label: '1 day left in free Pro trial',
      isReminderDay: true,
      reminderStage: 'day7',
    };
  }
  if (days <= 3) {
    return {
      visible: true,
      tone: 'amber',
      label: `${days} days left in free Pro trial`,
      isReminderDay: true,
      reminderStage: 'day5',
    };
  }
  return {
    visible: true,
    tone: 'normal',
    label: `${days} days left in free Pro trial`,
    isReminderDay: false,
    reminderStage: null,
  };
}

export function getPaidRenewalBannerState(params: {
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
  daysLeft: number | null;
} {
  if (params.isAdmin || String(params.entitlementStatus || '').toLowerCase() !== 'paid') {
    return {
      showRenewalBanner: false,
      showRenewButton: false,
      tone: 'amber',
      label: '',
      daysLeft: null,
    };
  }
  if (!params.tierExpiresAt) {
    return {
      showRenewalBanner: false,
      showRenewButton: false,
      tone: 'amber',
      label: '',
      daysLeft: null,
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
      daysLeft: null,
    };
  }

  const daysLeft = Math.ceil((expMs - nowMs) / MS_PER_DAY);
  const planName = String(params.tier || '').toLowerCase() === 'premium' ? 'Premium' : 'Pro';

  if (daysLeft <= 1) {
    return {
      showRenewalBanner: true,
      showRenewButton: true,
      tone: 'red',
      label: `${planName} plan expires within 24 hours`,
      daysLeft,
    };
  }
  if (daysLeft <= 5) {
    return {
      showRenewalBanner: true,
      showRenewButton: true,
      tone: 'amber',
      label: `${planName} plan expires in ${daysLeft} days`,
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
