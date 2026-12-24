import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import type { Page, Response } from 'playwright';
import { MEUBILHETE_SITE_ORIGIN } from './meuBilheteConstants';
import {
  buildMeuBilheteDefaultSiteConfig,
  buildMeuBilheteSiteConfigFromJson,
  type MeuBilheteApiEnvelope,
  type MeuBilheteSiteConfig,
} from './meuBilheteHttp';
import {
  extractMeuBilheteEventLinksFromHtml,
  type MeuBilheteDomEventLink,
} from './meuBilheteListingDom';
import {
  extractMeuBilhetePublicEventsFromEmbeddedJson,
  extractMeuBilhetePublicEventsFromHtml,
  findMeuBilhetePublicEventBySlug,
  parseMeuBilheteConfigFieldsFromHtml,
} from './parseMeuBilheteEmbeddedPage';
import type { MeuBilhetePublicEventRaw } from './parseMeuBilhetePublicApi';

const MEUBILHETE_NAV_TIMEOUT_MS = 90_000;
const MEUBILHETE_POST_NAV_SELECTOR_TIMEOUT_MS = 20_000;
const MEUBILHETE_POST_NAV_NETWORKIDLE_MS = 12_000;
const MEUBILHETE_POLL_MS = 1_200;
const MEUBILHETE_BOOTSTRAP_DEADLINE_MS = 45_000;

type MeuBilheteBrowserPool = {
  newPage: () => Promise<Page>;
  destroy: () => Promise<void>;
};

type MeuBilhetePassiveCapture = {
  configJson?: Record<string, unknown>;
  publicEvents: MeuBilhetePublicEventRaw[];
  homeHttpStatus: number | null;
};

export type MeuBilheteListingBootstrap = {
  homeHttpStatus: number | null;
  domEventLinks: MeuBilheteDomEventLink[];
  publicEvents: MeuBilhetePublicEventRaw[];
  hasApiConfig: boolean;
  html: string;
};

let meuBilheteBrowserPool: MeuBilheteBrowserPool | undefined;
let meuBilheteBrowserPoolInit: Promise<MeuBilheteBrowserPool> | undefined;
let meuBilheteSessionWarmed = false;

function resolveMotorSymplaPackageJson(): string {
  const candidates = [
    path.resolve(__dirname, '../../../../motor-sympla/package.json'),
    path.resolve(process.cwd(), '../motor-sympla/package.json'),
    path.resolve(process.cwd(), 'motor-sympla/package.json'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error(
    'motor-sympla não encontrado — necessário para Crawlee/Playwright (mesmo padrão do motor-shotgun)'
  );
}

function meuBilhetePlaywrightEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const ci = env.CI === 'true' || env.CI === '1';
  return {
    ...env,
    SYMPPLA_HEADLESS: env.MEUBILHETE_HEADLESS ?? env.SYMPPLA_HEADLESS ?? (ci ? 'true' : undefined),
    SYMPPLA_FORCE_CHROMIUM:
      env.MEUBILHETE_FORCE_CHROMIUM ?? env.SYMPPLA_FORCE_CHROMIUM ?? (ci ? '1' : undefined),
  };
}

async function loadMeuBilheteBrowserPool(env: NodeJS.ProcessEnv = process.env): Promise<MeuBilheteBrowserPool> {
  const symplaPkgJson = resolveMotorSymplaPackageJson();
  const req = createRequire(symplaPkgJson);
  const { BrowserPool, PlaywrightPlugin } = req('@crawlee/browser-pool') as {
    BrowserPool: new (options: Record<string, unknown>) => MeuBilheteBrowserPool;
    PlaywrightPlugin: new (browserType: unknown, opts?: { launchOptions?: unknown }) => unknown;
  };
  const { chromium } = req('playwright') as { chromium: unknown };
  const motorSymplaRoot = path.dirname(symplaPkgJson);
  const { buildSymplaLaunchOptions } = req(
    path.join(motorSymplaRoot, 'dist/symplaLaunchContext.js')
  ) as {
    buildSymplaLaunchOptions: (e: NodeJS.ProcessEnv) => Record<string, unknown>;
  };

  const launchEnv = meuBilhetePlaywrightEnv(env);
  const pool = new BrowserPool({
    browserPlugins: [new PlaywrightPlugin(chromium)],
    useFingerprints: true,
    preLaunchHooks: [
      (_pageId: string, launchContext: { launchOptions: Record<string, unknown> }) => {
        launchContext.launchOptions = {
          ...launchContext.launchOptions,
          ...buildSymplaLaunchOptions(launchEnv),
        };
      },
    ],
  });
  return pool;
}

async function getMeuBilheteBrowserPool(env: NodeJS.ProcessEnv = process.env): Promise<MeuBilheteBrowserPool> {
  if (meuBilheteBrowserPool) return meuBilheteBrowserPool;
  if (!meuBilheteBrowserPoolInit) {
    meuBilheteBrowserPoolInit = loadMeuBilheteBrowserPool(env).then((pool) => {
      meuBilheteBrowserPool = pool;
      return pool;
    });
  }
  return meuBilheteBrowserPoolInit;
}

export async function closeMeuBilheteBrowserPool(): Promise<void> {
  const pool = meuBilheteBrowserPool;
  meuBilheteBrowserPool = undefined;
  meuBilheteBrowserPoolInit = undefined;
  meuBilheteSessionWarmed = false;
  if (!pool) return;
  await pool.destroy().catch(() => undefined);
}

function isMeuBilheteSiteConfigUrl(url: string): boolean {
  try {
    const pathname = new URL(url).pathname;
    return pathname === '/api/config' || pathname.endsWith('/api/config');
  } catch {
    return /\/api\/config(?:\?|$)/.test(url);
  }
}

function isMeuBilhetePublicEventApiUrl(url: string): boolean {
  return /\/event\/public(?:\?|$)/i.test(url) || /\/event(?:\/|$|\?)/i.test(url);
}

function unwrapMeuBilhetePublicRows(json: unknown): MeuBilhetePublicEventRaw[] {
  if (Array.isArray(json)) return json as MeuBilhetePublicEventRaw[];
  if (json && typeof json === 'object' && 'result' in json) {
    const result = (json as MeuBilheteApiEnvelope<MeuBilhetePublicEventRaw[] | MeuBilhetePublicEventRaw>)
      .result;
    if (Array.isArray(result)) return result;
    if (result && typeof result === 'object') return [result as MeuBilhetePublicEventRaw];
  }
  return [];
}

function mergePublicEventRows(
  sink: MeuBilhetePublicEventRaw[],
  rows: MeuBilhetePublicEventRaw[]
): void {
  const keys = new Set(
    sink.map((row) => {
      const slug = row.slugs?.[0]?.trim().toLowerCase();
      return slug || String(row.id ?? '').trim().toLowerCase();
    })
  );
  for (const row of rows) {
    const slug = row.slugs?.[0]?.trim().toLowerCase();
    const key = slug || String(row.id ?? '').trim().toLowerCase();
    if (!key || keys.has(key)) continue;
    keys.add(key);
    sink.push(row);
  }
}

function wireMeuBilhetePassiveCapture(page: Page, capture: MeuBilhetePassiveCapture): void {
  page.on('response', (response: Response) => {
    void (async () => {
      const url = response.url();
      const resourceType = response.request().resourceType();
      if (resourceType === 'document' && url.startsWith(MEUBILHETE_SITE_ORIGIN)) {
        capture.homeHttpStatus = response.status();
      }
      if (response.status() < 200 || response.status() >= 300) return;
      try {
        if (isMeuBilheteSiteConfigUrl(url)) {
          capture.configJson = (await response.json()) as Record<string, unknown>;
          return;
        }
        if (!isMeuBilhetePublicEventApiUrl(url)) return;
        const json = await response.json();
        mergePublicEventRows(capture.publicEvents, unwrapMeuBilhetePublicRows(json));
      } catch {
        /* corpo não-JSON ou stream já consumido */
      }
    })();
  });
}

async function waitForMeuBilhetePageStable(page: Page): Promise<void> {
  await page
    .waitForSelector('main, [id*="app"], a[href], script', {
      timeout: MEUBILHETE_POST_NAV_SELECTOR_TIMEOUT_MS,
    })
    .catch(() => undefined);
  await page
    .waitForLoadState('networkidle', { timeout: MEUBILHETE_POST_NAV_NETWORKIDLE_MS })
    .catch(() => undefined);
}

async function getMeuBilhetePageContent(page: Page): Promise<string> {
  try {
    return await page.content();
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    if (!/navigating and changing the content|Unable to retrieve content/i.test(message)) {
      throw err;
    }
    await page.waitForTimeout(2_000);
    return await page.content();
  }
}

async function warmupMeuBilheteSession(page: Page, capture: MeuBilhetePassiveCapture): Promise<void> {
  const response = await page.goto(`${MEUBILHETE_SITE_ORIGIN}/`, {
    waitUntil: 'domcontentloaded',
    timeout: MEUBILHETE_NAV_TIMEOUT_MS,
  });
  if (capture.homeHttpStatus == null && response) {
    capture.homeHttpStatus = response.status();
  }
  await waitForMeuBilhetePageStable(page);

  const deadline = Date.now() + MEUBILHETE_BOOTSTRAP_DEADLINE_MS;
  while (Date.now() < deadline && capture.publicEvents.length === 0 && !capture.configJson) {
    await page.waitForTimeout(MEUBILHETE_POLL_MS);
  }
}

async function bootstrapMeuBilheteListingPage(
  page: Page,
  capture: MeuBilhetePassiveCapture
): Promise<string> {
  if (!meuBilheteSessionWarmed) {
    await warmupMeuBilheteSession(page, capture);
    meuBilheteSessionWarmed = true;
  } else {
    const response = await page.goto(`${MEUBILHETE_SITE_ORIGIN}/`, {
      waitUntil: 'domcontentloaded',
      timeout: MEUBILHETE_NAV_TIMEOUT_MS,
    });
    if (capture.homeHttpStatus == null && response) {
      capture.homeHttpStatus = response.status();
    }
    await waitForMeuBilhetePageStable(page);
  }

  await page.evaluate(async () => {
    window.scrollTo(0, document.body.scrollHeight);
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 1200);
    });
  });
  await page.waitForTimeout(1_500);

  return getMeuBilhetePageContent(page);
}

function resolvePublicEvents(capture: MeuBilhetePassiveCapture, html: string): MeuBilhetePublicEventRaw[] {
  const merged: MeuBilhetePublicEventRaw[] = [];
  mergePublicEventRows(merged, capture.publicEvents);
  mergePublicEventRows(merged, extractMeuBilhetePublicEventsFromHtml(html));
  if (capture.configJson) {
    mergePublicEventRows(merged, extractMeuBilhetePublicEventsFromEmbeddedJson(capture.configJson));
  }
  return merged;
}

function tryBuildSiteConfigFromCapture(
  capture: MeuBilhetePassiveCapture,
  html: string
): MeuBilheteSiteConfig | null {
  try {
    if (capture.configJson) {
      return buildMeuBilheteSiteConfigFromJson(capture.configJson, html);
    }
    const fromHtml = parseMeuBilheteConfigFieldsFromHtml(html);
    if (fromHtml) {
      return buildMeuBilheteSiteConfigFromJson(fromHtml, html);
    }
  } catch {
    return null;
  }
  return null;
}

export class MeuBilheteBrowserSession {
  private readonly env: NodeJS.ProcessEnv;
  private page: Page | null = null;
  private siteConfig: MeuBilheteSiteConfig | null = null;
  private capture: MeuBilhetePassiveCapture = { publicEvents: [], homeHttpStatus: null };
  private bootstrapped = false;
  private bootstrapSnapshot: MeuBilheteListingBootstrap | null = null;

  constructor(env: NodeJS.ProcessEnv = process.env) {
    this.env = env;
  }

  async open(): Promise<void> {
    if (this.page) return;
    const pool = await getMeuBilheteBrowserPool(this.env);
    const page = await pool.newPage();
    await page.context().setExtraHTTPHeaders({
      'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8',
    });
    wireMeuBilhetePassiveCapture(page, this.capture);
    this.page = page;
  }

  private pageOrThrow(): Page {
    if (!this.page) throw new Error('MeuBilheteBrowserSession: chame open() antes');
    return this.page;
  }

  primeSiteConfig(creds: MeuBilheteSiteConfig): void {
    this.siteConfig = creds;
  }

  getSiteConfig(): MeuBilheteSiteConfig | null {
    return this.siteConfig;
  }

  async bootstrapListing(): Promise<MeuBilheteListingBootstrap> {
    if (this.bootstrapSnapshot) return this.bootstrapSnapshot;
    await this.open();
    const html = await this.ensureBootstrapHtml();
    const publicEvents = resolvePublicEvents(this.capture, html);
    const domEventLinks = extractMeuBilheteEventLinksFromHtml(html);
    this.bootstrapSnapshot = {
      homeHttpStatus: this.capture.homeHttpStatus,
      domEventLinks,
      publicEvents,
      hasApiConfig: Boolean(this.capture.configJson) || Boolean(parseMeuBilheteConfigFieldsFromHtml(html)),
      html,
    };
    return this.bootstrapSnapshot;
  }

  async ensureSiteConfig(): Promise<MeuBilheteSiteConfig> {
    if (this.siteConfig) return this.siteConfig;
    const bootstrap = await this.bootstrapListing();
    const fromApi = tryBuildSiteConfigFromCapture(this.capture, bootstrap.html);
    this.siteConfig = fromApi ?? buildMeuBilheteDefaultSiteConfig(bootstrap.html);
    if (!fromApi) {
      console.warn(
        '[collect:meubilhete] /api/config não interceptado — seguindo com config padrão (listagem DOM + páginas de evento)'
      );
    }
    return this.siteConfig;
  }

  private async ensureBootstrapHtml(): Promise<string> {
    if (this.bootstrapped) {
      return getMeuBilhetePageContent(this.pageOrThrow());
    }
    const html = await bootstrapMeuBilheteListingPage(this.pageOrThrow(), this.capture);
    this.bootstrapped = true;
    return html;
  }

  async fetchPublicEvents(): Promise<MeuBilhetePublicEventRaw[]> {
    const bootstrap = await this.bootstrapListing();
    return bootstrap.publicEvents;
  }

  async fetchEventRawFromPage(
    eventUrl: string,
    expectedSlug: string
  ): Promise<MeuBilhetePublicEventRaw | null> {
    await this.open();
    const page = this.pageOrThrow();
    const eventCapture: MeuBilhetePublicEventRaw[] = [];

    const onResponse = (response: Response) => {
      void (async () => {
        if (response.status() < 200 || response.status() >= 300) return;
        if (!isMeuBilhetePublicEventApiUrl(response.url())) return;
        try {
          const json = await response.json();
          mergePublicEventRows(eventCapture, unwrapMeuBilhetePublicRows(json));
        } catch {
          /* ignore */
        }
      })();
    };

    page.on('response', onResponse);
    try {
      await page.goto(eventUrl, {
        waitUntil: 'domcontentloaded',
        timeout: MEUBILHETE_NAV_TIMEOUT_MS,
      });
      await waitForMeuBilhetePageStable(page);
      const html = await getMeuBilhetePageContent(page);
      const fromHtml = [
        ...extractMeuBilhetePublicEventsFromHtml(html),
        ...extractMeuBilhetePublicEventsFromEmbeddedJson(
          parseMeuBilheteConfigFieldsFromHtml(html) ?? {}
        ),
      ];
      mergePublicEventRows(eventCapture, fromHtml);
      return (
        findMeuBilhetePublicEventBySlug(eventCapture, expectedSlug) ??
        eventCapture[0] ??
        null
      );
    } finally {
      page.off('response', onResponse);
    }
  }

  async close(): Promise<void> {
    await this.page?.close().catch(() => undefined);
    this.page = null;
  }
}

export async function withMeuBilheteBrowserSession<T>(
  fn: (session: MeuBilheteBrowserSession) => Promise<T>,
  env: NodeJS.ProcessEnv = process.env
): Promise<T> {
  const session = new MeuBilheteBrowserSession(env);
  try {
    return await fn(session);
  } finally {
    await session.close();
    await closeMeuBilheteBrowserPool();
  }
}

/** @deprecated Preferir `withMeuBilheteBrowserSession` + `bootstrapListing`. */
export async function meuBilheteBrowserFetchPublicEvents(
  creds: MeuBilheteSiteConfig
): Promise<MeuBilhetePublicEventRaw[]> {
  return withMeuBilheteBrowserSession(async (session) => {
    session.primeSiteConfig(creds);
    await session.open();
    return session.fetchPublicEvents();
  });
}