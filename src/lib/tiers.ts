export type AccountTierId = 'free' | 'pro' | 'premium';
export type MarketFinderTierId = AccountTierId | 'basic';
export type SlipRiskLevel = 'safe' | 'balanced' | 'bold';
export type SlipBuildStyle = SlipRiskLevel | 'safest' | 'daily_best';

export const MS_PER_DAY = 86_400_000;
export const PLAN_PERIOD_DAYS = 30;
export const TRIAL_DAYS = 7;
export const TRIAL_TIER: AccountTierId = 'pro';
export const FREE_DAILY_SUMMARY_LIMIT = 3;

export interface TierRuleConfig {
  id: AccountTierId;
  name: string;
  billingLabel: string;
  monthlyPriceNgn: number;
  amountKobo: number;
  periodDays: number;
  summary: string;
  dailySummaryLimit: number | null;
  alternatePicksVisible: number;
  modelDriversVisible: boolean;
  apiWorkflowAccess: boolean;
  badge?: string;
  features: string[];
}

export const TIER_ORDER: AccountTierId[] = ['free', 'pro', 'premium'];

export const TIER_RULES: Record<AccountTierId, TierRuleConfig> = {
  free: {
    id: 'free',
    name: 'Free',
    billingLabel: '₦0 / month',
    monthlyPriceNgn: 0,
    amountKobo: 0,
    periodDays: PLAN_PERIOD_DAYS,
    summary: 'Limited preview with up to 3 daily match summaries and top pick direction.',
    dailySummaryLimit: FREE_DAILY_SUMMARY_LIMIT,
    alternatePicksVisible: 0,
    modelDriversVisible: false,
    apiWorkflowAccess: false,
    features: [
      'Up to 3 daily match summaries',
      'Public record and calibration view',
      'Market Finder preview (capped per league)',
    ],
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    billingLabel: '₦5,000 / 30 days',
    monthlyPriceNgn: 5000,
    amountKobo: 500_000,
    periodDays: PLAN_PERIOD_DAYS,
    summary: 'Full football and basketball model outputs, drivers, alternates, and Slip Builder.',
    dailySummaryLimit: null,
    alternatePicksVisible: 3,
    modelDriversVisible: true,
    apiWorkflowAccess: false,
    features: [
      'Unlimited match probabilities & drivers',
      'Alternate picks and scoreline matrices',
      'Slip Builder up to 50 odds (5 builds/day)',
    ],
  },
  premium: {
    id: 'premium',
    name: 'Premium',
    billingLabel: '₦12,000 / 30 days',
    monthlyPriceNgn: 12000,
    amountKobo: 1_200_000,
    periodDays: PLAN_PERIOD_DAYS,
    summary: 'Full platform access including Bet Slip Scanner, live prices, and high-target slips.',
    dailySummaryLimit: null,
    alternatePicksVisible: 5,
    modelDriversVisible: true,
    apiWorkflowAccess: true,
    features: [
      'Everything in Pro with full price comparison',
      'Bet Slip Scanner (vision & text extraction)',
      'Unlimited Slip Builder up to 10,000 odds',
    ],
  },
};

export const ADMIN_OVERRIDE_RULE = {
  effectiveTier: 'premium' as AccountTierId,
  neverExpires: true,
  description: 'Admin accounts receive permanent Premium-level access without billing.',
};

export function formatNaira(amountNgn: number): string {
  const rounded = Math.round(Number(amountNgn) || 0);
  return `₦${rounded.toLocaleString('en-NG')}`;
}

export function formatMonthlyPrice(tier: AccountTierId): string {
  const rule = TIER_RULES[tier];
  if (!rule || rule.monthlyPriceNgn <= 0) return 'Free';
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
  const expMs = params.tierExpiresAt ? Date.parse(params.tierExpiresAt) : NaN;
  const remainingDays =
    Number.isFinite(expMs) && expMs > nowMs
      ? Math.min(PLAN_PERIOD_DAYS, Math.max(0, (expMs - nowMs) / MS_PER_DAY))
      : 0;
  const remainingWholeDays = Math.ceil(remainingDays);
  const proDailyRate = TIER_RULES.pro.monthlyPriceNgn / PLAN_PERIOD_DAYS;
  const creditNgn = Math.min(
    basePriceNgn - 500,
    Math.max(0, Math.round(remainingDays * proDailyRate))
  );
  const chargeNgn = Math.max(500, basePriceNgn - creditNgn);
  return {
    basePriceNgn,
    creditNgn,
    chargeNgn,
    chargeKobo: chargeNgn * 100,
    remainingDays,
    remainingWholeDays,
    newExpiryIso: new Date(nowMs + PLAN_PERIOD_DAYS * MS_PER_DAY).toISOString(),
  };
}

export function getTrialBannerState(params: {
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
  if (params.isAdmin || params.entitlementStatus === 'paid' || params.entitlementStatus === 'admin') {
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
    const days = Math.max(1, Number(params.trialDaysRemaining ?? TRIAL_DAYS));
    if (days <= 1) {
      return {
        visible: true,
        tone: 'amber',
        label: '1 day left in trial',
        isReminderDay: true,
        reminderStage: 'day7',
      };
    }
    if (days <= 2) {
      return {
        visible: true,
        tone: 'amber',
        label: `${days} days left in trial`,
        isReminderDay: true,
        reminderStage: 'day5',
      };
    }
    return {
      visible: true,
      tone: 'normal',
      label: `${days} days left in trial`,
      isReminderDay: false,
      reminderStage: null,
    };
  }
  return { visible: false, tone: 'normal', label: '', isReminderDay: false, reminderStage: null };
}

export function getPaidRenewalBannerState(params: {
  entitlementStatus?: 'admin' | 'paid' | 'trial' | 'expired' | null;
  tier?: AccountTierId | string | null;
  tierExpiresAt?: string | null;
  cancelAtPeriodEnd?: boolean;
  isAdmin?: boolean;
}): {
  showRenewalBanner: boolean;
  showRenewButton: boolean;
  tone: 'amber' | 'red';
  label: string;
  daysLeft: number | null;
} {
  if (params.isAdmin || params.entitlementStatus !== 'paid' || !params.tierExpiresAt) {
    return {
      showRenewalBanner: false,
      showRenewButton: false,
      tone: 'amber',
      label: '',
      daysLeft: null,
    };
  }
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
  const daysLeft = Math.ceil((expMs - Date.now()) / MS_PER_DAY);
  if (daysLeft <= 0) {
    return {
      showRenewalBanner: true,
      showRenewButton: true,
      tone: 'red',
      label: 'Plan period expired',
      daysLeft: 0,
    };
  }
  if (daysLeft <= 5) {
    return {
      showRenewalBanner: !params.cancelAtPeriodEnd,
      showRenewButton: true,
      tone: daysLeft <= 1 ? 'red' : 'amber',
      label:
        daysLeft === 1
          ? 'Plan expires in 1 day'
          : `Plan expires in ${daysLeft} days`,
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

export const SLIP_BUILDER_GLOBAL_BOUNDS = {
  minTargetOdds: 1.15,
  maxTargetOdds: 10000,
  minLegs: 1,
  maxLegs: 20,
  minLegOdds: 1.05,
  ultraShortOddsThreshold: 1.12,
  minCalibratedProbability: 0.5,
  maxSameLeagueLegs: 3,
  maxPriceAgeMinutes: 180,
  targetToleranceRatio: 0.25,
};

export const BOLD_LEG_CONFIG = {
  maxAddedBoldLegs: 1,
  minCalibratedProbability: 0.5,
  maxCalibratedProbability: 0.62,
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
    description: 'High-probability legs (66%+) with tight correlation control.',
    minCalibratedProbability: 0.66,
    maxLegs: 10,
    maxUnder60Legs: 0,
  },
  balanced: {
    id: 'balanced',
    label: 'Balanced',
    description: 'Blends strong core picks (58%+) for higher combined odds.',
    minCalibratedProbability: 0.58,
    maxLegs: 14,
    maxUnder60Legs: 2,
  },
  bold: {
    id: 'bold',
    label: 'Risky',
    description: 'Allows 50%+ value selections to reach ambitious target odds.',
    minCalibratedProbability: 0.5,
    maxLegs: 20,
    maxUnder60Legs: 6,
  },
};

export function normalizeSlipRiskLevel(raw: unknown): SlipRiskLevel {
  const v = String(raw || '').toLowerCase().trim();
  if (v === 'bold' || v === 'risky') return 'bold';
  if (v === 'balanced' || v === 'medium') return 'balanced';
  return 'safe';
}

export function getMaxLegsForTargetOdds(
  targetOdds: number,
  maxCap: number = SLIP_BUILDER_GLOBAL_BOUNDS.maxLegs,
  riskLevel: SlipRiskLevel = 'safe'
): number {
  const ruleCap = SLIP_RISK_RULES[riskLevel]?.maxLegs ?? maxCap;
  const hardCap = Math.min(maxCap, ruleCap);
  if (targetOdds <= 2.2) return Math.min(hardCap, 4);
  if (targetOdds <= 5) return Math.min(hardCap, 6);
  if (targetOdds <= 15) return Math.min(hardCap, 10);
  if (targetOdds <= 100) return Math.min(hardCap, 14);
  return hardCap;
}

export function getTargetOddsCeilingPct(targetOdds: number): number {
  const safeOdds = Math.max(1.05, Number(targetOdds) || 2);
  return Math.min(95, Math.max(0.01, (1 / safeOdds) * 100));
}

export function formatTargetOddsCeilingText(targetOdds: number): string {
  const pct = getTargetOddsCeilingPct(targetOdds);
  if (pct < 0.1) return `under ${pct.toFixed(2)}%`;
  if (pct < 1) return `under ${pct.toFixed(1)}%`;
  return `under ${Math.round(pct)}%`;
}

export function getSlipBuilderTierPolicy(
  tier: AccountTierId | string | null | undefined,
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
      maxTargetOdds: 10000,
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
      maxTargetOdds: 10000,
      allowedStyles: ['safe', 'balanced', 'bold'],
      bestPriceComparison: true,
    };
  }
  if (norm === 'pro') {
    return {
      tier: 'pro',
      isAdmin: false,
      dailyBuildLimit: 5,
      maxTargetOdds: 50,
      allowedStyles: ['safe', 'balanced'],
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
  minProbability: 0.5,
  keepMinProbability: 0.62,
  keepMinLift: 0.02,
  changeMinAltLift: 0.015,
  minHistoryMatches: 5,
  staleMaxDays: 14,
  highAbstentionRatio: 0.5,
};

export function getSlipScannerTierPolicy(
  tier: AccountTierId | string | null | undefined,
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
  const norm = String(tier || 'free').toLowerCase();
  if (norm === 'premium') {
    return {
      tier: 'premium',
      isAdmin: false,
      enabled: true,
      dailyScanLimit: 20,
    };
  }
  return {
    tier: norm === 'pro' ? 'pro' : 'free',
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
      tier: norm as MarketFinderTierId,
      isAdmin: false,
      maxPerLeague: null,
      showPrices: false,
      showBestOdds: false,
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
    showOneLineWhy: false,
    showScorecard: false,
    showAlternatives: false,
  };
}
