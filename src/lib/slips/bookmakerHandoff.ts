import { cleanDisplayText } from '@/lib/utils/formatText';

// Calibrall cannot create real booking codes: only the bookmaker's own system can issue one.
// This panel does the part that is possible: a clean, numbered list of the selections to copy,
// and a link to the bookmaker so the user can add them and press the bookmaker's own Share/Booking code.
export const BOOKMAKER_TARGETS = [
  { id: 'sportybet', name: 'SportyBet', url: 'https://www.sportybet.com/ng/' },
  { id: '1xbet', name: '1xBet', url: 'https://1xbet.ng/' },
  { id: 'bet9ja', name: 'Bet9ja', url: 'https://sports.bet9ja.com/' },
  { id: 'football', name: 'football.com', url: 'https://www.football.com/ng/' },
  { id: 'stake', name: 'Stake', url: 'https://stake.com/sports/home' },
] as const;

export type SlipLike = {
  combinedOdds?: number;
  legs: Array<{
    matchLabel?: string;
    marketName?: string;
    selection?: string;
    decimalOdds?: number;
    odds?: number;
  }>;
};

export function formatSlipForBookmaker(slip: SlipLike, bookmakerName: string): string {
  const lines = [`Calibrall slip for ${bookmakerName}`];
  slip.legs.forEach((leg, i) => {
    const odds = Number(leg.decimalOdds ?? leg.odds);
    const oddsTxt = Number.isFinite(odds) && odds > 1 ? ` @${odds.toFixed(2)}` : '';
    const market = leg.marketName ? `${cleanDisplayText(leg.marketName)}: ` : '';
    lines.push(
      `${i + 1}. ${cleanDisplayText(leg.matchLabel || '')} | ${market}${cleanDisplayText(leg.selection || '')}${oddsTxt}`
    );
  });
  if (Number.isFinite(Number(slip.combinedOdds))) {
    lines.push(`Combined (Calibrall estimate): ${Number(slip.combinedOdds).toFixed(2)}`);
  }
  lines.push('Prices are Calibrall estimates, not live bookmaker prices. Check each price before you bet.');
  return lines.join('\n');
}

