// CALIBRALL: Plain advice when the target odds are above what the chosen risk level is built for.
import { SLIP_RISK_RULES, type SlipRiskLevel } from '@/lib/tiers';

const fmt = (n: number) => n.toFixed(2);

export function riskCeilingAdvice(targetOdds: number, risk: SlipRiskLevel): string | null {
  const cfg = SLIP_RISK_RULES[risk];
  if (!(targetOdds > cfg.maxTargetOdds + 1e-9)) return null;
  const fit = (['safe', 'balanced', 'bold'] as const).find(
    (k) => SLIP_RISK_RULES[k].maxTargetOdds >= targetOdds - 1e-9
  );
  const tail = fit
    ? `Try ${SLIP_RISK_RULES[fit].label} (up to ${fmt(SLIP_RISK_RULES[fit].maxTargetOdds)}).`
    : `Try ${SLIP_RISK_RULES.bold.label} with a lower target.`;
  return `${fmt(targetOdds)} odds is above what ${cfg.label} slips are built for (up to ${fmt(cfg.maxTargetOdds)}). ${tail}`;
}
