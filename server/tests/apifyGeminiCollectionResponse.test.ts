import {
  apifyGeminiCollectionResponseFromSummary,
  emptyApifyGeminiCollectMeta,
  emptyCollectionSummary,
} from '../src/services/instagram/collectionCycleTypes';

describe('apifyGeminiCollectionResponseFromSummary', () => {
  it('mensagem quando slides sem tag mas processados no Gemini', () => {
    const summary = emptyCollectionSummary();
    summary.targetUsername = 'divulgador';
    summary.apifyGemini = {
      ...emptyApifyGeminiCollectMeta('divulgador'),
      postsProcessedWithoutLocationTag: 8,
    };
    summary.profilesActive = 1;
    summary.storiesFromApi = 8;
    summary.storiesNew = 8;
    summary.storiesProcessed = 8;
    summary.pendingEventsCreated = 2;

    const res = apifyGeminiCollectionResponseFromSummary(summary, 'posts');
    expect(res.code).toBe('collection_apify_posts_events_created');
    expect(res.message).toContain('Gemini');
    expect(res.message).toContain('revisão');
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