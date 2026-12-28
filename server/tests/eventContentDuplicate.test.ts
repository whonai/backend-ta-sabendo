import { afterEach, describe, expect, it, jest } from '@jest/globals';
import EventModel from '../src/models/event';
import {
  eventContentFingerprint,
  findExactContentDuplicate,
  isExactContentDuplicate,
} from '../src/utils/eventContentDuplicate';

const base = {
  title: 'Show no Quintal',
  description: 'Noite de forró',
  category: 'shows',
  venueName: 'Quintal do Forró',
  address: 'Rua A, 10',
  neighborhood: 'Centro',
  coordinates: { lat: -12.2384, lng: -38.9556 },
  date: '2026-12-03',
  dayLabel: 'Hoje',
  startTime: '21:00',
  endTime: '02:00',
  price: 'Gratuito',
  imageUrl: 'https://example.com/foto.jpg',
  externalLink: 'https://instagram.com/quintal',
  venueId: 'venue_1',
};

describe('eventContentDuplicate', () => {
  it('trata dois eventos idênticos campo a campo como duplicata', () => {
    expect(isExactContentDuplicate(base, { ...base })).toBe(true);
  });

  it('ignora espaços nas pontas e horário 9:00 vs 09:00', () => {
    expect(
      isExactContentDuplicate(base, {
        ...base,
        title: '  Show no Quintal  ',
        startTime: '21:00',
        endTime: '2:00',
      })
    ).toBe(true);
  });

  it('ignora campos que não são conteúdo (id, status, contagens)', () => {
    const a = { ...base, id: 'evt_1', status: 'unconfirmed', interestedCount: 0 };
    const b = { ...base, id: 'evt_2', status: 'published', interestedCount: 12 };
    expect(eventContentFingerprint(a)).toBe(eventContentFingerprint(b));
  });

  it('permite cadastro se qualquer campo de conteúdo for diferente', () => {
    expect(isExactContentDuplicate(base, { ...base, title: 'Outro show' })).toBe(false);
    expect(isExactContentDuplicate(base, { ...base, date: '2026-12-04' })).toBe(false);
    expect(isExactContentDuplicate(base, { ...base, startTime: '22:00' })).toBe(false);
    expect(isExactContentDuplicate(base, { ...base, venueName: 'Outro bar' })).toBe(false);
    expect(isExactContentDuplicate(base, { ...base, price: 'R$ 20' })).toBe(false);
    expect(isExactContentDuplicate(base, { ...base, neighborhood: 'Kalilândia' })).toBe(false);
  });

  it('trata link vazio e ausente como o mesmo valor', () => {
    expect(
      isExactContentDuplicate(
        { ...base, externalLink: undefined },
        { ...base, externalLink: '' }
      )
    ).toBe(true);
  });

  it('trata imagem vazia e o placeholder padrão como o mesmo valor', () => {
    expect(
      isExactContentDuplicate(
        { ...base, imageUrl: '' },
        {
          ...base,
          imageUrl:
            'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?auto=format&fit=crop&w=800&q=80',
        }
      )
    ).toBe(true);
  });
});

type Row = Record<string, unknown>;

/** Banco em memória que respeita a projeção e registra de quem a imagem foi carregada. */
function fakeEvents(rows: Row[]): { imagesLoaded: unknown[] } {
  const imagesLoaded: unknown[] = [];
  const project = (row: Row, projection: Row): Row => {
    if (projection.imageUrl === 0) {
      const { imageUrl: _omitted, ...rest } = row;
      return rest;
    }
    imagesLoaded.push(row.id);
    return { _id: row._id, imageUrl: row.imageUrl };
  };
  jest.spyOn(EventModel, 'find').mockImplementation((() => ({
    select: (projection: Row) => ({
      lean: async () => rows.map((row) => project(row, projection)),
    }),
  })) as never);
  jest.spyOn(EventModel, 'findOne').mockImplementation(((filter: Row) => ({
    select: (projection: Row) => ({
      lean: async () => {
        const row = rows.find((r) => r._id === filter._id);
        return row ? project(row, projection) : null;
      },
    }),
  })) as never);
  return { imagesLoaded };
}

describe('findExactContentDuplicate', () => {
  const dataUrl = `data:image/jpeg;base64,${'A'.repeat(2000)}`;
  const stored = (id: string, extra: Row = {}): Row => ({ ...base, _id: `oid_${id}`, id, ...extra });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each([
    ['URL', base.imageUrl],
    ['data URL em base64', dataUrl],
  ])('reconhece o reenvio do mesmo evento com imagem (%s)', async (_kind, imageUrl) => {
    fakeEvents([stored('evt_1', { imageUrl })]);
    await expect(findExactContentDuplicate({ candidate: { ...base, imageUrl } })).resolves.toEqual({
      isDuplicate: true,
      existingEventId: 'evt_1',
    });
  });

  it('não trata como duplicado quando só a imagem muda', async () => {
    fakeEvents([stored('evt_1')]);
    await expect(
      findExactContentDuplicate({ candidate: { ...base, imageUrl: dataUrl } })
    ).resolves.toEqual({ isDuplicate: false });
  });

  it('continua procurando quando o primeiro de mesmo conteúdo tem outra imagem', async () => {
    fakeEvents([stored('evt_1', { imageUrl: dataUrl }), stored('evt_2')]);
    await expect(findExactContentDuplicate({ candidate: base })).resolves.toEqual({
      isDuplicate: true,
      existingEventId: 'evt_2',
    });
  });

  it('só carrega a imagem de quem é igual em todo o resto e não foi excluído', async () => {
    const { imagesLoaded } = fakeEvents([
      stored('evt_outro_local', { venueName: 'Outro bar' }),
      stored('evt_proprio'),
      stored('evt_igual'),
    ]);
    await findExactContentDuplicate({ candidate: base, excludeEventId: 'evt_proprio' });
    expect(imagesLoaded).toEqual(['evt_igual']);
  });
});
