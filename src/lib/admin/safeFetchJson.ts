'use client';

export interface SafeFetchJsonResult<T = any> {
  ok: boolean;
  status: number;
  data: T | null;
  error: string | null;
  rawTextSnippet?: string;
}

/**
 * Parses JSON responses safely and surfaces HTTP status + up to 200 chars of raw text
 * whenever an API route returns plain text or HTML (e.g. a gateway timeout or crash page).
 */
export function parseSafeJsonResponseText<T = any>(
  status: number,
  ok: boolean,
  rawText: string,
  statusText = ''
): SafeFetchJsonResult<T> {
  const trimmed = String(rawText || '').trim();
  const snippet = trimmed.slice(0, 200);

  if (!trimmed) {
    return {
      ok: false,
      status,
      data: null,
      error: `HTTP ${status}: ${statusText || 'Empty response body'}`,
      rawTextSnippet: '',
    };
  }

  try {
    const parsed = JSON.parse(trimmed) as T;
    const payloadError =
      parsed && typeof parsed === 'object' && typeof (parsed as any).error === 'string'
        ? String((parsed as any).error)
        : null;
    if (!ok) {
      return {
        ok: false,
        status,
        data: parsed,
        error: payloadError || `HTTP ${status}: ${snippet}`,
        rawTextSnippet: snippet,
      };
    }
    return {
      ok: true,
      status,
      data: parsed,
      error: null,
    };
  } catch {
    return {
      ok: false,
      status,
      data: null,
      error: `HTTP ${status}: ${snippet || statusText || 'Non JSON response'}`,
      rawTextSnippet: snippet,
    };
  }
}

export async function safeFetchJson<T = any>(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<SafeFetchJsonResult<T>> {
  const res = await fetch(input, init);
  const rawText = await res.text();
  return parseSafeJsonResponseText<T>(res.status, res.ok, rawText, res.statusText);
}
