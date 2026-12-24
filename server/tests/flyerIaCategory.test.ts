import { normalizeFlyerIaGeminiCategory } from '../src/services/eventExtractor/flyerIaCategory';

describe('normalizeFlyerIaGeminiCategory', () => {
  it('maps cultura and gastronomia', () => {
    expect(normalizeFlyerIaGeminiCategory('cultura')).toBe('cultura');
    expect(normalizeFlyerIaGeminiCategory('gastronomia')).toBe('gastronomia');
    expect(normalizeFlyerIaGeminiCategory('esportes')).toBe('esporte');
  });

  it('prioriza roda de samba sobre igreja no local', () => {
    expect(
      normalizeFlyerIaGeminiCategory('espiritualidade', {
        title: 'Roda de Samba do Grupo Botequim',
        venueName: 'Pátio da Igreja do Santo Antônio',
      })
    ).toBe('barzinho');
  });
});