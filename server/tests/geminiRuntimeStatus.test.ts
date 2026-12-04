import {
  DEFAULT_GEMINI_VISION_MODEL,
  resolveGeminiVisionModel,
} from '../src/services/vision/geminiRuntimeStatus';

describe('resolveGeminiVisionModel', () => {
  const prev = process.env.GEMINI_VISION_MODEL;

  afterEach(() => {
    if (prev === undefined) delete process.env.GEMINI_VISION_MODEL;
    else process.env.GEMINI_VISION_MODEL = prev;
  });

  it('usa gemini-3.5-flash-lite por padrão', () => {
    delete process.env.GEMINI_VISION_MODEL;
    expect(resolveGeminiVisionModel()).toBe(DEFAULT_GEMINI_VISION_MODEL);
    expect(DEFAULT_GEMINI_VISION_MODEL).toBe('gemini-3.5-flash-lite');
  });

  it('remapeia gemini-2.5-flash para o padrão atual', () => {
    expect(resolveGeminiVisionModel('gemini-2.5-flash')).toBe(DEFAULT_GEMINI_VISION_MODEL);
  });

  it('respeita modelo custom válido', () => {
    expect(resolveGeminiVisionModel('gemini-3.8-flash')).toBe('gemini-3.8-flash');
  });
});