import { normalizeFlyerIaGeminiCategory } from '../src/services/eventExtractor/flyerIaCategory';

describe('normalizeFlyerIaGeminiCategory', () => {
  it('maps cultura and gastronomia', () => {
    expect(normalizeFlyerIaGeminiCategory('cultura')).toBe('cultural');
    expect(normalizeFlyerIaGeminiCategory('gastronomia')).toBe('gastronomico');
    expect(normalizeFlyerIaGeminiCategory('esportes')).toBe('futebol');
  });
});