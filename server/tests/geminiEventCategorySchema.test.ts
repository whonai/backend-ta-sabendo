import {
  appEventSlugFromGeminiCategoryLabel,
  GEMINI_OFFICIAL_EVENT_CATEGORY_LABELS,
} from '../src/services/events/geminiEventCategorySchema';

describe('geminiEventCategorySchema', () => {
  it('enum oficial tem 10 categorias', () => {
    expect(GEMINI_OFFICIAL_EVENT_CATEGORY_LABELS).toHaveLength(10);
    expect(GEMINI_OFFICIAL_EVENT_CATEGORY_LABELS).toContain('Bailes');
    expect(GEMINI_OFFICIAL_EVENT_CATEGORY_LABELS).toContain('Cultura de Rua');
  });

  it('mapeia rótulos Gemini para slugs', () => {
    expect(appEventSlugFromGeminiCategoryLabel('Bailes')).toBe('bailes');
    expect(appEventSlugFromGeminiCategoryLabel('Cultura de Rua')).toBe('cultura_rua');
    expect(appEventSlugFromGeminiCategoryLabel('Infantil')).toBe('infantil');
    expect(appEventSlugFromGeminiCategoryLabel('Kids')).toBe('infantil');
  });
});