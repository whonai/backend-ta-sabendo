import {
  resolveInstagramRadarUrlCollectPresentation,
  validateInstagramRadarMediaUrl,
} from '../src/services/instagram/instagramRadarUrlCollectPresentation';
import { emptyCollectionSummary } from '../src/services/instagram/collectionCycleTypes';

describe('instagram radar collect by url', () => {
  it('validates instagram media urls', () => {
    expect(validateInstagramRadarMediaUrl('').ok).toBe(false);
    expect(validateInstagramRadarMediaUrl('https://www.instagram.com/p/AbCd123/').ok).toBe(true);
    expect(validateInstagramRadarMediaUrl('https://www.instagram.com/reel/XyZ_/').ok).toBe(true);
    const reel = validateInstagramRadarMediaUrl('https://www.instagram.com/reel/XyZ_/');
    if (reel.ok) {
      expect(reel.mediaKind).toBe('reel');
    }
  });

  it('maps pending creation', () => {
    const summary = emptyCollectionSummary();
    summary.createdPendingEventIds = ['evt-1'];
    summary.pendingEventsCreated = 1;
    const p = resolveInstagramRadarUrlCollectPresentation(summary, 'post');
    expect(p.resultStatus).toBe('pending');
    expect(p.success).toBe(true);
  });

  it('maps not_event discard', () => {
    const summary = emptyCollectionSummary();
    summary.storiesIgnoredNotEvent = 1;
    summary.storiesFromApi = 1;
    const p = resolveInstagramRadarUrlCollectPresentation(summary, 'reel');
    expect(p.resultStatus).toBe('discarded');
    expect(p.code).toBe('radar_url_not_event');
  });
});