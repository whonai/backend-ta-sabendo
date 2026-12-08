import {
  API_FOOTBALL_HTTP_TIMEOUT_MS,
  isApiFootballRetryableHttpStatus,
  isApiFootballTransientFetchError,
  parseRetryAfterMs,
} from '../src/services/motor-football/apiFootballHttpPolicy';

describe('apiFootballHttpPolicy', () => {
  it('marca 429 e 5xx como retryable', () => {
    expect(isApiFootballRetryableHttpStatus(429)).toBe(true);
    expect(isApiFootballRetryableHttpStatus(503)).toBe(true);
    expect(isApiFootballRetryableHttpStatus(404)).toBe(false);
  });

  it('detecta erro de rede transitório', () => {
    expect(isApiFootballTransientFetchError(new TypeError('fetch failed'))).toBe(true);
    expect(isApiFootballTransientFetchError(new Error('HTTP 400'))).toBe(false);
  });

  it('interpreta Retry-After em segundos', () => {
    const headers = new Headers({ 'retry-after': '3' });
    expect(parseRetryAfterMs(headers)).toBe(3000);
  });

  it('usa timeout de 15s', () => {
    expect(API_FOOTBALL_HTTP_TIMEOUT_MS).toBe(15_000);
  });
});