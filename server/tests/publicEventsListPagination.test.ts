import { applyPublicEventsDateHorizon } from '../src/services/events/publicEventsListPagination';
import { resolvePublicEventsWhenYmdRange } from '../src/utils/eventSchedule';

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

  it('when=this_week usa range fechado de hoje até domingo', () => {
    const reference = new Date('2025-12-10T15:00:00-03:00');
    jest.useFakeTimers();
    jest.setSystemTime(reference);
    const filter: Record<string, unknown> = { citySlug: 'feira-de-santana-ba' };
    applyPublicEventsDateHorizon(filter, { when: 'this_week' });

    const { startYmd, endYmd } = resolvePublicEventsWhenYmdRange('this_week', reference);
    expect(startYmd).toBe('2025-12-10');
    expect(endYmd).toBe('2025-12-14');
    expect(filter.$and).toEqual([
      {
        $or: [
          { date: { $gte: startYmd, $lte: endYmd } },
          {
            startDate: {
              $gte: new Date(`${startYmd}T00:00:00-03:00`),
              $lte: new Date(`${endYmd}T23:59:59.999-03:00`),
            },
          },
        ],
      },
    ]);
    jest.useRealTimers();
  });

  it('when=weekend usa range fechado de sexta até domingo da semana', () => {
    const reference = new Date('2025-12-10T15:00:00-03:00');
    jest.useFakeTimers();
    jest.setSystemTime(reference);
    const filter: Record<string, unknown> = {};
    applyPublicEventsDateHorizon(filter, { when: 'weekend' });

    const { startYmd, endYmd } = resolvePublicEventsWhenYmdRange('weekend', reference);
    expect(startYmd).toBe('2025-12-12');
    expect(endYmd).toBe('2025-12-14');
    expect(filter.$and).toEqual([
      {
        $or: [
          { date: { $gte: startYmd, $lte: endYmd } },
          {
            startDate: {
              $gte: new Date(`${startYmd}T00:00:00-03:00`),
              $lte: new Date(`${endYmd}T23:59:59.999-03:00`),
            },
          },
        ],
      },
    ]);
    jest.useRealTimers();
  });

  it('filtro explícito de dia aceita só startDate', () => {
    const filter: Record<string, unknown> = {};
    applyPublicEventsDateHorizon(filter, { date: '2026-12-20' });

    expect(filter.$and).toEqual([
      {
        $or: [
          { date: { $gte: '2026-12-20', $lte: '2026-12-20' } },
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