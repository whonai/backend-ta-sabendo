import {
  apifyGeminiCollectionResponseFromSummary,
  emptyApifyGeminiCollectMeta,
  emptyCollectionSummary,
} from '../src/services/instagram/collectionCycleTypes';

describe('apifyGeminiCollectionResponseFromSummary', () => {
  it('mensagem quando slides sem tag de local', () => {
    const summary = emptyCollectionSummary();
    summary.targetUsername = 'divulgador';
    summary.apifyGemini = {
      ...emptyApifyGeminiCollectMeta('divulgador'),
      postsSkippedNoPostLocation: 8,
    };
    summary.profilesActive = 1;
    summary.storiesFromApi = 8;
    summary.storiesNew = 0;

    const res = apifyGeminiCollectionResponseFromSummary(summary, 'posts');
    expect(res.code).toBe('collection_apify_posts_no_location');
    expect(res.message).toContain('fonte dos posts');
    expect(res.message).toContain('tag de local');
  });

  it('mensagem quando pending criado', () => {
    const summary = emptyCollectionSummary();
    summary.apifyGemini = {
      ...emptyApifyGeminiCollectMeta('baroficial'),
      instagramRole: 'establishment_auto_registered',
      establishmentAutoRegistered: true,
      postsResolvedVenueFromTag: 2,
      venueIdsFromPostTags: ['venue_ig_loc_x'],
    };
    summary.profilesActive = 1;
    summary.storiesFromApi = 2;
    summary.storiesNew = 2;
    summary.storiesProcessed = 2;
    summary.pendingEventsCreated = 1;

    const res = apifyGeminiCollectionResponseFromSummary(summary, 'posts');
    expect(res.code).toBe('collection_apify_posts_events_created');
    expect(res.message).toContain('reconhecido como estabelecimento');
    expect(res.message).toContain('revisão');
  });
});