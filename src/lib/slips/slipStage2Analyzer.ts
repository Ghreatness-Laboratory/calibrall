import { HONEST_SLIP_NOTICE } from './slipStage2Summary';

export async function analyzeConfirmedSlip(input: {
  legs: any[];
  [key: string]: any;
}): Promise<any> {
  const legs = Array.isArray(input?.legs) ? input.legs : [];
  const combinedOdds = legs.reduce(
    (acc, l) => acc * Math.max(1.01, Number(l?.decimalOdds || l?.odds) || 1),
    1
  );
  const hitProb = legs.reduce(
    (acc, l) => acc * Math.min(0.99, Math.max(0.01, Number(l?.calibratedProbability ?? l?.modelProbability ?? l?.probability) || 0.5)),
    1
  );

  return {
    summary: {
      legCount: legs.length,
      combinedOdds: Number(combinedOdds.toFixed(2)),
      estimatedHitChancePct: Number((hitProb * 100).toFixed(1)),
      breakEvenPct: legs.length ? Number((100 / Math.max(1.01, combinedOdds)).toFixed(1)) : 0,
      honestNotice: HONEST_SLIP_NOTICE,
    },
    legs,
    improvedSlip: null,
    warnings: [],
  };
}
