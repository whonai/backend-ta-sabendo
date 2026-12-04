import { getCollectOutcomeForEventIds } from '../src/services/instagram/collectOutcomeStatus';

jest.mock('../src/models/event', () => ({
  __esModule: true,
  default: {
    find: jest.fn(),
  },
}));

import EventModel from '../src/models/event';

describe('getCollectOutcomeForEventIds', () => {
  it('conta pending e published no banco', async () => {
    (EventModel.find as jest.Mock).mockReturnValue({
      lean: () =>
        Promise.resolve([
          { id: 'a', status: 'pending', title: 'Show A' },
          { id: 'b', status: 'published', title: 'Show B' },
        ]),
    });

    const snap = await getCollectOutcomeForEventIds(['a', 'b', 'c']);
    expect(snap.counts.pending).toBe(1);
    expect(snap.counts.published).toBe(1);
    expect(snap.counts.missing).toBe(1);
    expect(snap.events.find((e) => e.id === 'b')?.onPublicMap).toBe(true);
  });
});