import type { Browser, BrowserContext, Page } from 'playwright';
import { chromium } from 'playwright';
import { shotgunCityListingPageUrl } from './shotgunConstants';
import {
  SHOTGUN_HTTP_TIMEOUT_MS,
  SHOTGUN_HTTP_USER_AGENT,
  ShotgunHttpChallengeError,
} from './shotgunHttp';

const SHOTGUN_BROWSER_PAGE_READY_MS = 90_000;
const SHOTGUN_BROWSER_POLL_MS = 1_200;
const SHOTGUN_VERCEL_CHECKPOINT_RE = /Vercel Security Checkpoint|security checkpoint/i;

let sharedBrowser: Browser | undefined;
let sharedBrowserClosing: Promise<void> | undefined;

export function buildShotgunLaunchOptions(env: NodeJS.ProcessEnv = process.env) {
  const ci = env.CI === 'true' || env.CI === '1';
  const headlessEnv = env.SHOTGUN_HEADLESS?.trim().toLowerCase();
  let headless = true;
  if (headlessEnv === 'false' || headlessEnv === '0') headless = false;
  else if (headlessEnv === 'true' || headlessEnv === '1') headless = true;
  else if (!ci && process.platform === 'darwin') headless = false;

  const options: Parameters<typeof chromium.launch>[0] = { headless };
  if (!ci && (process.platform === 'darwin' || process.platform === 'win32')) {
    options.channel = 'chrome';
  }
  return options;
}

async function getSharedBrowser(env: NodeJS.ProcessEnv = process.env): Promise<Browser> {
  if (sharedBrowser?.isConnected()) return sharedBrowser;
  if (sharedBrowserClosing) await sharedBrowserClosing;
  sharedBrowser = await chromium.launch(buildShotgunLaunchOptions(env));
  return sharedBrowser;
}

export async function closeShotgunBrowser(): Promise<void> {
  const browser = sharedBrowser;
  sharedBrowser = undefined;
  if (!browser) return;
  const closing = browser.close().then(() => undefined);
  sharedBrowserClosing = closing;
  await closing;
  sharedBrowserClosing = undefined;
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

async function applyShotgunStealthInitScript(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
    Object.defineProperty(navigator, 'languages', { get: () => ['pt-BR', 'pt', 'en-US', 'en'] });
    Object.defineProperty(navigator, 'plugins', { get: () => [1, 2, 3, 4, 5] });
  });
}

async function createShotgunBrowserContext(env: NodeJS.ProcessEnv = process.env): Promise<BrowserContext> {
  const browser = await getSharedBrowser(env);
  const context = await browser.newContext({
    userAgent: SHOTGUN_HTTP_USER_AGENT,
    locale: 'pt-BR',
    timezoneId: 'America/Bahia',
    viewport: { width: 1366, height: 900 },
    extraHTTPHeaders: {
      'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
    },
  });
  await applyShotgunStealthInitScript(context);
  return context;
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
    const html = await page.content();
    if (isShotgunChallengeText(html)) {
      await page.waitForTimeout(SHOTGUN_BROWSER_POLL_MS);
      continue;
    }
    const ready =
      mode === 'listing' ? await pageHasShotgunListingSignals(page) : await pageHasShotgunDetailSignals(page);
    if (ready) return;
    await page.waitForTimeout(SHOTGUN_BROWSER_POLL_MS);
  }
  throw new ShotgunHttpChallengeError(
    `Playwright não passou checkpoint/lista em ${SHOTGUN_BROWSER_PAGE_READY_MS}ms`,
    url
  );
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
  const context = await createShotgunBrowserContext(env);
  try {
    const page = await context.newPage();
    wireCityEventsApiCapture(page, citySlug, capture);
    await page.goto(pageUrl, {
      waitUntil: 'domcontentloaded',
      timeout: SHOTGUN_HTTP_TIMEOUT_MS,
    });
    await waitForShotgunPageReady(page, 'listing', pageUrl);
    const html = await page.content();
    if (isShotgunChallengeText(html)) {
      throw new ShotgunHttpChallengeError('Playwright: checkpoint Vercel na listagem', pageUrl);
    }
    return { html, apiPayload: capture.payload };
  } finally {
    await context.close();
  }
}

export async function shotgunBrowserFetchText(
  url: string,
  mode: ShotgunBrowserPageMode,
  env: NodeJS.ProcessEnv = process.env
): Promise<string> {
  const context = await createShotgunBrowserContext(env);
  try {
    const page = await context.newPage();
    await page.goto(url, {
      waitUntil: 'domcontentloaded',
      timeout: SHOTGUN_HTTP_TIMEOUT_MS,
    });
    await waitForShotgunPageReady(page, mode, url);
    const html = await page.content();
    if (isShotgunChallengeText(html)) {
      throw new ShotgunHttpChallengeError('Playwright: checkpoint Vercel', url);
    }
    return html;
  } finally {
    await context.close();
  }
}