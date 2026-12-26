/** Remembers how long past loads took so the countdown is realistic (per-browser, best effort). */
const KEY_PREFIX = 'calibrall:loadMs:';
const KEEP = 5;

export function medianMs(values: number[], fallback: number): number {
  const v = values.filter((x) => Number.isFinite(x) && x > 0).sort((a, b) => a - b);
  if (v.length === 0) return fallback;
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : Math.round((v[mid - 1] + v[mid]) / 2);
}

export function readLoadEstimateMs(key: string, fallbackMs: number): number {
  try {
    const raw = window.localStorage.getItem(KEY_PREFIX + key);
    const arr = raw ? (JSON.parse(raw) as unknown) : [];
    return medianMs(Array.isArray(arr) ? (arr as number[]) : [], fallbackMs);
  } catch {
    return fallbackMs;
  }
}

export function recordLoadMs(key: string, ms: number): void {
  try {
    const raw = window.localStorage.getItem(KEY_PREFIX + key);
    const arr = raw ? (JSON.parse(raw) as unknown) : [];
    const list = (Array.isArray(arr) ? (arr as number[]) : []).concat(Math.round(ms)).slice(-KEEP);
    window.localStorage.setItem(KEY_PREFIX + key, JSON.stringify(list));
  } catch {
    /* storage unavailable: countdown just uses the default */
  }
}

/** Countdown text: seconds left, or an honest "still working" once past the estimate. */
export function countdownLabel(elapsedMs: number, estimateMs: number): string {
  const left = Math.ceil((estimateMs - elapsedMs) / 1000);
  if (left > 0) return `About ${left}s left`;
  return 'Taking longer than usual, still working';
}
