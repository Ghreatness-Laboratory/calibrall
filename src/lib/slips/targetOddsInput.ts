import { SLIP_BUILDER_GLOBAL_BOUNDS } from '@/lib/tiers';

/**
 * Parses target odds strings supporting both dot decimals ("1.55") and
 * comma decimals ("1,55"), while still allowing thousands separators ("1,000", "1,250.50").
 */
export function parseTargetOddsInput(raw: string | number | null | undefined): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : NaN;
  }
  const trimmed = String(raw ?? '').replace(/\s+/g, '').trim();
  if (!trimmed) return NaN;

  if (trimmed.includes(',') && trimmed.includes('.')) {
    const withoutThousands = trimmed.replace(/,/g, '');
    return /^\d+(\.\d+)?$/.test(withoutThousands) ? Number(withoutThousands) : NaN;
  }

  if (trimmed.includes(',')) {
    const parts = trimmed.split(',');
    if (parts.length === 2 && /^\d+$/.test(parts[0]) && /^\d+$/.test(parts[1])) {
      // Treat "1,000" or "10,000" (3 digits after comma, integer >= 1) as thousands;
      // treat "1,5", "1,50", "1,55", "2,75" as comma decimals.
      if (parts[1].length === 3 && Number(parts[0]) >= 1) {
        return Number(parts[0] + parts[1]);
      }
      return Number(`${parts[0]}.${parts[1]}`);
    }
    const stripped = trimmed.replace(/,/g, '');
    return /^\d+$/.test(stripped) ? Number(stripped) : NaN;
  }

  return /^\d+(\.\d+)?$/.test(trimmed) ? Number(trimmed) : NaN;
}

export function formatTargetRangeMessage(
  minOdds: number = SLIP_BUILDER_GLOBAL_BOUNDS.minTargetOdds,
  maxOdds: number = SLIP_BUILDER_GLOBAL_BOUNDS.maxTargetOdds
): string {
  const minText = minOdds.toFixed(2);
  const maxText = maxOdds.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `Enter a target between ${minText} and ${maxText}.`;
}
