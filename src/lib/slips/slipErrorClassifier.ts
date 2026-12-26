export const SLIP_SCAN_ERROR_MESSAGES: Record<string, string> = {
  AUTH_REQUIRED: 'Please sign in to scan a bet slip.',
  RATE_LIMITED: 'Too many scan requests. Please wait a moment and try again.',
  QUOTA_EXCEEDED: 'You have reached your daily Slip Scanner limit.',
  INVALID_IMAGE: 'Please upload a valid PNG, JPG, or WebP screenshot.',
  IMAGE_TOO_LARGE: 'Screenshot is too large. Please upload an image under 8 MB.',
  EXTRACTION_FAILED: 'Could not read selections from this slip. Try a clearer image or paste the text.',
  NETWORK_ERROR: 'Network error while contacting the slip scanner. Please retry.',
  SERVER_ERROR: 'Slip scanner is temporarily unavailable. Please try again later.',
};

export function classifySlipScanResponseError(status: number, code?: string | null, fallback?: string | null): string {
  if (code && SLIP_SCAN_ERROR_MESSAGES[code]) return SLIP_SCAN_ERROR_MESSAGES[code];
  if (status === 401) return SLIP_SCAN_ERROR_MESSAGES.AUTH_REQUIRED;
  if (status === 429) return SLIP_SCAN_ERROR_MESSAGES.RATE_LIMITED;
  if (status === 413) return SLIP_SCAN_ERROR_MESSAGES.IMAGE_TOO_LARGE;
  if (status === 403) return fallback || SLIP_SCAN_ERROR_MESSAGES.QUOTA_EXCEEDED;
  if (fallback && fallback.trim()) return fallback.trim();
  return SLIP_SCAN_ERROR_MESSAGES.SERVER_ERROR;
}

export function classifySlipScanThrownError(err: unknown): string {
  const msg = typeof (err as any)?.message === 'string' ? (err as any).message : '';
  if (/network|fetch|timeout|abort/i.test(msg)) return SLIP_SCAN_ERROR_MESSAGES.NETWORK_ERROR;
  return msg || SLIP_SCAN_ERROR_MESSAGES.EXTRACTION_FAILED;
}
