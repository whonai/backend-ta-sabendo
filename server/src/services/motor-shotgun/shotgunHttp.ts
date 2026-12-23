import { Agent, ProxyAgent, type Dispatcher } from 'undici';
import { SHOTGUN_LOCALE_PREFIX, SHOTGUN_SITE_ORIGIN } from './shotgunConstants';

export const SHOTGUN_HTTP_USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export const SHOTGUN_HTTP_TIMEOUT_MS = 25_000;
export const SHOTGUN_REQUEST_DELAY_MIN_MS_DEFAULT = 1_500;
export const SHOTGUN_REQUEST_DELAY_MAX_MS_DEFAULT = 3_000;
export const SHOTGUN_CITY_SWITCH_DELAY_MIN_MS_DEFAULT = 15_000;
export const SHOTGUN_CITY_SWITCH_DELAY_MAX_MS_DEFAULT = 30_000;
export const SHOTGUN_HTTP_MAX_ATTEMPTS = 3;

function readShotgunDelayMs(envValue: string | undefined, fallback: number): number {
  const parsed = Number(envValue?.trim());
  if (Number.isFinite(parsed) && parsed >= 0) return parsed;
  return fallback;
}

export function shotgunRequestDelayMinMs(env: NodeJS.ProcessEnv = process.env): number {
  return readShotgunDelayMs(env.SHOTGUN_REQUEST_DELAY_MIN_MS, SHOTGUN_REQUEST_DELAY_MIN_MS_DEFAULT);
}

export function shotgunRequestDelayMaxMs(env: NodeJS.ProcessEnv = process.env): number {
  return readShotgunDelayMs(env.SHOTGUN_REQUEST_DELAY_MAX_MS, SHOTGUN_REQUEST_DELAY_MAX_MS_DEFAULT);
}

export function shotgunCitySwitchDelayMinMs(env: NodeJS.ProcessEnv = process.env): number {
  return readShotgunDelayMs(
    env.SHOTGUN_CITY_SWITCH_DELAY_MIN_MS,
    SHOTGUN_CITY_SWITCH_DELAY_MIN_MS_DEFAULT
  );
}

export function shotgunCitySwitchDelayMaxMs(env: NodeJS.ProcessEnv = process.env): number {
  return readShotgunDelayMs(
    env.SHOTGUN_CITY_SWITCH_DELAY_MAX_MS,
    SHOTGUN_CITY_SWITCH_DELAY_MAX_MS_DEFAULT
  );
}

function shotgunHttpBackoffMs(attempt: number): number {
  return 300 * 2 ** (attempt - 1) + Math.floor(Math.random() * 200);
}

const SHOTGUN_CONNECT_OPTIONS = { timeout: 25_000, family: 4 as const };

let shotgunFetchDispatcher: Dispatcher | undefined;

export function getShotgunFetchDispatcher(env: NodeJS.ProcessEnv = process.env): Dispatcher {
  if (shotgunFetchDispatcher) return shotgunFetchDispatcher;

  const proxyUrl = env.SHOTGUN_PROXY_URL?.trim();
  if (proxyUrl) {
    shotgunFetchDispatcher = new ProxyAgent({
      uri: proxyUrl,
      connect: SHOTGUN_CONNECT_OPTIONS,
    });
  } else {
    shotgunFetchDispatcher = new Agent({
      connect: SHOTGUN_CONNECT_OPTIONS,
    });
  }
  return shotgunFetchDispatcher;
}

export function shotgunBrowserHeaders(extra?: Record<string, string>): Record<string, string> {
  return {
    'User-Agent': SHOTGUN_HTTP_USER_AGENT,
    Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
    'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
    ...extra,
  };
}

export function shotgunFetchSignal(timeoutMs = SHOTGUN_HTTP_TIMEOUT_MS): AbortSignal {
  return AbortSignal.timeout(timeoutMs);
}

export class ShotgunHttpChallengeError extends Error {
  constructor(
    message: string,
    readonly url: string
  ) {
    super(message);
    this.name = 'ShotgunHttpChallengeError';
  }
}

function parseShotgunChallengeBody(text: string): boolean {
  try {
    const payload = JSON.parse(text) as { error?: { code?: string } };
    return payload.error?.code === 'challenge';
  } catch {
    return false;
  }
}

async function shotgunFetchResponseOnce(
  url: string,
  init?: RequestInit & { timeoutMs?: number }
): Promise<Response> {
  const timeoutMs = init?.timeoutMs ?? SHOTGUN_HTTP_TIMEOUT_MS;
  const dispatcher = getShotgunFetchDispatcher();
  const { timeoutMs: _ignored, ...rest } = init ?? {};
  return fetch(url, {
    ...rest,
    signal: shotgunFetchSignal(timeoutMs),
    // @ts-expect-error undici dispatcher
    dispatcher,
    headers: {
      ...shotgunBrowserHeaders(),
      ...(rest.headers ?? {}),
    },
  });
}

async function shotgunFetchResponse(
  url: string,
  init?: RequestInit & { timeoutMs?: number }
): Promise<Response> {
  let lastResponse: Response | undefined;
  for (let attempt = 1; attempt <= SHOTGUN_HTTP_MAX_ATTEMPTS; attempt += 1) {
    const response = await shotgunFetchResponseOnce(url, init);
    const text = await response.clone().text();
    const challenge =
      response.status === 429 ||
      parseShotgunChallengeBody(text) ||
      text.includes('Vercel Security Checkpoint');
    if (response.ok && !parseShotgunChallengeBody(text) && !text.includes('Vercel Security Checkpoint')) {
      return response;
    }
    lastResponse = response;
    const retryable = challenge || response.status >= 500;
    if (!retryable || attempt >= SHOTGUN_HTTP_MAX_ATTEMPTS) return response;
    await sleepMs(shotgunHttpBackoffMs(attempt));
  }
  return lastResponse!;
}

export async function shotgunFetchText(url: string, init?: RequestInit): Promise<string> {
  const response = await shotgunFetchResponse(url, init);
  const text = await response.text();
  if (!response.ok) {
    if (response.status === 429 || parseShotgunChallengeBody(text)) {
      throw new ShotgunHttpChallengeError(
        `Shotgun exige challenge/proxy (HTTP ${response.status}) em ${url}`,
        url
      );
    }
    throw new Error(`HTTP ${response.status} em ${url}`);
  }
  if (parseShotgunChallengeBody(text)) {
    throw new ShotgunHttpChallengeError(`Shotgun challenge JSON em ${url}`, url);
  }
  if (text.includes('Vercel Security Checkpoint')) {
    throw new ShotgunHttpChallengeError(`Shotgun checkpoint Vercel em ${url}`, url);
  }
  return text;
}

export async function shotgunFetchJson<T = unknown>(
  url: string,
  init?: RequestInit & { refererCitySlug?: string }
): Promise<T> {
  const referer =
    init?.refererCitySlug != null
      ? `${SHOTGUN_SITE_ORIGIN}/${SHOTGUN_LOCALE_PREFIX}/cities/${encodeURIComponent(init.refererCitySlug)}`
      : `${SHOTGUN_SITE_ORIGIN}/${SHOTGUN_LOCALE_PREFIX}`;

  const response = await shotgunFetchResponse(url, {
    ...init,
    headers: {
      Accept: 'application/json',
      Referer: referer,
      ...(init?.headers ?? {}),
    },
  });
  const text = await response.text();
  if (!response.ok) {
    if (response.status === 429 || parseShotgunChallengeBody(text)) {
      throw new ShotgunHttpChallengeError(
        `Shotgun exige challenge/proxy (HTTP ${response.status}) em ${url}`,
        url
      );
    }
    throw new Error(`HTTP ${response.status} em ${url}`);
  }
  if (parseShotgunChallengeBody(text)) {
    throw new ShotgunHttpChallengeError(`Shotgun challenge JSON em ${url}`, url);
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(`Resposta JSON inválida em ${url}`);
  }
}

export function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export function randomShotgunDelayMs(env: NodeJS.ProcessEnv = process.env): number {
  const minMs = shotgunRequestDelayMinMs(env);
  const maxMs = Math.max(minMs, shotgunRequestDelayMaxMs(env));
  return minMs + Math.floor(Math.random() * (maxMs - minMs + 1));
}

export async function sleepShotgunRateLimit(env: NodeJS.ProcessEnv = process.env): Promise<void> {
  await sleepMs(randomShotgunDelayMs(env));
}

export async function sleepShotgunCitySwitch(env: NodeJS.ProcessEnv = process.env): Promise<void> {
  const minMs = shotgunCitySwitchDelayMinMs(env);
  const maxMs = Math.max(minMs, shotgunCitySwitchDelayMaxMs(env));
  await sleepMs(minMs + Math.floor(Math.random() * (maxMs - minMs + 1)));
}