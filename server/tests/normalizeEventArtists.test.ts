import {
  normalizeEventArtistsFromDocument,
  normalizeEventArtistsFromValues,
} from '../src/utils/normalizeEventArtists';

describe('normalizeEventArtists', () => {
  it('normaliza array e remove vazios', () => {
    expect(normalizeEventArtistsFromValues(['  DJ X  ', '', 'MC Y'])).toEqual(['DJ X', 'MC Y']);
  });

  it('converte artist legado quando artists ausente', () => {
    expect(
      normalizeEventArtistsFromDocument({ artist: 'ADELMÁRIO COELHO' })
    ).toEqual(['Adelmário Coelho']);
  });

  it('retorna undefined quando não há artistas', () => {
    expect(normalizeEventArtistsFromValues([])).toBeUndefined();
    expect(normalizeEventArtistsFromDocument({})).toBeUndefined();
  });

  it('remove observações misturadas em artists', () => {
    expect(
      normalizeEventArtistsFromValues([
        'Ivete Sangalo',
        'Observação: horário de abertura sujeito a alteração',
      ])
    ).toEqual(['Ivete Sangalo']);
  });

  it('remove nome igual ao venue', () => {
    expect(
      normalizeEventArtistsFromValues(['Ivete Sangalo', 'Teatro Castro Alves'], undefined, {
        venueName: 'Teatro Castro Alves',
      })
    ).toEqual(['Ivete Sangalo']);
  });
});