import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import type { Page } from 'playwright';
import { SHOTGUN_LOCALE_PREFIX, SHOTGUN_SITE_ORIGIN, shotgunCityListingPageUrl } from './shotgunConstants';
import { ShotgunHttpChallengeError } from './shotgunHttp';

const SHOTGUN_BROWSER_PAGE_READY_MS = 90_000;
const SHOTGUN_BROWSER_POLL_MS = 1_200;
const SHOTGUN_NAVIGATION_TIMEOUT_MS = 90_000;
const SHOTGUN_POST_NAV_SELECTOR_TIMEOUT_MS = 20_000;
const SHOTGUN_POST_NAV_NETWORKIDLE_MS = 10_000;
const SHOTGUN_CONTENT_RETRY_DELAY_MS = 2_000;
const SHOTGUN_VERCEL_CHECKPOINT_RE =
  /Vercel Security Checkpoint|security checkpoint|challenge=7/i;

type ShotgunBrowserPool = {
  newPage: () => Promise<Page>;
  destroy: () => Promise<void>;
};

let shotgunBrowserPool: ShotgunBrowserPool | undefined;
let shotgunBrowserPoolInit: Promise<ShotgunBrowserPool> | undefined;
let shotgunSessionWarmed = false;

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
    'motor-sympla não encontrado — necessário para Crawlee/Playwright (mesmo padrão do motor-sympla)'
  );
}

/** Mesmas variáveis de launch que o motor-sympla usa no GitHub Actions. */
function shotgunPlaywrightEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const ci = env.CI === 'true' || env.CI === '1';
  return {
    ...env,
    SYMPPLA_HEADLESS: env.SHOTGUN_HEADLESS ?? env.SYMPPLA_HEADLESS ?? (ci ? 'true' : undefined),
    SYMPPLA_FORCE_CHROMIUM:
      env.SHOTGUN_FORCE_CHROMIUM ?? env.SYMPPLA_FORCE_CHROMIUM ?? (ci ? '1' : undefined),
  };
}

async function loadShotgunBrowserPool(env: NodeJS.ProcessEnv = process.env): Promise<ShotgunBrowserPool> {
  const symplaPkgJson = resolveMotorSymplaPackageJson();
  const req = createRequire(symplaPkgJson);
  const { BrowserPool, PlaywrightPlugin } = req('@crawlee/browser-pool') as {
    BrowserPool: new (options: Record<string, unknown>) => ShotgunBrowserPool;
    PlaywrightPlugin: new (browserType: unknown, opts?: { launchOptions?: unknown }) => unknown;
  };
  const { chromium } = req('playwright') as { chromium: unknown };
  const motorSymplaRoot = path.dirname(symplaPkgJson);
  const { buildSymplaLaunchOptions } = req(
    path.join(motorSymplaRoot, 'dist/symplaLaunchContext.js')
  ) as {
    buildSymplaLaunchOptions: (e: NodeJS.ProcessEnv) => Record<string, unknown>;
  };

  const launchEnv = shotgunPlaywrightEnv(env);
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

async function getShotgunBrowserPool(env: NodeJS.ProcessEnv = process.env): Promise<ShotgunBrowserPool> {
  if (shotgunBrowserPool) return shotgunBrowserPool;
  if (!shotgunBrowserPoolInit) {
    shotgunBrowserPoolInit = loadShotgunBrowserPool(env).then((pool) => {
      shotgunBrowserPool = pool;
      return pool;
    });
  }
  return shotgunBrowserPoolInit;
}

export async function closeShotgunBrowser(): Promise<void> {
  const pool = shotgunBrowserPool;
  shotgunBrowserPool = undefined;
  shotgunBrowserPoolInit = undefined;
  shotgunSessionWarmed = false;
  if (!pool) return;
  await pool.destroy().catch(() => undefined);
}

function isShotgunChallengeText(text: string): boolean {
  if (SHOTGUN_VERCEL_CHECKPOINT_RE.test(text)) return true;
  try {
    const payload = JSON.parse(text) as { error?: { code?: string } };
    return payload.error?.code === 'challenge';
  } catch {
    return false;
  }
}

function isShotgunPageContentNavigationError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return /navigating and changing the content|Unable to retrieve content/i.test(message);
}

async function waitForShotgunPageStableAfterGoto(page: Page): Promise<void> {
  await page
    .waitForSelector('script#__NEXT_DATA__, main, h1', { timeout: SHOTGUN_POST_NAV_SELECTOR_TIMEOUT_MS })
    .catch(() => undefined);
  await page.waitForLoadState('networkidle', { timeout: SHOTGUN_POST_NAV_NETWORKIDLE_MS }).catch(() => undefined);
}

async function getShotgunPageContent(page: Page): Promise<string> {
  try {
    return await page.content();
  } catch (err) {
    if (!isShotgunPageContentNavigationError(err)) throw err;
    await page.waitForTimeout(SHOTGUN_CONTENT_RETRY_DELAY_MS);
    return await page.content();
  }
}

async function isShotgunChallengePage(page: Page): Promise<boolean> {
  const html = await getShotgunPageContent(page);
  if (isShotgunChallengeText(html)) return true;
  const title = (await page.title()).trim();
  if (/security checkpoint|vercel/i.test(title)) return true;
  const body = ((await page.textContent('body')) ?? '').slice(0, 4000);
  return SHOTGUN_VERCEL_CHECKPOINT_RE.test(body);
}

export type ShotgunBrowserPageMode = 'listing' | 'detail';

async function pageHasShotgunListingSignals(page: Page): Promise<boolean> {
  if ((await page.locator('script#__NEXT_DATA__').count()) > 0) return true;
  if ((await page.locator('a[href*="/events/"]').first().count()) > 0) return true;
  return false;
}

async function pageHasShotgunDetailSignals(page: Page): Promise<boolean> {
  if ((await page.locator('script[type="application/ld+json"]').first().count()) > 0) return true;
  if ((await page.locator('script#__NEXT_DATA__').count()) > 0) return true;
  return false;
}

async function waitForShotgunPageReady(page: Page, mode: ShotgunBrowserPageMode, url: string): Promise<void> {
  const deadline = Date.now() + SHOTGUN_BROWSER_PAGE_READY_MS;
  while (Date.now() < deadline) {
    if (await isShotgunChallengePage(page)) {
      await page.waitForTimeout(SHOTGUN_BROWSER_POLL_MS);
      continue;
    }
    const ready =
      mode === 'listing' ? await pageHasShotgunListingSignals(page) : await pageHasShotgunDetailSignals(page);
    if (ready) return;
    await page.waitForTimeout(SHOTGUN_BROWSER_POLL_MS);
  }
  throw new ShotgunHttpChallengeError(
    `Playwright/Crawlee não passou checkpoint em ${SHOTGUN_BROWSER_PAGE_READY_MS}ms`,
    url
  );
}

/** Warm-up na home (cookies/sessão), como sessão marketing do TicketMaker. */
async function warmupShotgunSession(page: Page): Promise<void> {
  const homeUrl = `${SHOTGUN_SITE_ORIGIN}/${SHOTGUN_LOCALE_PREFIX}`;
  await page.goto(homeUrl, {
    waitUntil: 'domcontentloaded',
    timeout: SHOTGUN_NAVIGATION_TIMEOUT_MS,
  });
  await waitForShotgunPageStableAfterGoto(page);
  const deadline = Date.now() + 45_000;
  while (Date.now() < deadline && (await isShotgunChallengePage(page))) {
    await page.waitForTimeout(SHOTGUN_BROWSER_POLL_MS);
  }
}

async function navigateShotgunPage(
  page: Page,
  url: string,
  mode: ShotgunBrowserPageMode
): Promise<void> {
  if (!shotgunSessionWarmed) {
    await warmupShotgunSession(page);
    shotgunSessionWarmed = true;
  }
  await page.goto(url, {
    waitUntil: 'domcontentloaded',
    timeout: SHOTGUN_NAVIGATION_TIMEOUT_MS,
  });
  await waitForShotgunPageStableAfterGoto(page);
  await waitForShotgunPageReady(page, mode, url);
}

function wireCityEventsApiCapture(page: Page, citySlug: string, sink: { payload?: unknown }) {
  const apiPath = `/api/cities/${encodeURIComponent(citySlug.trim().toLowerCase())}/events`;
  page.on('response', async (response) => {
    if (!response.ok()) return;
    if (!response.url().includes(apiPath)) return;
    try {
      sink.payload = await response.json();
    } catch {
      /* ignore non-JSON */
    }
  });
}

async function withShotgunBrowserPage<T>(
  env: NodeJS.ProcessEnv,
  fn: (page: Page) => Promise<T>
): Promise<T> {
  const pool = await getShotgunBrowserPool(env);
  const page = await pool.newPage();
  try {
    return await fn(page);
  } finally {
    await page.close().catch(() => undefined);
  }
}

export type ShotgunBrowserCityListingFetch = {
  html: string;
  apiPayload?: unknown;
};

export async function shotgunBrowserFetchCityListing(
  citySlug: string,
  env: NodeJS.ProcessEnv = process.env
): Promise<ShotgunBrowserCityListingFetch> {
  const pageUrl = shotgunCityListingPageUrl(citySlug);
  const capture: { payload?: unknown } = {};

  return withShotgunBrowserPage(env, async (page) => {
    wireCityEventsApiCapture(page, citySlug, capture);
    await navigateShotgunPage(page, pageUrl, 'listing');
    const html = await getShotgunPageContent(page);
    if (isShotgunChallengeText(html)) {
      throw new ShotgunHttpChallengeError('Playwright: checkpoint Vercel na listagem', pageUrl);
    }
    return { html, apiPayload: capture.payload };
  });
}

export async function shotgunBrowserFetchText(
  url: string,
  mode: ShotgunBrowserPageMode,
  env: NodeJS.ProcessEnv = process.env
): Promise<string> {
  return withShotgunBrowserPage(env, async (page) => {
    await navigateShotgunPage(page, url, mode);
    const html = await getShotgunPageContent(page);
    if (isShotgunChallengeText(html)) {
      throw new ShotgunHttpChallengeError('Playwright: checkpoint Vercel', url);
    }
    return html;
  });
}