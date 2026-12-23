export const PIDA_HTTP_USER_AGENT =
  'TaRolandoMotorPida/1.0 (event-ingest; contact@tarolando.app)';

export const PIDA_HTTP_TIMEOUT_MS = 15_000;
export const PIDA_DETAIL_PAGE_DELAY_MS = 400;

export function pidaFetchSignal(): AbortSignal {
  return AbortSignal.timeout(PIDA_HTTP_TIMEOUT_MS);
}

export async function pidaFetchText(url: string, init?: RequestInit): Promise<string> {
  const response = await fetch(url, {
    ...init,
    signal: pidaFetchSignal(),
    headers: {
      'User-Agent': PIDA_HTTP_USER_AGENT,
      Accept: 'text/html,application/json,*/*',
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