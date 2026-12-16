export const ARENA_FONTENOVA_HTTP_USER_AGENT =
  'TaRolandoMotorArenaFontenova/1.0 (event-ingest; contact@tarolando.app)';

export const ARENA_FONTENOVA_HTTP_TIMEOUT_MS = 15_000;
export const ARENA_FONTENOVA_DETAIL_PAGE_DELAY_MS = 500;

export function arenaFontenovaFetchSignal(): AbortSignal {
  return AbortSignal.timeout(ARENA_FONTENOVA_HTTP_TIMEOUT_MS);
}

export async function arenaFontenovaFetchText(
  url: string,
  init?: RequestInit
): Promise<string> {
  const response = await fetch(url, {
    ...init,
    signal: arenaFontenovaFetchSignal(),
    headers: {
      'User-Agent': ARENA_FONTENOVA_HTTP_USER_AGENT,
      Accept: 'text/html,application/json,*/*',
      ...(init?.headers ?? {}),
    },
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} em ${url}`);
  }
  return response.text();
}

export async function arenaFontenovaFetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    signal: arenaFontenovaFetchSignal(),
    headers: {
      'User-Agent': ARENA_FONTENOVA_HTTP_USER_AGENT,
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