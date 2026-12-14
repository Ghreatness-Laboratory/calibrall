'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { ProductItem } from '@/lib/creators';

export default function CompanyProductsList({
  products,
}: {
  products: ProductItem[];
}) {
  const [showAll, setShowAll] = useState(false);

  const describedProducts = products.filter(
    (p) => Boolean(p.current) || Boolean(p.description && p.description.trim().length > 0)
  );
  const additionalProducts = products.filter(
    (p) => !p.current && (!p.description || p.description.trim().length === 0)
  );

  const renderProductRow = (product: ProductItem) => {
    const desc = product.description?.trim() || '';
    const isCalibrall = Boolean(product.current) || product.name.toLowerCase() === 'calibrall';
    const hasExternalUrl = !isCalibrall && Boolean(product.url && product.url.trim().length > 0);

    const inner = (
      <div className="py-3.5 flex items-center justify-between gap-3 min-w-0">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-[14px] font-semibold text-[var(--text)] leading-snug truncate">
              {product.name}
            </span>
            {isCalibrall && (
              <span className="px-2 py-0.5 rounded-[6px] bg-[var(--accent-soft)] text-[var(--accent)] text-[10.5px] font-semibold leading-none shrink-0">
                Live
              </span>
            )}
          </div>
          {desc && (
            <p className="text-[12.5px] text-[var(--text-2)] leading-snug line-clamp-1 mt-0.5">
              {desc}
            </p>
          )}
        </div>
        <ChevronRight className="w-4 h-4 text-[var(--text-3)] shrink-0" strokeWidth={1.8} />
      </div>
    );

    if (isCalibrall) {
      return (
        <Link
          key={product.name}
          href="/"
          className="block hover:bg-[var(--surface)]/60 transition-colors -mx-1 px-1 rounded-[8px]"
        >
          {inner}
        </Link>
      );
    }

    if (hasExternalUrl) {
      return (
        <a
          key={product.name}
          href={product.url}
          target="_blank"
          rel="noopener noreferrer"
          className="block hover:bg-[var(--surface)]/60 transition-colors -mx-1 px-1 rounded-[8px]"
        >
          {inner}
        </a>
      );
    }

    return (
      <div key={product.name} className="min-w-0">
        {inner}
      </div>
    );
  };

  return (
    <div className="border-y border-[var(--line)] divide-y divide-[var(--line)]">
      {describedProducts.map(renderProductRow)}

      <button
        type="button"
        onClick={() => setShowAll((prev) => !prev)}
        aria-expanded={showAll}
        className="w-full py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[var(--surface)]/60 transition-colors -mx-1 px-1 rounded-[8px]"
      >
        <span className="text-[13.5px] font-medium text-[var(--text)] tabular-nums">
          All products ({products.length})
        </span>
        {showAll ? (
          <ChevronDown className="w-4 h-4 text-[var(--text-3)] shrink-0" strokeWidth={1.8} />
        ) : (
          <ChevronRight className="w-4 h-4 text-[var(--text-3)] shrink-0" strokeWidth={1.8} />
        )}
      </button>

      {showAll && additionalProducts.map(renderProductRow)}
    </div>
  );
}
