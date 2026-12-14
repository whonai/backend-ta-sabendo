jest.mock('../src/services/instagram/instagramUrlFlyerIngestService', () => ({}));

import { emptyCollectionSummary } from '../src/services/instagram/collectionCycleTypes';
import { buildRadarPipelineRunMetrics } from '../src/services/instagram/radarRunMetrics';

describe('buildRadarPipelineRunMetrics', () => {
  it('pendentes únicos por ID (reels+posts não duplica contador)', () => {
    const summary = emptyCollectionSummary();
    summary.storiesFromApi = 1;
    summary.createdPendingEventIds = ['e1', 'e2', 'e3'];
    summary.pendingEventsCreated = 9;

    const batch = {
      handles: ['foo'],
      fromEnvOverride: false,
      profilesSkippedInactive: 0,
      results: [
        {
          handle: 'foo',
          profileId: 'p1',
          summary,
          eventsCreated: 9,
          emptyRun: false,
          autoPaused: false,
        },
      ],
    };

    const metrics = buildRadarPipelineRunMetrics({
      batch,
      override: null,
      urlQueue: { staleReleased: 0, processed: [], remainingQueued: 0 },
    });

    expect(metrics.totalCollected).toBe(1);
    expect(metrics.pendingCreated).toBe(3);
    expect(metrics.createdPendingEventIds).toEqual(['e1', 'e2', 'e3']);
  });
});