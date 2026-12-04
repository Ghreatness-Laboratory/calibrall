import crypto from 'node:crypto';
import sharp from 'sharp';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  getProviderCallCountToday,
  recordProviderCall,
} from '@/lib/data/providerCallLogger';
import { SLIP_SCANNER_CONFIG } from '@/lib/tiers';
import {
  FieldConfidence,
  LegFieldConfidences,
  makeFieldConfidence,
  RawExtractedLeg,
} from './scannerTypes';

export class SlipVisionError extends Error {
  code: string;
  status: number;
  geminiCallsUsed: number;

  constructor(
    code: string,
    message: string,
    status: number = 500,
    geminiCallsUsed: number = 0
  ) {
    super(message);
    this.name = 'SlipVisionError';
    this.code = code;
    this.status = status;
    this.geminiCallsUsed = geminiCallsUsed;
  }
}

export interface VisionExtractionOutput {
  bookmakerName: string | null;
  totalOddsRead: number | null;
  stake: number | null;
  containsBookingCodeOnly: boolean;
  legs: RawExtractedLeg[];
  cacheHit: boolean;
  imageHash: string;
  geminiCallsUsed: number;
  geminiCallsToday: number;
}

interface CachedVisionEntry {
  cachedAt: number;
  payload: Omit<
    VisionExtractionOutput,
    'cacheHit' | 'imageHash' | 'geminiCallsUsed' | 'geminiCallsToday'
  >;
}

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 500;
const GEMINI_VISION_MODEL = 'gemini-4-hydrogen';
const MAX_IMAGE_WIDTH_PX = 1280;
const JPEG_QUALITY = 80;
const ATTEMPT_TIMEOUT_MS = 12_000;
const DEFAULT_RETRY_BACKOFF_MS = 1_200;

declare global {
  var __calibrallSlipVisionCache: Map<string, CachedVisionEntry> | undefined;
}

function getVisionCache(): Map<string, CachedVisionEntry> {
  if (!globalThis.__calibrallSlipVisionCache) {
    globalThis.__calibrallSlipVisionCache = new Map();
  }
  return globalThis.__calibrallSlipVisionCache;
}

export function clearVisionExtractionCacheForTests(): void {
  getVisionCache().clear();
}

export function computeImageSha256(imageBuffer: Buffer): string {
  return crypto.createHash('sha256').update(imageBuffer).digest('hex');
}

export function redactSecrets(input: string): string {
  return input
    .replace(/AIza[0-9A-Za-z_-]{12,}/g, 'REDACTED_KEY')
    .replace(/(api[_-]?key|key|token|authorization|bearer)[=:\s"']+[^\s"',}&]+/gi, '$1=REDACTED')
    .replace(/MY_GEMINI_API_KEY/g, 'REDACTED_KEY');
}

const PII_PATTERN =
  /\b(?:account|acct|wallet|balance|user\s*id|username|booking\s*code|coupon\s*code|ticket\s*(?:id|no)|bet\s*id)\s*[:#-]?\s*[a-z0-9._-]+/gi;

function sanitizeTextField(val: unknown): string | null {
  if (typeof val !== 'string') return null;
  const cleaned = val.replace(PII_PATTERN, '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return null;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) return null;
  if (/^\+?\d[\d\s-]{8,}$/.test(cleaned)) return null;
  return cleaned.slice(0, 160);
}

function toFieldConfidence(rawVal: unknown, fallbackIfMissing: number): FieldConfidence {
  const num = Number(rawVal);
  if (Number.isFinite(num)) {
    const normalized = num > 1 ? num / 100 : num;
    return makeFieldConfidence(normalized);
  }
  return makeFieldConfidence(fallbackIfMissing);
}

function sanitizeParsedLeg(raw: any): RawExtractedLeg {
  const homeTeam = sanitizeTextField(raw?.homeTeam);
  const awayTeam = sanitizeTextField(raw?.awayTeam);
  const league = sanitizeTextField(raw?.league);
  const kickoffDateTime = sanitizeTextField(raw?.kickoffDateTime);
  const rawMarketText = sanitizeTextField(raw?.rawMarketText);
  const selection = sanitizeTextField(raw?.selection);
  const line =
    typeof raw?.line === 'number' && Number.isFinite(raw.line)
      ? raw.line
      : raw?.line !== null && raw?.line !== undefined && raw?.line !== '' && Number.isFinite(Number(raw.line))
      ? Number(raw.line)
      : null;
  const oddsRaw =
    typeof raw?.odds === 'number' && Number.isFinite(raw.odds)
      ? raw.odds
      : raw?.odds !== null && raw?.odds !== undefined && raw?.odds !== '' && Number.isFinite(Number(raw.odds))
      ? Number(raw.odds)
      : null;
  const odds = oddsRaw !== null && oddsRaw > 1.0 && oddsRaw <= 10000 ? Math.round(oddsRaw * 1000) / 1000 : null;
  const unreadableReason = sanitizeTextField(raw?.unreadableReason);

  const rawConf = raw?.confidence || {};
  const teamsScore =
    homeTeam && awayTeam
      ? toFieldConfidence(rawConf.teams, 0.85).score
      : Math.min(0.35, toFieldConfidence(rawConf.teams, 0.25).score);
  const marketScore = rawMarketText
    ? toFieldConfidence(rawConf.market, 0.85).score
    : Math.min(0.35, toFieldConfidence(rawConf.market, 0.25).score);
  const selectionScore = selection
    ? toFieldConfidence(rawConf.selection, 0.85).score
    : Math.min(0.35, toFieldConfidence(rawConf.selection, 0.25).score);
  const lineScore = toFieldConfidence(rawConf.line, line !== null ? 0.85 : 0.75).score;
  const oddsScore =
    odds !== null
      ? toFieldConfidence(rawConf.odds, 0.85).score
      : Math.min(0.45, toFieldConfidence(rawConf.odds, 0.35).score);
  const dateLeagueScore = toFieldConfidence(rawConf.dateLeague, league || kickoffDateTime ? 0.8 : 0.55).score;

  const confidence: LegFieldConfidences = {
    teams: makeFieldConfidence(teamsScore, homeTeam && awayTeam ? undefined : 'Unclear or missing team names'),
    market: makeFieldConfidence(marketScore, rawMarketText ? undefined : 'Unclear market wording'),
    selection: makeFieldConfidence(selectionScore, selection ? undefined : 'Unclear selection'),
    line: makeFieldConfidence(lineScore),
    odds: makeFieldConfidence(oddsScore, odds !== null ? undefined : 'Odds unreadable or absent'),
    dateLeague: makeFieldConfidence(dateLeagueScore),
  };

  return {
    homeTeam,
    awayTeam,
    league,
    kickoffDateTime,
    rawMarketText,
    selection,
    line,
    odds,
    unreadableReason,
    confidence,
  };
}

const SLIP_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    bookmakerName: { type: Type.STRING, nullable: true },
    totalOdds: { type: Type.NUMBER, nullable: true },
    stake: { type: Type.NUMBER, nullable: true },
    containsBookingCodeOnly: { type: Type.BOOLEAN },
    legs: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          homeTeam: { type: Type.STRING, nullable: true },
          awayTeam: { type: Type.STRING, nullable: true },
          league: { type: Type.STRING, nullable: true },
          kickoffDateTime: { type: Type.STRING, nullable: true },
          rawMarketText: { type: Type.STRING, nullable: true },
          selection: { type: Type.STRING, nullable: true },
          line: { type: Type.NUMBER, nullable: true },
          odds: { type: Type.NUMBER, nullable: true },
          unreadableReason: { type: Type.STRING, nullable: true },
          confidence: {
            type: Type.OBJECT,
            properties: {
              teams: { type: Type.NUMBER },
              market: { type: Type.NUMBER },
              selection: { type: Type.NUMBER },
              line: { type: Type.NUMBER },
              odds: { type: Type.NUMBER },
              dateLeague: { type: Type.NUMBER },
            },
            required: ['teams', 'market', 'selection', 'line', 'odds', 'dateLeague'],
          },
        },
        required: ['homeTeam', 'awayTeam', 'rawMarketText', 'selection', 'confidence'],
      },
    },
  },
  required: ['containsBookingCodeOnly', 'legs'],
};

const SYSTEM_PROMPT = `You are a strict sports bet slip OCR extractor.
Read ONLY the visible selections on the uploaded bet slip image and return strict JSON.
CRITICAL RULES:
1. NEVER guess or invent any unreadable, cropped, blurry, or obscured team, market, line, or odds. If any field is illegible or missing, return null for that field, set its confidence <= 0.35, and put a short explanation in unreadableReason.
2. NEVER transcribe, return, or store account numbers, user names, phone numbers, email addresses, wallet balances, ticket IDs, or booking codes. Ignore them completely.
3. If the image only shows a booking code without readable match legs, set containsBookingCodeOnly: true and legs: [].
4. Copy rawMarketText exactly as printed on the slip (e.g. "GG/NG", "O/U 2.5", "1X2", "Asian Handicap -0.5", "Multi Goals 1-3").
5. Put confidence scores between 0.0 and 1.0 for each field: teams, market, selection, line, odds, dateLeague.`;

export interface NormalizedSlipImage {
  buffer: Buffer;
  mimeType: 'image/jpeg';
  width: number;
  height: number;
}

export async function normalizeSlipImageServer(imageBuffer: Buffer): Promise<NormalizedSlipImage> {
  try {
    const pipeline = sharp(imageBuffer, { failOn: 'error' }).rotate();
    const meta = await pipeline.metadata();
    if (!meta.width || !meta.height) {
      throw new Error('Missing image dimensions');
    }

    const resized = await pipeline
      .resize({ width: MAX_IMAGE_WIDTH_PX, withoutEnlargement: true })
      .jpeg({ quality: JPEG_QUALITY })
      .toBuffer({ resolveWithObject: true });

    if (resized.data.byteLength > SLIP_SCANNER_CONFIG.maxImageBytesServer) {
      throw new SlipVisionError(
        'IMAGE_TOO_LARGE',
        'Image is too large even after resizing. Crop or choose a smaller screenshot.',
        413
      );
    }

    return {
      buffer: resized.data,
      mimeType: 'image/jpeg',
      width: resized.info.width,
      height: resized.info.height,
    };
  } catch (err: any) {
    if (err instanceof SlipVisionError) throw err;
    throw new SlipVisionError(
      'UNSUPPORTED_IMAGE_TYPE',
      'Unsupported image type or unreadable image file. Use PNG, JPG, or WebP.',
      400
    );
  }
}

interface ParsedUpstreamError {
  httpStatus: number | null;
  errorCode: string;
  retryable: boolean;
  visionCode: string;
  visionStatus: number;
  safeSummary: string;
}

function classifyGeminiUpstreamError(err: any): ParsedUpstreamError {
  const rawMsg = redactSecrets(String(err?.message || err || 'Unknown error'));
  let embeddedStatus = Number(err?.status || err?.code || 0) || null;
  let embeddedReason = '';
  let embeddedApiStatus = '';

  const jsonMatch = rawMsg.match(/\{[\s\S]*\}/);
  if (jsonMatch) {
    try {
      const parsed = JSON.parse(jsonMatch[0]);
      const eObj = parsed?.error || parsed;
      if (Number(eObj?.code)) embeddedStatus = Number(eObj.code);
      if (typeof eObj?.status === 'string') embeddedApiStatus = eObj.status;
      if (Array.isArray(eObj?.details)) {
        for (const d of eObj.details) {
          if (typeof d?.reason === 'string') {
            embeddedReason = d.reason;
            break;
          }
        }
      }
    } catch {
      // ignore non-JSON message
    }
  }

  const combined = `${embeddedApiStatus} ${embeddedReason} ${rawMsg}`;

  if (
    embeddedStatus === 429 ||
    /RESOURCE_EXHAUSTED|quota|rate\s*limit|too\s*many\s*requests/i.test(combined)
  ) {
    return {
      httpStatus: embeddedStatus || 429,
      errorCode: 'GEMINI_QUOTA_EXCEEDED',
      retryable: true,
      visionCode: 'GEMINI_QUOTA_EXCEEDED',
      visionStatus: 429,
      safeSummary: `HTTP ${embeddedStatus || 429}: ${redactSecrets(rawMsg).slice(0, 420)}`,
    };
  }

  if (
    embeddedStatus === 401 ||
    embeddedStatus === 403 ||
    /API_KEY_INVALID|API key not valid|UNAUTHENTICATED|PERMISSION_DENIED|invalid api key/i.test(combined)
  ) {
    return {
      httpStatus: embeddedStatus || 403,
      errorCode: 'GEMINI_AUTH_ERROR',
      retryable: false,
      visionCode: 'GEMINI_AUTH_ERROR',
      visionStatus: 503,
      safeSummary: `HTTP ${embeddedStatus || 403}: ${redactSecrets(rawMsg).slice(0, 420)}`,
    };
  }

  if (
    embeddedStatus === 404 ||
    /NOT_FOUND|model.*not\s*found|models\/.*not\s*found/i.test(combined)
  ) {
    return {
      httpStatus: embeddedStatus || 404,
      errorCode: 'GEMINI_MODEL_NOT_FOUND',
      retryable: false,
      visionCode: 'GEMINI_MODEL_NOT_FOUND',
      visionStatus: 503,
      safeSummary: `HTTP ${embeddedStatus || 404}: ${redactSecrets(rawMsg).slice(0, 420)}`,
    };
  }

  if (
    err?.name === 'AbortError' ||
    embeddedStatus === 408 ||
    embeddedStatus === 504 ||
    /timeout|timed\s*out|aborted/i.test(combined)
  ) {
    return {
      httpStatus: embeddedStatus || 504,
      errorCode: 'GEMINI_TIMEOUT',
      retryable: true,
      visionCode: 'GEMINI_TIMEOUT',
      visionStatus: 504,
      safeSummary: `Timeout: ${redactSecrets(rawMsg).slice(0, 420)}`,
    };
  }

  if (embeddedStatus === 400 && /unable to process input image|image|mime/i.test(combined)) {
    return {
      httpStatus: 400,
      errorCode: 'UNSUPPORTED_IMAGE_TYPE',
      retryable: false,
      visionCode: 'UNSUPPORTED_IMAGE_TYPE',
      visionStatus: 400,
      safeSummary: `HTTP 400: ${redactSecrets(rawMsg).slice(0, 420)}`,
    };
  }

  if (
    (embeddedStatus !== null && embeddedStatus >= 500) ||
    /ECONNRESET|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|fetch failed|network|unavailable|internal/i.test(combined)
  ) {
    return {
      httpStatus: embeddedStatus || 502,
      errorCode: 'GEMINI_SERVER_ERROR',
      retryable: true,
      visionCode: 'GEMINI_SERVER_ERROR',
      visionStatus: 502,
      safeSummary: `HTTP ${embeddedStatus || 502}: ${redactSecrets(rawMsg).slice(0, 420)}`,
    };
  }

  return {
    httpStatus: embeddedStatus,
    errorCode: 'GEMINI_SERVER_ERROR',
    retryable: false,
    visionCode: 'GEMINI_SERVER_ERROR',
    visionStatus: 502,
    safeSummary: `HTTP ${embeddedStatus ?? 'ERR'}: ${redactSecrets(rawMsg).slice(0, 420)}`,
  };
}

function stripJsonCodeFences(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('```')) {
    return trimmed
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
  }
  return trimmed;
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export type GeminiGenerateContentFn = (request: {
  model: string;
  contents: any[];
  config: Record<string, any>;
}) => Promise<{ text?: string | null }>;

export async function extractBetSlipWithGeminiVision(params: {
  imageBuffer: Buffer;
  mimeType: string;
  _generateContentFn?: GeminiGenerateContentFn;
  _retryDelayMs?: number;
}): Promise<VisionExtractionOutput> {
  const rawHash = computeImageSha256(params.imageBuffer);
  const cache = getVisionCache();
  const rawCached = cache.get(rawHash);
  if (rawCached && Date.now() - rawCached.cachedAt < CACHE_TTL_MS) {
    const geminiCallsToday = await getProviderCallCountToday('gemini_vision');
    return {
      ...rawCached.payload,
      cacheHit: true,
      imageHash: rawHash,
      geminiCallsUsed: 0,
      geminiCallsToday,
    };
  }

  const normalized = await normalizeSlipImageServer(params.imageBuffer);
  const normalizedHash = computeImageSha256(normalized.buffer);
  const normCached = cache.get(normalizedHash);
  if (normCached && Date.now() - normCached.cachedAt < CACHE_TTL_MS) {
    if (rawHash !== normalizedHash) {
      cache.set(rawHash, normCached);
    }
    const geminiCallsToday = await getProviderCallCountToday('gemini_vision');
    return {
      ...normCached.payload,
      cacheHit: true,
      imageHash: normalizedHash,
      geminiCallsUsed: 0,
      geminiCallsToday,
    };
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey && !params._generateContentFn) {
    await recordProviderCall({
      timestamp: new Date().toISOString(),
      provider: 'gemini_vision',
      endpoint: `models/${GEMINI_VISION_MODEL}:generateContent`,
      method: 'POST',
      statusCode: 503,
      ok: false,
      latencyMs: 0,
      syncMode: 'slip_scan',
      quotaHeaders: {},
      quotaRemaining: null,
      responseBody: 'GEMINI_API_KEY missing in server environment',
      error: 'GEMINI_API_KEY_MISSING',
    });
    throw new SlipVisionError(
      'GEMINI_API_KEY_MISSING',
      'Something went wrong on our side. Try again, or paste the legs.',
      503,
      0
    );
  }

  const generateFn: GeminiGenerateContentFn =
    params._generateContentFn ||
    (async (req) => {
      const ai = new GoogleGenAI({
        apiKey: apiKey!,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });
      return ai.models.generateContent(req as any);
    });

  const base64Image = normalized.buffer.toString('base64');
  const retryDelayMs = params._retryDelayMs ?? DEFAULT_RETRY_BACKOFF_MS;
  const maxAttempts = 2; // 1 initial attempt + 1 retry on 429 or transient 5xx/timeout
  let geminiCallsUsed = 0;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const attemptStart = Date.now();
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), ATTEMPT_TIMEOUT_MS);

    try {
      geminiCallsUsed++;
      const requestPayload = {
        model: GEMINI_VISION_MODEL,
        contents: [
          {
            role: 'user',
            parts: [
              {
                inlineData: {
                  mimeType: normalized.mimeType,
                  data: base64Image,
                },
              },
              {
                text: 'Extract every bet slip leg, bookmaker name, total odds, and stake if clearly visible. Ignore any personal account info, balances, and booking codes. Do not guess illegible text.',
              },
            ],
          },
        ],
        config: {
          systemInstruction: SYSTEM_PROMPT,
          responseMimeType: 'application/json',
          responseSchema: SLIP_RESPONSE_SCHEMA,
          thinkingConfig: {
            thinkingLevel: ThinkingLevel.LOW,
          },
          abortSignal: controller.signal,
        },
      };

      const response = await generateFn(requestPayload);
      clearTimeout(timeoutId);

      const latencyMs = Date.now() - attemptStart;
      const rawText = stripJsonCodeFences(String(response?.text || ''));

      if (!rawText) {
        await recordProviderCall({
          timestamp: new Date().toISOString(),
          provider: 'gemini_vision',
          endpoint: `models/${GEMINI_VISION_MODEL}:generateContent`,
          method: 'POST',
          statusCode: 200,
          ok: false,
          latencyMs,
          syncMode: `slip_scan_attempt_${attempt}`,
          quotaHeaders: {},
          quotaRemaining: null,
          responseBody: 'Empty vision response text',
          error: 'EMPTY_VISION_RESPONSE',
        });
        throw new SlipVisionError(
          'EMPTY_VISION_RESPONSE',
          "This doesn't look like a readable slip. Try a sharper, full-screen screenshot.",
          422,
          geminiCallsUsed
        );
      }

      let parsed: any;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        await recordProviderCall({
          timestamp: new Date().toISOString(),
          provider: 'gemini_vision',
          endpoint: `models/${GEMINI_VISION_MODEL}:generateContent`,
          method: 'POST',
          statusCode: 200,
          ok: false,
          latencyMs,
          syncMode: `slip_scan_attempt_${attempt}`,
          quotaHeaders: {},
          quotaRemaining: null,
          responseBody: redactSecrets(rawText).slice(0, 420),
          error: 'INVALID_VISION_JSON',
        });
        throw new SlipVisionError(
          'INVALID_VISION_JSON',
          "This doesn't look like a readable slip. Try a sharper, full-screen screenshot.",
          422,
          geminiCallsUsed
        );
      }

      const rawLegs = Array.isArray(parsed?.legs) ? parsed.legs : [];
      const legs = rawLegs.slice(0, 40).map(sanitizeParsedLeg);
      const totalOddsRaw = Number(parsed?.totalOdds);
      const stakeRaw = Number(parsed?.stake);

      const payload: CachedVisionEntry['payload'] = {
        bookmakerName: sanitizeTextField(parsed?.bookmakerName),
        totalOddsRead:
          Number.isFinite(totalOddsRaw) && totalOddsRaw > 1.0 && totalOddsRaw <= 1000000
            ? Math.round(totalOddsRaw * 100) / 100
            : null,
        stake:
          Number.isFinite(stakeRaw) && stakeRaw > 0 && stakeRaw <= 100000000
            ? Math.round(stakeRaw * 100) / 100
            : null,
        containsBookingCodeOnly: Boolean(parsed?.containsBookingCodeOnly) && legs.length === 0,
        legs,
      };

      await recordProviderCall({
        timestamp: new Date().toISOString(),
        provider: 'gemini_vision',
        endpoint: `models/${GEMINI_VISION_MODEL}:generateContent`,
        method: 'POST',
        statusCode: 200,
        ok: true,
        latencyMs,
        syncMode: `slip_scan_attempt_${attempt}`,
        quotaHeaders: {},
        quotaRemaining: null,
        responseBody: `OK (${legs.length} legs, ${normalized.width}x${normalized.height} JPEG)`,
        error: null,
      });

      const entry: CachedVisionEntry = { cachedAt: Date.now(), payload };
      if (cache.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = cache.keys().next().value;
        if (oldestKey) cache.delete(oldestKey);
      }
      cache.set(normalizedHash, entry);
      if (rawHash !== normalizedHash) {
        cache.set(rawHash, entry);
      }

      const geminiCallsToday = await getProviderCallCountToday('gemini_vision');

      return {
        ...payload,
        cacheHit: false,
        imageHash: normalizedHash,
        geminiCallsUsed,
        geminiCallsToday,
      };
    } catch (err: any) {
      clearTimeout(timeoutId);
      if (err instanceof SlipVisionError) {
        err.geminiCallsUsed = geminiCallsUsed;
        throw err;
      }

      const latencyMs = Date.now() - attemptStart;
      const classified = classifyGeminiUpstreamError(err);

      await recordProviderCall({
        timestamp: new Date().toISOString(),
        provider: 'gemini_vision',
        endpoint: `models/${GEMINI_VISION_MODEL}:generateContent`,
        method: 'POST',
        statusCode: classified.httpStatus,
        ok: false,
        latencyMs,
        syncMode: `slip_scan_attempt_${attempt}`,
        quotaHeaders: {},
        quotaRemaining: null,
        responseBody: classified.safeSummary,
        error: classified.errorCode,
      });

      if (classified.retryable && attempt < maxAttempts) {
        await sleep(retryDelayMs * attempt);
        continue;
      }

      const userMsg =
        classified.visionStatus === 429
          ? 'The scanner is busy right now. Try again in a minute, or paste the legs instead.'
          : classified.visionStatus === 400
          ? 'Unsupported image type or unreadable image file. Use PNG, JPG, or WebP.'
          : 'Something went wrong on our side. Try again, or paste the legs.';

      throw new SlipVisionError(
        classified.visionCode,
        userMsg,
        classified.visionStatus,
        geminiCallsUsed
      );
    }
  }

  throw new SlipVisionError(
    'GEMINI_SERVER_ERROR',
    'Something went wrong on our side. Try again, or paste the legs.',
    502,
    geminiCallsUsed
  );
}
