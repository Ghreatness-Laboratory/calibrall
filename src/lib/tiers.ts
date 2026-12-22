export type AccountTierId = 'free' | 'basic' | 'pro' | 'premium';
export type PaidPlanId = 'basic' | 'pro' | 'premium';
export type MarketFinderTierId = AccountTierId;
export type SlipRiskLevel = 'safe' | 'safest' | 'balanced' | 'bold';
export type SlipBuildStyle = SlipRiskLevel;

export const MS_PER_DAY = 24 * 60 * 60 * 1000;
export const PLAN_PERIOD_DAYS = 30;
export const FREE_PREDICTIONS_PER_LEAGUE = 5;
export const FREE_DAILY_SUMMARY_LIMIT = 5;
export const UPGRADE_TO_SEE_ALL_LABEL = 'Upgrade to see all predictions';

export const TIER_ORDER: AccountTierId[] = ['free', 'basic', 'pro', 'premium'];

export interface TierRuleConfig {
  id: AccountTierId;
  name: string;
  badge: string | null;
  summary: string;
  monthlyPriceNgn: number;
  amountKobo: number;
  periodDays: number;
  features: string[];
  dailySlipBuildLimit: number | null;
  dailySlipScanLimit: number | null;
  marketFinderEnabled: boolean;
  marketFinderDailyViews: number | null;
  allFixturesPredictions: boolean;
  allMarkets: boolean;
  billingLabel?: string;
  dailySummaryLimit?: number | null;
  alternatePicksVisible?: number;
  modelDriversVisible?: boolean;
  apiWorkflowAccess?: boolean;
}

export const TIER_RULES: Record<AccountTierId, TierRuleConfig> = {
  free: {
    id: 'free',
    name: 'Free',
    badge: null,
    summary: 'Top 5 model picks per league and full public track record.',
    monthlyPriceNgn: 0,
    amountKobo: 0,
    periodDays: PLAN_PERIOD_DAYS,
    features: [
      'Top 5 predictions per league',
      'Full public settled record',
      'Core football & basketball fixtures',
      '1 slip scan preview per day',
    ],
    dailySlipBuildLimit: 0,
    dailySlipScanLimit: 0,
    marketFinderEnabled: false,
    marketFinderDailyViews: 0,
    allFixturesPredictions: false,
    allMarkets: false,
  },
  basic: {
    id: 'basic',
    name: 'Basic',
    badge: null,
    summary: 'All upcoming fixtures, predictions, and core market filters.',
    monthlyPriceNgn: 3000,
    amountKobo: 300_000,
    periodDays: PLAN_PERIOD_DAYS,
    features: [
      'All fixtures & predictions across leagues',
      'Market Finder access',
      '3 Slip Builder builds per day',
      '2 Slip Scanner scans per day',
    ],
    dailySlipBuildLimit: 3,
    dailySlipScanLimit: 2,
    marketFinderEnabled: true,
    marketFinderDailyViews: 20,
    allFixturesPredictions: true,
    allMarkets: false,
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    badge: 'Popular',
    summary: 'Expanded market analytics, Slip Builder, and Slip Scanner.',
    monthlyPriceNgn: 7500,
    amountKobo: 750_000,
    periodDays: PLAN_PERIOD_DAYS,
    features: [
      'All fixtures, markets & deep factors',
      'Full Market Finder & Score Matrix',
      '10 Slip Builder builds per day',
      '5 Slip Scanner scans per day',
    ],
    dailySlipBuildLimit: 10,
    dailySlipScanLimit: 5,
    marketFinderEnabled: true,
    marketFinderDailyViews: null,
    allFixturesPredictions: true,
    allMarkets: true,
  },
  premium: {
    id: 'premium',
    name: 'Premium',
    badge: 'Full access',
    summary: 'Unlimited research tools, slip building, and scanning.',
    monthlyPriceNgn: 15000,
    amountKobo: 1_500_000,
    periodDays: PLAN_PERIOD_DAYS,
    features: [
      'Everything in Pro with priority data',
      'Unlimited Slip Builder builds',
      'Unlimited Slip Scanner scans',
      'Full Market Finder & alternate lines',
    ],
    dailySlipBuildLimit: null,
    dailySlipScanLimit: null,
    marketFinderEnabled: true,
    marketFinderDailyViews: null,
    allFixturesPredictions: true,
    allMarkets: true,
  },
};

export const ADMIN_OVERRIDE_RULE = {
  role: 'admin' as const,
  name: 'Admin',
  effectiveTier: 'premium' as const,
  neverExpires: true,
  description: 'Admin accounts receive unrestricted full access to all tiers and diagnostics without billing.',
};

export function isPaidPlanId(value: unknown): value is PaidPlanId {
  return value === 'basic' || value === 'pro' || value === 'premium';
}

export function getTierRank(tier: AccountTierId | string | null | undefined): number {
  switch (String(tier || 'free').toLowerCase()) {
    case 'premium':
      return 3;
    case 'pro':
      return 2;
    case 'basic':
      return 1;
    default:
      return 0;
  }
}

export function formatNaira(amountNgn: number): string {
  const n = Math.round(Number(amountNgn) || 0);
  if (n <= 0) return '₦0';
  return `₦${n.toLocaleString('en-NG')}`;
}

export function formatMonthlyPrice(tierId: AccountTierId | string): string {
  const rule = TIER_RULES[(String(tierId || 'free').toLowerCase() as AccountTierId)] || TIER_RULES.free;
  if (rule.monthlyPriceNgn <= 0) return 'Free';
  return `${formatNaira(rule.monthlyPriceNgn)}/mo`;
}

export function hasPlanFeature(
  tier: AccountTierId | string | null | undefined,
  feature:
    | 'allFixturesPredictions'
    | 'allMarkets'
    | 'marketFinderEnabled'
    | 'marketFinder'
    | 'marketFinderSpecials'
    | 'fullRecordDetail',
  isAdmin: boolean = false
): boolean {
  if (isAdmin) return true;
  const key = String(tier || 'free').toLowerCase() as AccountTierId;
  const rule = TIER_RULES[key] || TIER_RULES.free;
  if (feature === 'fullRecordDetail') {
    return rule.id === 'pro' || rule.id === 'premium' || Boolean((rule as any).fullRecordDetail);
  }
  if (feature === 'marketFinder' || feature === 'marketFinderSpecials') {
    return Boolean(rule.marketFinderEnabled);
  }
  return Boolean(rule[feature]);
}

export interface MarketFinderTierPolicy {
  tier: MarketFinderTierId;
  isAdmin: boolean;
  enabled: boolean;
  maxResults: number | null;
  maxPerLeague?: number | null;
  canFilterTier: boolean;
  canSortByLift: boolean;
  showPrices?: boolean;
  showBestOdds?: boolean;
  showOneLineWhy?: boolean;
  showScorecard?: boolean;
  showAlternatives?: boolean;
  locked: boolean;
}

export function getMarketFinderTierPolicy(
  tier: MarketFinderTierId | string | null | undefined,
  isAdmin: boolean = false
): MarketFinderTierPolicy {
  if (isAdmin) {
    return {
      tier: 'premium',
      isAdmin: true,
      enabled: true,
      maxResults: null,
      canFilterTier: true,
      canSortByLift: true,
      locked: false,
    };
  }
  const key = (String(tier || 'free').toLowerCase() as MarketFinderTierId);
  const rule = TIER_RULES[key] || TIER_RULES.free;
  const enabled = rule.marketFinderEnabled;
  return {
    tier: rule.id,
    isAdmin: false,
    enabled,
    maxResults: enabled ? (rule.id === 'basic' ? 20 : null) : 0,
    canFilterTier: rule.id === 'pro' || rule.id === 'premium',
    canSortByLift: rule.id === 'pro' || rule.id === 'premium',
    locked: !enabled,
  };
}

export interface SlipBuilderTierPolicy {
  tier: AccountTierId;
  isAdmin: boolean;
  enabled: boolean;
  dailyBuildLimit: number | null;
  maxTargetOdds?: number | null;
  allowedStyles?: SlipRiskLevel[];
  bestPriceComparison?: boolean;
  canSaveSlips: boolean;
  canUseBoldLegs: boolean;
}

export function getSlipBuilderTierPolicy(
  tier: AccountTierId | string | null | undefined,
  isAdmin: boolean = false
): SlipBuilderTierPolicy {
  if (isAdmin) {
    return {
      tier: 'premium',
      isAdmin: true,
      enabled: true,
      dailyBuildLimit: null,
      canSaveSlips: true,
      canUseBoldLegs: true,
    };
  }
  const key = String(tier || 'free').toLowerCase() as AccountTierId;
  const rule = TIER_RULES[key] || TIER_RULES.free;
  const limit = rule.dailySlipBuildLimit;
  return {
    tier: rule.id,
    isAdmin: false,
    enabled: limit === null || limit > 0,
    dailyBuildLimit: limit,
    canSaveSlips: rule.id !== 'free',
    canUseBoldLegs: rule.id === 'pro' || rule.id === 'premium',
  };
}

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
  const key = String(tier || 'free').toLowerCase() as AccountTierId;
  const rule = TIER_RULES[key] || TIER_RULES.free;
  const limit = rule.dailySlipScanLimit;
  return {
    tier: rule.id,
    isAdmin: false,
    enabled: limit === null || limit > 0,
    dailyScanLimit: limit,
  };
}

export const SLIP_SCANNER_CONFIG = {
  maxImageBytesClient: 4 * 1024 * 1024,
  maxImageBytesServer: 6 * 1024 * 1024,
  maxLegsPerSlip: 20,
};

export const SLIP_SCANNER_STAGE2_CONFIG = {
  minProbability: 0.45,
  keepMinProbability: 0.56,
  keepMinLift: 0.01,
  changeMinAltLift: 0.04,
  minHistoryMatches: 5,
  staleMaxDays: 21,
  highAbstentionRatio: 0.4,
};

export const SLIP_BUILDER_GLOBAL_BOUNDS = {
  minTargetOdds: 1.2,
  maxTargetOdds: 25.0,
  minLegs: 2,
  maxLegs: 10,
  minLegOdds: 1.08,
  ultraShortOddsThreshold: 1.15,
  minCalibratedProbability: 0.42,
  maxSameLeagueLegs: 3,
  targetToleranceRatio: 0.25,
  maxPriceAgeMinutes: 180,
};

export const BOLD_LEG_CONFIG = {
  maxAddedBoldLegs: 1,
  minCalibratedProbability: 0.35,
  maxCalibratedProbability: 0.62,
};

export const SLIP_RISK_RULES: Record<
  SlipRiskLevel,
  {
    id: SlipRiskLevel;
    label: string;
    description: string;
    maxLegs: number;
    minCalibratedProbability: number;
    maxUnder60Legs: number;
  }
> = {
  safest: {
    id: 'safest',
    label: 'Safest',
    description: 'Highest probability selections with tightest leg cap.',
    maxLegs: 4,
    minCalibratedProbability: 0.68,
    maxUnder60Legs: 0,
  },
  safe: {
    id: 'safe',
    label: 'Lower risk',
    description: 'Higher probability legs with tighter odds ceilings.',
    maxLegs: 5,
    minCalibratedProbability: 0.62,
    maxUnder60Legs: 0,
  },
  balanced: {
    id: 'balanced',
    label: 'Balanced',
    description: 'Mix of core and moderate odds legs.',
    maxLegs: 7,
    minCalibratedProbability: 0.52,
    maxUnder60Legs: 2,
  },
  bold: {
    id: 'bold',
    label: 'Risky',
    description: 'Longer combinations and higher variance selections.',
    maxLegs: 10,
    minCalibratedProbability: 0.42,
    maxUnder60Legs: 5,
  },
};

export function normalizeSlipRiskLevel(raw: unknown): SlipRiskLevel {
  const s = String(raw || '').toLowerCase().trim();
  if (s === 'bold' || s === 'risky' || s === 'high') return 'bold';
  if (s === 'balanced' || s === 'medium') return 'balanced';
  return 'safe';
}

export function getMaxLegsForTargetOdds(
  targetOdds: number,
  _override?: number,
  risk: SlipRiskLevel = 'safe'
): number {
  const cfg = SLIP_RISK_RULES[risk] || SLIP_RISK_RULES.safe;
  const odds = Math.max(1.1, Number(targetOdds) || 2.0);
  if (odds <= 2.0) return Math.min(cfg.maxLegs, 4);
  if (odds <= 4.0) return Math.min(cfg.maxLegs, 6);
  return cfg.maxLegs;
}

export function formatTargetOddsCeilingText(targetOdds: number): string {
  const odds = Math.max(1.1, Number(targetOdds) || 2.0);
  const roughImplied = Math.max(2, Math.min(90, Math.round((1 / odds) * 100)));
  return `At ${odds.toFixed(2)}x odds, fair hit chance is roughly ${roughImplied}% before margin`;
}

export function calculatePlanUpgradeQuote(input: {
  currentTier: PaidPlanId;
  targetTier: PaidPlanId;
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
  const nowMs = input.nowMs ?? Date.now();
  const basePriceNgn = TIER_RULES[input.targetTier].monthlyPriceNgn;
  const currentPriceNgn = TIER_RULES[input.currentTier].monthlyPriceNgn;
  const expMs = input.tierExpiresAt ? Date.parse(input.tierExpiresAt) : NaN;
  const remainingDays =
    Number.isFinite(expMs) && expMs > nowMs
      ? Math.min(PLAN_PERIOD_DAYS, (expMs - nowMs) / MS_PER_DAY)
      : 0;
  const remainingWholeDays = Math.ceil(remainingDays);
  const creditNgn = Math.round((remainingDays / PLAN_PERIOD_DAYS) * currentPriceNgn);
  const chargeNgn = Math.max(100, basePriceNgn - creditNgn);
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

export function getPaidRenewalBannerState(input: {
  entitlementStatus?: string | null;
  tier?: AccountTierId | string | null;
  storedTier?: AccountTierId | string | null;
  tierExpiresAt?: string | null;
  pendingTier?: string | null;
  cancelAtPeriodEnd?: boolean;
  isAdmin?: boolean;
  nowMs?: number;
}): {
  showBanner: boolean;
  showRenewalBanner?: boolean;
  showRenewButton?: boolean;
  tone?: 'red' | 'amber' | 'neutral';
  label?: string;
  kind: 'none' | 'expiring_soon' | 'expired' | 'cancelled' | 'downgrade_scheduled';
  daysRemaining: number | null;
  message: string;
} {
  if (input.isAdmin) {
    return {
      showBanner: false,
      showRenewalBanner: false,
      showRenewButton: false,
      tone: 'neutral',
      label: '',
      kind: 'none',
      daysRemaining: null,
      message: '',
    };
  }
  const stored = String(input.storedTier ?? input.tier ?? 'free').toLowerCase();
  if (!isPaidPlanId(stored)) {
    return {
      showBanner: false,
      showRenewalBanner: false,
      showRenewButton: false,
      tone: 'neutral',
      label: '',
      kind: 'none',
      daysRemaining: null,
      message: '',
    };
  }
  const nowMs = input.nowMs ?? Date.now();
  const expMs = input.tierExpiresAt ? Date.parse(input.tierExpiresAt) : NaN;
  if (!Number.isFinite(expMs)) {
    return {
      showBanner: false,
      showRenewalBanner: false,
      showRenewButton: false,
      tone: 'neutral',
      label: '',
      kind: 'none',
      daysRemaining: null,
      message: '',
    };
  }
  const daysRemaining = Math.ceil((expMs - nowMs) / MS_PER_DAY);
  if (expMs <= nowMs) {
    const message = `Your ${TIER_RULES[stored].name} plan has expired.`;
    return {
      showBanner: true,
      showRenewalBanner: true,
      showRenewButton: true,
      tone: 'red',
      label: message,
      kind: 'expired',
      daysRemaining: 0,
      message,
    };
  }
  if (input.pendingTier && isPaidPlanId(input.pendingTier)) {
    const message = `Switches to ${TIER_RULES[input.pendingTier].name} in ${daysRemaining} day${daysRemaining === 1 ? '' : 's'}.`;
    return {
      showBanner: true,
      showRenewalBanner: true,
      showRenewButton: false,
      tone: 'amber',
      label: message,
      kind: 'downgrade_scheduled',
      daysRemaining,
      message,
    };
  }
  if (input.cancelAtPeriodEnd) {
    const message = `Your ${TIER_RULES[stored].name} plan ends in ${daysRemaining} day${daysRemaining === 1 ? '' : 's'}.`;
    return {
      showBanner: true,
      showRenewalBanner: true,
      showRenewButton: true,
      tone: 'amber',
      label: message,
      kind: 'cancelled',
      daysRemaining,
      message,
    };
  }
  if (daysRemaining <= 5) {
    const message = `Your ${TIER_RULES[stored].name} plan renews manually in ${daysRemaining} day${daysRemaining === 1 ? '' : 's'}.`;
    return {
      showBanner: true,
      showRenewalBanner: true,
      showRenewButton: true,
      tone: 'amber',
      label: message,
      kind: 'expiring_soon',
      daysRemaining,
      message,
    };
  }
  return {
    showBanner: false,
    showRenewalBanner: false,
    showRenewButton: false,
    tone: 'neutral',
    label: '',
    kind: 'none',
    daysRemaining,
    message: '',
  };
}
