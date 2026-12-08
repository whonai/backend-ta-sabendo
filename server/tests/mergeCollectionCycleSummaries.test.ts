import { describe, expect, it } from '@jest/globals';
import {
  emptyApifyGeminiCollectMeta,
  emptyApifyGeminiReelsCollectMeta,
  emptyCollectionSummary,
  mergeCollectionCycleSummaries,
} from '../src/services/instagram/collectionCycleTypes';

describe('mergeCollectionCycleSummaries', () => {
  it('soma eventos e preserva metas de reels e posts', () => {
    const reels = emptyCollectionSummary();
    reels.targetUsername = 'foo';
    reels.reelsGemini = emptyApifyGeminiReelsCollectMeta('foo');
    reels.reelsGemini.reelsFromApi = 2;
    reels.pendingEventsCreated = 1;
    reels.createdPendingEventIds.push('e1');

    const posts = emptyCollectionSummary();
    posts.apifyGemini = emptyApifyGeminiCollectMeta('foo');
    posts.storiesFromApi = 4;
    posts.pendingEventsCreated = 2;
    posts.createdPendingEventIds.push('e2', 'e3');

    const merged = mergeCollectionCycleSummaries(reels, posts);
    expect(merged.pendingEventsCreated).toBe(3);
    expect(merged.createdPendingEventIds).toEqual(['e1', 'e2', 'e3']);
    expect(merged.reelsGemini?.reelsFromApi).toBe(2);
    expect(merged.apifyGemini?.sourceUsername).toBe('foo');
    expect(merged.storiesFromApi).toBe(4);
  });
});