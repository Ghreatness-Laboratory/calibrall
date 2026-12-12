import type { ConfidenceTier } from '@/types';
import artifactJson from './bothTeamsCardsArtifact.json';
import { getCanonicalLeagueKey, getLeagueCalibratedConfig } from './calibratedParams';
import { negBinomialProb } from './math';

export const BOTH_TEAMS_CARDS_MARKET_YES = 'CARDS_BOTH_TEAMS_YES';
export const BOTH_TEAMS_CARDS_MARKET_NO = 'CARDS_BOTH_TEAMS_NO';
export const BOTH_TEAMS_CARDS_LABEL = 'Both teams to receive a card';
export const BOTH_TEAMS_CARDS_PLAIN_ENGLISH = 'Each team is shown at least one yellow or red card.';

/**
 * Staged shadow gate: ships strictly in shadow mode until >= 40 settled paired shadow picks
 * pass the walk-forward promotion rule (95% bootstrap CI > 0) and live promotion is enabled.
 */
export const BOTH_TEAMS_CARDS_SHADOW_ONLY = true;

export interface BothTeamsCardsReliabilityBand {
  band: string;
  n: number;
  meanPredicted: number;
  actualRate: number;
  calibrationGap: number;
}

export interface BothTeamsCardsLeagueArtifact {
  league: string;
  leagueGroup: string;
  totalMatches: number;
  voidMissingCards: number;
  validMatches: number;
  bothCardsHits: number;
  baseRate: number;
  avgTotalCards: number;
  oosN: number;
  oosBaseRate: number;
  oosBrier: number;
  oosBaseBrier: number;
  oosBss: number;
  oosBssCiLo: number;
  oosBssCiHi: number;
  oosLogLoss: number;
  oosBaseLogLoss: number;
  oosLlGain: number;
}

export interface BothTeamsCardsArtifact {
  generatedAt: string;
  marketLabel: string;
  plainEnglishLine: string;
  dataAudit: {
    totalFinishedMatches: number;
    voidedMissingCardData: number;
    validCardMatches: number;
    overallBaseRate: number;
    fitMatches: number;
    oosMatches: number;
    fitDateRange: string[];
    oosDateRange: string[];
  };
  modelParams: {
    useRefereeAdjustment: boolean;
    correlationC0: number;
    correlationC1: number;
    plattA: number;
    plattB: number;
  };
  oosOverall: {
    unadjusted: {
      n: number;
      modelBrier: number;
      baseBrier: number;
      bss: number;
      bssCiLo: number;
      bssCiHi: number;
      modelLogLoss: number;
      baseLogLoss: number;
      llGain: number;
      llGainCiLo: number;
      llGainCiHi: number;
    };
    correlationOnly: {
      n: number;
      modelBrier: number;
      baseBrier: number;
      bss: number;
      bssCiLo: number;
      bssCiHi: number;
      modelLogLoss: number;
      baseLogLoss: number;
      llGain: number;
      llGainCiLo: number;
      llGainCiHi: number;
    };
    correlationPlusPlatt: {
      n: number;
      modelBrier: number;
      baseBrier: number;
      bss: number;
      bssCiLo: number;
      bssCiHi: number;
      modelLogLoss: number;
      baseLogLoss: number;
      llGain: number;
      llGainCiLo: number;
      llGainCiHi: number;
    };
  };
  reliabilityTable: BothTeamsCardsReliabilityBand[];
  selectedGates: {
    yes: {
      enabled: boolean;
      minLiftOverBaseRate: number;
      oosN: number;
      oosHitRate: number;
      oosBaseRate: number;
      oosBss: number;
      oosBssCi95: [number, number];
      oosLogLoss: number;
      oosBaseLogLoss: number;
      oosLlGain: number;
      oosLlGainCi95: [number, number];
    };
    no: {
      enabled: boolean;
      minLiftOverBaseRate?: number;
      oosN?: number;
      oosBss?: number;
      oosBssCi95?: [number, number];
      reason?: string;
    };
  };
  perLeague: Record<string, BothTeamsCardsLeagueArtifact>;
}

const ARTIFACT = artifactJson as unknown as BothTeamsCardsArtifact;

export function getBothTeamsCardsArtifact(): BothTeamsCardsArtifact {
  return ARTIFACT;
}

export function isBothTeamsCardsMarketCode(marketCode: string | null | undefined): boolean {
  const c = String(marketCode || '').trim().toUpperCase();
  return c === BOTH_TEAMS_CARDS_MARKET_YES || c === BOTH_TEAMS_CARDS_MARKET_NO;
}

export function isBothTeamsCardsPromoted(): boolean {
  return !BOTH_TEAMS_CARDS_SHADOW_ONLY;
}

export function getBothTeamsCardsLeagueBaseRate(competitionCode?: string | null): {
  baseRate: number;
  avgTotalCards: number;
  validMatches: number;
  voidMissingCards: number;
  leagueGroup: string;
} {
  const canon = getCanonicalLeagueKey(competitionCode);
  const entry = canon ? ARTIFACT.perLeague[canon] : undefined;
  if (entry) {
    return {
      baseRate: entry.baseRate,
      avgTotalCards: entry.avgTotalCards,
      validMatches: entry.validMatches,
      voidMissingCards: entry.voidMissingCards,
      leagueGroup: entry.leagueGroup,
    };
  }
  return {
    baseRate: ARTIFACT.dataAudit.overallBaseRate,
    avgTotalCards: 4.10,
    validMatches: ARTIFACT.dataAudit.validCardMatches,
    voidMissingCards: ARTIFACT.dataAudit.voidedMissingCardData,
    leagueGroup: 'DEFAULT',
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function logit(p: number): number {
  const c = clamp(p, 0.0005, 0.9995);
  return Math.log(c / (1 - c));
}

function sigmoid(z: number): number {
  if (z >= 0) {
    const e = Math.exp(-z);
    return 1 / (1 + e);
  }
  const e = Math.exp(z);
  return e / (1 + e);
}

export interface BothTeamsCardsProbResult {
  pYes: number;
  pNo: number;
  pHomeAtLeast1: number;
  pAwayAtLeast1: number;
  rawIndependentYes: number;
  correlatedYes: number;
  expectedHomeCards: number;
  expectedAwayCards: number;
  expectedTotalCards: number;
  refereeMultiplierApplied: number;
  teamAlpha: number;
}

/**
 * Computes calibrated P(Both teams to receive a card) from the existing cards model:
 * - Negative Binomial per-team card distributions (teamAlpha = min(0.12, alpha * 1.4))
 * - Existing match-intensity adjustments (team ratings, H2H pair, standings gap) + referee adjustment
 * - Historically fitted correlation term (c0, c1) bounded strictly within Frechet limits
 * - Historically fitted Platt recalibration (plattA, plattB)
 */
export function computeBothTeamsCardsProbability(params: {
  competitionCode?: string | null;
  expectedHomeCards: number;
  expectedAwayCards: number;
  leagueAvgTotalCards?: number;
  overdispersionAlpha?: number;
  shadowRefereeMultiplier?: number;
}): BothTeamsCardsProbResult {
  const leagueCfg = getLeagueCalibratedConfig(params.competitionCode);
  const leagueStats = getBothTeamsCardsLeagueBaseRate(params.competitionCode);
  const alpha = params.overdispersionAlpha ?? leagueCfg?.cards?.overdispersionAlpha ?? 0.045;
  const teamAlpha = Math.min(0.12, Math.max(0.01, alpha * 1.4));

  const useRef = ARTIFACT.modelParams.useRefereeAdjustment;
  const rawRefMult =
    typeof params.shadowRefereeMultiplier === 'number' &&
    Number.isFinite(params.shadowRefereeMultiplier) &&
    params.shadowRefereeMultiplier > 0
      ? clamp(params.shadowRefereeMultiplier, 0.72, 1.35)
      : 1.0;
  const refMult = useRef ? rawRefMult : 1.0;

  const expH = Math.max(0.45, (params.expectedHomeCards || 1.8) * refMult);
  const expA = Math.max(0.45, (params.expectedAwayCards || 1.8) * refMult);
  const expTot = expH + expA;
  const leagueAvg = Math.max(
    1.5,
    params.leagueAvgTotalCards ?? leagueCfg?.cards?.avgTotalCards ?? leagueStats.avgTotalCards ?? 4.10
  );

  const pH = clamp(1 - negBinomialProb(expH, 0, teamAlpha), 0.01, 0.995);
  const pA = clamp(1 - negBinomialProb(expA, 0, teamAlpha), 0.01, 0.995);
  const rawIndependentYes = pH * pA;

  const c0 = ARTIFACT.modelParams.correlationC0;
  const c1 = ARTIFACT.modelParams.correlationC1;
  const excess = Math.max(0, expTot - leagueAvg);
  const sdProd = Math.sqrt(Math.max(1e-8, pH * (1 - pH) * pA * (1 - pA)));
  const cov = (c0 + c1 * excess) * sdProd;
  const frechetLo = Math.max(0.001, pH + pA - 1 + 1e-4);
  const frechetHi = Math.min(0.999, pH, pA);
  const correlatedYes = clamp(rawIndependentYes + cov, frechetLo, frechetHi);

  const z = ARTIFACT.modelParams.plattA * logit(correlatedYes) + ARTIFACT.modelParams.plattB;
  const pYes = Number(clamp(sigmoid(z), 0.01, 0.99).toFixed(4));
  const pNo = Number((1 - pYes).toFixed(4));

  return {
    pYes,
    pNo,
    pHomeAtLeast1: Number(pH.toFixed(4)),
    pAwayAtLeast1: Number(pA.toFixed(4)),
    rawIndependentYes: Number(rawIndependentYes.toFixed(4)),
    correlatedYes: Number(correlatedYes.toFixed(4)),
    expectedHomeCards: Number(expH.toFixed(2)),
    expectedAwayCards: Number(expA.toFixed(2)),
    expectedTotalCards: Number(expTot.toFixed(2)),
    refereeMultiplierApplied: Number(refMult.toFixed(4)),
    teamAlpha: Number(teamAlpha.toFixed(4)),
  };
}

export interface BothTeamsCardsEvaluation {
  side: 'YES' | 'NO';
  marketCode: string;
  probability: number;
  leagueBaseRate: number;
  liftOverBaseRate: number;
  relativeLiftPct: number;
  tier: ConfidenceTier | 'ABSTAIN';
  qualified: boolean;
  isShadowOnly: boolean;
  reason: string;
}

/**
 * Evaluates whether Yes or No passes the walk-forward lift-over-base-rate gate.
 * Ranks and tiers strictly by lift over the league base rate; abstains otherwise.
 */
export function evaluateBothTeamsCardsSide(
  side: 'YES' | 'NO',
  probability: number,
  competitionCode?: string | null
): BothTeamsCardsEvaluation {
  const { baseRate: leagueYesBase } = getBothTeamsCardsLeagueBaseRate(competitionCode);
  const baseRate = side === 'YES' ? leagueYesBase : Number((1 - leagueYesBase).toFixed(4));
  const liftOverBaseRate = Number((probability - baseRate).toFixed(4));
  const relativeLiftPct = Number((((probability - baseRate) / Math.max(0.05, baseRate)) * 100).toFixed(1));
  const marketCode = side === 'YES' ? BOTH_TEAMS_CARDS_MARKET_YES : BOTH_TEAMS_CARDS_MARKET_NO;

  if (side === 'NO') {
    const gate = ARTIFACT.selectedGates.no;
    if (!gate.enabled || probability < 0.50 || liftOverBaseRate < (gate.minLiftOverBaseRate ?? 0.05)) {
      return {
        side,
        marketCode,
        probability,
        leagueBaseRate: baseRate,
        liftOverBaseRate,
        relativeLiftPct,
        tier: 'ABSTAIN',
        qualified: false,
        isShadowOnly: BOTH_TEAMS_CARDS_SHADOW_ONLY,
        reason:
          gate.reason ||
          'Abstained on No: fails walk-forward calibration, Brier/log loss gate, or sample size requirement.',
      };
    }
  }

  const yesGate = ARTIFACT.selectedGates.yes;
  const minLift = yesGate.minLiftOverBaseRate;
  if (!yesGate.enabled || liftOverBaseRate < minLift || probability < 0.70) {
    return {
      side,
      marketCode,
      probability,
      leagueBaseRate: baseRate,
      liftOverBaseRate,
      relativeLiftPct,
      tier: 'ABSTAIN',
      qualified: false,
      isShadowOnly: BOTH_TEAMS_CARDS_SHADOW_ONLY,
      reason: `Abstained: lift over league base rate (${(liftOverBaseRate * 100).toFixed(1)}pp) below +${(minLift * 100).toFixed(1)}pp backtest gate.`,
    };
  }

  // Tier strictly by lift over the per-league base rate
  let tier: ConfidenceTier = 'LOW';
  if (liftOverBaseRate >= 0.06 && probability >= 0.80) {
    tier = 'HIGH';
  } else if (liftOverBaseRate >= 0.03) {
    tier = 'MEDIUM';
  }

  return {
    side,
    marketCode,
    probability,
    leagueBaseRate: baseRate,
    liftOverBaseRate,
    relativeLiftPct,
    tier,
    qualified: true,
    isShadowOnly: BOTH_TEAMS_CARDS_SHADOW_ONLY,
    reason: `Model ${(probability * 100).toFixed(1)}% vs ${(baseRate * 100).toFixed(1)}% league base rate (+${(liftOverBaseRate * 100).toFixed(1)}pp lift).`,
  };
}
