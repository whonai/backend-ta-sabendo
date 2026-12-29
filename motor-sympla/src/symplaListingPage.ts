import type { Page } from 'playwright';
import type { NormalizedSymplaEvent } from './types.js';
import type { SymplaCollectDateWindow } from './symplaCollectFilter.js';
import {
  extractSymplaEventsFromApiJson,
  sortSymplaEventsByStartDate,
} from './symplaApiEventParser.js';
import type { SymplaListingEarlyStop } from './symplaListingEarlyStop.js';
import {
  normalizeSymplaEventUrl,
  symplaListingPageUrl,
} from './symplaUrl.js';

const SYMPLA_WWW_ORIGIN = `https://${['www', 'sympla', 'com', 'br'].join('.')}`;
const SYMPLA_BILETO_HOST = ['bileto', 'sympla', 'com', 'br'].join('.');
const SYMPLA_BILETO_ORIGIN = `https://${SYMPLA_BILETO_HOST}`;

const EVENT_HREF_RE = /https?:\/\/(?:www\.)?sympla\.com\.br\/evento?\/[^\s"'<>]+/gi;
const ROOT_CUSTOM_EVENT_HREF_RE =
  /https?:\/\/(?:www\.)?sympla\.com\.br\/[a-z0-9][a-z0-9-]*_{1,2}\d+[^\s"'<>]*/gi;
const BILETO_EVENT_HREF_RE = new RegExp(
  `https?:\\/\\/${SYMPLA_BILETO_HOST.replace(/\./g, '\\.')}\\/event\\/[^\\s"'<>]+`,
  'gi'
);
const EVENT_PATH_RE = /\/evento?\/[a-z0-9-]+(?:\/[a-z0-9-]+)*(?:\/\d+|_{1,2}\d+)/gi;
const ROOT_CUSTOM_EVENT_PATH_RE = /\/[a-z0-9][a-z0-9-]*_{1,2}\d+/gi;
const BILETO_EVENT_PATH_RE = /\/event\/(?:[a-z0-9-]+\/)*\d+/gi;

const LISTING_EVENT_ANCHOR_SELECTOR = `a[href*="/evento/"], a[href*="/event/"], a[href*="${SYMPLA_BILETO_HOST}/event/"], a[href*="sympla.com.br/"][href*="_"]`;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function dismissSymplaCookieBanner(page: Page): Promise<void> {
  const selectors = [
    'button:has-text("Aceitar")',
    'button:has-text("Aceitar todos")',
    'button:has-text("Concordo")',
    'button:has-text("Accept")',
    '#onetrust-accept-btn-handler',
    '[data-testid="cookie-policy-banner"] button',
  ];
  for (const sel of selectors) {
    const btn = page.locator(sel).first();
    if (await btn.isVisible({ timeout: 800 }).catch(() => false)) {
      await btn.click({ timeout: 3000 }).catch(() => undefined);
      await sleep(400);
      break;
    }
  }
}

async function linksFromAnchors(page: Page): Promise<string[]> {
  return page.$$eval(LISTING_EVENT_ANCHOR_SELECTOR, (anchors) =>
    anchors.map((a) => (a as HTMLAnchorElement).href).filter(Boolean)
  );
}

async function linksFromHtmlRegex(page: Page): Promise<string[]> {
  const html = await page.content();
  const fromAbsolute = html.match(EVENT_HREF_RE) ?? [];
  const fromRootCustomAbsolute = html.match(ROOT_CUSTOM_EVENT_HREF_RE) ?? [];
  const fromBiletoAbsolute = html.match(BILETO_EVENT_HREF_RE) ?? [];
  const fromRelative = (html.match(EVENT_PATH_RE) ?? []).map(
    (path) => `${SYMPLA_WWW_ORIGIN}${path}`
  );
  const fromRootCustomRelative = (html.match(ROOT_CUSTOM_EVENT_PATH_RE) ?? []).map(
    (path) => `${SYMPLA_WWW_ORIGIN}${path}`
  );
  const fromBiletoRelative = (html.match(BILETO_EVENT_PATH_RE) ?? []).map(
    (path) => `${SYMPLA_BILETO_ORIGIN}${path}`
  );
  return [
    ...fromAbsolute,
    ...fromRootCustomAbsolute,
    ...fromBiletoAbsolute,
    ...fromRelative,
    ...fromRootCustomRelative,
    ...fromBiletoRelative,
  ];
}

async function linksFromNextData(page: Page): Promise<string[]> {
  return page.evaluate(
    ({ wwwOrigin, biletoOrigin }) => {
      const out: string[] = [];
      const script = document.querySelector('script#__NEXT_DATA__');
      if (!script?.textContent) return out;
      const text = script.textContent;
      const classicRe = /\/evento?\/[a-z0-9-]+(?:\/[a-z0-9-]+)*(?:\/\d+|_{1,2}\d+)/gi;
      let match: RegExpExecArray | null;
      while ((match = classicRe.exec(text)) !== null) {
        out.push(`${wwwOrigin}${match[0]}`);
      }
      const rootCustomRe = /\/[a-z0-9][a-z0-9-]*_{1,2}\d+/gi;
      while ((match = rootCustomRe.exec(text)) !== null) {
        out.push(`${wwwOrigin}${match[0]}`);
      }
      const biletoRe = /\/event\/(?:[a-z0-9-]+\/)*\d+/gi;
      while ((match = biletoRe.exec(text)) !== null) {
        out.push(`${biletoOrigin}${match[0]}`);
      }
      return out;
    },
    { wwwOrigin: SYMPLA_WWW_ORIGIN, biletoOrigin: SYMPLA_BILETO_ORIGIN }
  );
}

export async function waitForListingContent(page: Page, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const count = await page.locator(LISTING_EVENT_ANCHOR_SELECTOR).count();
    if (count > 0) return;
    const body = (await page.textContent('body')) ?? '';
    if (body.includes('Nada por aqui')) return;
    await sleep(1500);
  }
}

/** Eventos parciais/completos do HTML da listagem (__NEXT_DATA__), para curadoria antes do fetch individual. */
export async function collectSymplaListingEventsFromPage(
  page: Page,
  citySlug: string,
  scrapedAtIso: string
): Promise<NormalizedSymplaEvent[]> {
  const nextJson = await page.evaluate(() => {
    const script = document.querySelector('script#__NEXT_DATA__');
    if (!script?.textContent) return null;
    try {
      return JSON.parse(script.textContent) as unknown;
    } catch {
      return null;
    }
  });
  if (nextJson == null) return [];
  return extractSymplaEventsFromApiJson(nextJson, citySlug, scrapedAtIso);
}

export async function collectSymplaListingEventUrls(page: Page): Promise<string[]> {
  const raw = new Set<string>();
  for (const href of [
    ...(await linksFromAnchors(page)),
    ...(await linksFromHtmlRegex(page)),
    ...(await linksFromNextData(page)),
  ]) {
    const normalized = normalizeSymplaEventUrl(href);
    if (normalized) raw.add(normalized);
  }
  return [...raw];
}

export async function loadSymplaCityListing(
  page: Page,
  listingUrl: string
): Promise<{ response: Awaited<ReturnType<Page['goto']>> }> {
  const response = await page.goto(listingUrl, { waitUntil: 'domcontentloaded', timeout: 90_000 });
  await page.waitForLoadState('networkidle', { timeout: 60_000 }).catch(() => undefined);
  await dismissSymplaCookieBanner(page);
  await waitForListingContent(page, 45_000);
  return { response };
}

export type ScrollSymplaListingOptions = {
  maxScrolls: number;
  pauseMs: { min: number; max: number };
  citySlug: string;
  scrapedAtIso: string;
  dateWindow: SymplaCollectDateWindow;
  earlyStop: SymplaListingEarlyStop;
  onListingEvents?: (events: NormalizedSymplaEvent[]) => void;
};

/** Scroll da listagem com early stop (35 eventos seguidos fora da janela, após 1º pass). */
export async function scrollSymplaListingWithEarlyStop(
  page: Page,
  options: ScrollSymplaListingOptions
): Promise<{ earlyStopTripped: boolean }> {
  let lastCount = 0;
  for (let scroll = 0; scroll < options.maxScrolls; scroll += 1) {
    if (options.earlyStop.tripped) break;

    if (scroll >= 1) {
      options.earlyStop.enableAfterFirstListingPass();
    }

    await page.evaluate(async () => {
      const step = Math.max(320, window.innerHeight * 0.7);
      const maxY = document.body.scrollHeight;
      let y = window.scrollY;
      while (y < maxY) {
        y = Math.min(maxY, y + step);
        window.scrollTo({ top: y, behavior: 'smooth' });
        await new Promise((r) => setTimeout(r, 280));
      }
    });
    const delay =
      options.pauseMs.min +
      Math.floor(Math.random() * (options.pauseMs.max - options.pauseMs.min + 1));
    await sleep(delay);

    if (options.earlyStop.tripped) break;

    const batch = sortSymplaEventsByStartDate(
      await collectSymplaListingEventsFromPage(page, options.citySlug, options.scrapedAtIso)
    );
    if (batch.length > 0) options.onListingEvents?.(batch);

    if (options.earlyStop.tripped) break;

    const count = await page.locator(LISTING_EVENT_ANCHOR_SELECTOR).count();
    if (count <= lastCount && scroll > 3) break;
    lastCount = count;
  }
  return { earlyStopTripped: options.earlyStop.tripped };
}

/** Scroll simples (sem early stop) — uso legado em testes. */
export async function scrollListingForMoreLinks(
  page: Page,
  maxScrolls: number,
  pauseMs: { min: number; max: number }
): Promise<void> {
  let lastCount = 0;
  for (let scroll = 0; scroll < maxScrolls; scroll += 1) {
    await page.evaluate(async () => {
      const step = Math.max(320, window.innerHeight * 0.7);
      const maxY = document.body.scrollHeight;
      let y = window.scrollY;
      while (y < maxY) {
        y = Math.min(maxY, y + step);
        window.scrollTo({ top: y, behavior: 'smooth' });
        await new Promise((r) => setTimeout(r, 280));
      }
    });
    const delay = pauseMs.min + Math.floor(Math.random() * (pauseMs.max - pauseMs.min + 1));
    await sleep(delay);
    const count = await page.locator(LISTING_EVENT_ANCHOR_SELECTOR).count();
    if (count <= lastCount && scroll > 3) break;
    lastCount = count;
  }
}

export async function listingPageDebugHint(page: Page): Promise<string> {
  const title = await page.title();
  const bodySnippet = ((await page.textContent('body')) ?? '').replace(/\s+/g, ' ').trim().slice(0, 220);
  return `title="${title}" snippet="${bodySnippet}"`;
}

const LISTING_LOAD_MORE_SELECTORS = [
  'button:has-text("Ver mais")',
  'button:has-text("Carregar mais")',
  'button:has-text("Mostrar mais")',
  'a:has-text("Ver mais")',
  'a:has-text("Carregar mais")',
  '[data-testid*="load-more"]',
  '[data-testid*="show-more"]',
];

/** Clica em “Ver mais” / “Carregar mais” quando visível; retorna se surgiu URL de evento inédita. */
export async function clickSymplaListingLoadMore(page: Page): Promise<boolean> {
  const urlsBefore = new Set(await collectSymplaListingEventUrls(page));
  for (const sel of LISTING_LOAD_MORE_SELECTORS) {
    const btn = page.locator(sel).first();
    const visible = await btn.isVisible({ timeout: 600 }).catch(() => false);
    if (!visible) continue;
    await btn.scrollIntoViewIfNeeded().catch(() => undefined);
    await btn.click({ timeout: 8000 }).catch(() => undefined);
    await sleep(1200);
    await page.waitForLoadState('networkidle', { timeout: 25_000 }).catch(() => undefined);
    const urlsAfter = await collectSymplaListingEventUrls(page);
    return urlsAfter.some((url) => !urlsBefore.has(url));
  }
  return false;
}

/** Várias rodadas de “Ver mais” na mesma página de vitrine. */
export async function symplaListingLoadMoreRound(page: Page, maxClicks: number): Promise<number> {
  let clicks = 0;
  for (let i = 0; i < maxClicks; i += 1) {
    const grew = await clickSymplaListingLoadMore(page);
    if (!grew) break;
    clicks += 1;
  }
  return clicks;
}

export type ResolveSymplaListingMaxPagesOptions = {
  maxEventPages: number;
  hardCap?: number;
};

/** Teto seguro de vitrines `?page=N` (≈26 cards/página no Sympla). */
export const SYMPLA_LISTING_VITRINE_PAGE_SAFE_CAP = 6;

/** Limite de páginas `?page=N` — escala com `maxEventPages`, com teto seguro padrão. */
export function resolveSymplaListingMaxPages(options: ResolveSymplaListingMaxPagesOptions): number {
  const hardCap = options.hardCap ?? SYMPLA_LISTING_VITRINE_PAGE_SAFE_CAP;
  const fromBudget = Math.ceil(options.maxEventPages / 6) + 1;
  return Math.min(hardCap, Math.max(2, fromBudget));
}

/** Acumula URLs de evento na ordem de descoberta (deduplicadas). */
export function appendUniqueSymplaListingEventUrls(
  ordered: string[],
  seen: Set<string>,
  batch: readonly string[]
): number {
  let added = 0;
  for (const raw of batch) {
    const normalized = normalizeSymplaEventUrl(raw);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    ordered.push(normalized);
    added += 1;
  }
  return added;
}

/** Tempo máximo paginando vitrines `?page=N` por cidade (antes de processar links já coletados). */
export const SYMPLA_LISTING_VITRINE_PAGINATION_MAX_MS = 60_000;

const LISTING_TOTAL_EVENTS_RE = /(\d+)\s+eventos?\s+encontrados?/i;

/** Extrai o total da vitrine a partir do texto `"23 eventos encontrados"` (DOM / body). */
export function parseSymplaListingTotalEventCountFromText(text: string): number | null {
  const match = text.match(LISTING_TOTAL_EVENTS_RE);
  if (!match) return null;
  const total = Number(match[1]);
  return Number.isFinite(total) && total >= 0 ? total : null;
}

export async function readSymplaListingTotalEventCount(page: Page): Promise<number | null> {
  const body = (await page.textContent('body')) ?? '';
  return parseSymplaListingTotalEventCountFromText(body);
}

export type SymplaListingVitrinePageStopReason =
  | 'no_new_unique_urls'
  | 'reached_total_from_page';

export function shouldStopSymplaListingVitrineAfterPage(input: {
  newUniqueVitrineIdsAdded: number;
  vitrineUniqueIdCount: number;
  totalEventsAdvertised: number | null;
}): { stop: boolean; reason?: SymplaListingVitrinePageStopReason } {
  if (input.newUniqueVitrineIdsAdded === 0) {
    return { stop: true, reason: 'no_new_unique_urls' };
  }
  if (
    input.totalEventsAdvertised != null &&
    input.vitrineUniqueIdCount >= input.totalEventsAdvertised
  ) {
    return { stop: true, reason: 'reached_total_from_page' };
  }
  return { stop: false };
}

export type SymplaListingVitrinePaginationInput = {
  aborted: boolean;
  slotsRemaining: number;
  workItemsAllocated: number;
  listingPageNum: number;
  maxListingPages: number;
  /** IDs únicos já acumulados na vitrine (para parar ao atingir o total anunciado). */
  vitrineUniqueIdCount?: number;
  /** Total `"N eventos encontrados"` na vitrine, quando legível no DOM. */
  totalEventsAdvertised?: number | null;
  /**
   * Novos IDs únicos no último lote (página `?page=N` ou “Ver mais”).
   * Quando informado e `0`, para a paginação imediatamente.
   */
  lastBatchNewUniqueAdded?: number;
};

/**
 * Continua vitrine (`?page=2`…) enquanto faltar trabalho inédito (páginas individuais / API completa)
 * e ainda há páginas permitidas. Early stop da listagem só limita scroll, não esta paginação.
 */
export function shouldContinueSymplaListingVitrinePagination(
  input: SymplaListingVitrinePaginationInput
): boolean {
  if (input.aborted) return false;
  if (input.slotsRemaining <= 0) return false;
  if (input.workItemsAllocated >= input.slotsRemaining) return false;
  if (input.listingPageNum >= input.maxListingPages) return false;

  const vitrineCount = input.vitrineUniqueIdCount;
  const total = input.totalEventsAdvertised;
  if (vitrineCount != null && total != null && vitrineCount >= total) {
    return false;
  }

  if (input.lastBatchNewUniqueAdded !== undefined) {
    const verdict = shouldStopSymplaListingVitrineAfterPage({
      newUniqueVitrineIdsAdded: input.lastBatchNewUniqueAdded,
      vitrineUniqueIdCount: vitrineCount ?? 0,
      totalEventsAdvertised: total ?? null,
    });
    if (verdict.stop) return false;
  }

  return true;
}

export { symplaListingPageUrl };