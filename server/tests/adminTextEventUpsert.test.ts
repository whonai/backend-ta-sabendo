import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import DeletedEventModel from '../src/models/deletedEvent';
import EventModel from '../src/models/event';
import VenueModel from '../src/models/venue';
import { publishTextEventsFromJson } from '../src/services/events/adminTextEventPublishService';
import { buildDeletedEventRecord } from '../src/services/events/deletedEvents';
import { notifyOnPublishTransition } from '../src/services/eventPublish';
import { formatYmdInBahia } from '../src/utils/eventSchedule';

jest.mock('../src/services/eventPublish', () => ({ notifyOnPublishTransition: jest.fn() }));
jest.mock('../src/services/geo/flyerValidatedLocationService', () => ({
  ...(jest.requireActual('../src/services/geo/flyerValidatedLocationService') as object),
  upsertValidatedVenueLocationFromPublishedEvent: jest.fn(async () => undefined),
}));
/** Sem rede: o geocode devolve sempre o centro de Feira. */
jest.mock('../src/services/geo/eventGeoResolution', () => ({
  ...(jest.requireActual('../src/services/geo/eventGeoResolution') as object),
  resolveEventGeoZeroLoss: jest.fn(async () => ({
    lat: -12.2664,
    lng: -38.9663,
    geoPrecision: 'city_center',
    geoStatus: 'fallback_center',
    citySlug: 'feira-de-santana-ba',
    resolvedAddress: 'Feira de Santana',
    mapPinVisible: true,
  })),
}));
jest.mock('../src/services/geo/instagramIngestGeo', () => ({
  resolveInstagramIngestGeo: jest.fn(async () => null),
}));
let mockUuid = 0;
jest.mock('uuid', () => ({ v4: () => `uuid-${(mockUuid += 1)}` }));

const DATE = formatYmdInBahia(new Date(Date.now() + 5 * 86400000));

const JSON_EVENT = {
  title: 'São João do Tomba',
  date: DATE,
  startTime: '20:00',
  category: 'shows',
  venueName: 'Praça do Tomba',
  address: 'Praça do Tomba, s/n',
  municipalityIbgeId: '2910800',
  municipalityName: 'Feira de Santana',
  municipalityUf: 'BA',
  price: 'R$ 20',
  imageUrl: 'https://example.com/flyer.jpg',
};

const COLLECTED = {
  id: 'sympla-99',
  source: 'sympla',
  externalId: '99',
  sources: ['sympla'],
  title: 'Sao Joao do Tomba',
  description: 'Descrição da bilheteria.',
  category: 'shows',
  date: DATE,
  startTime: '20:00',
  venueName: 'Praça do Tomba',
  address: 'Praça do Tomba, s/n',
  citySlug: 'feira-de-santana-ba',
  municipalityName: 'Feira de Santana',
  municipalityUf: 'BA',
  coordinates: { lat: -12.28, lng: -38.95 },
  location: { type: 'Point', coordinates: [-38.95, -12.28] },
  geoPrecision: 'exact',
  price: 'R$ 30',
  isFree: false,
  imageUrl: 'https://example.com/sympla.jpg',
  externalLink: 'https://www.sympla.com.br/evento/99',
  status: 'published',
  createdAt: '2026-01-01T00:00:00.000Z',
  interestedCount: 7,
};

type Row = Record<string, any>;
let rows: Row[] = [];

function matches(row: Row, filter: Row): boolean {
  return Object.entries(filter).every(([key, expected]) => {
    if (key === '$or') return (expected as Row[]).some((clause) => matches(row, clause));
    if (expected?.$nin) return !expected.$nin.includes(row[key]);
    if (expected?.$in) return expected.$in.includes(row[key]);
    if (expected?.$elemMatch) return (row[key] ?? []).some((item: Row) => matches(item, expected.$elemMatch));
    if (expected?.$gte) return false;
    return row[key] === expected;
  });
}

function query(result: () => unknown) {
  let hidden: string[] = [];
  const strip = (row: Row) => {
    const copy = { ...row };
    for (const field of hidden) delete copy[field];
    return copy;
  };
  const chain = {
    select: (projection: unknown) => {
      if (projection && typeof projection === 'object') {
        hidden = Object.entries(projection).filter(([, v]) => v === 0).map(([k]) => k);
      }
      return chain;
    },
    limit: () => chain,
    lean: async () => {
      const value = result();
      if (Array.isArray(value)) return value.map(strip);
      return value ? strip(value as Row) : null;
    },
  };
  return chain as never;
}

beforeEach(() => {
  rows = [];
  mockUuid = 0;
  jest.restoreAllMocks();
  jest.mocked(notifyOnPublishTransition).mockClear();
  jest.spyOn(console, 'info').mockImplementation(() => undefined);
  jest.spyOn(EventModel, 'find').mockImplementation(((filter: Row) =>
    query(() => rows.filter((row) => matches(row, filter)))) as never);
  jest.spyOn(EventModel, 'findOne').mockImplementation(((filter: Row) =>
    query(() => rows.find((row) => matches(row, filter)) ?? null)) as never);
  jest.spyOn(EventModel, 'updateOne').mockImplementation((async (filter: Row, update: Row) => {
    const index = rows.findIndex((row) => matches(row, filter));
    const next = { ...(index >= 0 ? rows[index] : {}), ...update.$set };
    for (const key of Object.keys(update.$unset ?? {})) delete next[key];
    if (index >= 0) rows[index] = next;
    else rows.push(next);
    return {};
  }) as never);
  jest.spyOn(VenueModel, 'findOne').mockImplementation((() => query(() => null)) as never);
  jest.spyOn(DeletedEventModel, 'find').mockImplementation((() => query(() => [])) as never);
});

async function publish(event: Row) {
  const result = await publishTextEventsFromJson(JSON.stringify(event));
  return result.events[0]!;
}

describe('publish-text-json: reenvio faz upsert', () => {
  it('o mesmo JSON duas vezes fica um registro só, com o mesmo id', async () => {
    const first = await publish(JSON_EVENT);
    const second = await publish(JSON_EVENT);

    expect(second.id).toBe(first.id);
    expect(rows).toHaveLength(1);
    expect(jest.mocked(notifyOnPublishTransition).mock.calls.map((call) => call[0])).toEqual([
      undefined,
      'published',
    ]);
  });

  it('diferença só de acento, caixa e pontuação atualiza, inclusive o preço', async () => {
    const first = await publish(JSON_EVENT);
    const second = await publish({
      ...JSON_EVENT,
      title: 'SAO JOAO  DO TOMBA!',
      venueName: 'praca do tomba',
      price: 'R$ 35',
    });

    expect(second.id).toBe(first.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.price).toBe('R$ 35');
  });

  it('lote publicado pela metade: atualiza o que existe e cria o que falta', async () => {
    const first = await publish(JSON_EVENT);
    const other = { ...JSON_EVENT, title: 'Forró do Mercado', startTime: '22:00', venueName: 'Mercado de Arte' };

    const result = await publishTextEventsFromJson(JSON.stringify([JSON_EVENT, other]));

    expect(result.count).toBe(2);
    expect(result.events[0]!.id).toBe(first.id);
    expect(result.events[1]!.id).not.toBe(first.id);
    expect(rows.map((row) => row.title)).toEqual([JSON_EVENT.title, other.title]);
  });

  it('outro horário cria outro evento', async () => {
    await publish(JSON_EVENT);
    await publish({ ...JSON_EVENT, startTime: '22:00' });

    expect(rows).toHaveLength(2);
  });

  it('atualiza evento de coletor sem perder identidade, link, pino nem contagens', async () => {
    rows = [{ ...COLLECTED }];

    const saved = await publish({ ...JSON_EVENT, price: undefined });

    expect(saved.id).toBe('sympla-99');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      source: 'sympla',
      externalId: '99',
      sources: ['sympla'],
      createdAt: COLLECTED.createdAt,
      interestedCount: 7,
      externalLink: COLLECTED.externalLink,
      description: COLLECTED.description,
      price: 'R$ 30',
      isFree: false,
      coordinates: COLLECTED.coordinates,
      geoPrecision: 'exact',
      imageUrl: JSON_EVENT.imageUrl,
      manuallyEdited: true,
      manualOverride: true,
    });
  });

  it('campos enviados no JSON vencem', async () => {
    rows = [{ ...COLLECTED }];

    await publish({
      ...JSON_EVENT,
      externalLink: 'https://example.com/ingressos',
      description: 'Nova descrição.',
      lat: -12.25,
      lng: -38.96,
      geoPrecision: 'exact',
    });

    expect(rows[0]).toMatchObject({
      externalLink: 'https://example.com/ingressos',
      description: 'Nova descrição.',
      coordinates: { lat: -12.25, lng: -38.96 },
    });
  });

  it('pino fraco do geocode não substitui o pino exato do coletor', async () => {
    rows = [{ ...COLLECTED }];

    await publish({ ...JSON_EVENT, address: 'Outro texto de endereço' });

    expect(rows[0]).toMatchObject({ coordinates: COLLECTED.coordinates, geoPrecision: 'exact' });
  });

  it.each(['pending', 'rejected'])('evento %s com a mesma chave passa a publicado', async (status) => {
    rows = [{ ...COLLECTED, status }];

    await publish(JSON_EVENT);

    expect(rows).toHaveLength(1);
    expect(rows[0]!.status).toBe('published');
    expect(jest.mocked(notifyOnPublishTransition).mock.calls[0]![0]).toBe(status);
  });

  it('com mais de um igual, prefere o publicado e depois o mais antigo', async () => {
    rows = [
      { ...COLLECTED, id: 'pendente', status: 'pending', createdAt: '2025-01-01T00:00:00.000Z' },
      { ...COLLECTED, id: 'novo', createdAt: '2026-05-01T00:00:00.000Z' },
      { ...COLLECTED, id: 'antigo', createdAt: '2026-02-01T00:00:00.000Z' },
    ];

    const saved = await publish(JSON_EVENT);

    expect(saved.id).toBe('antigo');
  });

  it('publicar de novo um evento apagado funciona', async () => {
    const record = buildDeletedEventRecord({ ...COLLECTED });
    jest.spyOn(DeletedEventModel, 'find').mockImplementation((() => query(() => [record])) as never);

    await publish(JSON_EVENT);

    expect(rows).toHaveLength(1);
  });
});
