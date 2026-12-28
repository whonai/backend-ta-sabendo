import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import DeletedEventModel from '../src/models/deletedEvent';
import EventModel from '../src/models/event';
import adminRouter from '../src/routes/admin';
import adminInstagramRouter from '../src/routes/adminInstagram';
import { isBlockedByDeletion, rememberDeletedEvent } from '../src/services/events/deletedEvents';
import { purgeEventById } from '../src/services/ephemeralEventPurge';

// web-push é ESM e não carrega no Jest; as rotas sob teste não enviam notificação.
jest.mock('web-push', () => ({ __esModule: true, default: {} }), { virtual: true });
jest.mock('uuid', () => ({ v4: () => 'uuid-teste' }));

type Handler = (req: unknown, res: unknown) => Promise<unknown>;

function routeHandler(router: unknown, method: 'delete' | 'patch', path: string): Handler {
  const layers = (router as { stack: { route?: any }[] }).stack;
  const layer = layers.find((item) => item.route?.path === path && item.route.methods[method]);
  if (!layer) throw new Error(`rota não encontrada: ${method} ${path}`);
  return layer.route.stack[0].handle;
}

function response() {
  const res = {
    statusCode: 200,
    body: undefined as unknown,
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(body: unknown) {
      res.body = body;
      return res;
    },
  };
  return res;
}

const STORED = {
  id: 'sympla-99',
  source: 'sympla',
  externalId: '99',
  title: 'Show da Liniker',
  date: '2027-12-18',
  startTime: '21:00',
  venueName: 'Arena Fonte Nova',
  citySlug: 'salvador-ba',
  description: 'Ingressos à venda.',
};

const calls: string[] = [];

function mockStoredEvent(doc: Record<string, unknown> | null): void {
  const query = {
    select: () => query,
    lean: async () => doc,
  };
  jest.spyOn(EventModel, 'findOne').mockReturnValue(query as never);
}

beforeEach(() => {
  jest.restoreAllMocks();
  calls.length = 0;
  jest.spyOn(DeletedEventModel, 'updateOne').mockImplementation((() => {
    calls.push('record');
    return Promise.resolve({});
  }) as never);
  jest.spyOn(EventModel, 'deleteOne').mockImplementation((() => {
    calls.push('delete');
    return Promise.resolve({ deletedCount: 1 });
  }) as never);
});

describe.each([
  ['DELETE /events/:id', adminInstagramRouter, 'delete' as const, '/events/:id'],
  ['PATCH /events/:id/reject', adminRouter, 'patch' as const, '/events/:id/reject'],
])('%s', (_name, router, method, path) => {
  it('grava o registro antes de apagar', async () => {
    mockStoredEvent(STORED);
    const EventParticipationModel = (await import('../src/models/eventParticipation')).default;
    const ModerationFlagModel = (await import('../src/models/moderationFlag')).default;
    const InstagramStoryModel = (await import('../src/models/instagramStory')).default;
    jest.spyOn(EventParticipationModel, 'updateMany').mockResolvedValue({} as never);
    jest.spyOn(EventParticipationModel, 'deleteMany').mockResolvedValue({} as never);
    jest.spyOn(ModerationFlagModel, 'deleteMany').mockResolvedValue({} as never);
    jest.spyOn(InstagramStoryModel, 'updateMany').mockResolvedValue({} as never);
    const res = response();

    await routeHandler(router, method, path)({ params: { id: STORED.id } }, res);

    expect(res.statusCode).toBe(200);
    expect(calls).toEqual(['record', 'delete']);
    expect(DeletedEventModel.updateOne).toHaveBeenCalledWith(
      { eventId: 'sympla-99', date: '2027-12-18' },
      { $set: expect.objectContaining({ sources: [{ source: 'sympla', externalId: '99' }] }) },
      { upsert: true }
    );
  });

  it('responde 404 sem gravar quando o evento não existe', async () => {
    mockStoredEvent(null);
    const res = response();

    await routeHandler(router, method, path)({ params: { id: 'nada' } }, res);

    expect(res.statusCode).toBe(404);
    expect(calls).toEqual([]);
  });
});

describe('data corrigida pelo admin antes de apagar', () => {
  it('a edição guarda a data que a fonte informava', async () => {
    const stored = { ...STORED, status: 'pending', coordinates: { lat: -12.9789, lng: -38.5044 } };
    mockStoredEvent(stored);
    const candidates = { limit: () => candidates, lean: async () => [stored] };
    jest.spyOn(EventModel, 'find').mockReturnValue(candidates as never);
    const update = jest.spyOn(EventModel, 'updateOne').mockResolvedValue({} as never);
    jest.spyOn(console, 'info').mockImplementation(() => undefined);

    await routeHandler(adminInstagramRouter, 'patch', '/events/:id')(
      { params: { id: stored.id }, body: { date: '2027-12-19' } },
      response()
    );

    expect(update.mock.calls[0]![1]).toMatchObject({
      $set: { date: '2027-12-19', previousDates: ['2027-12-18'] },
    });
  });

  it('a exclusão bloqueia também a data original', async () => {
    mockStoredEvent({ ...STORED, date: '2027-12-19', previousDates: ['2027-12-18'] });

    await rememberDeletedEvent(STORED.id);

    const records = jest
      .mocked(DeletedEventModel.updateOne)
      .mock.calls.map((call) => (call[1] as unknown as { $set: Record<string, unknown> }).$set);
    expect(records.map((record) => record.date)).toEqual(['2027-12-19', '2027-12-18']);
    expect(isBlockedByDeletion({ ...STORED }, records)).toBe(true);
  });
});

describe('expiração e limpezas', () => {
  it('purgeEventById não grava registro de exclusão', async () => {
    mockStoredEvent(null);
    const EventParticipationModel = (await import('../src/models/eventParticipation')).default;
    const ModerationFlagModel = (await import('../src/models/moderationFlag')).default;
    const InstagramStoryModel = (await import('../src/models/instagramStory')).default;
    jest.spyOn(EventParticipationModel, 'deleteMany').mockResolvedValue({} as never);
    jest.spyOn(ModerationFlagModel, 'deleteMany').mockResolvedValue({} as never);
    jest.spyOn(InstagramStoryModel, 'updateMany').mockResolvedValue({} as never);

    await purgeEventById('sympla-99');

    expect(calls).toEqual(['delete']);
  });
});
