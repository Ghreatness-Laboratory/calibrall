import crypto from 'node:crypto';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  FieldConfidence,
  LegFieldConfidences,
  makeFieldConfidence,
  RawExtractedLeg,
} from './scannerTypes';

export class SlipVisionError extends Error {
  code: string;
  status: number;

  constructor(code: string, message: string, status: number = 500) {
    super(message);
    this.name = 'SlipVisionError';
    this.code = code;
    this.status = status;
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
}

interface CachedVisionEntry {
  cachedAt: number;
  payload: Omit<VisionExtractionOutput, 'cacheHit' | 'imageHash'>;
}

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 500;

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

const PII_PATTERN =
  /\b(?:account|acct|wallet|balance|user\s*id|username|booking\s*code|coupon\s*code|ticket\s*(?:id|no)|bet\s*id)\s*[:#-]?\s*[a-z0-9._-]+/gi;

function sanitizeTextField(val: unknown): string | null {
  if (typeof val !== 'string') return null;
  const cleaned = val.replace(PII_PATTERN, '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return null;
  // Never persist email addresses or phone-like digit strings accidentally copied from slip header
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
    homeTeam && awayTeam ? toFieldConfidence(rawConf.teams, 0.85).score : Math.min(0.35, toFieldConfidence(rawConf.teams, 0.25).score);
  const marketScore = rawMarketText
    ? toFieldConfidence(rawConf.market, 0.85).score
    : Math.min(0.35, toFieldConfidence(rawConf.market, 0.25).score);
  const selectionScore = selection
    ? toFieldConfidence(rawConf.selection, 0.85).score
    : Math.min(0.35, toFieldConfidence(rawConf.selection, 0.25).score);
  const lineScore = toFieldConfidence(rawConf.line, line !== null ? 0.85 : 0.75).score;
  const oddsScore = odds !== null ? toFieldConfidence(rawConf.odds, 0.85).score : Math.min(0.45, toFieldConfidence(rawConf.odds, 0.35).score);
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

export async function extractBetSlipWithGeminiVision(params: {
  imageBuffer: Buffer;
  mimeType: string;
}): Promise<VisionExtractionOutput> {
  const imageHash = computeImageSha256(params.imageBuffer);
  const cache = getVisionCache();
  const cached = cache.get(imageHash);
  if (cached && Date.now() - cached.cachedAt < CACHE_TTL_MS) {
    return {
      ...cached.payload,
      cacheHit: true,
      imageHash,
    };
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new SlipVisionError(
      'GEMINI_API_KEY_MISSING',
      'Vision extraction requires GEMINI_API_KEY on the server. Add GEMINI_API_KEY or use "Type or paste the legs" below.',
      503
    );
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const base64Image = params.imageBuffer.toString('base64');

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: [
        {
          role: 'user',
          parts: [
            {
              inlineData: {
                mimeType: params.mimeType,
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
        temperature: 0.1,
        thinkingConfig: {
          thinkingLevel: ThinkingLevel.LOW,
        },
      },
    });

    const rawText = response.text?.trim();
    if (!rawText) {
      throw new SlipVisionError(
        'EMPTY_VISION_RESPONSE',
        'The vision model could not read any structured data from this image. Try a clearer crop or paste the legs.',
        422
      );
    }

    let parsed: any;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      throw new SlipVisionError(
        'INVALID_VISION_JSON',
        'Could not parse structured slip fields from the uploaded screenshot. Please try a clearer image or paste the legs.',
        422
      );
    }

    const rawLegs = Array.isArray(parsed?.legs) ? parsed.legs : [];
    const legs = rawLegs.slice(0, 40).map(sanitizeParsedLeg);
    const totalOddsRaw = Number(parsed?.totalOdds);
    const stakeRaw = Number(parsed?.stake);

    const payload: Omit<VisionExtractionOutput, 'cacheHit' | 'imageHash'> = {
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

    if (cache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = cache.keys().next().value;
      if (oldestKey) cache.delete(oldestKey);
    }
    cache.set(imageHash, { cachedAt: Date.now(), payload });

    return {
      ...payload,
      cacheHit: false,
      imageHash,
    };
  } catch (err: any) {
    if (err instanceof SlipVisionError) throw err;

    const status = Number(err?.status || err?.code || 0);
    const msg = String(err?.message || err || '');
    if (
      status === 429 ||
      /RESOURCE_EXHAUSTED|quota|rate\s*limit|429/i.test(msg)
    ) {
      throw new SlipVisionError(
        'GEMINI_QUOTA_EXCEEDED',
        'Gemini vision free-tier quota was reached. Please wait a moment and retry, or use "Type or paste the legs".',
        429
      );
    }

    if (status === 401 || status === 403 || /API_KEY_INVALID|invalid api key/i.test(msg)) {
      throw new SlipVisionError(
        'GEMINI_AUTH_ERROR',
        'Server GEMINI_API_KEY was rejected. Verify the environment variable and retry, or use "Type or paste the legs".',
        503
      );
    }

    throw new SlipVisionError(
      'GEMINI_EXTRACTION_FAILED',
      'Could not extract this bet slip image cleanly. Please check clarity or use "Type or paste the legs".',
      502
    );
  }
}
