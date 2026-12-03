import {
  eventContentFingerprint,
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
