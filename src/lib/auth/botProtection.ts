import { NextResponse } from 'next/server';

const KNOWN_CRAWLER_PATTERNS: RegExp[] = [
  /googlebot/i,
  /bingbot/i,
  /slurp/i,
  /duckduckbot/i,
  /baiduspider/i,
  /yandexbot/i,
  /sogou/i,
  /exabot/i,
  /facebot/i,
  /facebookexternalhit/i,
  /ia_archiver/i,
  /ahrefsbot/i,
  /semrushbot/i,
  /mj12bot/i,
  /dotbot/i,
  /petalbot/i,
  /bytespider/i,
  /gptbot/i,
  /claudebot/i,
  /anthropic-ai/i,
  /ccbot/i,
  /applebot/i,
  /twitterbot/i,
  /linkedinbot/i,
  /amazonbot/i,
  /perplexitybot/i,
  /oai-searchbot/i,
  /meta-externalagent/i,
  /scrapy/i,
  /python-requests/i,
  /httpx/i,
  /\bcrawler\b/i,
  /\bspider\b/i,
  /headlesschrome/i,
];

const API_CRAWLER_EXEMPT_PREFIXES = [
  '/api/webhooks/paystack',
  '/api/payments/paystack/webhook',
];

export function isKnownCrawlerUserAgent(userAgent: string | null | undefined): boolean {
  if (!userAgent) return false;
  const ua = userAgent.trim();
  if (!ua) return false;
  return KNOWN_CRAWLER_PATTERNS.some((pattern) => pattern.test(ua));
}

export function extractClientIp(request: Request): string {
  const xff = request.headers.get('x-forwarded-for');
  if (xff) {
    const first = xff.split(',')[0]?.trim();
    if (first) return first;
  }
  const realIp = request.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp;
  const cfIp = request.headers.get('cf-connecting-ip')?.trim();
  if (cfIp) return cfIp;
  return 'unknown';
}

export function shouldBlockApiCrawler(
  pathname: string,
  request: Request
): NextResponse | null {
  if (!pathname.startsWith('/api/')) return null;
  if (API_CRAWLER_EXEMPT_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
    return null;
  }
  // Allow authenticated internal cron/admin secret callers regardless of UA
  if (
    request.headers.get('x-sync-secret') ||
    request.headers.get('x-admin-secret') ||
    request.headers.get('authorization')?.startsWith('Bearer ')
  ) {
    return null;
  }

  const ua = request.headers.get('user-agent');
  if (!isKnownCrawlerUserAgent(ua)) {
    return null;
  }

  return NextResponse.json(
    {
      error: 'Automated crawlers are not permitted on API routes.',
      code: 'BOT_BLOCKED',
    },
    {
      status: 403,
      headers: {
        'Cache-Control': 'public, max-age=300',
        'X-Robots-Tag': 'noindex, nofollow',
      },
    }
  );
}
