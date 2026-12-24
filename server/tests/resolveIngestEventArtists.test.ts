import {
  coerceArtistsCandidateList,
  rejectArtistsMatchingTitleOrVenue,
  shouldExtractArtistsWithGemini,
} from '../src/services/events/resolveIngestEventArtists';
import { parseGeminiArtistsJson } from '../src/services/events/extractArtistsWithGemini';

describe('shouldExtractArtistsWithGemini', () => {
  it('dispara com description e rawArtists vazio', () => {
    expect(shouldExtractArtistsWithGemini([], 'Line-up: DJ Alfa')).toBe(true);
  });

  it('não dispara sem description', () => {
    expect(shouldExtractArtistsWithGemini([], '')).toBe(false);
  });

  it('dispara com blob longo', () => {
    expect(
      shouldExtractArtistsWithGemini(['x'.repeat(60)], 'Festa com atrações confirmadas.')
    ).toBe(true);
  });

  it('não dispara com nomes curtos', () => {
    expect(shouldExtractArtistsWithGemini(['DJ Roots', 'Banda X'], 'Show ao vivo.')).toBe(false);
  });
});

describe('rejectArtistsMatchingTitleOrVenue', () => {
  it('remove título e venue', () => {
    expect(
      rejectArtistsMatchingTitleOrVenue(
        ['Bate Coxa De Natal', 'DJ X', 'San Boate'],
        'Bate Coxa De Natal',
        'San Boate'
      )
    ).toEqual(['DJ X']);
  });
});

describe('parseGeminiArtistsJson', () => {
  it('parseia artists e category', () => {
    expect(parseGeminiArtistsJson('{"artists":["Liniker","Filhos de Jorge"],"category":"Shows e Festas"}')).toEqual([
      'Liniker',
      'Filhos de Jorge',
    ]);
  });
});

describe('coerceArtistsCandidateList', () => {
  it('aceita string solta', () => {
    expect(coerceArtistsCandidateList(' DJ A ')).toEqual(['DJ A']);
  });
});