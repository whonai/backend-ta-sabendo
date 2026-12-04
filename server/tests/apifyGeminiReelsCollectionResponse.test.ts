import {
  apifyGeminiReelsCollectionResponseFromSummary,
  emptyApifyGeminiReelsCollectMeta,
  emptyCollectionSummary,
} from '../src/services/instagram/collectionCycleTypes';

describe('apifyGeminiReelsCollectionResponseFromSummary', () => {
  it('reporta eventos criados', () => {
    const summary = emptyCollectionSummary();
    summary.targetUsername = 'agenda_ba';
    summary.reelsGemini = emptyApifyGeminiReelsCollectMeta('agenda_ba');
    summary.reelsGemini.reelsFromApi = 2;
    summary.reelsGemini.reelsFrameExtracted = 2;
    summary.pendingEventsCreated = 3;
    const res = apifyGeminiReelsCollectionResponseFromSummary(summary);
    expect(res.success).toBe(true);
    expect(res.code).toBe('collection_apify_reels_events_created');
    expect(res.message).toContain('3 evento(s)');
  });

  it('reporta reels vazios', () => {
    const summary = emptyCollectionSummary();
    summary.targetUsername = 'vazio';
    summary.reelsGemini = emptyApifyGeminiReelsCollectMeta('vazio');
    const res = apifyGeminiReelsCollectionResponseFromSummary(summary);
    expect(res.code).toBe('collection_apify_reels_empty');
  });
});