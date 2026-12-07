import { applyPublicEventsDateHorizon } from '../src/services/events/publicEventsListPagination';

describe('applyPublicEventsDateHorizon', () => {
  it('inclui startDate quando date legado foi removido na ingestão Sympla', () => {
    const filter: Record<string, unknown> = { citySlug: 'feira-de-santana-ba' };
    applyPublicEventsDateHorizon(filter, {});

    expect(filter.date).toBeUndefined();
    expect(filter.$and).toEqual([
      {
        $or: [
          { date: expect.objectContaining({ $gte: expect.any(String), $lte: expect.any(String) }) },
          {
            startDate: {
              $gte: expect.any(Date),
              $lte: expect.any(Date),
            },
          },
        ],
      },
    ]);
  });

  it('filtro explícito de dia aceita só startDate', () => {
    const filter: Record<string, unknown> = {};
    applyPublicEventsDateHorizon(filter, { date: '2026-12-20' });

    expect(filter.$and).toEqual([
      {
        $or: [
          { date: '2026-12-20' },
          {
            startDate: {
              $gte: new Date('2026-12-20T00:00:00-03:00'),
              $lte: new Date('2026-12-20T23:59:59.999-03:00'),
            },
          },
        ],
      },
    ]);
  });
});