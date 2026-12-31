// CALIBRALL: Plain wording for the per-market track record line on pick cards.
// Real settled results only. Too few settled picks means we say so instead of showing a rate.

export const TRACK_RECORD_MIN_SETTLED = 20;

export function trackRecordText(input: {
  label: string;
  settled: number;
  hitRate: number | null;
}): string {
  const label = input.label.trim() || 'this market';
  if (input.settled <= 0 || input.hitRate === null) {
    return `${label}: no settled picks yet.`;
  }
  if (input.settled < TRACK_RECORD_MIN_SETTLED) {
    return `${label}: only ${input.settled} settled so far, too few to judge.`;
  }
  const pct = Math.round(input.hitRate * 100);
  return `Our ${label} picks: ${pct}% right across ${input.settled} settled.`;
}
