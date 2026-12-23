export const INGRESSE_HTTP_USER_AGENT =
  'TaRolandoMotorIngresse/1.0 (event-ingest; contact@tarolando.app)';

export const INGRESSE_HTTP_TIMEOUT_MS = 25_000;
export const INGRESSE_REQUEST_DELAY_MIN_MS = 1_500;
export const INGRESSE_REQUEST_DELAY_MAX_MS = 3_000;

export function ingresseFetchSignal(): AbortSignal {
  return AbortSignal.timeout(INGRESSE_HTTP_TIMEOUT_MS);
}

export async function ingresseFetchJson<T = unknown>(
  url: string,
  init?: RequestInit
): Promise<T> {
  const response = await fetch(url, {
    ...init,
    signal: ingresseFetchSignal(),
    headers: {
      'User-Agent': INGRESSE_HTTP_USER_AGENT,
      Accept: 'application/json',
      'Accept-Language': 'pt-BR,pt;q=0.9',
      ...(init?.headers ?? {}),
    },
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} em ${url}`);
  }
  return (await response.json()) as T;
}

export async function ingresseFetchText(url: string, init?: RequestInit): Promise<string> {
  const response = await fetch(url, {
    ...init,
    signal: ingresseFetchSignal(),
    headers: {
      'User-Agent': INGRESSE_HTTP_USER_AGENT,
      Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'pt-BR,pt;q=0.9',
      ...(init?.headers ?? {}),
    },
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} em ${url}`);
  }
  return response.text();
}

export function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export function randomIngresseDelayMs(): number {
  const min = INGRESSE_REQUEST_DELAY_MIN_MS;
  const max = INGRESSE_REQUEST_DELAY_MAX_MS;
  return min + Math.floor(Math.random() * (max - min + 1));
}

export async function sleepIngresseRateLimit(): Promise<void> {
  await sleepMs(randomIngresseDelayMs());
}