/**
 * Espelha a lógica de resolveApifyWizardReviewCounts (frontend) para regressão.
 * Se alterar apifyGeminiCollectWizard.ts, atualize este teste.
 */
function resolveApifyWizardReviewCounts(input: {
  trackedEventIds: string[];
  collectOutcome: { counts: { pending: number; published: number } } | null;
  pendingInDatabase: number;
  pendingFromLastCollect?: number;
}): { pendingReview: number; published: number; usesTrackedIds: boolean } {
  const c = input.collectOutcome?.counts;
  if (input.trackedEventIds.length > 0 && c) {
    return {
      pendingReview: c.pending,
      published: c.published,
      usesTrackedIds: true,
    };
  }
  const fallbackPending = Math.max(
    input.pendingInDatabase ?? 0,
    input.pendingFromLastCollect ?? 0
  );
  return {
    pendingReview: fallbackPending,
    published: 0,
    usesTrackedIds: false,
  };
}

describe('resolveApifyWizardReviewCounts', () => {
  it('ignora fila global quando há IDs da coleta já publicados', () => {
    const r = resolveApifyWizardReviewCounts({
      trackedEventIds: ['ev-1'],
      collectOutcome: { counts: { pending: 0, published: 1 } },
      pendingInDatabase: 12,
    });
    expect(r.pendingReview).toBe(0);
    expect(r.published).toBe(1);
    expect(r.usesTrackedIds).toBe(true);
  });
});