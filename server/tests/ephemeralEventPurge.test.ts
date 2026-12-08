import { buildExpiredEphemeralCandidateFilter } from '../src/services/ephemeralEventPurge';
import { CURATED_EVENT_IDS } from '../src/seedData';
import { LIVE_CONFIRMATION_WINDOW_MS } from '../src/utils/eventSchedule';

describe('buildExpiredEphemeralCandidateFilter', () => {
  it('exclui catálogo curado e limita por startDate ou date YMD', () => {
    const now = new Date('2026-06-15T18:00:00-03:00');
    const filter = buildExpiredEphemeralCandidateFilter(now);
    const cutoff = new Date(now.getTime() - LIVE_CONFIRMATION_WINDOW_MS);

    expect(filter.id).toEqual({ $nin: CURATED_EVENT_IDS });
    expect(filter.curated).toEqual({ $ne: true });

    const or = filter.$or as Record<string, unknown>[];
    expect(or).toEqual(
      expect.arrayContaining([
        { startDate: { $lte: cutoff } },
        { date: { $type: 'string', $lte: '2026-06-15' } },
      ])
    );
  });
});