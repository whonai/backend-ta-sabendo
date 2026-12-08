import {
  API_FOOTBALL_BASE_URL,
  API_FOOTBALL_TIMEZONE,
  assertApiFootballKeyConfigured,
} from './apiFootballEnv';
import {
  API_FOOTBALL_HTTP_MAX_ATTEMPTS,
  API_FOOTBALL_RETRY_BASE_DELAY_MS,
  apiFootballHttpAbortSignal,
  isApiFootballRetryableHttpStatus,
  isApiFootballTransientFetchError,
  parseRetryAfterMs,
} from './apiFootballHttpPolicy';
import type { ApiFootballFixturesApiResponse } from './apiFootballTypes';
import { sleepMs } from './apiFootballSleep';

export type FetchLeagueFixturesParams = {
  leagueId: number;
  season: number;
  fromYmd: string;
  toYmd: string;
  apiKey?: string;
};

export type FetchLeagueFixturesResult = {
  leagueId: number;
  fixtures: ApiFootballFixturesApiResponse['response'];
  apiRequests: number;
};

function parseApiFootballErrors(errors: unknown): string | null {
  if (!errors) return null;
  if (typeof errors === 'string' && errors.trim()) return errors;
  if (typeof errors === 'object') {
    const entries = Object.entries(errors as Record<string, unknown>);
    const parts = entries
      .map(([k, v]) => `${k}: ${String(v)}`)
      .filter(Boolean);
    if (parts.length > 0) return parts.join('; ');
  }
  return 'Erro desconhecido na API-Football';
}

async function fetchFixturesOnce(
  url: string,
  apiKey: string
): Promise<{ status: number; headers: Headers; body: ApiFootballFixturesApiResponse }> {
  const res = await fetch(url, {
    method: 'GET',
    headers: {
      'x-apisports-key': apiKey,
    },
    signal: apiFootballHttpAbortSignal(),
  });
  const body = (await res.json()) as ApiFootballFixturesApiResponse;
  return { status: res.status, headers: res.headers, body };
}

export async function fetchLeagueFixturesInRange(
  params: FetchLeagueFixturesParams
): Promise<FetchLeagueFixturesResult> {
  const apiKey = params.apiKey ?? assertApiFootballKeyConfigured();
  const url = new URL(`${API_FOOTBALL_BASE_URL}/fixtures`);
  url.searchParams.set('league', String(params.leagueId));
  url.searchParams.set('season', String(params.season));
  url.searchParams.set('from', params.fromYmd);
  url.searchParams.set('to', params.toYmd);
  url.searchParams.set('timezone', API_FOOTBALL_TIMEZONE);

  let lastError: Error | null = null;
  let apiRequests = 0;

  for (let attempt = 1; attempt <= API_FOOTBALL_HTTP_MAX_ATTEMPTS; attempt += 1) {
    apiRequests += 1;
    try {
      const { status, headers, body } = await fetchFixturesOnce(url.toString(), apiKey);
      const apiError = parseApiFootballErrors(body.errors);

      if (status === 429 || isApiFootballRetryableHttpStatus(status)) {
        const retryable = attempt < API_FOOTBALL_HTTP_MAX_ATTEMPTS;
        if (retryable) {
          const waitMs = parseRetryAfterMs(headers) ?? API_FOOTBALL_RETRY_BASE_DELAY_MS;
          console.warn(
            `[collect:football] API liga=${params.leagueId} HTTP ${status} — retry em ${waitMs}ms (tentativa ${attempt}/${API_FOOTBALL_HTTP_MAX_ATTEMPTS})`
          );
          await sleepMs(waitMs);
          continue;
        }
        throw new Error(
          apiError
            ? `API-Football HTTP ${status}: ${apiError}`
            : `API-Football HTTP ${status} (liga ${params.leagueId})`
        );
      }

      if (!status || status < 200 || status >= 300) {
        throw new Error(
          apiError
            ? `API-Football HTTP ${status}: ${apiError}`
            : `API-Football HTTP ${status} (liga ${params.leagueId})`
        );
      }

      if (apiError) {
        throw new Error(`API-Football liga ${params.leagueId}: ${apiError}`);
      }

      return {
        leagueId: params.leagueId,
        fixtures: Array.isArray(body.response) ? body.response : [],
        apiRequests,
      };
    } catch (err: unknown) {
      lastError = err instanceof Error ? err : new Error(String(err));
      const retryable =
        attempt < API_FOOTBALL_HTTP_MAX_ATTEMPTS &&
        isApiFootballTransientFetchError(lastError);
      if (retryable) {
        console.warn(
          `[collect:football] rede/timeout liga=${params.leagueId} — retry em ${API_FOOTBALL_RETRY_BASE_DELAY_MS}ms (${lastError.message})`
        );
        await sleepMs(API_FOOTBALL_RETRY_BASE_DELAY_MS);
        continue;
      }
      throw lastError;
    }
  }

  throw lastError ?? new Error(`API-Football liga ${params.leagueId}: falha após tentativas`);
}