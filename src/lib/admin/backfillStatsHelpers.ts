export interface BackfillCursorProgress {
  nextOffset: number;
  rowsLeft: number;
  hasMore: boolean;
  stillPending: number;
}

/**
 * Because each backfill POST re-queries only fixtures that are STILL missing stats,
 * updated fixtures drop out of `candidates` on the next batch while skipped fixtures
 * stay at the front. Advancing the cursor only by `rowsSkipped` ensures zero fixtures
 * are jumped over between batches.
 */
export function computeBackfillBatchOffsets(params: {
  totalCandidates: number;
  offset: number;
  rowsUpdated: number;
  rowsSkipped: number;
}): BackfillCursorProgress {
  const totalCandidates = Math.max(0, Math.floor(params.totalCandidates));
  const offset = Math.max(0, Math.floor(params.offset));
  const rowsUpdated = Math.max(0, Math.floor(params.rowsUpdated));
  const rowsSkipped = Math.max(0, Math.floor(params.rowsSkipped));

  const nextOffset = offset + rowsSkipped;
  const remainingAfterUpdates = Math.max(0, totalCandidates - rowsUpdated);
  const rowsLeft = Math.max(0, remainingAfterUpdates - nextOffset);
  const hasMore = rowsLeft > 0;

  return {
    nextOffset,
    rowsLeft,
    hasMore,
    stillPending: remainingAfterUpdates,
  };
}
