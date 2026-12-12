import EventModel from '../src/models/event';
import { clearAllPendingEvents } from '../src/services/events/clearPendingEvents';
import { purgeEventById } from '../src/services/ephemeralEventPurge';

jest.mock('../src/models/event', () => ({
  __esModule: true,
  default: {
    find: jest.fn(),
  },
}));

jest.mock('../src/services/ephemeralEventPurge', () => ({
  purgeEventById: jest.fn().mockResolvedValue(undefined),
}));

describe('clearAllPendingEvents', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('remove todos os pending e retorna ids', async () => {
    const lean = jest.fn().mockResolvedValue([{ id: 'a-1' }, { id: 'a-2' }]);
    const select = jest.fn().mockReturnValue({ lean });
    (EventModel.find as jest.Mock).mockReturnValue({ select });

    const result = await clearAllPendingEvents();

    expect(EventModel.find).toHaveBeenCalledWith({ status: 'pending' });
    expect(purgeEventById).toHaveBeenCalledTimes(2);
    expect(result.deletedCount).toBe(2);
    expect(result.deletedIds).toEqual(['a-1', 'a-2']);
  });

  it('filtra por source quando informado', async () => {
    const lean = jest.fn().mockResolvedValue([]);
    const select = jest.fn().mockReturnValue({ lean });
    (EventModel.find as jest.Mock).mockReturnValue({ select });

    await clearAllPendingEvents({ source: 'instagram' });

    expect(EventModel.find).toHaveBeenCalledWith({ status: 'pending', source: 'instagram' });
  });
});