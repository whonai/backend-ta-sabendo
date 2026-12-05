import path from 'node:path';
import { PlaywrightCrawler, Dataset, Configuration } from 'crawlee';
import type { CrawlSymplaOptions, CrawlSymplaResult, NormalizedSymplaEvent } from './types.js';
import { parseSymplaEventPage } from './parseSymplaEventPage.js';
import { isSymplaEventRequestUrl, normalizeSymplaEventUrl, symplaListingUrl } from './symplaUrl.js';
import { saveEvents } from './saveEvents.js';
import {
  collectSymplaListingEventUrls,
  listingPageDebugHint,
  loadSymplaCityListing,
  scrollListingForMoreLinks,
} from './symplaListingPage.js';
import { buildSymplaLaunchOptions } from './symplaLaunchContext.js';
import { detectSymplaBlock } from './symplaBlockDetection.js';
import { attachSymplaListingResponseListener } from './symplaListingApiCapture.js';
import { filterSymplaEvent, resolveSymplaCollectFilterMode } from './symplaCollectFilter.js';
import { rejectSymplaEventForPresencialApp } from './symplaEventQuality.js';

export const DEFAULT_MAX_EVENT_PAGES = 3;

export function resolveMaxEventPagesFromEnv(env: NodeJS.ProcessEnv = process.env): number {
  const maxRaw = env.SYMPPLA_MAX_EVENTS?.trim();
  if (maxRaw) return Math.min(500, Math.max(1, Number(maxRaw) || DEFAULT_MAX_EVENT_PAGES));
  const inCi = env.CI === 'true' || env.CI === '1';
  return inCi ? 200 : DEFAULT_MAX_EVENT_PAGES;
}

export const DEFAULT_CITY_SLUG = 'feira-de-santana-ba';

const LISTING_LABEL = 'SYMPPLA_LISTING';
const EVENT_LABEL = 'SYMPPLA_EVENT';

const PAGE_DELAY_MS = { min: 2000, max: 4000 };

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function humanPageDelay(): Promise<void> {
  const ms = PAGE_DELAY_MS.min + Math.floor(Math.random() * (PAGE_DELAY_MS.max - PAGE_DELAY_MS.min + 1));
  await sleep(ms);
}

function mergeUniqueEventUrls(...lists: string[][]): string[] {
  const set = new Set<string>();
  for (const list of lists) {
    for (const raw of list) {
      const normalized = normalizeSymplaEventUrl(raw);
      if (normalized) set.add(normalized);
    }
  }
  return [...set];
}

export function resolveCitySlugFromEnvOrArgv(
  argv: string[] = process.argv.slice(2),
  env: NodeJS.ProcessEnv = process.env
): string {
  const positional = argv.find((arg) => !arg.startsWith('-') && arg.trim().length > 0);
  return (
    positional?.trim() ||
    env.CITY?.trim() ||
    env.SYMPLA_CITY?.trim() ||
    env.SYMPPLA_CITY_SLUG?.trim() ||
    DEFAULT_CITY_SLUG
  );
}

export async function crawlSymplaCity(options: CrawlSymplaOptions): Promise<CrawlSymplaResult> {
  const citySlug = options.citySlug.trim();
  const listingUrl = symplaListingUrl(citySlug);
  const maxConcurrency = options.maxConcurrency ?? 1;
  const maxEventPages = options.maxEventPages ?? DEFAULT_MAX_EVENT_PAGES;
  const listingMaxScrolls =
    options.listingMaxScrolls ?? (maxEventPages <= 5 ? 4 : maxEventPages <= 20 ? 8 : 20);
  const outputDir = options.outputDir ?? path.join(process.cwd(), 'output');

  const collected: NormalizedSymplaEvent[] = [];
  const apiCapturedUrls = new Set<string>();
  const filterMode = resolveSymplaCollectFilterMode();
  let eventLinksFound = 0;
  let eventsParsed = 0;
  let eventsSkippedFilter = 0;

  const config = Configuration.getGlobalConfig();
  config.set('persistStorage', false);

  const crawler = new PlaywrightCrawler({
    maxConcurrency,
    maxRequestsPerMinute: 15,
    browserPoolOptions: {
      useFingerprints: true,
    },
    launchContext: {
      launchOptions: buildSymplaLaunchOptions(),
    },
    preNavigationHooks: [
      async ({ page, log }) => {
        attachSymplaListingResponseListener(page, {
          log,
          addUrls: (urls) => {
            for (const u of urls) apiCapturedUrls.add(u);
          },
        });
      },
    ],
    requestHandlerTimeoutSecs: 180,
    async requestHandler({ request, page, enqueueLinks, log }) {
      const label = request.label;

      if (label === LISTING_LABEL || request.url === listingUrl) {
        await humanPageDelay();

        const { response } = await loadSymplaCityListing(page, listingUrl);
        const block = await detectSymplaBlock(page, response);
        if (block.blocked) {
          log.error(`[Sympla bloqueio] Listagem: ${block.reason}. ${await listingPageDebugHint(page)}`);
          throw new Error(block.reason);
        }

        await scrollListingForMoreLinks(page, listingMaxScrolls, { min: 1500, max: 3000 });

        const domUrls = await collectSymplaListingEventUrls(page);
        let uniqueUrls = mergeUniqueEventUrls(domUrls, [...apiCapturedUrls]);

        if (uniqueUrls.length === 0 && maxEventPages > 5) {
          log.warning(
            `Sympla listagem vazia (DOM+API) — recarregando (${await listingPageDebugHint(page)})`
          );
          await sleep(5000);
          const retry = await loadSymplaCityListing(page, listingUrl);
          const blockRetry = await detectSymplaBlock(page, retry.response);
          if (blockRetry.blocked) {
            log.error(`[Sympla bloqueio] Após reload: ${blockRetry.reason}`);
            throw new Error(blockRetry.reason);
          }
          await scrollListingForMoreLinks(page, Math.min(listingMaxScrolls, 10), {
            min: 2000,
            max: 3500,
          });
          const domRetry = await collectSymplaListingEventUrls(page);
          uniqueUrls = mergeUniqueEventUrls(domRetry, [...apiCapturedUrls]);
        }

        eventLinksFound = uniqueUrls.length;
        if (eventLinksFound === 0) {
          log.warning(
            `Sympla listing: 0 links (DOM: ${domUrls.length}, API acumulado: ${apiCapturedUrls.size}). ${await listingPageDebugHint(page)}`
          );
        } else {
          log.info(
            `Sympla listing: ${eventLinksFound} links (DOM ${domUrls.length}, API ${apiCapturedUrls.size}) — ${citySlug}`
          );
        }

        const toEnqueue = uniqueUrls.slice(0, maxEventPages);
        await enqueueLinks({
          urls: toEnqueue,
          label: EVENT_LABEL,
        });
        return;
      }

      if (label === EVENT_LABEL || isSymplaEventRequestUrl(request.url)) {
        await humanPageDelay();
        await page.waitForLoadState('domcontentloaded', { timeout: 60_000 }).catch(() => undefined);

        const block = await detectSymplaBlock(page);
        if (block.blocked) {
          log.error(`[Sympla bloqueio] Evento ${request.url}: ${block.reason}`);
          throw new Error(block.reason);
        }

        const scrapedAt = new Date().toISOString();
        const ticketUrl = normalizeSymplaEventUrl(request.url) ?? request.url;
        const parsed = await parseSymplaEventPage(page, ticketUrl, citySlug, scrapedAt);
        if (!parsed) {
          log.warning(`Não foi possível extrair evento: ${request.url}`);
          return;
        }

        eventsParsed += 1;

        const qualityReject = rejectSymplaEventForPresencialApp(parsed);
        if (qualityReject) {
          eventsSkippedFilter += 1;
          log.info(`Ignorado (${qualityReject}): ${parsed.title}`);
          return;
        }

        const verdict = filterSymplaEvent(parsed, filterMode);
        if (!verdict.accept) {
          eventsSkippedFilter += 1;
          log.info(`Ignorado (${verdict.reason}): ${parsed.title} — ${parsed.start_date}`);
          return;
        }

        collected.push(parsed);
        await Dataset.pushData(parsed);
        await saveEvents(collected, { citySlug, outputDir });
        log.info(`Salvo parcial (${collected.length}/${maxEventPages}): ${parsed.title}`);
      }
    },
    failedRequestHandler({ request, log }, error) {
      log.error(`Falha em ${request.url}: ${error instanceof Error ? error.message : String(error)}`);
    },
  });

  await crawler.run([
    {
      url: listingUrl,
      label: LISTING_LABEL,
    },
  ]);

  const saved = await saveEvents(collected, { citySlug, outputDir });
  return {
    citySlug,
    listingUrl,
    eventLinksFound,
    eventsScraped: saved.count,
    eventsParsed,
    eventsSkippedFilter,
    filterFromYmd: filterMode.filterByDate ? filterMode.window.fromYmd : undefined,
    filterToYmd: filterMode.filterByDate ? filterMode.window.toYmd : undefined,
    outputFile: saved.path,
    events: saved.events,
  };
}