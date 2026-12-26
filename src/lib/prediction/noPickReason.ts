import type { Fixture, WrittenMatchExplanation } from '@/types';

export type NoPickReasonCode =
  | 'no_prediction_row'
  | 'no_team_history'
  | 'stale_data'
  | 'no_price'
  | 'below_tier'
  | 'evidence_gate'
  | 'model_error';

export interface NoPickReasonInfo {
  code: NoPickReasonCode;
  badgeLabel: string;
  explanation: string;
  isTrueAbstention: boolean;
}

const LABELS: Record<NoPickReasonCode, { badgeLabel: string; defaultExplanation: string; isTrueAbstention: boolean }> = {
  no_prediction_row: {
    badgeLabel: 'No prediction row',
    defaultExplanation: 'No stored prediction row was available for this fixture.',
    isTrueAbstention: false,
  },
  no_team_history: {
    badgeLabel: 'Model abstained: not enough evidence',
    defaultExplanation: 'Model abstained: not enough evidence (insufficient team history).',
    isTrueAbstention: true,
  },
  stale_data: {
    badgeLabel: 'Stale data',
    defaultExplanation: 'Data out of date for this fixture.',
    isTrueAbstention: false,
  },
  no_price: {
    badgeLabel: 'No price',
    defaultExplanation: 'No fresh bookmaker price was available for qualifying lines.',
    isTrueAbstention: false,
  },
  below_tier: {
    badgeLabel: 'Below tier',
    defaultExplanation: 'Evaluated lines stayed below the minimum confidence or tier threshold.',
    isTrueAbstention: false,
  },
  evidence_gate: {
    badgeLabel: 'Model abstained: not enough evidence',
    defaultExplanation: 'Model abstained: not enough evidence to clear the evidence gate.',
    isTrueAbstention: true,
  },
  model_error: {
    badgeLabel: 'Model error',
    defaultExplanation: 'An error occurred while evaluating model outputs for this fixture.',
    isTrueAbstention: false,
  },
};

export function classifyNoPickReason(input: {
  fixture?: Pick<Fixture, 'insufficientData' | 'writtenExplanation'> | null;
  explanation?: WrittenMatchExplanation | null;
  rawReason?: string | null;
  hasPredictionRow?: boolean;
}): NoPickReasonInfo {
  const expl = input.explanation ?? input.fixture?.writtenExplanation;
  const cat = String(expl?.reasoning?.abstainCategory || '').toLowerCase();
  const reasonText = String(
    input.rawReason || expl?.reasoning?.reason || expl?.oneLineSummary || ''
  ).toLowerCase();

  let code: NoPickReasonCode;
  if (cat === 'model_error' || /model[_ ]error|evaluation failed|exception|crash/i.test(reasonText)) {
    code = 'model_error';
  } else if (cat === 'stale_data' || /data out of date|stale/i.test(reasonText)) {
    code = 'stale_data';
  } else if (
    cat === 'no_team_history' ||
    cat === 'thin_history' ||
    cat === 'insufficient_history' ||
    /not enough (?:team )?history|thin history|insufficient history|sample (?:size|depth)|fewer than \d+ matches/i.test(
      reasonText
    ) ||
    Boolean(input.fixture?.insufficientData)
  ) {
    code = 'no_team_history';
  } else if (cat === 'no_price' || /no (?:fresh )?(?:bookmaker )?(?:odds|price)|unpriced/i.test(reasonText)) {
    code = 'no_price';
  } else if (cat === 'below_tier' || /below (?:tier|threshold|minimum|probability|edge)|did not clear minimum|stayed below/i.test(reasonText)) {
    code = 'below_tier';
  } else if (
    cat === 'no_prediction_row' ||
    input.hasPredictionRow === false ||
    (!expl && !input.rawReason)
  ) {
    code = 'no_prediction_row';
  } else if (
    cat === 'evidence_gate' ||
    /abstain|evidence gate|not enough evidence|uncertainty|validation|conflict/i.test(reasonText)
  ) {
    code = 'evidence_gate';
  } else {
    code = 'below_tier';
  }

  const meta = LABELS[code];
  const rawClean = String(input.rawReason || '').trim();
  return {
    code,
    badgeLabel: meta.badgeLabel,
    explanation: meta.isTrueAbstention
      ? rawClean || meta.defaultExplanation
      : rawClean || meta.defaultExplanation,
    isTrueAbstention: meta.isTrueAbstention,
  };
}
