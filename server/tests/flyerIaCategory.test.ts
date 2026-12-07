import { normalizeFlyerIaGeminiCategory } from '../src/services/eventExtractor/flyerIaCategory';

describe('normalizeFlyerIaGeminiCategory', () => {
  it('maps cultura and gastronomia', () => {
    expect(normalizeFlyerIaGeminiCategory('cultura')).toBe('cultura');
    expect(normalizeFlyerIaGeminiCategory('gastronomia')).toBe('barzinho');
    expect(normalizeFlyerIaGeminiCategory('esportes')).toBe('esporte');
  });
});