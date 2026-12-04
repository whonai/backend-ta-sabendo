import { pickVisionModelFromCatalog } from '../src/services/vision/geminiVisionModelResolve';
import { DEFAULT_GEMINI_VISION_MODEL } from '../src/services/vision/geminiEnv';

describe('pickVisionModelFromCatalog', () => {
  it('mantém preferência se listada na API', () => {
    const available = new Set(['gemini-3.5-flash-lite', 'gemini-4-hydrogen']);
    const picked = pickVisionModelFromCatalog(available, 'gemini-3.5-flash-lite');
    expect(picked.model).toBe('gemini-3.5-flash-lite');
    expect(picked.verified).toBe(true);
  });

  it('escolhe primeiro candidato da doc quando 2.5 não está na lista', () => {
    const available = new Set(['gemini-4-hydrogen', 'gemini-3.8-flash']);
    const picked = pickVisionModelFromCatalog(available, 'gemini-2.5-flash');
    expect(picked.model).toBe('gemini-4-hydrogen');
    expect(picked.verified).toBe(true);
  });

  it('marca não verificado se catálogo vazio', () => {
    const picked = pickVisionModelFromCatalog(new Set(), DEFAULT_GEMINI_VISION_MODEL);
    expect(picked.verified).toBe(false);
    expect(picked.model).toBe(DEFAULT_GEMINI_VISION_MODEL);
  });
});