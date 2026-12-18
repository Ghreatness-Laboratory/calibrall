export type AccountTierId = 'free' | 'pro' | 'premium';
export type MarketFinderTierId = 'free' | 'basic' | 'pro' | 'premium';
export type SlipRiskLevel = 'safe' | 'balanced' | 'bold';
export type SlipBuildStyle = 'safest' | 'safe' | 'balanced' | 'bold';

export const TIER_ORDER: AccountTierId[] = ['free', 'pro', 'premium'];

export const TRIAL_DAYS = 7;
export const TRIAL_TIER: AccountTierId = 'pro';
export const FREE_DAILY_SUMMARY_LIMIT = 3;
export const PLAN_PERIOD_DAYS = 30;
export const MS_PER_DAY = 86_400_000;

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

function readEnvPriceNgn(envName: string, fallbackNgn: number): number {
  const raw = process.env[envName];
  if (!raw) return fallbackNgn;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : fallbackNgn;
}

const PRO_PRICE_NGN = readEnvPriceNgn('PRO_PRICE_NGN', 5000);
const PREMIUM_PRICE_NGN = readEnvPriceNgn('PREMIUM_PRICE_NGN', 12000);

export const TIER_RULES: Record<AccountTierId, TierRuleConfig> = {
  free: {
    id: 'free',
    name: 'Free',
    badge: 'Starter',
    billingLabel: 'NGN 0 / mo',
    summary: 'Explore headline picks, 3 daily summaries, and core probability transparency.',
    monthlyPriceNgn: 0,
    amountKobo: 0,
    periodDays: PLAN_PERIOD_DAYS,
    dailySummaryLimit: FREE_DAILY_SUMMARY_LIMIT,
    alternatePicksVisible: 0,
    modelDriversVisible: false,
    apiWorkflowAccess: false,
    features: [
      `${FREE_DAILY_SUMMARY_LIMIT} match summaries per day`,
      'Top probability pick per match',
      'Market agreement & calibration overview',
    ],
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    badge: 'Most Popular',
    billingLabel: `NGN ${PRO_PRICE_NGN.toLocaleString('en-US')} / mo`,
    summary: 'Full daily match reasoning, alternate markets, Market Finder, and Slip Builder.',
    monthlyPriceNgn: PRO_PRICE_NGN,
    amountKobo: PRO_PRICE_NGN * 100,
    periodDays: PLAN_PERIOD_DAYS,
    dailySummaryLimit: null,
    alternatePicksVisible: 2,
    modelDriversVisible: true,
    apiWorkflowAccess: false,
    features: [
      'Unlimited match reasoning & model drivers',
      'Up to 2 alternate market picks per fixture',
      'Slip Builder up to 100 odds',
      'Market Finder top picks & filtered discovery',
    ],
  },
  premium: {
    id: 'premium',
    name: 'Premium',
    badge: 'Full Access',
    billingLabel: `NGN ${PREMIUM_PRICE_NGN.toLocaleString('en-US')} / mo`,
    summary: 'Everything in Pro plus Bet Slip Scanner, full market board, and 10,000 odds builder.',
    monthlyPriceNgn: PREMIUM_PRICE_NGN,
    amountKobo: PREMIUM_PRICE_NGN * 100,
    periodDays: PLAN_PERIOD_DAYS,
    dailySummaryLimit: null,
    alternatePicksVisible: 5,
    modelDriversVisible: true,
    apiWorkflowAccess: true,
    features: [
      'Bet Slip Scanner (AI OCR + Stage 2 EV audit)',
      'Slip Builder up to 10,000 odds with live bookmaker price comparison',
      'All alternate markets & full Market Finder board',
      'Full scorecard checks & API workflow access',
    ],
  },
};

export const ADMIN_OVERRIDE_RULE = {
  effectiveTier: 'premium' as AccountTierId,
  neverExpires: true,
  description:
    'Admin accounts always inherit full Premium entitlements without billing expiry.',
};

export const SLIP_BUILDER_GLOBAL_BOUNDS = {
  minTargetOdds: 1.15,
  maxTargetOdds: 10000,
  minLegs: 1,
  maxLegs: 20,
  minLegOdds: 1.05,
  ultraShortOddsThreshold: 1.15,
  minCalibratedProbability: 0.50,
  maxSameLeagueLegs: 3,
  targetToleranceRatio: 0.20,
  maxPriceAgeMinutes: 180,
};

export const BOLD_LEG_CONFIG = {
  maxAddedBoldLegs: 2,
  minCalibratedProbability: 0.50,
  maxCalibratedProbability: 0.65,
};

export const SLIP_RISK_RULES: Record<
  SlipRiskLevel,
  {
    label: string;
    description: string;
    minCalibratedProbability: number;
    maxUnder60Legs: number;
    maxLegs: number;
  }
> = {
  safe: {
    label: 'Safe',
    description: 'High-confidence legs (65%+ probability) prioritizing slip stability.',
    minCalibratedProbability: 0.65,
    maxUnder60Legs: 0,
    maxLegs: 6,
  },
  balanced: {
    label: 'Balanced',
    description: 'Mix of High and Medium confidence legs (58%+ probability).',
    minCalibratedProbability: 0.58,
    maxUnder60Legs: 1,
    maxLegs: 10,
  },
  bold: {
    label: 'Risky',
    description: 'Includes higher-variance value legs (50%+ probability) for larger targets.',
    minCalibratedProbability: 0.50,
    maxUnder60Legs: 4,
    maxLegs: 16,
  },
};

export const SLIP_SCANNER_CONFIG = {
  maxImageBytesClient: 1_500_000,
  maxImageBytesServer: 4_000_000,
};

export const SLIP_SCANNER_STAGE2_CONFIG = {
  minProbability: 0.50,
  keepMinProbability: 0.58,
  keepMinLift: 0.01,
  changeMinAltLift: 0.02,
  minHistoryMatches: 10,
  staleMaxDays: 2,
  highAbstentionRatio: 0.40,
};

export interface SlipBuilderTierPolicy {
  tier: AccountTierId;
  isAdmin: boolean;
  dailyBuildLimit: number | null;
  maxTargetOdds: number;
  allowedStyles: SlipBuildStyle[];
  bestPriceComparison: boolean;
}

export interface SlipScannerTierPolicy {
  tier: AccountTierId;
  isAdmin: boolean;
  enabled: boolean;
  dailyScanLimit: number | null;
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

export function normalizeSlipRiskLevel(raw: unknown): SlipRiskLevel {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'bold' || s === 'risky') return 'bold';
  if (s === 'balanced' || s === 'moderate') return 'balanced';
  return 'safe';
}

export function getMaxLegsForTargetOdds(
  targetOdds: number,
  explicitMax?: number | null,
  riskLevel: SlipRiskLevel = 'safe'
): number {
  if (typeof explicitMax === 'number' && Number.isFinite(explicitMax) && explicitMax >= 1) {
    return Math.min(SLIP_BUILDER_GLOBAL_BOUNDS.maxLegs, Math.max(1, Math.round(explicitMax)));
  }
  const t = Math.max(1.1, Number(targetOdds) || 2);
  let dynamicCap: number;
  if (t <= 2.5) dynamicCap = 4;
  else if (t <= 5) dynamicCap = 6;
  else if (t <= 15) dynamicCap = 8;
  else if (t <= 50) dynamicCap = 12;
  else if (t <= 250) dynamicCap = 16;
  else dynamicCap = 20;

  const riskCap = SLIP_RISK_RULES[normalizeSlipRiskLevel(riskLevel)].maxLegs;
  return Math.min(SLIP_BUILDER_GLOBAL_BOUNDS.maxLegs, Math.max(dynamicCap, riskCap));
}

export function getTargetOddsCeilingPct(targetOdds: number): number {
  const t = Math.max(1.01, Number(targetOdds) || 2);
  return Math.min(99, Math.max(0.01, (1 / t) * 100));
}

export function formatTargetOddsCeilingText(targetOdds: number): string {
  const pct = getTargetOddsCeilingPct(targetOdds);
  const formatted = pct >= 10 ? pct.toFixed(1) : pct >= 1 ? pct.toFixed(1) : pct.toFixed(2);
  return `${formatted}% implied ceiling at ${Number(targetOdds).toFixed(targetOdds >= 100 ? 0 : 2)} odds`;
}

export function getSlipBuilderTierPolicy(
  rawTier?: AccountTierId | string | null,
  isAdmin: boolean = false
): SlipBuilderTierPolicy {
  if (isAdmin) {
    return {
      tier: 'premium',
      isAdmin: true,
      dailyBuildLimit: null,
      maxTargetOdds: 10000,
      allowedStyles: ['safest', 'safe', 'balanced', 'bold'],
      bestPriceComparison: true,
    };
  }
  const t = String(rawTier || 'free').toLowerCase();
  if (t === 'premium') {
    return {
      tier: 'premium',
      isAdmin: false,
      dailyBuildLimit: null,
      maxTargetOdds: 10000,
      allowedStyles: ['safest', 'safe', 'balanced', 'bold'],
      bestPriceComparison: true,
    };
  }
  if (t === 'pro') {
    return {
      tier: 'pro',
      isAdmin: false,
      dailyBuildLimit: 20,
      maxTargetOdds: 100,
      allowedStyles: ['safest', 'safe', 'balanced', 'bold'],
      bestPriceComparison: true,
    };
  }
  return {
    tier: 'free',
    isAdmin: false,
    dailyBuildLimit: 2,
    maxTargetOdds: 5,
    allowedStyles: ['safest', 'safe'],
    bestPriceComparison: false,
  };
}

export function getSlipScannerTierPolicy(
  rawTier?: AccountTierId | string | null,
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
  const t = String(rawTier || 'free').toLowerCase();
  if (t === 'premium') {
    return {
      tier: 'premium',
      isAdmin: false,
      enabled: true,
      dailyScanLimit: 25,
    };
  }
  return {
    tier: t === 'pro' ? 'pro' : 'free',
    isAdmin: false,
    enabled: false,
    dailyScanLimit: 0,
  };
}

export function getMarketFinderTierPolicy(
  rawTier?: MarketFinderTierId | string | null,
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
  const t = String(rawTier || 'free').toLowerCase();
  if (t === 'premium') {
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
  if (t === 'pro') {
    return {
      tier: 'pro',
      isAdmin: false,
      maxPerLeague: null,
      showPrices: false,
      showBestOdds: false,
      showOneLineWhy: true,
      showScorecard: true,
      showAlternatives: true,
    };
  }
  if (t === 'basic') {
    return {
      tier: 'basic',
      isAdmin: false,
      maxPerLeague: 3,
      showPrices: false,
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

export function formatNaira(amountNgn: number): string {
  const n = Math.round(Number(amountNgn) || 0);
  return `NGN ${n.toLocaleString('en-US')}`;
}

export function formatMonthlyPrice(tier: AccountTierId): string {
  const rule = TIER_RULES[tier];
  if (!rule || rule.monthlyPriceNgn <= 0) return 'NGN 0 / mo';
  return `${formatNaira(rule.monthlyPriceNgn)} / mo`;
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
    Math.max(0, Math.round((proPrice * remainingDays) / PLAN_PERIOD_DAYS))
  );
  const chargeNgn = Math.max(500, premPrice - creditNgn);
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

export function getTrialBannerState(input: {
  entitlementStatus?: 'admin' | 'paid' | 'trial' | 'expired' | string | null;
  trialDaysRemaining?: number | null;
  isAdmin?: boolean;
}): {
  visible: boolean;
  tone: 'normal' | 'amber' | 'red';
  label: string;
  isReminderDay: boolean;
  reminderStage: 'day5' | 'day6' | 'day7' | 'expired' | null;
} {
  if (input.isAdmin || input.entitlementStatus === 'paid' || input.entitlementStatus === 'admin') {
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
      label: 'Pro trial ended',
      isReminderDay: true,
      reminderStage: 'expired',
    };
  }
  if (input.entitlementStatus === 'trial') {
    const days = Math.max(0, Math.round(Number(input.trialDaysRemaining ?? 0)));
    if (days <= 1) {
      return {
        visible: true,
        tone: 'amber',
        label: days === 0 ? 'Trial ends today' : '1 day left in Pro trial',
        isReminderDay: true,
        reminderStage: 'day7',
      };
    }
    if (days === 2) {
      return {
        visible: true,
        tone: 'amber',
        label: '2 days left in Pro trial',
        isReminderDay: true,
        reminderStage: 'day6',
      };
    }
    if (days === 3) {
      return {
        visible: true,
        tone: 'amber',
        label: '3 days left in Pro trial',
        isReminderDay: true,
        reminderStage: 'day5',
      };
    }
    return {
      visible: true,
      tone: 'normal',
      label: `${days} days left in Pro trial`,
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
  entitlementStatus?: 'admin' | 'paid' | 'trial' | 'expired' | string | null;
  tier?: AccountTierId | string | null;
  tierExpiresAt?: string | null;
  cancelAtPeriodEnd?: boolean;
  isAdmin?: boolean;
  nowMs?: number;
}): {
  showRenewalBanner: boolean;
  showRenewButton: boolean;
  daysRemaining: number | null;
  tone: 'amber' | 'red';
  label: string;
} {
  if (
    input.isAdmin ||
    input.entitlementStatus !== 'paid' ||
    !input.tierExpiresAt ||
    input.cancelAtPeriodEnd
  ) {
    return {
      showRenewalBanner: false,
      showRenewButton: false,
      daysRemaining: null,
      tone: 'amber',
      label: '',
    };
  }

  const nowMs = input.nowMs ?? Date.now();
  const expMs = Date.parse(input.tierExpiresAt);
  if (!Number.isFinite(expMs)) {
    return {
      showRenewalBanner: false,
      showRenewButton: false,
      daysRemaining: null,
      tone: 'amber',
      label: '',
    };
  }

  const daysRemaining = Math.ceil((expMs - nowMs) / MS_PER_DAY);
  if (daysRemaining > 5) {
    return {
      showRenewalBanner: false,
      showRenewButton: false,
      daysRemaining,
      tone: 'amber',
      label: '',
    };
  }

  const planLabel = String(input.tier || 'pro').toLowerCase() === 'premium' ? 'Premium' : 'Pro';
  if (daysRemaining <= 1) {
    return {
      showRenewalBanner: true,
      showRenewButton: true,
      daysRemaining: Math.max(0, daysRemaining),
      tone: 'red',
      label:
        daysRemaining <= 0
          ? `${planLabel} plan expires today`
          : `${planLabel} plan expires tomorrow`,
    };
  }

  return {
    showRenewalBanner: true,
    showRenewButton: true,
    daysRemaining,
    tone: 'amber',
    label: `${planLabel} plan expires in ${daysRemaining} days`,
  };
}
