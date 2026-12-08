export const SESC_HTTP_USER_AGENT =
  'TaRolandoMotorSesc/1.0 (event-ingest; contact@tarolando.app)';

export const SESC_HTTP_TIMEOUT_MS = 15_000;
export const SESC_DETAIL_PAGE_DELAY_MS = 500;

export function sescFetchSignal(): AbortSignal {
  return AbortSignal.timeout(SESC_HTTP_TIMEOUT_MS);
}

export async function sescFetchText(url: string, init?: RequestInit): Promise<string> {
  const response = await fetch(url, {
    ...init,
    signal: sescFetchSignal(),
    headers: {
      'User-Agent': SESC_HTTP_USER_AGENT,
      Accept: 'text/html,application/json,*/*',
      ...(init?.headers ?? {}),
    },
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} em ${url}`);
  }
  return response.text();
}

export async function sescFetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    signal: sescFetchSignal(),
    headers: {
      'User-Agent': SESC_HTTP_USER_AGENT,
      Accept: 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(`HTTP ${response.status} em ${url}${body ? `: ${body.slice(0, 200)}` : ''}`);
  }
  return (await response.json()) as T;
}

export function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}