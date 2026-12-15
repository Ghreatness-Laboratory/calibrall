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
  billingLabel: string;
  monthlyPriceNgn: number;
  amountKobo: number;
  periodDays: number;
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
    badge: 'Expired trial',
    billingLabel: '₦0 / month',
    monthlyPriceNgn: 0,
    amountKobo: 0,
    periodDays: 0,
    summary: 'Limited preview after the 7-day trial ends.',
    dailySummaryLimit: FREE_DAILY_SUMMARY_LIMIT,
    alternatePicksVisible: 0,
    modelDriversVisible: false,
    apiWorkflowAccess: false,
    features: [
      'Up to 3 short pick summaries per day',
      'Public record and methodology access',
      'Saved watchlist access',
    ],
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    badge: 'Most popular',
    billingLabel: '₦3,500 / 30 days',
    monthlyPriceNgn: 3500,
    amountKobo: 350000,
    periodDays: PLAN_PERIOD_DAYS,
    summary: 'Full match probabilities, explanations, Market Finder, and daily Slip Builder.',
    dailySummaryLimit: null,
    alternatePicksVisible: 2,
    modelDriversVisible: true,
    apiWorkflowAccess: false,
    features: [
      'Unlimited football & basketball match projections',
      'Full drivers, context factors & 2 alternate picks',
      'Market Finder & up to 10 Slip Builder runs per day',
      'Public pre-kickoff record and calibration charts',
    ],
  },
  premium: {
    id: 'premium',
    name: 'Premium',
    badge: 'Full suite',
    billingLabel: '₦7,500 / 30 days',
    monthlyPriceNgn: 7500,
    amountKobo: 750000,
    periodDays: PLAN_PERIOD_DAYS,
    summary: 'Everything in Pro plus Bet Slip Scanner, unlimited Slip Builder, and multi-bookie prices.',
    dailySummaryLimit: null,
    alternatePicksVisible: 5,
    modelDriversVisible: true,
    apiWorkflowAccess: true,
    features: [
      'Everything in Pro with 5 alternate picks per match',
      'AI Bet Slip Scanner (image & text extraction)',
      'Unlimited Slip Builder & best-price comparison',
      'Full Market Finder scorecard & export access',
    ],
  },
};

export const ADMIN_OVERRIDE_RULE = {
  effectiveTier: 'premium' as AccountTierId,
  neverExpires: true,
  description: 'Admin accounts automatically receive full Premium model and tool access without expiry.',
};

export function formatNaira(amountNgn: number): string {
  const safe = Math.round(Number(amountNgn) || 0);
  return `₦${safe.toLocaleString('en-NG')}`;
}

export function formatMonthlyPrice(tierId: AccountTierId): string {
  const rule = TIER_RULES[tierId];
  if (!rule || rule.monthlyPriceNgn <= 0) return 'Free';
  return `${formatNaira(rule.monthlyPriceNgn)} / mo`;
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
  const proPrice = TIER_RULES.pro.monthlyPriceNgn;
  const premPrice = TIER_RULES.premium.monthlyPriceNgn;
  const expMs = params.tierExpiresAt ? Date.parse(params.tierExpiresAt) : NaN;
  const remainingMs = Number.isFinite(expMs) && expMs > nowMs ? expMs - nowMs : 0;
  const remainingDays = Math.min(PLAN_PERIOD_DAYS, remainingMs / MS_PER_DAY);
  const remainingWholeDays = Math.floor(remainingDays);
  const creditNgn = Math.round((remainingDays / PLAN_PERIOD_DAYS) * proPrice);
  const chargeNgn = Math.max(500, premPrice - creditNgn);
  const chargeKobo = chargeNgn * 100;
  const newExpiryIso = new Date(nowMs + PLAN_PERIOD_DAYS * MS_PER_DAY).toISOString();
  return {
    basePriceNgn: premPrice,
    creditNgn,
    chargeNgn,
    chargeKobo,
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
  reminderStage: 'day5' | 'day7' | 'expired' | null;
  isReminderDay: boolean;
} {
  if (params.isAdmin) {
    return {
      visible: false,
      tone: 'normal',
      label: '',
      reminderStage: null,
      isReminderDay: false,
    };
  }
  if (params.entitlementStatus === 'expired') {
    return {
      visible: true,
      tone: 'red',
      label: 'Your 7-day free trial has ended',
      reminderStage: 'expired',
      isReminderDay: true,
    };
  }
  if (params.entitlementStatus !== 'trial') {
    return {
      visible: false,
      tone: 'normal',
      label: '',
      reminderStage: null,
      isReminderDay: false,
    };
  }
  const days = Math.max(1, Math.round(Number(params.trialDaysRemaining) || 1));
  if (days <= 1) {
    return {
      visible: true,
      tone: 'amber',
      label: '1 day left in your free trial',
      reminderStage: 'day7',
      isReminderDay: true,
    };
  }
  if (days <= 2) {
    return {
      visible: true,
      tone: 'amber',
      label: `${days} days left in your free trial`,
      reminderStage: 'day5',
      isReminderDay: true,
    };
  }
  return {
    visible: true,
    tone: 'normal',
    label: `${days} days left in your Pro trial`,
    reminderStage: null,
    isReminderDay: false,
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
  daysRemaining: number;
} {
  if (params.isAdmin || params.entitlementStatus !== 'paid' || !params.tierExpiresAt) {
    return { showRenewalBanner: false, showRenewButton: false, tone: 'amber', label: '', daysRemaining: 999 };
  }
  const nowMs = params.nowMs ?? Date.now();
  const expMs = Date.parse(params.tierExpiresAt);
  if (!Number.isFinite(expMs)) {
    return { showRenewalBanner: false, showRenewButton: false, tone: 'amber', label: '', daysRemaining: 999 };
  }
  const daysRemaining = Math.ceil((expMs - nowMs) / MS_PER_DAY);
  if (daysRemaining <= 0) {
    return {
      showRenewalBanner: true,
      showRenewButton: true,
      tone: 'red',
      label: 'Your plan has expired — renew to keep model access',
      daysRemaining: 0,
    };
  }
  if (daysRemaining <= 3) {
    return {
      showRenewalBanner: true,
      showRenewButton: true,
      tone: daysRemaining <= 1 ? 'red' : 'amber',
      label:
        daysRemaining === 1
          ? 'Your plan ends tomorrow'
          : `Your plan ends in ${daysRemaining} days`,
      daysRemaining,
    };
  }
  return { showRenewalBanner: false, showRenewButton: false, tone: 'amber', label: '', daysRemaining };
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
  const norm = String(tier || 'free').toLowerCase();
  if (isAdmin || norm === 'premium') {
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
  if (norm === 'pro') {
    return {
      tier: 'pro',
      isAdmin: false,
      maxPerLeague: null,
      showPrices: true,
      showBestOdds: true,
      showOneLineWhy: true,
      showScorecard: true,
      showAlternatives: true,
    };
  }
  if (norm === 'basic') {
    return {
      tier: 'basic',
      isAdmin: false,
      maxPerLeague: 4,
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

export const SLIP_BUILDER_GLOBAL_BOUNDS = {
  minTargetOdds: 1.3,
  maxTargetOdds: 50,
  minLegs: 1,
  maxLegs: 10,
  minLegOdds: 1.08,
  ultraShortOddsThreshold: 1.15,
  minCalibratedProbability: 0.5,
  maxSameLeagueLegs: 3,
  targetToleranceRatio: 0.28,
  maxPriceAgeMinutes: 180,
};

export const BOLD_LEG_CONFIG = {
  minCalibratedProbability: 0.5,
  maxCalibratedProbability: 0.62,
  maxAddedBoldLegs: 2,
};

export interface SlipRiskRuleConfig {
  id: SlipRiskLevel;
  label: string;
  description: string;
  minCalibratedProbability: number;
  maxLegs: number;
  maxUnder60Legs: number;
}

export const SLIP_RISK_RULES: Record<SlipRiskLevel, SlipRiskRuleConfig> = {
  safe: {
    id: 'safe',
    label: 'Lower risk',
    description: 'High probability anchors (65%+) with conservative leg counts.',
    minCalibratedProbability: 0.65,
    maxLegs: 4,
    maxUnder60Legs: 0,
  },
  balanced: {
    id: 'balanced',
    label: 'Balanced',
    description: 'Steady 60%+ selections combining hit rate and target odds.',
    minCalibratedProbability: 0.6,
    maxLegs: 6,
    maxUnder60Legs: 1,
  },
  bold: {
    id: 'bold',
    label: 'Risky',
    description: 'Allows 50%+ value picks and higher leg counts for bigger targets.',
    minCalibratedProbability: 0.5,
    maxLegs: 10,
    maxUnder60Legs: 5,
  },
};

export function normalizeSlipRiskLevel(raw: unknown): SlipRiskLevel {
  const s = String(raw || '').toLowerCase();
  if (s === 'bold' || s === 'risky' || s === 'high') return 'bold';
  if (s === 'balanced' || s === 'medium') return 'balanced';
  return 'safe';
}

export function getMaxLegsForTargetOdds(
  targetOdds: number,
  _style?: SlipBuildStyle,
  riskLevel: SlipRiskLevel = 'safe'
): number {
  const riskCfg = SLIP_RISK_RULES[normalizeSlipRiskLevel(riskLevel)];
  const odds = Math.max(SLIP_BUILDER_GLOBAL_BOUNDS.minTargetOdds, Number(targetOdds) || 2);
  if (odds <= 2.2) return Math.min(riskCfg.maxLegs, 3);
  if (odds <= 4.0) return Math.min(riskCfg.maxLegs, 4);
  if (odds <= 8.0) return Math.min(riskCfg.maxLegs, 6);
  if (odds <= 15.0) return Math.min(riskCfg.maxLegs, 8);
  return Math.min(SLIP_BUILDER_GLOBAL_BOUNDS.maxLegs, riskCfg.maxLegs);
}

export function formatTargetOddsCeilingText(targetOdds: number): string {
  const safe = Math.max(SLIP_BUILDER_GLOBAL_BOUNDS.minTargetOdds, Number(targetOdds) || 2);
  const impliedPct = Math.max(1, Math.min(99, Math.round((100 / safe) * 10) / 10));
  return `At ${safe.toFixed(2)} odds, fair break-even hit rate is ~${impliedPct}%`;
}

export function getSlipBuilderTierPolicy(
  tier: AccountTierId | string | null | undefined,
  isAdmin: boolean = false
): SlipBuilderTierPolicy {
  const norm = String(tier || 'free').toLowerCase();
  if (isAdmin || norm === 'premium') {
    return {
      tier: 'premium',
      isAdmin,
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
      dailyBuildLimit: 10,
      maxTargetOdds: 20,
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
  maxImageBytesClient: 1_500_000,
  maxImageBytesServer: 2_500_000,
};

export const SLIP_SCANNER_STAGE2_CONFIG = {
  minProbability: 0.55,
  keepMinProbability: 0.62,
  keepMinLift: 0.02,
  changeMinAltLift: 0.04,
  minHistoryMatches: 8,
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
  const norm = String(tier || 'free').toLowerCase();
  if (isAdmin || norm === 'premium') {
    return {
      tier: 'premium',
      isAdmin,
      enabled: true,
      dailyScanLimit: null,
    };
  }
  if (norm === 'pro') {
    return {
      tier: 'pro',
      isAdmin: false,
      enabled: true,
      dailyScanLimit: 5,
    };
  }
  return {
    tier: 'free',
    isAdmin: false,
    enabled: false,
    dailyScanLimit: 0,
  };
}
