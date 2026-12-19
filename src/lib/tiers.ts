export type AccountTierId = 'free' | 'pro' | 'premium';
export type MarketFinderTierId = 'free' | 'basic' | 'pro' | 'premium';
export type SlipBuildStyle = 'safe' | 'safest' | 'balanced' | 'bold' | string;
export type SlipRiskLevel = 'safe' | 'balanced' | 'bold' | string;

export const MS_PER_DAY = 24 * 60 * 60 * 1000;
export const TRIAL_DAYS = 7;
export const PLAN_PERIOD_DAYS = 30;
export const TRIAL_TIER: AccountTierId = 'pro';
export const FREE_DAILY_SUMMARY_LIMIT = 3;

export const TIER_ORDER: readonly AccountTierId[] = ['free', 'pro', 'premium'] as const;

export interface TierRuleConfig {
  id: AccountTierId;
  name: string;
  label: string;
  badge?: string;
  billingLabel: string;
  summary: string;
  periodDays: number;
  monthlyPriceNgn: number;
  amountKobo: number;
  monthlyPriceLabel: string;
  tagline: string;
  features: string[];
  dailySlipBuilds: number | null;
  dailySlipScans: number | null;
  dailySummaries: number | null;
  dailySummaryLimit: number | null;
  modelDriversVisible: boolean;
  alternatePicksVisible: number;
  apiWorkflowAccess: boolean;
}

export const TIER_RULES: Record<AccountTierId, TierRuleConfig> = {
  free: {
    id: 'free',
    name: 'Free',
    label: 'Free',
    badge: 'Expired trial',
    billingLabel: 'Free',
    summary: 'Limited preview after trial expiry.',
    periodDays: PLAN_PERIOD_DAYS,
    monthlyPriceNgn: 0,
    amountKobo: 0,
    monthlyPriceLabel: '₦0',
    tagline: 'Limited preview after trial expiry.',
    features: [
      'Up to 3 daily match summaries',
      'Public record overview',
    ],
    dailySlipBuilds: 0,
    dailySlipScans: 0,
    dailySummaries: FREE_DAILY_SUMMARY_LIMIT,
    dailySummaryLimit: FREE_DAILY_SUMMARY_LIMIT,
    modelDriversVisible: false,
    alternatePicksVisible: 0,
    apiWorkflowAccess: false,
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    label: 'Pro',
    badge: 'Most popular',
    billingLabel: '₦5,000 / 30 days',
    summary: 'Full calibrated football & basketball projections.',
    periodDays: PLAN_PERIOD_DAYS,
    monthlyPriceNgn: 5000,
    amountKobo: 5000 * 100,
    monthlyPriceLabel: '₦5,000/mo',
    tagline: 'Full calibrated football & basketball projections.',
    features: [
      'All football & basketball match predictions',
      'Market Finder top picks & filters',
      '5 daily Slip Builder runs',
      '3 daily Slip Scanner analyses',
    ],
    dailySlipBuilds: 5,
    dailySlipScans: 3,
    dailySummaries: null,
    dailySummaryLimit: null,
    modelDriversVisible: true,
    alternatePicksVisible: 3,
    apiWorkflowAccess: false,
  },
  premium: {
    id: 'premium',
    name: 'Premium',
    label: 'Premium',
    badge: 'Full access',
    billingLabel: '₦12,000 / 30 days',
    summary: 'Unlimited research power and full multi-market tooling.',
    periodDays: PLAN_PERIOD_DAYS,
    monthlyPriceNgn: 12000,
    amountKobo: 12000 * 100,
    monthlyPriceLabel: '₦12,000/mo',
    tagline: 'Unlimited research power and full multi-market tooling.',
    features: [
      'Everything in Pro',
      'Unlimited Slip Builder & Slip Scanner',
      'All alternate market views & deep audits',
      'Priority support & early model views',
    ],
    dailySlipBuilds: null,
    dailySlipScans: null,
    dailySummaries: null,
    dailySummaryLimit: null,
    modelDriversVisible: true,
    alternatePicksVisible: 10,
    apiWorkflowAccess: true,
  },
};

export const ADMIN_OVERRIDE_RULE = {
  label: 'Admin Override',
  description: 'Full unrestricted access bypassing plan expiry and daily limits.',
  tier: 'premium' as AccountTierId,
  effectiveTier: 'premium' as AccountTierId,
  bypassQuotas: true,
  neverExpires: true,
};

export function formatNaira(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return `₦${safe.toLocaleString('en-NG')}`;
}

export function formatMonthlyPrice(tier: AccountTierId | string): string {
  const key = String(tier || 'free').toLowerCase() as AccountTierId;
  if (key === 'pro') return `${formatNaira(TIER_RULES.pro.monthlyPriceNgn)}/month`;
  if (key === 'premium') return `${formatNaira(TIER_RULES.premium.monthlyPriceNgn)}/month`;
  return 'Free';
}

export const SLIP_BUILDER_GLOBAL_BOUNDS = {
  minLegs: 2,
  maxLegs: 10,
  minLegOdds: 1.15,
  targetToleranceRatio: 0.25,
  minTargetOdds: 1.5,
  maxTargetOdds: 25.0,
  maxPriceAgeMinutes: 180,
  ultraShortOddsThreshold: 1.15,
  maxSameLeagueLegs: 3,
  minCalibratedProbability: 0.3,
};

export const BOLD_LEG_CONFIG = {
  minOdds: 1.35,
  maxOdds: 3.5,
  minProbability: 0.35,
  maxProbability: 0.72,
  minCalibratedProbability: 0.35,
  maxCalibratedProbability: 0.72,
  maxBoldLegsPerSlip: 2,
  maxAddedBoldLegs: 2,
};

export const SLIP_RISK_RULES: Record<'safe' | 'balanced' | 'bold', {
  label: string;
  description: string;
  minLegOdds: number;
  maxLegOdds: number;
  minLegProbability: number;
  minCalibratedProbability: number;
  maxLegs: number;
  maxUnder60Legs: number;
  targetMinOdds: number;
  targetMaxOdds: number;
  allowUltraShort: boolean;
}> = {
  safe: {
    label: 'Lower risk',
    description: 'Higher-probability legs with tighter variance.',
    minLegOdds: 1.2,
    maxLegOdds: 1.75,
    minLegProbability: 0.62,
    minCalibratedProbability: 0.62,
    maxLegs: 4,
    maxUnder60Legs: 0,
    targetMinOdds: 1.6,
    targetMaxOdds: 4.0,
    allowUltraShort: false,
  },
  balanced: {
    label: 'Balanced',
    description: 'Mix of steady favorites and calibrated value lines.',
    minLegOdds: 1.25,
    maxLegOdds: 2.25,
    minLegProbability: 0.5,
    minCalibratedProbability: 0.5,
    maxLegs: 6,
    maxUnder60Legs: 2,
    targetMinOdds: 2.0,
    targetMaxOdds: 8.0,
    allowUltraShort: false,
  },
  bold: {
    label: 'Risky',
    description: 'Wider odds range targeting higher combined returns.',
    minLegOdds: 1.3,
    maxLegOdds: 3.5,
    minLegProbability: 0.38,
    minCalibratedProbability: 0.38,
    maxLegs: 10,
    maxUnder60Legs: 5,
    targetMinOdds: 3.0,
    targetMaxOdds: 25.0,
    allowUltraShort: false,
  },
};

export function normalizeSlipRiskLevel(raw: unknown): 'safe' | 'balanced' | 'bold' {
  const s = String(raw || '').toLowerCase();
  if (s === 'bold' || s === 'high' || s === 'risky') return 'bold';
  if (s === 'balanced' || s === 'medium') return 'balanced';
  return 'safe';
}

export const SLIP_SCANNER_CONFIG = {
  maxImageBytes: 6 * 1024 * 1024,
  maxImageBytesClient: 6 * 1024 * 1024,
  maxImageBytesServer: 10 * 1024 * 1024,
  maxLegsPerSlip: 20,
  allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
};

export const SLIP_SCANNER_STAGE2_CONFIG = {
  maxAlternativesPerLeg: 3,
  maxSuggestedSlips: 3,
  minOddsImprovementRatio: 1.0,
  maxPriceAgeMinutes: 180,
  minProbability: 0.45,
  keepMinProbability: 0.58,
  keepMinLift: 0.0,
  changeMinAltLift: 0.02,
  staleMaxDays: 14,
  minHistoryMatches: 5,
  highAbstentionRatio: 0.5,
};

export interface MarketFinderTierPolicy {
  tier: MarketFinderTierId;
  isAdmin: boolean;
  allowedFamilies: string[] | 'ALL';
  maxRows: number;
  maxPerLeague: number;
  canExport: boolean;
  canAddToSlip: boolean;
  showModelBreakdown: boolean;
  showExcluded: boolean;
  showPrices: boolean;
  showBestOdds: boolean;
  showAlternatives: boolean;
  showOneLineWhy: boolean;
  showScorecard: boolean;
}

export function getMarketFinderTierPolicy(
  tier?: string | null,
  isAdmin: boolean = false
): MarketFinderTierPolicy {
  if (isAdmin || tier === 'premium') {
    return {
      tier: 'premium',
      isAdmin: Boolean(isAdmin),
      allowedFamilies: 'ALL',
      maxRows: 200,
      maxPerLeague: 50,
      canExport: true,
      canAddToSlip: true,
      showModelBreakdown: true,
      showExcluded: true,
      showPrices: true,
      showBestOdds: true,
      showAlternatives: true,
      showOneLineWhy: true,
      showScorecard: true,
    };
  }
  if (tier === 'pro') {
    return {
      tier: 'pro',
      isAdmin: false,
      allowedFamilies: 'ALL',
      maxRows: 100,
      maxPerLeague: 25,
      canExport: false,
      canAddToSlip: true,
      showModelBreakdown: true,
      showExcluded: true,
      showPrices: true,
      showBestOdds: true,
      showAlternatives: true,
      showOneLineWhy: true,
      showScorecard: true,
    };
  }
  if (tier === 'basic') {
    return {
      tier: 'basic',
      isAdmin: false,
      allowedFamilies: ['goals', 'results'],
      maxRows: 25,
      maxPerLeague: 10,
      canExport: false,
      canAddToSlip: false,
      showModelBreakdown: false,
      showExcluded: false,
      showPrices: true,
      showBestOdds: false,
      showAlternatives: false,
      showOneLineWhy: true,
      showScorecard: false,
    };
  }
  return {
    tier: 'free',
    isAdmin: false,
    allowedFamilies: ['goals'],
    maxRows: 10,
    maxPerLeague: 3,
    canExport: false,
    canAddToSlip: false,
    showModelBreakdown: false,
    showExcluded: false,
    showPrices: false,
    showBestOdds: false,
    showAlternatives: false,
    showOneLineWhy: false,
    showScorecard: false,
  };
}

export function getSlipBuilderTierPolicy(tier?: string | null, isAdmin: boolean = false) {
  if (isAdmin || tier === 'premium') {
    return {
      tier: 'premium' as AccountTierId,
      isAdmin: Boolean(isAdmin),
      dailyBuildLimit: null as number | null,
      maxLegs: 10,
      maxTargetOdds: 25,
      allowedStyles: ['safe', 'balanced', 'bold'] as SlipBuildStyle[],
      bestPriceComparison: true,
    };
  }
  if (tier === 'pro') {
    return {
      tier: 'pro' as AccountTierId,
      isAdmin: false,
      dailyBuildLimit: 5,
      maxLegs: 6,
      maxTargetOdds: 12,
      allowedStyles: ['safe', 'balanced', 'bold'] as SlipBuildStyle[],
      bestPriceComparison: false,
    };
  }
  return {
    tier: 'free' as AccountTierId,
    isAdmin: false,
    dailyBuildLimit: 0,
    maxLegs: 0,
    maxTargetOdds: 0,
    allowedStyles: [] as SlipBuildStyle[],
    bestPriceComparison: false,
  };
}

export function getSlipScannerTierPolicy(tier?: string | null, isAdmin: boolean = false) {
  if (isAdmin || tier === 'premium') {
    return {
      tier: 'premium' as AccountTierId,
      isAdmin: Boolean(isAdmin),
      enabled: true,
      dailyScanLimit: null as number | null,
    };
  }
  if (tier === 'pro') {
    return {
      tier: 'pro' as AccountTierId,
      isAdmin: false,
      enabled: true,
      dailyScanLimit: 3,
    };
  }
  return {
    tier: 'free' as AccountTierId,
    isAdmin: false,
    enabled: false,
    dailyScanLimit: 0,
  };
}

export function getMaxLegsForTargetOdds(
  targetOdds: number,
  minLegOddsOrStyle?: number | string,
  targetToleranceRatio?: number | string
): number {
  void targetToleranceRatio;
  if (typeof minLegOddsOrStyle === 'string') {
    const risk = normalizeSlipRiskLevel(minLegOddsOrStyle);
    return SLIP_RISK_RULES[risk].maxLegs;
  }
  if (
    typeof minLegOddsOrStyle === 'number' &&
    minLegOddsOrStyle > 1.05 &&
    Number.isFinite(targetOdds) &&
    targetOdds > 1.05
  ) {
    const computed = Math.ceil(Math.log(targetOdds * 1.15) / Math.log(minLegOddsOrStyle));
    return Math.max(2, Math.min(10, computed));
  }
  if (!Number.isFinite(targetOdds) || targetOdds <= 2) return 3;
  if (targetOdds <= 4) return 4;
  if (targetOdds <= 8) return 6;
  return 10;
}

export function getTargetOddsCeilingPct(targetOdds: number, _mode?: string): number {
  void _mode;
  if (!Number.isFinite(targetOdds) || targetOdds <= 2) return 20;
  if (targetOdds <= 5) return 25;
  return 35;
}

export function formatTargetOddsCeilingText(targetOdds: number, mode?: string): string {
  const pct = getTargetOddsCeilingPct(targetOdds, mode);
  const ceiling = (targetOdds * (1 + pct / 100)).toFixed(2);
  return `Up to ${ceiling} (+${pct}%)`;
}

export function calculateProToPremiumUpgradeQuote(
  tierExpiresAtOrInput: string | null | undefined | { tierExpiresAt?: string | null; nowMs?: number },
  maybeNowMs: number = Date.now()
) {
  let rawExpires: string | null | undefined = null;
  let nowMs = maybeNowMs;
  if (typeof tierExpiresAtOrInput === 'string') {
    rawExpires = tierExpiresAtOrInput;
  } else if (tierExpiresAtOrInput && typeof tierExpiresAtOrInput === 'object') {
    rawExpires = tierExpiresAtOrInput.tierExpiresAt;
    nowMs = tierExpiresAtOrInput.nowMs ?? Date.now();
  }

  const proMonthly = TIER_RULES.pro.monthlyPriceNgn;
  const premiumMonthly = TIER_RULES.premium.monthlyPriceNgn;
  const expiresMs = typeof rawExpires === 'string' ? Date.parse(rawExpires) : NaN;
  const remainingMs = Number.isFinite(expiresMs) ? Math.max(0, expiresMs - nowMs) : 0;
  const remainingDays = Math.min(PLAN_PERIOD_DAYS, remainingMs / MS_PER_DAY);
  const creditNgn = Math.round((remainingDays / PLAN_PERIOD_DAYS) * proMonthly);
  const chargeNgn = Math.max(0, premiumMonthly - creditNgn);
  const newExpiryIso = new Date(
    (Number.isFinite(expiresMs) && expiresMs > nowMs ? expiresMs : nowMs) +
      PLAN_PERIOD_DAYS * MS_PER_DAY
  ).toISOString();

  return {
    basePriceNgn: premiumMonthly,
    fullPriceNgn: premiumMonthly,
    proCreditNgn: creditNgn,
    creditNgn,
    chargeNgn,
    chargeKobo: chargeNgn * 100,
    amountDueNgn: chargeNgn,
    amountDueKobo: chargeNgn * 100,
    remainingDays,
    remainingWholeDays: Math.ceil(remainingDays),
    newExpiryIso,
  };
}

export function getTrialBannerState(input: {
  entitlementStatus?: string;
  trialDaysRemaining?: number;
  isAdmin?: boolean;
}) {
  if (input.isAdmin || (input.entitlementStatus !== 'trial' && input.entitlementStatus !== 'expired')) {
    return {
      visible: false,
      show: false,
      tone: 'normal' as const,
      urgency: 'none' as const,
      daysRemaining: 0,
      isReminderDay: false,
      reminderStage: null as 'day5' | 'day7' | 'expired' | null,
      label: '',
      message: '',
    };
  }
  if (input.entitlementStatus === 'expired') {
    return {
      visible: true,
      show: true,
      tone: 'red' as const,
      urgency: 'urgent' as const,
      daysRemaining: 0,
      isReminderDay: true,
      reminderStage: 'expired' as const,
      label: 'Your free trial has ended',
      message: 'Your free trial has ended.',
    };
  }
  const days = Math.max(0, Math.floor(input.trialDaysRemaining ?? 0));
  const tone: 'normal' | 'amber' | 'red' = days <= 1 ? 'red' : days <= 2 ? 'amber' : 'normal';
  const urgency: 'info' | 'warning' | 'urgent' = days <= 1 ? 'urgent' : days <= 3 ? 'warning' : 'info';
  const reminderStage: 'day5' | 'day7' | null = days <= 1 ? 'day7' : days <= 2 ? 'day5' : null;
  const label =
    days <= 1 ? 'Last day of your free trial' : `${days} days left on your free trial`;
  return {
    visible: true,
    show: true,
    tone,
    urgency,
    daysRemaining: days,
    isReminderDay: Boolean(reminderStage),
    reminderStage,
    label,
    message: label,
  };
}

export function getPaidRenewalBannerState(input: {
  entitlementStatus?: string;
  tier?: string;
  tierExpiresAt?: string | null;
  cancelAtPeriodEnd?: boolean;
  isAdmin?: boolean;
  nowMs?: number;
}) {
  if (input.isAdmin || input.entitlementStatus !== 'paid' || !input.tierExpiresAt) {
    return {
      show: false,
      showRenewalBanner: false,
      showRenewButton: false,
      tone: 'amber' as const,
      daysRemaining: 0,
      urgent: false,
      label: '',
      message: '',
    };
  }
  const nowMs = input.nowMs ?? Date.now();
  const expiresMs = Date.parse(input.tierExpiresAt);
  if (!Number.isFinite(expiresMs) || expiresMs <= nowMs) {
    return {
      show: false,
      showRenewalBanner: false,
      showRenewButton: true,
      tone: 'red' as const,
      daysRemaining: 0,
      urgent: true,
      label: '',
      message: '',
    };
  }
  const daysRemaining = Math.ceil((expiresMs - nowMs) / MS_PER_DAY);
  const show = daysRemaining <= 5 || Boolean(input.cancelAtPeriodEnd);
  const tone: 'amber' | 'red' = daysRemaining <= 2 ? 'red' : 'amber';
  const label = input.cancelAtPeriodEnd
    ? `Plan access ends in ${daysRemaining} day${daysRemaining === 1 ? '' : 's'}`
    : `Renew within ${daysRemaining} day${daysRemaining === 1 ? '' : 's'} to avoid interruption`;
  return {
    show,
    showRenewalBanner: show,
    showRenewButton: show,
    tone,
    daysRemaining,
    urgent: daysRemaining <= 2,
    label,
    message: label,
  };
}
