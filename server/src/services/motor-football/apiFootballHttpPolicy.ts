/** Espaçamento entre ligas (Ninjas / ESPN / FBF) — evita burst no GitHub Actions. */
export const API_FOOTBALL_INTER_LEAGUE_DELAY_MS = 1_750;

/** Entre dias no calendário ESPN (scoreboard público). */
export const FOOTBALL_ESPN_INTER_DAY_DELAY_MS = 450;

/** Entre páginas/jogos no scrape FBF. */
export const FOOTBALL_FBF_INTER_GAME_DELAY_MS = 500;

/** Anti-timeout: cada request HTTP aborta após 15s. */
export const API_FOOTBALL_HTTP_TIMEOUT_MS = 15_000;

/** Tentativas por liga (1ª + 1 retry em 429/rede). */
export const API_FOOTBALL_HTTP_MAX_ATTEMPTS = 2;

export const API_FOOTBALL_RETRY_BASE_DELAY_MS = 2_000;

export function isApiFootballRetryableHttpStatus(status: number): boolean {
  return status === 429 || status === 502 || status === 503 || status === 504;
}

export function isApiFootballTransientFetchError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  if (err.name === 'AbortError') return true;
  const msg = err.message.toLowerCase();
  return (
    msg.includes('fetch failed') ||
    msg.includes('network') ||
    msg.includes('econnreset') ||
    msg.includes('etimedout') ||
    msg.includes('socket')
  );
}

export function apiFootballHttpAbortSignal(): AbortSignal {
  const signalCtor = AbortSignal as typeof AbortSignal & {
    timeout?: (ms: number) => AbortSignal;
  };
  if (typeof signalCtor.timeout === 'function') {
    return signalCtor.timeout(API_FOOTBALL_HTTP_TIMEOUT_MS);
  }
  const controller = new AbortController();
  setTimeout(() => controller.abort(), API_FOOTBALL_HTTP_TIMEOUT_MS);
  return controller.signal;
}

export function parseRetryAfterMs(headers: Headers): number | null {
  const raw = headers.get('retry-after')?.trim();
  if (!raw) return null;
  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(60_000, Math.floor(seconds * 1000));
  }
  const when = Date.parse(raw);
  if (Number.isFinite(when)) {
    return Math.max(0, Math.min(60_000, when - Date.now()));
  }
  return null;
}