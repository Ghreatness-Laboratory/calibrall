import { ClientSlipImageError } from './clientImageCompress';

export const SLIP_SCAN_ERROR_MESSAGES = {
  UNREADABLE:
    "This doesn't look like a readable slip. Try a sharper, full-screen screenshot.",
  QUOTA_OR_RATE_LIMIT:
    'The scanner is busy right now. Try again in a minute, or paste the legs instead.',
  SERVER_OR_NETWORK:
    'Something went wrong on our side. Try again, or paste the legs.',
  TOO_LARGE_CLIENT:
    'This image is too large (max 1.5 MB). Crop or pick a smaller screenshot, or paste the legs instead.',
  TOO_LARGE_SERVER:
    'This image is too large (max 2.5 MB). Crop or pick a smaller screenshot, or paste the legs instead.',
  UNSUPPORTED_TYPE:
    'Unsupported image type. Please upload a PNG, JPG, or WebP screenshot.',
  AUTH_REQUIRED: 'Please sign in again to scan a bet slip.',
  PREMIUM_REQUIRED: 'Scan a slip requires a Pro or Premium plan.',
} as const;

export function classifySlipScanResponseError(params: {
  status?: number;
  code?: string | null;
}): string {
  const status = Number(params.status || 0);
  const code = String(params.code || '').toUpperCase().trim();

  if (status === 401) {
    return SLIP_SCAN_ERROR_MESSAGES.AUTH_REQUIRED;
  }
  if (
    status === 403 ||
    code === 'SLIP_SCANNER_PREMIUM_REQUIRED' ||
    code === 'SLIP_SCANNER_PRO_REQUIRED'
  ) {
    return SLIP_SCAN_ERROR_MESSAGES.PREMIUM_REQUIRED;
  }
  if (
    status === 429 ||
    code === 'GEMINI_QUOTA_EXCEEDED' ||
    code === 'RATE_LIMIT_EXCEEDED' ||
    code === 'SLIP_SCAN_DAILY_LIMIT'
  ) {
    return SLIP_SCAN_ERROR_MESSAGES.QUOTA_OR_RATE_LIMIT;
  }
  if (status === 413 || code === 'IMAGE_TOO_LARGE') {
    return SLIP_SCAN_ERROR_MESSAGES.TOO_LARGE_SERVER;
  }
  if (
    status === 400 ||
    code === 'UNSUPPORTED_IMAGE_TYPE' ||
    code === 'IMAGE_DECODE_ERROR'
  ) {
    return SLIP_SCAN_ERROR_MESSAGES.UNSUPPORTED_TYPE;
  }
  if (
    status === 422 ||
    code === 'UNREADABLE_SLIP' ||
    code === 'EMPTY_VISION_RESPONSE' ||
    code === 'INVALID_VISION_JSON'
  ) {
    return SLIP_SCAN_ERROR_MESSAGES.UNREADABLE;
  }

  return SLIP_SCAN_ERROR_MESSAGES.SERVER_OR_NETWORK;
}

export function classifySlipScanThrownError(err: unknown): string {
  if (err instanceof ClientSlipImageError) {
    if (err.code === 'IMAGE_TOO_LARGE') {
      return SLIP_SCAN_ERROR_MESSAGES.TOO_LARGE_CLIENT;
    }
    if (err.code === 'UNSUPPORTED_IMAGE_TYPE') {
      return SLIP_SCAN_ERROR_MESSAGES.UNSUPPORTED_TYPE;
    }
    return SLIP_SCAN_ERROR_MESSAGES.SERVER_OR_NETWORK;
  }

  if (err && typeof err === 'object' && 'code' in err) {
    const code = String((err as { code?: unknown }).code || '');
    if (code === 'IMAGE_TOO_LARGE') return SLIP_SCAN_ERROR_MESSAGES.TOO_LARGE_CLIENT;
    if (code === 'UNSUPPORTED_IMAGE_TYPE') return SLIP_SCAN_ERROR_MESSAGES.UNSUPPORTED_TYPE;
  }

  return SLIP_SCAN_ERROR_MESSAGES.SERVER_OR_NETWORK;
}
