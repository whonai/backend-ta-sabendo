import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import DeletedEventModel from '../src/models/deletedEvent';
import EventModel from '../src/models/event';
import { buildDeletedEventRecord } from '../src/services/events/deletedEvents';
import {
  persistFlyerAsPending,
  persistFlyerRowsSkippingDuplicates,
  type FlyerPersistBody,
} from '../src/services/events/flyerIaPersistService';
import { formatYmdInBahia } from '../src/utils/eventSchedule';

jest.mock('uuid', () => ({ v4: () => 'uuid-teste' }));

const DATE = formatYmdInBahia(new Date(Date.now() + 5 * 86400000));

const BODY: FlyerPersistBody = {
  title: 'Forró do Tomba',
  category: 'shows',
  date: DATE,
  startTime: '20:00',
  venueName: 'Praça do Tomba',
  address: 'Praça do Tomba, s/n',
  city: 'Feira de Santana',
  state: 'BA',
  lat: -12.27,
  lng: -38.95,
  geoPrecision: 'exact',
  source: 'instagram',
};

function query(rows: unknown) {
  const chain = {
    select: () => chain,
    sort: () => chain,
    limit: () => chain,
    lean: async () => rows,
  };
  return chain as never;
}

beforeEach(() => {
  jest.restoreAllMocks();
  jest.spyOn(console, 'info').mockImplementation(() => undefined);
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  jest.spyOn(EventModel, 'find').mockReturnValue(query([]));
  jest.spyOn(EventModel, 'findOne').mockReturnValue(query(null));
  jest.spyOn(EventModel, 'updateOne').mockResolvedValue({} as never);
  jest
    .spyOn(DeletedEventModel, 'find')
    .mockReturnValue(query([buildDeletedEventRecord({ ...BODY, id: 'flyer_ia-antigo' })]));
});

describe('flyer de um evento apagado', () => {
  it('no fluxo automático é contado como descartado e não grava', async () => {
    const result = await persistFlyerRowsSkippingDuplicates([BODY]);

    expect(result.discarded).toBe(1);
    expect(result.createdIds).toEqual([]);
    expect(result.pendingCreatedCount).toBe(0);
    expect(EventModel.updateOne).not.toHaveBeenCalled();
  });

  it('publicado por uma pessoa no painel volta a ser criado', async () => {
    const outcome = await persistFlyerAsPending(BODY, { manualPublish: true });

    expect(outcome.httpStatus).toBe(201);
    expect(EventModel.updateOne).toHaveBeenCalledTimes(1);
  });

  it('o corpo da requisição não consegue se declarar manual', async () => {
    await expect(
      persistFlyerAsPending({ ...BODY, manualPublish: true } as FlyerPersistBody)
    ).rejects.toThrow('apagado');
    expect(EventModel.updateOne).not.toHaveBeenCalled();
  });
});
