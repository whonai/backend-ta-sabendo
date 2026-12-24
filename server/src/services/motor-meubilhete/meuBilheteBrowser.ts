import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import type { Page, Response } from 'playwright';
import { MEUBILHETE_SITE_ORIGIN } from './meuBilheteConstants';
import {
  buildMeuBilheteSiteConfigFromJson,
  type MeuBilheteApiEnvelope,
  type MeuBilheteSiteConfig,
} from './meuBilheteHttp';
import {
  extractMeuBilhetePublicEventsFromEmbeddedJson,
  extractMeuBilhetePublicEventsFromHtml,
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

/** Mesmas variáveis de launch que Sympla/Shotgun usam no GitHub Actions. */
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

function unwrapMeuBilhetePublicRows(json: unknown): MeuBilhetePublicEventRaw[] {
  if (Array.isArray(json)) return json as MeuBilhetePublicEventRaw[];
  if (json && typeof json === 'object' && 'result' in json) {
    const result = (json as MeuBilheteApiEnvelope<MeuBilhetePublicEventRaw[]>).result;
    return Array.isArray(result) ? result : [];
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
      if (response.status() < 200 || response.status() >= 300) return;
      const url = response.url();
      try {
        if (isMeuBilheteSiteConfigUrl(url)) {
          const json = (await response.json()) as Record<string, unknown>;
          capture.configJson = json;
          return;
        }
        if (!/\/event\/public(?:\?|$)/i.test(url)) return;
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
    .waitForSelector('main, [id*="app"], script', {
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
  await page.goto(`${MEUBILHETE_SITE_ORIGIN}/`, {
    waitUntil: 'domcontentloaded',
    timeout: MEUBILHETE_NAV_TIMEOUT_MS,
  });
  await waitForMeuBilhetePageStable(page);

  const deadline = Date.now() + MEUBILHETE_BOOTSTRAP_DEADLINE_MS;
  while (Date.now() < deadline && !capture.configJson && capture.publicEvents.length === 0) {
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
    await page.goto(`${MEUBILHETE_SITE_ORIGIN}/`, {
      waitUntil: 'domcontentloaded',
      timeout: MEUBILHETE_NAV_TIMEOUT_MS,
    });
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

function resolveConfigJson(capture: MeuBilhetePassiveCapture, html: string): Record<string, unknown> {
  if (capture.configJson) return capture.configJson;
  const fromHtml = parseMeuBilheteConfigFieldsFromHtml(html);
  if (fromHtml) return fromHtml;
  throw new Error(
    'Meu Bilhete: não foi possível obter /api/config (interceptação passiva nem HTML embutido)'
  );
}

function resolvePublicEvents(capture: MeuBilhetePassiveCapture, html: string): MeuBilhetePublicEventRaw[] {
  if (capture.publicEvents.length > 0) return capture.publicEvents;
  const fromHtml = extractMeuBilhetePublicEventsFromHtml(html);
  if (fromHtml.length > 0) return fromHtml;
  if (capture.configJson) {
    const fromConfig = extractMeuBilhetePublicEventsFromEmbeddedJson(capture.configJson);
    if (fromConfig.length > 0) return fromConfig;
  }
  return [];
}

export class MeuBilheteBrowserSession {
  private readonly env: NodeJS.ProcessEnv;
  private page: Page | null = null;
  private siteConfig: MeuBilheteSiteConfig | null = null;
  private capture: MeuBilhetePassiveCapture = { publicEvents: [] };
  private bootstrapped = false;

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

  async ensureSiteConfig(): Promise<MeuBilheteSiteConfig> {
    if (this.siteConfig) return this.siteConfig;
    await this.open();
    const html = await this.ensureBootstrapHtml();
    const configJson = resolveConfigJson(this.capture, html);
    this.siteConfig = buildMeuBilheteSiteConfigFromJson(configJson, html);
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
    await this.ensureSiteConfig();
    const html = await this.ensureBootstrapHtml();
    const rows = resolvePublicEvents(this.capture, html);
    if (rows.length === 0) {
      throw new Error('Meu Bilhete: listagem vazia após vitrine (interceptação passiva / DOM)');
    }
    return rows;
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