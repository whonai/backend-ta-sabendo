import { normalizeFlyerIaGeminiCategory } from '../src/services/eventExtractor/flyerIaCategory';

describe('normalizeFlyerIaGeminiCategory', () => {
  it('maps cultura and gastronomia', () => {
    expect(normalizeFlyerIaGeminiCategory('cultura')).toBe('teatro_arte');
    expect(normalizeFlyerIaGeminiCategory('gastronomia')).toBe('barzinho');
    expect(normalizeFlyerIaGeminiCategory('esportes')).toBe('ar_livre');
  });
});