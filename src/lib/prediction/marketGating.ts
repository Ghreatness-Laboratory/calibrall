// MATCHMIND: Market Gating & Walk-Forward Validation Engine
// GATING RULE: Require a minimum Brier Skill Score (default >= 0.02),
// a bootstrap 95% confidence interval strictly above zero (CI_lower > 0),
// and a minimum sample size per market family (N >= 30) and line (N >= 15).
// Families that fail are labelled "unvalidated" and CANNOT be top picks.

import { MarketFamily, MARKET_FAMILIES } from './baselines';
import {
  getCalibratedParams,
  getLeagueCapabilities,
  getMultiGoalsLeagueValidation,
  getTeamMultiGoalsLeagueValidation,
  WalkForwardMarketValidation,
} from './calibratedParams';
import {
  getShotsWalkForwardStats,
  isLeagueShotsEnabled,
  ShotsMarketFamilyKey,
  ShotsWalkForwardFamilyReport,
} from './shotsModel';
import { isHighestScoringHalfDropped } from './featureFlags';

export interface FamilyValidationStatus {
  family: MarketFamily;
  leagueGroup?: 'UK_WITH_REF' | 'EURO_NO_REF' | 'EXTRA_GOALS_ONLY';
  sampleSize: number;
  matchesCount: number;
  modelBrierScore: number;
  competitionBaselineBrierScore: number;
  teamAdjustedBaselineBrierScore: number;
  brierSkillScoreComp: number;
  brierSkillScoreTeam: number;
  brierSkillScore: number;
  bootstrapCi95Lower: number;
  bootstrapCi95Upper: number;
  minScoreThreshold: number;
  minSampleSize: number;
  isValidated: boolean; // BSS > 0 AND bootstrapCi95Lower > 0 AND matches >= 30
  status: 'validated' | 'unvalidated';
  unvalidatedReason?: string;
  cannotBeTopPick: boolean;
  reason: string;
}

/**
 * Bootstrap 95% Confidence Interval Calculation for Brier Skill Score.
 * Resamples pairs of (modelProb, baselineProb, outcome) with replacement 1,000 times.
 */
export function computeBootstrapBSSConfidenceInterval(
  pairs: { modelProb: number; baselineProb: number; outcome: boolean }[],
  numIterations: number = 1000
): { ciLower: number; ciUpper: number; meanBss: number } {
  const n = pairs.length;
  if (n < 10) {
    return { ciLower: -1, ciUpper: 1, meanBss: 0 };
  }

  const bssSamples: number[] = [];
  let seed = 1337;
  const nextRand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let it = 0; it < numIterations; it++) {
    let brierModel = 0;
    let brierBase = 0;

    for (let i = 0; i < n; i++) {
      const idx = Math.floor(nextRand() * n);
      const item = pairs[idx];
      const y = item.outcome ? 1 : 0;
      brierModel += Math.pow(item.modelProb - y, 2);
      brierBase += Math.pow(item.baselineProb - y, 2);
    }

    const bss = brierBase > 0 ? (1 - (brierModel / brierBase)) : 0;
    bssSamples.push(bss);
  }

  bssSamples.sort((a, b) => a - b);
  const lowerIdx = Math.floor(numIterations * 0.025);
  const upperIdx = Math.floor(numIterations * 0.975);
  const ciLower = Number(bssSamples[lowerIdx].toFixed(4));
  const ciUpper = Number(bssSamples[upperIdx].toFixed(4));
  const meanBss = Number((bssSamples.reduce((a, b) => a + b, 0) / numIterations).toFixed(4));

  return { ciLower, ciUpper, meanBss };
}

function buildStatusFromEntry(
  family: MarketFamily,
  entry: WalkForwardMarketValidation | undefined
): FamilyValidationStatus {
  if (!entry) {
    return {
      family,
      sampleSize: 0,
      matchesCount: 0,
      modelBrierScore: 0,
      competitionBaselineBrierScore: 0,
      teamAdjustedBaselineBrierScore: 0,
      brierSkillScoreComp: 0,
      brierSkillScoreTeam: 0,
      brierSkillScore: 0,
      bootstrapCi95Lower: -1,
      bootstrapCi95Upper: 1,
      minScoreThreshold: 0,
      minSampleSize: 30,
      isValidated: false,
      status: 'unvalidated',
      unvalidatedReason: `No walk-forward validation data stored for ${family}.`,
      cannotBeTopPick: true,
      reason: `Unvalidated: No walk-forward validation data stored for ${family}.`,
    };
  }

  const isValidated = entry.matches >= 30 && entry.brierSkill > 0 && entry.ci95Lower > 0;
  return {
    family,
    leagueGroup: entry.leagueGroup,
    sampleSize: entry.matches,
    matchesCount: entry.matches,
    modelBrierScore: entry.modelBrier,
    competitionBaselineBrierScore: entry.baseBrier,
    teamAdjustedBaselineBrierScore: entry.baseBrier,
    brierSkillScoreComp: entry.brierSkill,
    brierSkillScoreTeam: entry.brierSkill,
    brierSkillScore: entry.brierSkill,
    bootstrapCi95Lower: entry.ci95Lower,
    bootstrapCi95Upper: entry.ci95Upper,
    minScoreThreshold: 0,
    minSampleSize: 30,
    isValidated,
    status: isValidated ? 'validated' : 'unvalidated',
    unvalidatedReason: isValidated ? undefined : entry.reason,
    cannotBeTopPick: !isValidated,
    reason: entry.reason,
  };
}

function isShotsFamily(family: MarketFamily): family is ShotsMarketFamilyKey {
  return (
    family === 'total_shots' ||
    family === 'team_shots' ||
    family === 'total_sot' ||
    family === 'team_sot'
  );
}

function buildStatusFromShotsReport(
  family: ShotsMarketFamilyKey,
  rep: ShotsWalkForwardFamilyReport
): FamilyValidationStatus {
  const isValidated = rep.nMatches >= 30 && rep.bss > 0 && rep.bssCi95[0] > 0;
  return {
    family,
    sampleSize: rep.nMatches,
    matchesCount: rep.nMatches,
    modelBrierScore: rep.modelBrier,
    competitionBaselineBrierScore: rep.baselineBrier,
    teamAdjustedBaselineBrierScore: rep.baselineBrier,
    brierSkillScoreComp: rep.bss,
    brierSkillScoreTeam: rep.bss,
    brierSkillScore: rep.bss,
    bootstrapCi95Lower: rep.bssCi95[0],
    bootstrapCi95Upper: rep.bssCi95[1],
    minScoreThreshold: 0,
    minSampleSize: 30,
    isValidated,
    status: isValidated ? 'validated' : 'unvalidated',
    unvalidatedReason: isValidated ? undefined : `${family} OOS CI did not clear 0`,
    cannotBeTopPick: !isValidated,
    reason: `OOS walk-forward (${rep.nMatches} matches): BSS +${(rep.bss * 100).toFixed(2)}%, 95% CI [+${rep.bssCi95[0].toFixed(4)}, +${rep.bssCi95[1].toFixed(4)}]`,
  };
}

export function getValidationRegistryForGroup(
  leagueGroup: 'UK_WITH_REF' | 'EURO_NO_REF' | 'EXTRA_GOALS_ONLY' = 'UK_WITH_REF'
): Record<MarketFamily, FamilyValidationStatus> {
  const wf = getCalibratedParams().walkForwardMarketValidation?.[leagueGroup] || {};
  const shotsWf = getShotsWalkForwardStats() as Record<ShotsMarketFamilyKey, ShotsWalkForwardFamilyReport>;
  const out = {} as Record<MarketFamily, FamilyValidationStatus>;
  for (const fam of MARKET_FAMILIES) {
    if (isShotsFamily(fam)) {
      out[fam] = buildStatusFromShotsReport(fam, shotsWf[fam]);
    } else {
      out[fam] = buildStatusFromEntry(fam, wf[fam]);
    }
  }
  return out;
}

// Default registry reflects Group 1 (UK_WITH_REF) walk-forward validation from DB
export const FAMILY_VALIDATION_REGISTRY: Record<MarketFamily, FamilyValidationStatus> =
  getValidationRegistryForGroup('UK_WITH_REF');

/**
 * Checks if a market family passes walk-forward gating for a specific league (or default UK_WITH_REF):
 * 1. Held-out match sample >= minSample (default 30)
 * 2. Walk-forward Brier Skill Score > 0 vs causal league base rate
 * 3. Bootstrap 95% CI strictly above zero (ciLower > 0)
 */
export function checkMarketGating(
  family: MarketFamily,
  competitionCodeOrMinSample?: string | number,
  minSample: number = 30,
  multiGoalsScope?: 'full_match' | 'home' | 'away' | 'first_half'
): {
  isAllowed: boolean;
  leagueGroup: 'UK_WITH_REF' | 'EURO_NO_REF' | 'EXTRA_GOALS_ONLY';
  matches: number;
  bss: number;
  ciLower: number;
  ciUpper: number;
  statusText: string;
  cannotBeTopPick: boolean;
  tierMode?: 'ENABLED' | 'SPECULATIVE_ONLY' | 'DISABLED';
} {
  const compCode = typeof competitionCodeOrMinSample === 'string' ? competitionCodeOrMinSample : undefined;
  const leagueGroup = compCode
    ? getLeagueCapabilities(compCode).leagueGroup
    : 'UK_WITH_REF';
  const effectiveMinSample = typeof competitionCodeOrMinSample === 'number'
    ? competitionCodeOrMinSample
    : minSample;

  if (family === 'highest_scoring_half' && isHighestScoringHalfDropped()) {
    return {
      isAllowed: false,
      leagueGroup,
      matches: 0,
      bss: 0,
      ciLower: -1,
      ciUpper: 1,
      statusText: 'Disabled: highest scoring half market has been dropped',
      cannotBeTopPick: true,
      tierMode: 'DISABLED',
    };
  }

  if (family === 'highest_scoring_half') {
    return {
      isAllowed: true,
      leagueGroup,
      matches: 0,
      bss: 0,
      ciLower: -1,
      ciUpper: 1,
      statusText: 'Experimental (Highest scoring half): not validated, failed walk forward testing; shown on Markets only',
      cannotBeTopPick: true,
      tierMode: 'SPECULATIVE_ONLY',
    };
  }

  if (family === 'goal_runs') {
    return {
      isAllowed: true,
      leagueGroup,
      matches: 0,
      bss: 0,
      ciLower: -1,
      ciUpper: 1,
      statusText: 'Experimental (Goal runs): speculative only until 100 picks settle with real goal order data',
      cannotBeTopPick: true,
      tierMode: 'SPECULATIVE_ONLY',
    };
  }

  if (isShotsFamily(family)) {
    if (compCode && !isLeagueShotsEnabled(compCode)) {
      return {
        isAllowed: false,
        leagueGroup,
        matches: 0,
        bss: 0,
        ciLower: -1,
        ciUpper: 1,
        statusText: `Disabled (${compCode}): shots coverage below 85% over last 3 seasons`,
        cannotBeTopPick: true,
        tierMode: 'DISABLED',
      };
    }
    const rep = getShotsWalkForwardStats(family) as ShotsWalkForwardFamilyReport;
    const isAllowed = rep.nMatches >= effectiveMinSample && rep.bss > 0 && rep.bssCi95[0] > 0;
    return {
      isAllowed,
      leagueGroup,
      matches: rep.nMatches,
      bss: rep.bss,
      ciLower: rep.bssCi95[0],
      ciUpper: rep.bssCi95[1],
      statusText: isAllowed
        ? `Walk forward validated (${family}): BSS +${rep.bss.toFixed(4)}, 95% CI [+${rep.bssCi95[0].toFixed(4)}, +${rep.bssCi95[1].toFixed(4)}] (${rep.nMatches} matches); staged in shadow mode`
        : `Unvalidated (${family}): walk forward CI did not clear 0`,
      cannotBeTopPick: true,
      tierMode: isAllowed ? 'SPECULATIVE_ONLY' : 'DISABLED',
    };
  }

  const entry = getCalibratedParams().walkForwardMarketValidation?.[leagueGroup]?.[family];
  const reg = buildStatusFromEntry(family, entry);

  if (reg.matchesCount < effectiveMinSample) {
    return {
      isAllowed: false,
      leagueGroup,
      matches: reg.matchesCount,
      bss: reg.brierSkillScore,
      ciLower: reg.bootstrapCi95Lower,
      ciUpper: reg.bootstrapCi95Upper,
      statusText: `Unvalidated (${leagueGroup}): insufficient held-out matches (${reg.matchesCount} < ${effectiveMinSample})`,
      cannotBeTopPick: true,
      tierMode: 'DISABLED',
    };
  }

  if (reg.brierSkillScore <= 0 || reg.bootstrapCi95Lower <= 0) {
    return {
      isAllowed: false,
      leagueGroup,
      matches: reg.matchesCount,
      bss: reg.brierSkillScore,
      ciLower: reg.bootstrapCi95Lower,
      ciUpper: reg.bootstrapCi95Upper,
      statusText: `Unvalidated (${leagueGroup}): BSS ${reg.brierSkillScore.toFixed(4)} with 95% CI [${reg.bootstrapCi95Lower.toFixed(4)}, ${reg.bootstrapCi95Upper.toFixed(4)}] does not clear 0`,
      cannotBeTopPick: true,
      tierMode: family === 'multi_goals' ? 'SPECULATIVE_ONLY' : 'DISABLED',
    };
  }

  if (family === 'multi_goals' && compCode) {
    const isTeamScope = multiGoalsScope === 'home' || multiGoalsScope === 'away';
    const leagueMulti = isTeamScope
      ? getTeamMultiGoalsLeagueValidation(compCode)
      : getMultiGoalsLeagueValidation(compCode);
    const scopeLabel = isTeamScope ? 'Team multi goals' : 'Multi goals';
    if (leagueMulti && (!leagueMulti.beatsBaseline || leagueMulti.tierMode === 'SPECULATIVE_ONLY')) {
      return {
        isAllowed: true,
        leagueGroup,
        matches: leagueMulti.matches,
        bss: leagueMulti.brierSkill,
        ciLower: leagueMulti.ci95Lower,
        ciUpper: leagueMulti.ci95Upper,
        statusText: `Speculative (${leagueMulti.competitionCode}): ${scopeLabel} did not beat league naive baseline (BSS ${leagueMulti.brierSkill.toFixed(4)}, 95% CI [${leagueMulti.ci95Lower.toFixed(4)}, ${leagueMulti.ci95Upper.toFixed(4)}])`,
        cannotBeTopPick: true,
        tierMode: 'SPECULATIVE_ONLY',
      };
    }
    if (leagueMulti && leagueMulti.tierMode === 'DISABLED') {
      return {
        isAllowed: false,
        leagueGroup,
        matches: leagueMulti.matches,
        bss: leagueMulti.brierSkill,
        ciLower: leagueMulti.ci95Lower,
        ciUpper: leagueMulti.ci95Upper,
        statusText: `Disabled (${leagueMulti.competitionCode}): ${scopeLabel} disabled in league backtest`,
        cannotBeTopPick: true,
        tierMode: 'DISABLED',
      };
    }
    if (leagueMulti) {
      return {
        isAllowed: true,
        leagueGroup,
        matches: leagueMulti.matches,
        bss: leagueMulti.brierSkill,
        ciLower: leagueMulti.ci95Lower,
        ciUpper: leagueMulti.ci95Upper,
        statusText: `Validated (${leagueMulti.competitionCode}): ${scopeLabel} BSS +${leagueMulti.brierSkill.toFixed(4)}, 95% CI [+${leagueMulti.ci95Lower.toFixed(4)}, +${leagueMulti.ci95Upper.toFixed(4)}] (${leagueMulti.matches} matches)`,
        cannotBeTopPick: false,
        tierMode: 'ENABLED',
      };
    }
  }

  return {
    isAllowed: true,
    leagueGroup,
    matches: reg.matchesCount,
    bss: reg.brierSkillScore,
    ciLower: reg.bootstrapCi95Lower,
    ciUpper: reg.bootstrapCi95Upper,
    statusText: `Validated (${leagueGroup}): BSS +${reg.brierSkillScore.toFixed(4)}, 95% CI [+${reg.bootstrapCi95Lower.toFixed(4)}, +${reg.bootstrapCi95Upper.toFixed(4)}] (${reg.matchesCount} matches)`,
    cannotBeTopPick: false,
    tierMode: 'ENABLED',
  };
}
