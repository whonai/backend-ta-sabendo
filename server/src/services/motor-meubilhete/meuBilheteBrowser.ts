import type { Browser, BrowserContext, Page, Response } from 'playwright';
import { MEUBILHETE_SITE_ORIGIN } from './meuBilheteConstants';
import {
  buildMeuBilheteSiteConfigFromJson,
  type MeuBilheteApiEnvelope,
  type MeuBilheteSiteConfig,
} from './meuBilheteHttp';
import type { MeuBilhetePublicEventRaw } from './parseMeuBilhetePublicApi';

/** Chrome desktop — alinhado a visitante real (CloudFront/WAF). */
export const MEUBILHETE_CHROME_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const NAV_TIMEOUT_MS = 90_000;
const CONFIG_INTERCEPT_TIMEOUT_MS = 45_000;

async function launchMeuBilheteChromium(): Promise<Browser> {
  const { chromium } = await import('playwright');
  return chromium.launch({
    headless: process.env.MEUBILHETE_HEADLESS?.trim() !== 'false',
  });
}

async function newMeuBilheteBrowserContext(browser: Browser): Promise<BrowserContext> {
  return browser.newContext({
    userAgent: MEUBILHETE_CHROME_USER_AGENT,
    locale: 'pt-BR',
    timezoneId: 'America/Bahia',
    viewport: { width: 1365, height: 900 },
    extraHTTPHeaders: {
      'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8',
    },
  });
}

function isMeuBilheteSiteConfigUrl(url: string): boolean {
  try {
    const pathname = new URL(url).pathname;
    return pathname === '/api/config' || pathname.endsWith('/api/config');
  } catch {
    return /\/api\/config(?:\?|$)/.test(url);
  }
}

function attachMeuBilheteConfigInterceptor(
  page: Page
): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      page.off('response', onResponse);
      reject(new Error('Meu Bilhete /api/config timeout (interceptação no browser)'));
    }, CONFIG_INTERCEPT_TIMEOUT_MS);

    const onResponse = async (response: Response) => {
      if (!isMeuBilheteSiteConfigUrl(response.url())) return;
      const status = response.status();
      try {
        if (status !== 200) {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          page.off('response', onResponse);
          reject(new Error(`Meu Bilhete /api/config HTTP ${status} (interceptação)`));
          return;
        }
        const json = (await response.json()) as Record<string, unknown>;
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        page.off('response', onResponse);
        resolve(json);
      } catch (err: unknown) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        page.off('response', onResponse);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    };

    page.on('response', onResponse);
  });
}

async function fetchMeuBilheteSiteConfigInPage(
  page: Page
): Promise<Record<string, unknown>> {
  return page.evaluate(async () => {
    const response = await fetch('/api/config', {
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) {
      throw new Error(`Meu Bilhete /api/config HTTP ${response.status} (page.fetch)`);
    }
    return (await response.json()) as Record<string, unknown>;
  });
}

async function browserPageFetchJson<T>(
  page: Page,
  url: string,
  headers: Record<string, string>
): Promise<T> {
  return page.evaluate(
    async ({ targetUrl, reqHeaders }) => {
      const response = await fetch(targetUrl, {
        headers: reqHeaders,
        credentials: 'same-origin',
      });
      if (!response.ok) {
        throw new Error(`browser fetch HTTP ${response.status} ${targetUrl}`);
      }
      return (await response.json()) as T;
    },
    { targetUrl: url, reqHeaders: headers }
  );
}

function dedupeMeuBilhetePublicRows(rows: MeuBilhetePublicEventRaw[]): MeuBilhetePublicEventRaw[] {
  const byKey = new Map<string, MeuBilhetePublicEventRaw>();
  for (const row of rows) {
    const slug = row.slugs?.[0]?.trim().toLowerCase();
    const key = (slug || String(row.id ?? '').trim()).toLowerCase();
    if (!key) continue;
    byKey.set(key, row);
  }
  return [...byKey.values()];
}

export class MeuBilheteBrowserSession {
  private browser: Browser | null = null;
  private context: BrowserContext | null = null;
  private page: Page | null = null;
  private siteConfig: MeuBilheteSiteConfig | null = null;

  async open(): Promise<void> {
    if (this.page) return;
    this.browser = await launchMeuBilheteChromium();
    this.context = await newMeuBilheteBrowserContext(this.browser);
    this.page = await this.context.newPage();
  }

  private pageOrThrow(): Page {
    if (!this.page) throw new Error('MeuBilheteBrowserSession: chame open() antes');
    return this.page;
  }

  /** Reutiliza credenciais já obtidas (ex. após HTTP direto parcial). */
  primeSiteConfig(creds: MeuBilheteSiteConfig): void {
    this.siteConfig = creds;
  }

  async ensureSiteConfig(): Promise<MeuBilheteSiteConfig> {
    if (this.siteConfig) return this.siteConfig;
    await this.open();
    const page = this.pageOrThrow();

    const interceptedConfig = attachMeuBilheteConfigInterceptor(page);
    await page
      .goto(`${MEUBILHETE_SITE_ORIGIN}/`, {
        waitUntil: 'domcontentloaded',
        timeout: NAV_TIMEOUT_MS,
      })
      .catch(async () => {
        await page.goto(`${MEUBILHETE_SITE_ORIGIN}/`, {
          waitUntil: 'commit',
          timeout: NAV_TIMEOUT_MS,
        });
      });

    let configJson: Record<string, unknown>;
    try {
      configJson = await interceptedConfig;
    } catch {
      configJson = await fetchMeuBilheteSiteConfigInPage(page);
    }

    let html: string | undefined;
    try {
      html = await page.content();
    } catch {
      html = undefined;
    }

    this.siteConfig = buildMeuBilheteSiteConfigFromJson(configJson, html);
    return this.siteConfig;
  }

  async apiGetResult<T>(
    path: string,
    query?: Record<string, string | string[] | undefined>
  ): Promise<T> {
    const creds = await this.ensureSiteConfig();
    const page = this.pageOrThrow();
    const base = creds.apiBaseUrl.replace(/\/$/, '');
    const normalizedPath = path.startsWith('/') ? path : `/${path}`;
    const url = new URL(`${base}${normalizedPath}`);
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

    const headers: Record<string, string> = {
      'x-access-token': creds.apiAccessToken,
      'x-access-pdv': creds.apiAccessPdv,
      'x-company-id': creds.apiCompanyId,
      Accept: 'application/json',
    };

    const body = await browserPageFetchJson<MeuBilheteApiEnvelope<T> | T>(
      page,
      url.toString(),
      headers
    );
    if (body && typeof body === 'object' && 'result' in body) {
      return (body as MeuBilheteApiEnvelope<T>).result as T;
    }
    return body as T;
  }

  async fetchPublicEvents(): Promise<MeuBilhetePublicEventRaw[]> {
    const page = this.pageOrThrow();
    const fromApi = await this.apiGetResult<MeuBilhetePublicEventRaw[]>('/event/public');
    if (Array.isArray(fromApi) && fromApi.length > 0) {
      return fromApi;
    }

    const captured: MeuBilhetePublicEventRaw[] = [];
    const onPublicListResponse = async (response: Response) => {
      if (response.status() !== 200) return;
      const url = response.url();
      if (!/\/event\/public(?:\?|$)/i.test(url)) return;
      try {
        const json = (await response.json()) as unknown;
        let rows: MeuBilhetePublicEventRaw[] = [];
        if (Array.isArray(json)) {
          rows = json as MeuBilhetePublicEventRaw[];
        } else if (json && typeof json === 'object' && 'result' in json) {
          const result = (json as MeuBilheteApiEnvelope<MeuBilhetePublicEventRaw[]>).result;
          if (Array.isArray(result)) rows = result;
        }
        if (rows.length) captured.push(...rows);
      } catch {
        /* resposta não-JSON */
      }
    };

    page.on('response', onPublicListResponse);
    try {
      await page.evaluate(async () => {
        window.scrollTo(0, document.body.scrollHeight);
        await new Promise<void>((resolve) => {
          setTimeout(resolve, 1200);
        });
      });
      await page.waitForTimeout(1500);
    } finally {
      page.off('response', onPublicListResponse);
    }

    if (captured.length > 0) return dedupeMeuBilhetePublicRows(captured);
    return Array.isArray(fromApi) ? fromApi : [];
  }

  async close(): Promise<void> {
    await this.context?.close().catch(() => undefined);
    await this.browser?.close().catch(() => undefined);
    this.browser = null;
    this.context = null;
    this.page = null;
  }
}

export async function withMeuBilheteBrowserSession<T>(
  fn: (session: MeuBilheteBrowserSession) => Promise<T>
): Promise<T> {
  const session = new MeuBilheteBrowserSession();
  try {
    return await fn(session);
  } finally {
    await session.close();
  }
}

/** @deprecated Preferir `withMeuBilheteBrowserSession` + `fetchPublicEvents`. */
export async function meuBilheteBrowserFetchPublicEvents(
  creds: MeuBilheteSiteConfig
): Promise<MeuBilhetePublicEventRaw[]> {
  return withMeuBilheteBrowserSession(async (session) => {
    session.primeSiteConfig(creds);
    await session.open();
    return session.fetchPublicEvents();
  });
}