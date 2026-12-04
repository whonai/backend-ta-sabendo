import {
  getGeminiVisionDelayMs,
  resetGeminiVisionThrottleForTests,
  waitGeminiVisionSlot,
} from '../src/services/vision/geminiVisionThrottle';

describe('geminiVisionThrottle', () => {
  beforeEach(() => {
    resetGeminiVisionThrottleForTests();
    delete process.env.GEMINI_VISION_DELAY_MS;
  });

  it('usa delay padrão ~5.5s', () => {
    expect(getGeminiVisionDelayMs()).toBe(5500);
  });

  it('espera entre slots consecutivos', async () => {
    process.env.GEMINI_VISION_DELAY_MS = '40';
    const t0 = Date.now();
    await waitGeminiVisionSlot();
    await waitGeminiVisionSlot();
    expect(Date.now() - t0).toBeGreaterThanOrEqual(35);
  });
});