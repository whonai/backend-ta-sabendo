import {
  MEUBILHETE_DEFAULT_API_BASE_URL,
  MEUBILHETE_SITE_ORIGIN,
} from './meuBilheteConstants';

export const MEUBILHETE_HTTP_USER_AGENT =
  'TaRolandoMotorMeuBilhete/1.0 (event-ingest; contact@tarolando.app)';

export const MEUBILHETE_HTTP_TIMEOUT_MS = 25_000;
export const MEUBILHETE_REQUEST_DELAY_MIN_MS = 800;
export const MEUBILHETE_REQUEST_DELAY_MAX_MS = 1_600;

export type MeuBilheteApiCredentials = {
  apiBaseUrl: string;
  apiAccessToken: string;
  apiAccessPdv: string;
  apiCompanyId: string;
};

export type MeuBilheteSiteConfig = MeuBilheteApiCredentials & {
  site: string;
  appName: string;
};

export type MeuBilheteApiEnvelope<T> = {
  result?: T;
  statusCode?: number;
};

function meuBilheteFetchSignal(): AbortSignal {
  return AbortSignal.timeout(MEUBILHETE_HTTP_TIMEOUT_MS);
}

function authHeaders(creds: MeuBilheteApiCredentials): Record<string, string> {
  return {
    'x-access-token': creds.apiAccessToken,
    'x-access-pdv': creds.apiAccessPdv,
    'x-company-id': creds.apiCompanyId,
  };
}

export function parseApiBaseUrlFromMeuBilheteSiteHtml(html: string): string | undefined {
  const match = html.match(/apiUrl:"(https?:\/\/[^"]+)"/);
  return match?.[1]?.trim();
}

/** Padrão: Playwright (WAF CloudFront). `MEUBILHETE_BROWSER=false` força HTTP direto. */
export function meuBilhetePreferBrowserSession(env: NodeJS.ProcessEnv = process.env): boolean {
  const flag = env.MEUBILHETE_BROWSER?.trim().toLowerCase();
  if (flag === 'false' || flag === '0' || flag === 'off') return false;
  if (flag === 'true' || flag === '1' || flag === 'on') return true;
  return true;
}

export function buildMeuBilheteDefaultSiteConfig(html?: string): MeuBilheteSiteConfig {
  let apiBaseUrl = MEUBILHETE_DEFAULT_API_BASE_URL;
  if (html) {
    const fromHtml = parseApiBaseUrlFromMeuBilheteSiteHtml(html);
    if (fromHtml) apiBaseUrl = fromHtml.replace(/\/$/, '');
  }
  return {
    apiBaseUrl,
    apiAccessToken: '',
    apiAccessPdv: '',
    apiCompanyId: '',
    site: MEUBILHETE_SITE_ORIGIN,
    appName: 'Meu Bilhete',
  };
}

export function meuBilheteSiteConfigHasApiCredentials(creds: MeuBilheteSiteConfig): boolean {
  return Boolean(creds.apiAccessToken.trim() && creds.apiCompanyId.trim());
}

export function buildMeuBilheteSiteConfigFromJson(
  configJson: Record<string, unknown>,
  html?: string
): MeuBilheteSiteConfig {
  const apiAccessToken = String(configJson.apiAccessToken || '').trim();
  const apiAccessPdv = String(configJson.apiAccessPdv || '').trim();
  const apiCompanyId = String(configJson.apiCompanyId || '').trim();
  if (!apiAccessToken || !apiCompanyId) {
    throw new Error('Meu Bilhete /api/config sem apiAccessToken ou apiCompanyId');
  }

  let apiBaseUrl = MEUBILHETE_DEFAULT_API_BASE_URL;
  if (html) {
    const fromHtml = parseApiBaseUrlFromMeuBilheteSiteHtml(html);
    if (fromHtml) apiBaseUrl = fromHtml.replace(/\/$/, '');
  }

  return {
    apiBaseUrl,
    apiAccessToken,
    apiAccessPdv,
    apiCompanyId,
    site: String(configJson.site || MEUBILHETE_SITE_ORIGIN).trim(),
    appName: String(configJson.appName || 'Meu Bilhete').trim(),
  };
}

async function fetchMeuBilheteSiteConfigViaHttp(): Promise<MeuBilheteSiteConfig> {
  const [configRes, homeRes] = await Promise.all([
    fetch(`${MEUBILHETE_SITE_ORIGIN}/api/config`, {
      signal: meuBilheteFetchSignal(),
      headers: {
        'User-Agent': MEUBILHETE_HTTP_USER_AGENT,
        Accept: 'application/json',
      },
    }),
    fetch(MEUBILHETE_SITE_ORIGIN, {
      signal: meuBilheteFetchSignal(),
      headers: {
        'User-Agent': MEUBILHETE_HTTP_USER_AGENT,
        Accept: 'text/html',
      },
    }),
  ]);

  if (!configRes.ok) {
    throw new Error(`Meu Bilhete /api/config HTTP ${configRes.status}`);
  }

  const configJson = (await configRes.json()) as Record<string, unknown>;
  let html: string | undefined;
  if (homeRes.ok) {
    html = await homeRes.text();
  }
  return buildMeuBilheteSiteConfigFromJson(configJson, html);
}

export async function fetchMeuBilheteSiteConfig(
  env: NodeJS.ProcessEnv = process.env
): Promise<MeuBilheteSiteConfig> {
  if (meuBilhetePreferBrowserSession(env)) {
    const { withMeuBilheteBrowserSession } = await import('./meuBilheteBrowser');
    return withMeuBilheteBrowserSession((session) => session.ensureSiteConfig(), env);
  }
  return fetchMeuBilheteSiteConfigViaHttp();
}

export async function meuBilheteApiRequest<T>(
  creds: MeuBilheteApiCredentials,
  path: string,
  init?: RequestInit & { query?: Record<string, string | string[] | undefined> }
): Promise<T> {
  const base = creds.apiBaseUrl.replace(/\/$/, '');
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const url = new URL(`${base}${normalizedPath}`);
  const query = init?.query;
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value == null) continue;
      if (Array.isArray(value)) {
        for (const entry of value) url.searchParams.append(key, entry);
      } else {
        url.searchParams.set(key, value);
      }
    }
  }

  const response = await fetch(url.toString(), {
    ...init,
    signal: meuBilheteFetchSignal(),
    headers: {
      'User-Agent': MEUBILHETE_HTTP_USER_AGENT,
      Accept: 'application/json',
      'Accept-Language': 'pt-BR,pt;q=0.9',
      ...authHeaders(creds),
      ...(init?.headers ?? {}),
    },
  });

  if (!response.ok) {
    throw new Error(`Meu Bilhete API HTTP ${response.status} ${normalizedPath}`);
  }

  const body = (await response.json()) as MeuBilheteApiEnvelope<T> | T;
  if (body && typeof body === 'object' && 'result' in body) {
    return (body as MeuBilheteApiEnvelope<T>).result as T;
  }
  return body as T;
}

export function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export function randomMeuBilheteDelayMs(): number {
  const min = MEUBILHETE_REQUEST_DELAY_MIN_MS;
  const max = MEUBILHETE_REQUEST_DELAY_MAX_MS;
  return min + Math.floor(Math.random() * (max - min + 1));
}

export async function sleepMeuBilheteRateLimit(): Promise<void> {
  await sleepMs(randomMeuBilheteDelayMs());
}