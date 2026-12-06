import modelConfigJson from './slipModelConfig.json';

export type BacktestMarketFamily = '1X2' | 'DC' | 'OU25' | 'AH';

export interface SlipStackerFamilyConfig {
  n: number;
  brierMarket: number;
  brierModel: number;
  brierStacker: number;
  stackerGainOverMarket: number;
  gainCi95: [number, number];
  provenBetterOos: boolean;
  weights: [number, number, number];
}

export interface SlipModelConfig {
  generatedAt: string;
  methodology: string;
  syntheticDcMargin: number;
  provenStackerBeatsMarketFamilies: BacktestMarketFamily[];
  stackerOosComparison: Record<BacktestMarketFamily, SlipStackerFamilyConfig>;
  sameLeagueSameDayCorrelation: {
    favoritesPairs: {
      n: number;
      independentPredictedAvg: number;
      realisedAvg: number;
      empiricalMultiplier: number;
      residualCovMean: number;
      residualCovCi95: [number, number];
    };
    over25Pairs: {
      n: number;
      independentPredictedAvg: number;
      realisedAvg: number;
      empiricalMultiplier: number;
      residualCovMean: number;
      residualCovCi95: [number, number];
    };
    under25Pairs: {
      n: number;
      independentPredictedAvg: number;
      realisedAvg: number;
      empiricalMultiplier: number;
      residualCovMean: number;
    };
    perPairDiscountMultiplier: number;
    favoritePairDiscountMultiplier: number;
  };
}

export const SLIP_MODEL_CONFIG: SlipModelConfig = modelConfigJson as SlipModelConfig;

function clipProb(p: number): number {
  return Math.max(0.01, Math.min(0.99, p));
}

function logit(p: number): number {
  const c = Math.max(1e-4, Math.min(1 - 1e-4, p));
  return Math.log(c / (1 - c));
}

function sigmoid(z: number): number {
  if (z >= 0) {
    const ez = Math.exp(-z);
    return 1 / (1 + ez);
  }
  const ez = Math.exp(z);
  return ez / (1 + ez);
}

export function mapLegToBacktestFamily(marketCode: string): BacktestMarketFamily | null {
  const c = String(marketCode || '').toUpperCase();
  if (c === '1X2_HOME' || c === '1X2_DRAW' || c === '1X2_AWAY') return '1X2';
  if (c === 'DC_1X' || c === 'DC_X2' || c === 'DC_12') return 'DC';
  if (c === 'TOTAL_GOALS_O25' || c === 'TOTAL_GOALS_U25') return 'OU25';
  if (c.startsWith('AH_') || c.startsWith('ASIAN_HANDICAP_')) return 'AH';
  return null;
}

/**
 * Resolves the authoritative probability for a candidate leg:
 * - When a fresh stored price exists, starts from de-margined market probability.
 * - Adjusts by the walk-forward logistic stacker ONLY if that family proved strictly better out-of-sample.
 * - Otherwise keeps pure de-margined market probability.
 * - When no fresh market price exists, uses the model probability labeled "model estimate, no market price".
 */
export function resolveUpgradedLegProbability(params: {
  marketCode: string;
  hasFreshMarketPrice: boolean;
  demarginedMarketProb: number | null;
  modelProb: number;
}): {
  probability: number;
  probabilitySource: 'demargined_market' | 'demargined_plus_stacker' | 'model_estimate';
  probabilitySourceLabel: string;
} {
  const { marketCode, hasFreshMarketPrice, demarginedMarketProb, modelProb } = params;
  const safeModel = clipProb(modelProb);

  if (!hasFreshMarketPrice || demarginedMarketProb === null || !Number.isFinite(demarginedMarketProb)) {
    return {
      probability: Math.round(safeModel * 10000) / 10000,
      probabilitySource: 'model_estimate',
      probabilitySourceLabel: 'model estimate, no market price',
    };
  }

  const safeDemarg = clipProb(demarginedMarketProb);
  const fam = mapLegToBacktestFamily(marketCode);
  const isProven =
    fam !== null &&
    Array.isArray(SLIP_MODEL_CONFIG.provenStackerBeatsMarketFamilies) &&
    SLIP_MODEL_CONFIG.provenStackerBeatsMarketFamilies.includes(fam);

  if (isProven && fam) {
    const weights = SLIP_MODEL_CONFIG.stackerOosComparison?.[fam]?.weights;
    if (Array.isArray(weights) && weights.length === 3) {
      const lm = logit(safeDemarg);
      const diff = logit(safeModel) - lm;
      const adjusted = clipProb(sigmoid(weights[0] + weights[1] * lm + weights[2] * diff));
      return {
        probability: Math.round(adjusted * 10000) / 10000,
        probabilitySource: 'demargined_plus_stacker',
        probabilitySourceLabel: 'de margined market plus OOS stacker',
      };
    }
  }

  return {
    probability: Math.round(safeDemarg * 10000) / 10000,
    probabilitySource: 'demargined_market',
    probabilitySourceLabel: 'de margined market',
  };
}
