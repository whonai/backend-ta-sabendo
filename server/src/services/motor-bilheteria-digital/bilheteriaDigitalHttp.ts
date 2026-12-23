export const BILHETERIA_DIGITAL_HTTP_USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export const BILHETERIA_DIGITAL_HTTP_TIMEOUT_MS = 20_000;
export const BILHETERIA_DIGITAL_REQUEST_DELAY_MIN_MS = 2_000;
export const BILHETERIA_DIGITAL_REQUEST_DELAY_MAX_MS = 4_000;

export function bilheteriaDigitalFetchSignal(): AbortSignal {
  return AbortSignal.timeout(BILHETERIA_DIGITAL_HTTP_TIMEOUT_MS);
}

export async function bilheteriaDigitalFetchText(url: string, init?: RequestInit): Promise<string> {
  const response = await fetch(url, {
    ...init,
    signal: bilheteriaDigitalFetchSignal(),
    headers: {
      'User-Agent': BILHETERIA_DIGITAL_HTTP_USER_AGENT,
      Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
      'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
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

export function randomBilheteriaDigitalDelayMs(): number {
  const min = BILHETERIA_DIGITAL_REQUEST_DELAY_MIN_MS;
  const max = BILHETERIA_DIGITAL_REQUEST_DELAY_MAX_MS;
  return min + Math.floor(Math.random() * (max - min + 1));
}

export async function sleepBilheteriaDigitalRateLimit(): Promise<void> {
  await sleepMs(randomBilheteriaDigitalDelayMs());
}