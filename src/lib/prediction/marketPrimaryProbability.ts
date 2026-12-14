/**
 * Market-primary probability presentation policy.
 *
 * Walk-forward verification across 61,538 live market observations (1X2, DC, O2.5, AH)
 * showed that de-margined pre-match bookmaker probabilities have a lower Brier score
 * than the model on every priced main family, and >= 5pp model-vs-market gaps do NOT
 * predict outcomes (actual hit rate matches market: -0.24pp CI [-0.89, +0.49] at >= +5pp;
 * -0.07pp CI [-0.73, +0.56] at <= -5pp).
 *
 * Therefore:
 *  - When a fresh stored bookmaker price exists (<= 3 hours old), the de-margined market
 *    probability is the headline probability, and the model figure is shown as
 *    "model second opinion".
 *  - The model adjusts the headline ONLY for market families with a proven OOS stacker
 *    improvement over the market (currently none: list read from artifact).
 *  - When no fresh price exists, the model probability is shown and labelled
 *    "model estimate, no market price".
 *  - All display labels avoid hyphens and underscores per no_hyphen_display.test.ts.
 */
import disagreementArtifact from './marketDisagreementArtifact.json';

export const FRESH_PRICE_MAX_AGE_MS = 3 * 60 * 60 * 1000; // 3 hours

export type ProbabilitySourceKind =
  | 'market_primary'
  | 'market_adjusted_by_stacker'
  | 'model_only_no_price';

export interface MarketPrimaryInput {
  marketCode: string;
  modelProbability: number;
  /** De-margined bookmaker implied probability (0..1), if available */
  demarginedMarketProbability?: number | null;
  /** Raw decimal bookmaker price (e.g. 1.16), used to derive raw implied if de-margined missing */
  bookmakerOdds?: number | null;
  /** Optional sibling odds for exact two-way / three-way de-vigging */
  allOutcomeOdds?: number[] | null;
  /** Timestamp when the stored bookmaker price was fetched */
  priceTimestampIso?: string | null;
  /** Optional explicit age override in milliseconds */
  priceAgeMs?: number | null;
  /** Reference "now" timestamp (defaults to Date.now()) */
  nowMs?: number;
  /** Optional stacked probability (only applied if family has proven OOS gain vs market) */
  stackerProbability?: number | null;
}

export interface MarketPrimaryResolution {
  source: ProbabilitySourceKind;
  headlineProbability: number;
  headlineLabel: string;
  secondaryProbability: number | null;
  secondaryLabel: string | null;
  modelProbability: number;
  marketProbability: number | null;
  rawImpliedProbability: number | null;
  estimatedMarginPct: number | null;
  priceIsFresh: boolean;
  priceAgeMinutes: number | null;
  /** modelProbability - marketProbability (positive = model higher than market) */
  disagreementGap: number | null;
  /** >= 5pp gap: strictly informational, NEVER changes tier or pick */
  hasNotableDisagreement: boolean;
  disagreementNote: string | null;
  backtestCaveat: string;
}

const PROVEN_FAMILIES = new Set<string>(
  (disagreementArtifact.provenStackerBeatsMarketFamilies as string[]) ?? []
);

const GAP_THRESHOLD = (disagreementArtifact.thresholdPp ?? 5) / 100;

export function resolveMarketFamilyKey(marketCode: string): string {
  const c = String(marketCode || '').toUpperCase();
  if (c.startsWith('TEAM_SHOTS_')) return 'TEAM_SHOTS';
  if (c.startsWith('SHOTS_')) return 'TOTAL_SHOTS';
  if (c.startsWith('TEAM_SOT_')) return 'TEAM_SOT';
  if (c.startsWith('SOT_')) return 'TOTAL_SOT';
  if (c.startsWith('CORNERS_')) return 'CORNERS';
  if (c.startsWith('CARDS_') || c.startsWith('BOOKINGS_')) return 'CARDS';
  if (c.startsWith('BTTS_')) return 'BTTS';
  if (c.startsWith('FH_') || c.startsWith('2H_') || c.startsWith('HSH_') || c.startsWith('GIBH_')) {
    return 'HALF_MARKETS';
  }
  if (c.startsWith('TEAM_GOALS_') || c.startsWith('ANY_TEAM_')) return 'TEAM_GOALS';
  if (c.startsWith('MULTI_GOALS') || c.startsWith('MG_')) return 'MULTI_GOALS';
  if (c.startsWith('AH_')) return 'AH';
  if (c.startsWith('DC_')) return 'DC';
  if (c.includes('O25') || c.includes('U25') || c.startsWith('TOTAL_GOALS_')) return 'O25';
  if (c.startsWith('1X2_')) return '1X2';
  return 'OTHER';
}

export function isModelOnlyMarketFamily(marketCode: string): boolean {
  const fam = resolveMarketFamilyKey(marketCode);
  return (
    fam === 'CORNERS' ||
    fam === 'CARDS' ||
    fam === 'TOTAL_SHOTS' ||
    fam === 'TEAM_SHOTS' ||
    fam === 'TOTAL_SOT' ||
    fam === 'TEAM_SOT' ||
    fam === 'BTTS' ||
    fam === 'HALF_MARKETS' ||
    fam === 'TEAM_GOALS' ||
    fam === 'MULTI_GOALS'
  );
}

/**
 * Estimates de-margined probability from either full outcome odds (exact proportional devig)
 * or a single decimal price (removing standard 5% main-market overround as fallback).
 */
export function demarginOdds(
  decimalOdds: number,
  allOutcomeOdds?: number[] | null
): { demargined: number; rawImplied: number; marginPct: number } {
  const rawImplied = 1 / Math.max(1.01, decimalOdds);
  if (Array.isArray(allOutcomeOdds) && allOutcomeOdds.length >= 2) {
    const valid = allOutcomeOdds.filter((o) => Number.isFinite(o) && o > 1.01);
    if (valid.length >= 2) {
      const overround = valid.reduce((s, o) => s + 1 / o, 0);
      if (overround > 1.0) {
        return {
          demargined: Math.min(0.99, Math.max(0.01, rawImplied / overround)),
          rawImplied,
          marginPct: Number(((overround - 1) * 100).toFixed(2)),
        };
      }
    }
  }
  // Single price without opposing leg: approximate typical 4.5% bookmaker margin cleanly
  const assumedOverround = 1.045;
  return {
    demargined: Math.min(0.99, Math.max(0.01, rawImplied / assumedOverround)),
    rawImplied,
    marginPct: Number(((assumedOverround - 1) * 100).toFixed(2)),
  };
}

export function resolveMarketPrimaryProbability(
  input: MarketPrimaryInput
): MarketPrimaryResolution {
  const clampP = (p: number) => Math.max(0.01, Math.min(0.99, p));
  const modelP = clampP(input.modelProbability);
  const nowMs = input.nowMs ?? Date.now();

  let priceAgeMs: number | null = null;
  if (typeof input.priceAgeMs === 'number' && Number.isFinite(input.priceAgeMs) && input.priceAgeMs >= 0) {
    priceAgeMs = input.priceAgeMs;
  } else if (input.priceTimestampIso) {
    const parsed = Date.parse(input.priceTimestampIso);
    if (Number.isFinite(parsed)) {
      priceAgeMs = Math.max(0, nowMs - parsed);
    }
  }

  const hasValidOdds = typeof input.bookmakerOdds === 'number' && Number.isFinite(input.bookmakerOdds) && input.bookmakerOdds > 1.01;
  const hasExplicitMarketP =
    typeof input.demarginedMarketProbability === 'number' &&
    Number.isFinite(input.demarginedMarketProbability) &&
    input.demarginedMarketProbability > 0.01 &&
    input.demarginedMarketProbability < 0.99;

  // When a live price is provided without a timestamp (e.g. user-entered slip scanner odds), treat as fresh.
  // When a stored timestamp IS present, strictly enforce <= 3 hours.
  const priceIsFresh =
    (hasValidOdds || hasExplicitMarketP) &&
    (priceAgeMs === null || priceAgeMs <= FRESH_PRICE_MAX_AGE_MS);

  let marketP: number | null = null;
  let rawImplied: number | null = null;
  let marginPct: number | null = null;

  if (hasValidOdds) {
    const dv = demarginOdds(input.bookmakerOdds!, input.allOutcomeOdds);
    rawImplied = Number(dv.rawImplied.toFixed(4));
    marginPct = dv.marginPct;
    marketP = hasExplicitMarketP
      ? Number(clampP(input.demarginedMarketProbability!).toFixed(4))
      : Number(dv.demargined.toFixed(4));
  } else if (hasExplicitMarketP) {
    marketP = Number(clampP(input.demarginedMarketProbability!).toFixed(4));
  }

  const family = resolveMarketFamilyKey(input.marketCode);
  const backtestCaveat =
    'Backtest caveat: historical tests showed bookmaker odds had a lower Brier score than the model on main markets.';

  if (priceIsFresh && marketP !== null) {
    const gap = Number((modelP - marketP).toFixed(4));
    const hasNotableDisagreement = Math.abs(gap) >= GAP_THRESHOLD;
    const gapPp = Math.abs(gap * 100).toFixed(1);
    const directionWord = gap >= 0 ? 'above' : 'below';
    const disagreementNote = hasNotableDisagreement
      ? `Model second opinion is ${gapPp}pp ${directionWord} the market (${(modelP * 100).toFixed(1)}% vs ${(marketP * 100).toFixed(1)}%). Shown for information only because past gaps did not beat the market.`
      : null;

    if (
      PROVEN_FAMILIES.has(family) &&
      typeof input.stackerProbability === 'number' &&
      Number.isFinite(input.stackerProbability)
    ) {
      return {
        source: 'market_adjusted_by_stacker',
        headlineProbability: Number(clampP(input.stackerProbability).toFixed(4)),
        headlineLabel: 'Market adjusted by stacker',
        secondaryProbability: Number(modelP.toFixed(4)),
        secondaryLabel: 'Model second opinion',
        modelProbability: Number(modelP.toFixed(4)),
        marketProbability: marketP,
        rawImpliedProbability: rawImplied,
        estimatedMarginPct: marginPct,
        priceIsFresh: true,
        priceAgeMinutes: priceAgeMs !== null ? Math.round(priceAgeMs / 60000) : null,
        disagreementGap: gap,
        hasNotableDisagreement,
        disagreementNote,
        backtestCaveat,
      };
    }

    return {
      source: 'market_primary',
      headlineProbability: marketP,
      headlineLabel: 'Market probability (margin removed)',
      secondaryProbability: Number(modelP.toFixed(4)),
      secondaryLabel: 'Model second opinion',
      modelProbability: Number(modelP.toFixed(4)),
      marketProbability: marketP,
      rawImpliedProbability: rawImplied,
      estimatedMarginPct: marginPct,
      priceIsFresh: true,
      priceAgeMinutes: priceAgeMs !== null ? Math.round(priceAgeMs / 60000) : null,
      disagreementGap: gap,
      hasNotableDisagreement,
      disagreementNote,
      backtestCaveat,
    };
  }

  return {
    source: 'model_only_no_price',
    headlineProbability: Number(modelP.toFixed(4)),
    headlineLabel: 'Model estimate, no market price',
    secondaryProbability: marketP,
    secondaryLabel: marketP !== null ? 'Stale market price (over 3 hours old)' : null,
    modelProbability: Number(modelP.toFixed(4)),
    marketProbability: marketP,
    rawImpliedProbability: rawImplied,
    estimatedMarginPct: marginPct,
    priceIsFresh: false,
    priceAgeMinutes: priceAgeMs !== null ? Math.round(priceAgeMs / 60000) : null,
    disagreementGap: marketP !== null ? Number((modelP - marketP).toFixed(4)) : null,
    hasNotableDisagreement: false,
    disagreementNote: null,
    backtestCaveat,
  };
}

/**
 * Formats a plain-language short-price risk/reward verdict for a slip scanner leg
 * based on market probability (NOT model < break-even).
 * Zero hyphens and zero underscores in returned strings.
 */
export function buildMarketAwareSlipLegVerdict(params: {
  slipOdds: number | null;
  modelProbability: number;
  demarginedMarketProbability?: number | null;
  allOutcomeOdds?: number[] | null;
  priceIsStale?: boolean;
  isCorrelated?: boolean;
  totalSlipLegs?: number;
  alreadyStarted?: boolean;
  isThinHistory?: boolean;
}): {
  verdict: 'KEEP' | 'CHANGE' | 'REMOVE';
  verdictLabel: string;
  headlineProbability: number;
  marketImpliedRawPct: number | null;
  marketDemarginedPct: number | null;
  modelSecondOpinionPct: number;
  riskToRewardMultiple: number | null;
  shortReason: string;
  flags: string[];
} {
  const modelPct = Math.round(params.modelProbability * 1000) / 10;
  const flags: string[] = [];

  if (params.alreadyStarted) {
    return {
      verdict: 'REMOVE',
      verdictLabel: 'Remove',
      headlineProbability: params.demarginedMarketProbability ?? params.modelProbability,
      marketImpliedRawPct: params.slipOdds ? Math.round((1 / params.slipOdds) * 1000) / 10 : null,
      marketDemarginedPct: params.demarginedMarketProbability ? Math.round(params.demarginedMarketProbability * 1000) / 10 : null,
      modelSecondOpinionPct: modelPct,
      riskToRewardMultiple: null,
      shortReason: 'Match already started or finished.',
      flags: ['started'],
    };
  }

  if (params.slipOdds !== null && Number.isFinite(params.slipOdds) && params.slipOdds > 1.01) {
    const odds = params.slipOdds;
    const dv = demarginOdds(odds, params.allOutcomeOdds);
    const marketP = params.demarginedMarketProbability ?? dv.demargined;
    const rawPct = Math.round(dv.rawImplied * 100);
    const demarginedPct = Math.round(marketP * 1000) / 10;
    const profitPerUnit = odds - 1;
    const riskToReward = profitPerUnit > 0 ? 1 / profitPerUnit : 99;
    const roundedMultiple = Math.max(1, Math.round(riskToReward));
    const gapPp = (params.modelProbability - marketP) * 100;

    if (params.priceIsStale) flags.push('stale price');
    if (params.isCorrelated) flags.push('correlated leg');
    if (odds <= 1.20) flags.push('very short price');
    else if (odds <= 1.35) flags.push('short price');
    if (dv.marginPct >= 6) flags.push('high margin');
    if ((params.totalSlipLegs ?? 1) >= 5) flags.push('many legs');
    if (Math.abs(gapPp) >= 5) flags.push('model disagrees');

    const modelNote = `Model second opinion ${modelPct.toFixed(0)}%.`;

    if (odds <= 1.20) {
      const timesWord =
        roundedMultiple === 1 ? 'once' : `${roundedMultiple} times`;
      return {
        verdict: 'CHANGE',
        verdictLabel: 'Short price',
        headlineProbability: marketP,
        marketImpliedRawPct: rawPct,
        marketDemarginedPct: demarginedPct,
        modelSecondOpinionPct: modelPct,
        riskToRewardMultiple: Number(riskToReward.toFixed(2)),
        shortReason: `Priced at ${odds.toFixed(2)} (market ${rawPct}%, margin removed ${demarginedPct.toFixed(0)}%). Very short price: a loss costs ${timesWord} what a win pays. ${modelNote}`,
        flags,
      };
    }

    if (params.isCorrelated) {
      return {
        verdict: 'CHANGE',
        verdictLabel: 'Risky',
        headlineProbability: marketP,
        marketImpliedRawPct: rawPct,
        marketDemarginedPct: demarginedPct,
        modelSecondOpinionPct: modelPct,
        riskToRewardMultiple: Number(riskToReward.toFixed(2)),
        shortReason: `Priced at ${odds.toFixed(2)} (market ${rawPct}%). Correlated with another leg on this slip. ${modelNote}`,
        flags,
      };
    }

    if (params.priceIsStale) {
      return {
        verdict: 'CHANGE',
        verdictLabel: 'Stale data',
        headlineProbability: marketP,
        marketImpliedRawPct: rawPct,
        marketDemarginedPct: demarginedPct,
        modelSecondOpinionPct: modelPct,
        riskToRewardMultiple: Number(riskToReward.toFixed(2)),
        shortReason: `Priced at ${odds.toFixed(2)} (market ${rawPct}%). Stored odds are over 3 hours old; recheck before placing. ${modelNote}`,
        flags,
      };
    }

    if (odds <= 1.35) {
      return {
        verdict: 'KEEP',
        verdictLabel: 'Keep',
        headlineProbability: marketP,
        marketImpliedRawPct: rawPct,
        marketDemarginedPct: demarginedPct,
        modelSecondOpinionPct: modelPct,
        riskToRewardMultiple: Number(riskToReward.toFixed(2)),
        shortReason: `Priced at ${odds.toFixed(2)} (market ${rawPct}%, margin removed ${demarginedPct.toFixed(0)}%). Thin reward: a loss costs ${roundedMultiple} times what a win pays. ${modelNote}`,
        flags,
      };
    }

    if (marketP < 0.35) {
      return {
        verdict: 'REMOVE',
        verdictLabel: 'Remove',
        headlineProbability: marketP,
        marketImpliedRawPct: rawPct,
        marketDemarginedPct: demarginedPct,
        modelSecondOpinionPct: modelPct,
        riskToRewardMultiple: Number(riskToReward.toFixed(2)),
        shortReason: `Priced at ${odds.toFixed(2)} (market ${rawPct}%). Longshot odds drag down total slip hit chance. ${modelNote}`,
        flags: [...flags, 'low market hit chance'],
      };
    }

    const disagreeClause =
      Math.abs(gapPp) >= 5
        ? ` Note: model second opinion is ${Math.abs(gapPp).toFixed(0)}pp ${gapPp > 0 ? 'above' : 'below'} market (${modelPct.toFixed(0)}%, info only).`
        : ` ${modelNote}`;

    const legsClause =
      (params.totalSlipLegs ?? 1) >= 5
        ? ` Combined slip has ${params.totalSlipLegs} legs, reducing total hit chance.`
        : '';

    return {
      verdict: 'KEEP',
      verdictLabel: 'Keep',
      headlineProbability: marketP,
      marketImpliedRawPct: rawPct,
      marketDemarginedPct: demarginedPct,
      modelSecondOpinionPct: modelPct,
      riskToRewardMultiple: Number(riskToReward.toFixed(2)),
      shortReason: `Priced at ${odds.toFixed(2)} (market ${rawPct}%, margin removed ${demarginedPct.toFixed(0)}%).${disagreeClause}${legsClause}`,
      flags,
    };
  }

  // No bookmaker price available: fall back to model probability clearly labelled
  if (params.isThinHistory) {
    return {
      verdict: 'CHANGE',
      verdictLabel: 'Thin data',
      headlineProbability: params.modelProbability,
      marketImpliedRawPct: null,
      marketDemarginedPct: null,
      modelSecondOpinionPct: modelPct,
      riskToRewardMultiple: null,
      shortReason: `Model estimate ${modelPct.toFixed(0)}%, no market price. Limited recent match history.`,
      flags: ['no market price', 'thin history'],
    };
  }

  return {
    verdict: params.modelProbability >= 0.55 ? 'KEEP' : 'REMOVE',
    verdictLabel: params.modelProbability >= 0.55 ? 'Keep' : 'Remove',
    headlineProbability: params.modelProbability,
    marketImpliedRawPct: null,
    marketDemarginedPct: null,
    modelSecondOpinionPct: modelPct,
    riskToRewardMultiple: null,
    shortReason: `Model estimate ${modelPct.toFixed(0)}%, no market price.`,
    flags: ['no market price'],
  };
}
