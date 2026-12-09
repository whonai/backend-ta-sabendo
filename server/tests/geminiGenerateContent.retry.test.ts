import {
  geminiGenerateContent,
  geminiHttpRetryDelayMs,
  isGeminiRetriableHttpStatus,
} from '../src/services/vision/geminiGenerateContent';

jest.mock('../src/services/vision/geminiRuntimeStatus', () => ({
  assertGeminiReadyForVision: jest.fn(),
  getGeminiApiKey: () => 'test-key',
}));

jest.mock('../src/services/vision/geminiVisionModelResolve', () => ({
  ensureGeminiVisionModelReady: async () => 'gemini-3.5-flash-lite',
}));

jest.mock('../src/services/vision/geminiVisionThrottle', () => ({
  waitGeminiVisionSlot: jest.fn(),
}));

describe('isGeminiRetriableHttpStatus', () => {
  it('inclui 429 e 503', () => {
    expect(isGeminiRetriableHttpStatus(429)).toBe(true);
    expect(isGeminiRetriableHttpStatus(503)).toBe(true);
    expect(isGeminiRetriableHttpStatus(404)).toBe(false);
  });
});

describe('geminiHttpRetryDelayMs', () => {
  it('usa backoff 2s, 5s, 10s', () => {
    expect(geminiHttpRetryDelayMs(0)).toBe(2000);
    expect(geminiHttpRetryDelayMs(1)).toBe(5000);
    expect(geminiHttpRetryDelayMs(2)).toBe(10000);
    expect(geminiHttpRetryDelayMs(9)).toBe(10000);
  });
});

describe('geminiGenerateContent HTTP retry', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it(
    'tenta de novo após 503 e retorna JSON na 3ª chamada',
    async () => {
    const okBody = JSON.stringify({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] });
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(new Response('unavailable', { status: 503 }))
      .mockResolvedValueOnce(new Response('unavailable', { status: 503 }))
      .mockResolvedValueOnce(new Response(okBody, { status: 200 }));
    global.fetch = fetchMock as typeof fetch;

    const payload = await geminiGenerateContent([{ text: 'hi' }], { throttleMode: 'interactive' });
    expect(payload).toEqual({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    },
    20_000
  );

  it(
    'falha após 3 respostas 429',
    async () => {
      const fetchMock = jest.fn().mockImplementation(
        () => new Response('rate', { status: 429 })
      );
      global.fetch = fetchMock as typeof fetch;

      await expect(
        geminiGenerateContent([{ text: 'hi' }], { throttleMode: 'interactive' })
      ).rejects.toThrow(/Gemini HTTP 429/);
      expect(fetchMock).toHaveBeenCalledTimes(3);
    },
    20_000
  );
});