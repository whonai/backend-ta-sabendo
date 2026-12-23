import path from 'node:path';
import { PlaywrightCrawler, Dataset, Configuration } from 'crawlee';
import type { CrawlSymplaOptions, CrawlSymplaResult, NormalizedSymplaEvent } from './types.js';
import { parseSymplaEventPage } from './parseSymplaEventPage.js';
import {
  isSymplaEventRequestUrl,
  normalizeSymplaEventUrl,
  symplaExternalIdFromUrl,
  symplaListingUrl,
} from './symplaUrl.js';
import { saveEvents } from './saveEvents.js';
import {
  appendUniqueSymplaListingEventUrls,
  collectSymplaListingEventUrls,
  collectSymplaListingEventsFromPage,
  listingPageDebugHint,
  loadSymplaCityListing,
  readSymplaListingTotalEventCount,
  resolveSymplaListingMaxPages,
  scrollSymplaListingWithEarlyStop,
  shouldContinueSymplaListingVitrinePagination,
  shouldStopSymplaListingVitrineAfterPage,
  symplaListingLoadMoreRound,
  symplaListingPageUrl,
  SYMPLA_LISTING_VITRINE_PAGINATION_MAX_MS,
} from './symplaListingPage.js';
import {
  SymplaListingEarlyStop,
  SYMPLA_LISTING_EARLY_STOP_CONSECUTIVE,
} from './symplaListingEarlyStop.js';
import { sortSymplaEventsByStartDate } from './symplaApiEventParser.js';
import {
  mergeSymplaListingEventIntoCatalog,
  symplaListingRejectBlocksEventUrl,
  type SymplaListingRejectReason,
} from './symplaListingIngest.js';
import {
  loadSymplaListingRejectCacheState,
  persistSymplaListingRejectCache,
} from './symplaListingRejectCache.js';
import { buildSymplaLaunchOptions } from './symplaLaunchContext.js';
import { detectSymplaBlock } from './symplaBlockDetection.js';
import {
  attachSymplaListingResponseListener,
  captureSymplaEmbeddedListingJson,
  type SymplaApiCaptureSink,
} from './symplaListingApiCapture.js';
import {
  eventWithinListingWeekWindow,
  filterSymplaEvent,
  resolveSymplaCollectFilterMode,
  resolveSymplaListingWeekDateWindow,
  type SymplaCollectDateWindow,
} from './symplaCollectFilter.js';
import { selectSymplaListingWorkItems } from './symplaListingWorkSelection.js';
import {
  rejectSymplaEventForPresencialApp,
  rejectSymplaEventForTargetCity,
} from './symplaEventQuality.js';
import {
  symplaBlacklistFilterReason,
  withAppCategoryFromSympla,
} from './symplaAppCuration.js';
import {
  rememberSymplaQuarantine,
  symplaQuarantineList,
  type SymplaQuarantineMap,
} from './symplaQuarantine.js';
import { SymplaCircuitBreaker } from './symplaCircuitBreaker.js';
import { isSymplaApiEventDetailComplete } from './symplaApiEventParser.js';
import {
  jitterSleep,
  sleepMs,
  SYMPLA_EVENT_PAGE_DELAY_MS,
  SYMPLA_LISTING_PAGE_DELAY_MS,
  SYMPLA_LISTING_SCROLL_PAUSE_MS,
} from './symplaCrawlDelays.js';
import { resolveSymplaMaxRequestsPerMinute } from './symplaCrawlRateLimit.js';
import {
  resolveSymplaMaxRequestsPerCity,
  resolveSymplaMaxRequestsPerCrawl,
} from './symplaCrawlLimits.js';
import { findRecentlyRejectedSymplaExternalIds } from './symplaListingRejectCacheMongo.js';
import { resolveSymplaProxyConfiguration } from './symplaProxyConfiguration.js';
import { shouldTrackSymplaRateLimitResponse } from './symplaHttpRateLimitSignals.js';
import { resolveMaxEventPagesForTier, SYMPLA_MAX_EVENT_PAGES_TIER_1 } from './cities.js';
import { findRecentlyUpdatedSymplaExternalIds } from './symplaMongoFreshSkip.js';
import { symplaIgnoreCache } from './symplaIgnoreCache.js';
import { isSymplaTracedExternalId, resolveSymplaTraceExternalIds, symplaTraceLog } from './symplaTraceExternalId.js';

export const DEFAULT_MAX_EVENT_PAGES = SYMPLA_MAX_EVENT_PAGES_TIER_1;

function symplaExplicitSingleCitySlug(env: NodeJS.ProcessEnv): string {
  return (
    env.CITY?.trim() ||
    env.SYMPLA_CITY?.trim() ||
    env.SYMPPLA_CITY_SLUG?.trim() ||
    ''
  );
}

export function resolveMaxEventPagesFromEnv(env: NodeJS.ProcessEnv = process.env): number {
  const maxRaw = env.SYMPLA_MAX_EVENTS?.trim() || env.SYMPPLA_MAX_EVENTS?.trim();
  if (maxRaw) {
    return Math.min(500, Math.max(1, Number(maxRaw) || DEFAULT_MAX_EVENT_PAGES));
  }
  const tierDefault = resolveMaxEventPagesForTier(env);
  if (tierDefault != null) return tierDefault;
  if (symplaExplicitSingleCitySlug(env)) return SYMPLA_MAX_EVENT_PAGES_TIER_1;
  return DEFAULT_MAX_EVENT_PAGES;
}

export const DEFAULT_CITY_SLUG = 'feira-de-santana-ba';

const LISTING_LABEL = 'SYMPPLA_LISTING';
const EVENT_LABEL = 'SYMPPLA_EVENT';

/** Ordem da vitrine: primeiro lista do DOM, depois URLs extras da API (sem duplicar). */
function mergeUniqueEventUrls(...lists: string[][]): string[] {
  const seen = new Set<string>();
  const ordered: string[] = [];
  for (const list of lists) {
    for (const raw of list) {
      const normalized = normalizeSymplaEventUrl(raw);
      if (!normalized || seen.has(normalized)) continue;
      seen.add(normalized);
      ordered.push(normalized);
    }
  }
  return ordered;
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

type CrawlRuntime = {
  collected: NormalizedSymplaEvent[];
  collectedIds: Set<string>;
  quarantineById: SymplaQuarantineMap;
  eventsParsed: number;
  eventsSkippedFilter: number;
  filterMode: ReturnType<typeof resolveSymplaCollectFilterMode>;
  listingDateWindow: SymplaCollectDateWindow;
  maxEventPages: number;
  outputDir: string;
  citySlug: string;
  log: { info: (m: string) => void };
  listingRejectedIds: Set<string>;
  listingRejectedReasonById: Map<string, SymplaListingRejectReason>;
};

function rememberSymplaListingRejectForScrape(
  runtime: CrawlRuntime,
  externalId: string,
  reason: SymplaListingRejectReason
): void {
  if (!symplaListingRejectBlocksEventUrl(reason)) return;
  runtime.listingRejectedIds.add(externalId);
  runtime.listingRejectedReasonById.set(externalId, reason);
}

function noteHttpBlock(breaker: SymplaCircuitBreaker, status?: number, reason?: string): void {
  if (status === 403 || status === 429) breaker.recordHttpStatus(status);
  else if (reason && /403|429/.test(reason)) breaker.recordWafSignal();
}

async function acceptSymplaEvent(
  runtime: CrawlRuntime,
  raw: NormalizedSymplaEvent,
  tracedIds: Set<string>
): Promise<boolean> {
  const parsed = withAppCategoryFromSympla(raw);
  runtime.eventsParsed += 1;
  symplaTraceLog(tracedIds, parsed.external_id, 'accept_inicio', parsed.title);

  if (!eventWithinListingWeekWindow(parsed.start_date, parsed.end_date, runtime.listingDateWindow)) {
    runtime.eventsSkippedFilter += 1;
    rememberSymplaListingRejectForScrape(runtime, parsed.external_id, 'out_of_date_window');
    symplaTraceLog(
      tracedIds,
      parsed.external_id,
      'accept_rejeitado',
      `fora_janela_listagem ${runtime.listingDateWindow.fromYmd}→${runtime.listingDateWindow.toYmd} start=${parsed.start_date}`
    );
    runtime.log.info(`Ignorado (semana:${runtime.listingDateWindow.fromYmd}→${runtime.listingDateWindow.toYmd}): ${parsed.title}`);
    return false;
  }

  const qualityReject = rejectSymplaEventForPresencialApp(parsed);
  if (qualityReject) {
    runtime.eventsSkippedFilter += 1;
    symplaTraceLog(tracedIds, parsed.external_id, 'accept_rejeitado', `qualidade:${qualityReject}`);
    runtime.log.info(`Ignorado (${qualityReject}): ${parsed.title}`);
    return false;
  }

  const cityReject = rejectSymplaEventForTargetCity(parsed, runtime.citySlug, {
    fromCityListing: true,
  });
  if (cityReject) {
    runtime.eventsSkippedFilter += 1;
    if (cityReject === 'wrong_city') {
      rememberSymplaListingRejectForScrape(runtime, parsed.external_id, 'wrong_city');
    }
    symplaTraceLog(tracedIds, parsed.external_id, 'accept_rejeitado', `cidade:${cityReject}`);
    runtime.log.info(`Ignorado (${cityReject}): ${parsed.title}`);
    return false;
  }

  const filterReason = symplaBlacklistFilterReason(parsed);
  if (filterReason) {
    rememberSymplaQuarantine(runtime.quarantineById, parsed, filterReason);
    symplaTraceLog(tracedIds, parsed.external_id, 'accept_quarentena', filterReason);
    runtime.log.info(`Quarentena (${filterReason}): ${parsed.title}`);
    return false;
  }

  const verdict = filterSymplaEvent(parsed, runtime.filterMode);
  if (!verdict.accept) {
    runtime.eventsSkippedFilter += 1;
    if (verdict.reason === 'out_of_date_window') {
      rememberSymplaListingRejectForScrape(runtime, parsed.external_id, 'out_of_date_window');
    }
    symplaTraceLog(tracedIds, parsed.external_id, 'accept_rejeitado', `filtro_coleta:${verdict.reason}`);
    runtime.log.info(`Ignorado (${verdict.reason}): ${parsed.title} — ${parsed.start_date}`);
    return false;
  }

  if (runtime.collectedIds.has(parsed.external_id)) {
    symplaTraceLog(tracedIds, parsed.external_id, 'accept_pulado', 'ja_em_collectedIds');
    return false;
  }

  runtime.collected.push(parsed);
  runtime.collectedIds.add(parsed.external_id);
  symplaTraceLog(tracedIds, parsed.external_id, 'accept_salvo', `collected=${runtime.collected.length}`);
  await Dataset.pushData(parsed);
  await saveEvents(runtime.collected, { citySlug: runtime.citySlug, outputDir: runtime.outputDir });
  runtime.log.info(`Salvo parcial (${runtime.collected.length}/${runtime.maxEventPages}): ${parsed.title}`);
  return true;
}

export async function crawlSymplaCity(options: CrawlSymplaOptions): Promise<CrawlSymplaResult> {
  const citySlug = options.citySlug.trim();
  const listingUrl = symplaListingUrl(citySlug);
  const maxConcurrency = options.maxConcurrency ?? 1;
  const maxEventPages = options.maxEventPages ?? DEFAULT_MAX_EVENT_PAGES;
  const listingMaxScrolls =
    options.listingMaxScrolls ??
    Math.min(40, Math.max(12, maxEventPages <= 6 ? 12 : maxEventPages <= 20 ? 18 : 28));
  const outputDir = options.outputDir ?? path.join(process.cwd(), 'output');

  const collected: NormalizedSymplaEvent[] = [];
  const collectedIds = new Set<string>();
  const apiCapturedUrls = new Set<string>();
  const apiEventsById = new Map<string, NormalizedSymplaEvent>();
  const listingRejectedIds = new Set<string>();
  const listingRejectedReasonById = new Map<string, SymplaListingRejectReason>();
  const listingRejectCacheState = await loadSymplaListingRejectCacheState(citySlug, outputDir, {
    onWarning: (message) => console.warn(message),
  });
  const cachedListingRejectIds = listingRejectCacheState.blockedIds;
  for (const id of cachedListingRejectIds) {
    listingRejectedIds.add(id);
  }
  for (const [id, reason] of listingRejectCacheState.reasonById) {
    listingRejectedReasonById.set(id, reason);
  }
  const accumulatedListingUrls: string[] = [];
  const accumulatedListingUrlSet = new Set<string>();
  const freshMongoIds = new Set<string>();
  const freshMongoLookupDone = new Set<string>();
  const quarantineById: SymplaQuarantineMap = new Map();
  const filterMode = resolveSymplaCollectFilterMode();
  const listingDateWindow = resolveSymplaListingWeekDateWindow();
  const listingIngestOptions = {
    dateWindow: listingDateWindow,
    targetCitySlug: citySlug,
  };
  const listingEarlyStop = new SymplaListingEarlyStop();
  const circuitBreaker = new SymplaCircuitBreaker();
  const tracedExternalIds = resolveSymplaTraceExternalIds();
  if (tracedExternalIds.size > 0) {
    console.log(
      `[sympla-trace] rastreando external_id(s): ${[...tracedExternalIds].join(', ')} | janela ${listingDateWindow.fromYmd}→${listingDateWindow.toYmd} | maxEventPages=${maxEventPages}`
    );
  }
  const crawlState = { aborted: false };
  let eventLinksFound = 0;
  let eventsParsed = 0;
  let eventsSkippedFilter = 0;
  let eventPagesSkippedFreshMongo = 0;
  let listingSkippedRejectCache = 0;
  const runStartedAt = new Date().toISOString();
  const listingMaxPages = resolveSymplaListingMaxPages({ maxEventPages });

  const config = Configuration.getGlobalConfig();
  config.set('persistStorage', false);

  const ingestListingBatch = (
    raws: NormalizedSymplaEvent[],
    log: { info: (m: string) => void }
  ): void => {
    for (const raw of sortSymplaEventsByStartDate(raws)) {
      if (listingEarlyStop.tripped && isSymplaTracedExternalId(raw.external_id, tracedExternalIds)) {
        symplaTraceLog(
          tracedExternalIds,
          raw.external_id,
          'listagem_early_stop',
          `tripped antes deste card; start=${raw.start_date}`
        );
      }
      listingEarlyStop.observeStartDate(raw.start_date, listingDateWindow);
      const verdict = mergeSymplaListingEventIntoCatalog(
        raw,
        apiEventsById,
        listingRejectedIds,
        listingIngestOptions,
        quarantineById
      );
      if (isSymplaTracedExternalId(raw.external_id, tracedExternalIds)) {
        const extra =
          verdict.action === 'quarantine'
            ? verdict.filterReason
            : verdict.action === 'reject'
              ? verdict.reason
              : verdict.action === 'defer'
                ? verdict.reason
                : 'keep';
        symplaTraceLog(tracedExternalIds, raw.external_id, 'listagem_verdict', extra);
      }
      if (listingEarlyStop.tripped && verdict.action !== 'reject') {
        continue;
      }
      if (verdict.action === 'defer') {
        log.info(
          `Listagem aguarda página (${verdict.reason}): ${raw.title || raw.ticket_url || raw.external_id}`
        );
      } else if (verdict.action === 'reject') {
        eventsSkippedFilter += 1;
        if (symplaListingRejectBlocksEventUrl(verdict.reason)) {
          listingRejectedReasonById.set(raw.external_id, verdict.reason);
        }
        log.info(`Listagem descarta (${verdict.reason}): ${raw.title}`);
      } else if (verdict.action === 'quarantine') {
        log.info(`Listagem quarentena (${verdict.filterReason}): ${raw.title}`);
      }
    }
  };

  const filterListingUrls = (urls: readonly string[]): string[] =>
    urls.filter((url) => {
      const id = symplaExternalIdFromUrl(url);
      return !id || !listingRejectedIds.has(id);
    });

  const listingUrlsForWorkSelection = (): string[] =>
    filterListingUrls(mergeUniqueEventUrls(accumulatedListingUrls, [...apiCapturedUrls]));

  const mergeListingSnapshot = (domBatch: readonly string[]): number => {
    const filtered = filterListingUrls(domBatch);
    return appendUniqueSymplaListingEventUrls(
      accumulatedListingUrls,
      accumulatedListingUrlSet,
      filtered
    );
  };

  const refreshFreshMongoForListingIds = async (
    log: { warning: (m: string) => void },
    externalIds: readonly string[]
  ): Promise<void> => {
    const pendingFresh = externalIds.filter(
      (id) => id && !freshMongoLookupDone.has(id) && !freshMongoIds.has(id)
    );
    const pendingReject = externalIds.filter((id) => id && !listingRejectedIds.has(id));

    if (pendingFresh.length === 0 && pendingReject.length === 0) return;
    for (const id of pendingFresh) freshMongoLookupDone.add(id);

    const [fresh, rejected] = await Promise.all([
      pendingFresh.length > 0
        ? findRecentlyUpdatedSymplaExternalIds(pendingFresh, {
            onWarning: (message) => log.warning(message),
            env: process.env,
          })
        : Promise.resolve(new Set<string>()),
      pendingReject.length > 0
        ? findRecentlyRejectedSymplaExternalIds(pendingReject, citySlug, {
            onWarning: (message) => log.warning(message),
          })
        : Promise.resolve({
            rejectedIds: new Set<string>(),
            reasonById: new Map<string, SymplaListingRejectReason>(),
          }),
    ]);

    for (const id of fresh) freshMongoIds.add(id);
    for (const id of rejected.rejectedIds) {
      listingRejectedIds.add(id);
      const reason = rejected.reasonById.get(id);
      if (reason) listingRejectedReasonById.set(id, reason);
    }
  };

  const countListingWorkSlots = (urls: readonly string[]): number => {
    const slots = Math.max(0, maxEventPages - collected.length);
    if (slots <= 0) return 0;
    const work = selectSymplaListingWorkItems({
      listingUrlsInOrder: urls,
      maxEventPages: slots,
      freshMongoIds,
      listingRejectedIds,
      collectedIds,
      apiEventsById,
      citySlug,
      isApiDetailComplete: isSymplaApiEventDetailComplete,
      externalIdFromUrl: symplaExternalIdFromUrl,
    });
    return work.urlsToEnqueue.length + work.apiEventsToAccept.length;
  };

  const shouldContinueListingDiscovery = (
    listingPageNum: number,
    paginationExtras?: {
      lastBatchNewUniqueAdded?: number;
      vitrineUniqueIdCount: number;
      totalEventsAdvertised: number | null;
    }
  ): boolean => {
    const slotsRemaining = Math.max(0, maxEventPages - collected.length);
    const workItemsAllocated = countListingWorkSlots(listingUrlsForWorkSelection());
    return shouldContinueSymplaListingVitrinePagination({
      aborted: crawlState.aborted,
      slotsRemaining,
      workItemsAllocated,
      listingPageNum,
      maxListingPages: listingMaxPages,
      vitrineUniqueIdCount: paginationExtras?.vitrineUniqueIdCount,
      totalEventsAdvertised: paginationExtras?.totalEventsAdvertised,
      lastBatchNewUniqueAdded: paginationExtras?.lastBatchNewUniqueAdded,
    });
  };

  const flushListingRejectCache = async (rejectedAtIso: string): Promise<void> => {
    await persistSymplaListingRejectCache(
      citySlug,
      outputDir,
      listingRejectedIds,
      listingRejectedReasonById,
      rejectedAtIso,
      { onWarning: (message) => console.warn(message) }
    );
  };

  const proxyConfiguration = resolveSymplaProxyConfiguration();
  const maxRequestsPerMinute = resolveSymplaMaxRequestsPerMinute();
  const maxRequestsPerCrawl = resolveSymplaMaxRequestsPerCrawl(maxEventPages);
  const maxRequestsPerCity = options.maxRequestsPerCity ?? resolveSymplaMaxRequestsPerCity(maxEventPages);

  const buildListingApiSink = (log: SymplaApiCaptureSink['log']): SymplaApiCaptureSink => ({
    citySlug,
    scrapedAtIso: runStartedAt,
    listingDateWindow,
    listingEarlyStop,
    traceExternalIds: tracedExternalIds,
    log,
    isListingUrlBlocked: (externalId) => listingRejectedIds.has(externalId),
    addUrls: (urls) => {
      for (const u of urls) {
        const id = symplaExternalIdFromUrl(u);
        if (id && listingRejectedIds.has(id)) continue;
        apiCapturedUrls.add(u);
      }
    },
    onListingRejected: (ev, reason) => {
      if (symplaListingRejectBlocksEventUrl(reason)) {
        listingRejectedIds.add(ev.external_id);
        listingRejectedReasonById.set(ev.external_id, reason);
      }
      eventsSkippedFilter += 1;
      symplaTraceLog(tracedExternalIds, ev.external_id, 'api_listagem_reject', reason);
      log.info(`Listagem descarta (${reason}): ${ev.title}`);
    },
    onListingQuarantined: (ev, filterReason) => {
      listingRejectedIds.add(ev.external_id);
      rememberSymplaQuarantine(quarantineById, ev, filterReason);
      symplaTraceLog(tracedExternalIds, ev.external_id, 'api_listagem_quarentena', filterReason);
      log.info(`Listagem quarentena (${filterReason}): ${ev.title}`);
    },
    addEvents: (events) => {
      for (const ev of events) {
        mergeSymplaListingEventIntoCatalog(
          ev,
          apiEventsById,
          listingRejectedIds,
          listingIngestOptions,
          quarantineById
        );
      }
    },
  });

  const crawler = new PlaywrightCrawler({
    maxConcurrency,
    maxRequestsPerCrawl,
    maxRequestsPerMinute,
    ...(proxyConfiguration ? { proxyConfiguration } : {}),
    browserPoolOptions: {
      useFingerprints: true,
    },
    launchContext: {
      launchOptions: buildSymplaLaunchOptions(),
    },
    preNavigationHooks: [
      async ({ page, log, request }) => {
        const isListingPage = request.label === LISTING_LABEL || request.url === listingUrl;
        if (!isListingPage) return;
        const sink = buildListingApiSink(log);
        sink.onHttpStatus = (status, url, contentType) => {
          if (!shouldTrackSymplaRateLimitResponse(url, contentType)) return;
          circuitBreaker.recordHttpStatus(status);
          if (circuitBreaker.tripped) crawlState.aborted = true;
        };
        attachSymplaListingResponseListener(page, sink);
      },
    ],
    requestHandlerTimeoutSecs: 180,
    async requestHandler({ request, page, log }) {
      if (crawlState.aborted || circuitBreaker.tripped) {
        log.warning('Circuit breaker ativo — ignorando requisição restante.');
        return;
      }

      const runtime: CrawlRuntime = {
        collected,
        collectedIds,
        quarantineById,
        eventsParsed,
        eventsSkippedFilter,
        filterMode,
        listingDateWindow,
        maxEventPages,
        outputDir,
        citySlug,
        log,
        listingRejectedIds,
        listingRejectedReasonById,
      };

      const syncCounters = (): void => {
        eventsParsed = runtime.eventsParsed;
        eventsSkippedFilter = runtime.eventsSkippedFilter;
      };

      const label = request.label;

      if (label === LISTING_LABEL || request.url === listingUrl) {
        await jitterSleep(SYMPLA_LISTING_PAGE_DELAY_MS);

        const { response } = await loadSymplaCityListing(page, listingUrl);
        const block = await detectSymplaBlock(page, response);
        if (block.blocked) {
          noteHttpBlock(circuitBreaker, response?.status(), block.reason);
          if (circuitBreaker.tripped) {
            crawlState.aborted = true;
            log.warning(`[Sympla circuit breaker] ${block.reason} — salvando parcial.`);
            syncCounters();
            return;
          }
          log.error(`[Sympla bloqueio] Listagem: ${block.reason}. ${await listingPageDebugHint(page)}`);
          throw new Error(block.reason);
        }
        circuitBreaker.resetOnSuccess();

        const embeddedListing = await captureSymplaEmbeddedListingJson(
          page,
          buildListingApiSink(log)
        );
        if (embeddedListing && embeddedListing.discoveredUrls > 0) {
          log.info(
            `[Sympla embedded] ${embeddedListing.discoveredUrls} link(s) via __NEXT_DATA__ (${embeddedListing.apiEventsParsed} card(s) parseados)`
          );
        }

        const runListingScrollPass = async (): Promise<void> => {
          await scrollSymplaListingWithEarlyStop(page, {
            maxScrolls: listingMaxScrolls,
            pauseMs: SYMPLA_LISTING_SCROLL_PAUSE_MS,
            citySlug,
            scrapedAtIso: runStartedAt,
            dateWindow: listingDateWindow,
            earlyStop: listingEarlyStop,
            onListingEvents: (batch) => ingestListingBatch(batch, log),
          });
          ingestListingBatch(
            await collectSymplaListingEventsFromPage(page, citySlug, runStartedAt),
            log
          );
        };

        await runListingScrollPass();
        mergeListingSnapshot(await collectSymplaListingEventUrls(page));

        let listingTotalAdvertised: number | null = await readSymplaListingTotalEventCount(page);
        const listingPaginationDeadline = Date.now() + SYMPLA_LISTING_VITRINE_PAGINATION_MAX_MS;

        const listingPaginationTimeExceeded = (): boolean =>
          Date.now() >= listingPaginationDeadline;

        const logListingPaginationTimeBudgetExit = (): void => {
          log.info(
            `[Sympla listagem] orçamento de paginação (${SYMPLA_LISTING_VITRINE_PAGINATION_MAX_MS / 1000}s) esgotado — ` +
              `processando ${accumulatedListingUrlSet.size} link(s) únicos já coletados.`
          );
        };

        const syncListingTotalAdvertisedFromPage = async (): Promise<void> => {
          const fromDom = await readSymplaListingTotalEventCount(page);
          if (fromDom != null) listingTotalAdvertised = fromDom;
        };

        const stopAfterVitrineBatch = async (
          vitrineLabel: string,
          uniqueBefore: number
        ): Promise<boolean> => {
          await syncListingTotalAdvertisedFromPage();
          const uniqueAfter = accumulatedListingUrlSet.size;
          const newUniqueVitrineIdsAdded = uniqueAfter - uniqueBefore;
          const verdict = shouldStopSymplaListingVitrineAfterPage({
            newUniqueVitrineIdsAdded,
            vitrineUniqueIdCount: uniqueAfter,
            totalEventsAdvertised: listingTotalAdvertised,
          });
          if (!verdict.stop) return false;
          if (verdict.reason === 'no_new_unique_urls') {
            log.info(
              `[Sympla listagem] ${vitrineLabel} sem IDs únicos novos — fim da paginação (únicos=${uniqueAfter}).`
            );
          } else {
            log.info(
              `[Sympla listagem] ${vitrineLabel} atingiu total anunciado (${listingTotalAdvertised}) — fim da paginação (únicos=${uniqueAfter}).`
            );
          }
          return true;
        };

        let listingPageNum = 1;
        let loadMoreTotal = 0;
        const snapshotFreshMongo = async (): Promise<void> => {
          const ids = listingUrlsForWorkSelection()
            .map((url) => symplaExternalIdFromUrl(url))
            .filter((id): id is string => Boolean(id));
          await refreshFreshMongoForListingIds(log, ids);
        };
        await snapshotFreshMongo();

        const vitrineDiscoveryComplete =
          listingTotalAdvertised != null &&
          accumulatedListingUrlSet.size >= listingTotalAdvertised;

        if (vitrineDiscoveryComplete) {
          log.info(
            `[Sympla listagem] vitrine já cobre total anunciado (${listingTotalAdvertised}) — sem paginação ?page=N.`
          );
        }

        let lastVitrineBatchNewUniqueAdded: number | undefined;

        const listingPaginationExtras = () => ({
          lastBatchNewUniqueAdded: lastVitrineBatchNewUniqueAdded,
          vitrineUniqueIdCount: accumulatedListingUrlSet.size,
          totalEventsAdvertised: listingTotalAdvertised,
        });

        while (
          !vitrineDiscoveryComplete &&
          shouldContinueListingDiscovery(listingPageNum, listingPaginationExtras())
        ) {
          if (listingPaginationTimeExceeded()) {
            logListingPaginationTimeBudgetExit();
            break;
          }

          const loadMoreClicks = await symplaListingLoadMoreRound(page, 4);
          if (loadMoreClicks > 0) {
            loadMoreTotal += loadMoreClicks;
            log.info(`[Sympla listagem] +${loadMoreClicks} “Ver mais” (vitrine ${listingPageNum})`);
            const uniqueBeforeLoadMore = accumulatedListingUrlSet.size;
            await runListingScrollPass();
            mergeListingSnapshot(await collectSymplaListingEventUrls(page));
            lastVitrineBatchNewUniqueAdded =
              accumulatedListingUrlSet.size - uniqueBeforeLoadMore;
            if (await stopAfterVitrineBatch(`vitrine ${listingPageNum} (Ver mais)`, uniqueBeforeLoadMore)) {
              break;
            }
            await snapshotFreshMongo();
            continue;
          }
          if (!shouldContinueListingDiscovery(listingPageNum, listingPaginationExtras())) break;
          if (listingPaginationTimeExceeded()) {
            logListingPaginationTimeBudgetExit();
            break;
          }
          const nextPage = listingPageNum + 1;
          const nextListingUrl = symplaListingPageUrl(citySlug, nextPage);
          log.info(`[Sympla listagem] vitrine página ${nextPage} → ${nextListingUrl}`);
          await jitterSleep(SYMPLA_LISTING_PAGE_DELAY_MS);
          await loadSymplaCityListing(page, nextListingUrl);
          await captureSymplaEmbeddedListingJson(page, buildListingApiSink(log));
          const uniqueBeforePage = accumulatedListingUrlSet.size;
          await runListingScrollPass();
          mergeListingSnapshot(await collectSymplaListingEventUrls(page));
          listingPageNum = nextPage;
          lastVitrineBatchNewUniqueAdded =
            accumulatedListingUrlSet.size - uniqueBeforePage;
          await snapshotFreshMongo();
          if (await stopAfterVitrineBatch(`vitrine página ${listingPageNum}`, uniqueBeforePage)) {
            break;
          }
        }

        if (listingEarlyStop.tripped) {
          log.info(
            `[Sympla early stop] ${SYMPLA_LISTING_EARLY_STOP_CONSECUTIVE} eventos seguidos após ${listingDateWindow.toYmd} — parando listagem.`
          );
        }
        if (loadMoreTotal > 0 || listingPageNum > 1) {
          log.info(
            `[Sympla listagem] paginação: páginas=${listingPageNum}, verMais=${loadMoreTotal}, capPáginas=${listingMaxPages}`
          );
        }

        const domUrls = [...accumulatedListingUrls];
        let uniqueUrls = listingUrlsForWorkSelection();

        if (!listingEarlyStop.tripped && uniqueUrls.length === 0 && maxEventPages > 5) {
          log.warning(
            `Sympla listagem vazia (DOM+API) — recarregando (${await listingPageDebugHint(page)})`
          );
          await sleepMs(5000);
          const retry = await loadSymplaCityListing(page, listingUrl);
          const blockRetry = await detectSymplaBlock(page, retry.response);
          if (blockRetry.blocked) {
            noteHttpBlock(circuitBreaker, retry.response?.status(), blockRetry.reason);
            if (circuitBreaker.tripped) {
              crawlState.aborted = true;
              log.warning(`[Sympla circuit breaker] Após reload: ${blockRetry.reason}`);
              syncCounters();
              return;
            }
            log.error(`[Sympla bloqueio] Após reload: ${blockRetry.reason}`);
            throw new Error(blockRetry.reason);
          }
          await captureSymplaEmbeddedListingJson(page, buildListingApiSink(log));
          await scrollSymplaListingWithEarlyStop(page, {
            maxScrolls: Math.min(listingMaxScrolls, 10),
            pauseMs: SYMPLA_LISTING_SCROLL_PAUSE_MS,
            citySlug,
            scrapedAtIso: runStartedAt,
            dateWindow: listingDateWindow,
            earlyStop: listingEarlyStop,
            onListingEvents: (batch) => ingestListingBatch(batch, log),
          });
          mergeListingSnapshot(await collectSymplaListingEventUrls(page));
          ingestListingBatch(
            await collectSymplaListingEventsFromPage(page, citySlug, runStartedAt),
            log
          );
          uniqueUrls = listingUrlsForWorkSelection();
        }

        const vitrineUrlsAll = mergeUniqueEventUrls(domUrls, [...apiCapturedUrls]);
        listingSkippedRejectCache = vitrineUrlsAll.filter((url) => {
          const id = symplaExternalIdFromUrl(url);
          return Boolean(id && cachedListingRejectIds.has(id));
        }).length;

        const listingExternalIds = [
          ...new Set(
            [
              ...uniqueUrls.map((url) => symplaExternalIdFromUrl(url)),
              ...apiEventsById.keys(),
            ].filter((id): id is string => Boolean(id))
          ),
        ];

        await refreshFreshMongoForListingIds(log, listingExternalIds);

        if (symplaIgnoreCache()) {
          log.info('[Sympla Mongo] SYMPLA_IGNORE_CACHE ativo — reprocessando páginas de evento (sem pular cache fresco).');
        }

        if (freshMongoIds.size > 0) {
          log.info(
            `[Sympla Mongo] ${freshMongoIds.size} external_id(s) atualizados nas últimas 24h — pulando scrape de página individual.`
          );
        }

        eventLinksFound = uniqueUrls.length;
        if (eventLinksFound === 0) {
          log.warning(
            `Sympla listing: 0 links (DOM: ${domUrls.length}, API acumulado: ${apiCapturedUrls.size}). ${await listingPageDebugHint(page)}`
          );
        }

        if (crawlState.aborted) {
          syncCounters();
          return;
        }

        await flushListingRejectCache(runStartedAt);

        const listingWork = selectSymplaListingWorkItems({
          listingUrlsInOrder: uniqueUrls,
          maxEventPages: Math.max(0, maxEventPages - collected.length),
          freshMongoIds,
          listingRejectedIds,
          collectedIds,
          apiEventsById,
          citySlug,
          isApiDetailComplete: isSymplaApiEventDetailComplete,
          externalIdFromUrl: symplaExternalIdFromUrl,
        });
        const toEnqueue = listingWork.urlsToEnqueue;
        const skippedFreshThisBatch = listingWork.skippedFreshMongo;
        const enqueuedScrapeTotal = toEnqueue.length + listingWork.apiEventsToAccept.length;

        for (const ev of listingWork.apiEventsToAccept) {
          await acceptSymplaEvent(runtime, ev, tracedExternalIds);
        }
        syncCounters();

        const remainingEventPageSlots = Math.max(
          0,
          maxEventPages - collected.length
        );

        listingEarlyStop.disableObservation();

        let enqueuedPageCount = 0;
        if (toEnqueue.length > 0) {
          const eventPageRequests = toEnqueue.map((url) => {
            const externalId = symplaExternalIdFromUrl(url);
            return {
              url,
              uniqueKey: externalId ? `sympla-event-${externalId}` : url,
              label: EVENT_LABEL,
              userData: externalId ? { symplaExternalId: externalId, citySlug } : { citySlug },
            };
          });
          const enqueueResult = await crawler.addRequests(eventPageRequests, {
            waitForAllRequestsToBeAdded: true,
          });
          enqueuedPageCount = enqueueResult.addedRequests.length;
          if (enqueuedPageCount < toEnqueue.length) {
            log.warning(
              `[Sympla listagem ${citySlug}] apenas ${enqueuedPageCount}/${toEnqueue.length} página(s) enfileirada(s) no Crawlee ` +
                `(maxRequestsPerCrawl=${maxRequestsPerCrawl}, maxRequestsPerCity=${maxRequestsPerCity}).`
            );
          }
        }

        if (eventLinksFound > 0) {
          log.info(
            `[Sympla listagem ${citySlug}] únicos /evento/=${eventLinksFound} (dom=${domUrls.length}, api=${apiCapturedUrls.size}) | ` +
              `pulados cache rejeição<24h=${listingSkippedRejectCache} | pulados Mongo<24h=${skippedFreshThisBatch} | ` +
              `fila raspagem=${enqueuedScrapeTotal} (${toEnqueue.length} página(s), ${listingWork.apiEventsToAccept.length} API completa) | ` +
              `enfileiradas=${enqueuedPageCount}/${toEnqueue.length}`
          );
        }

        for (const traceId of tracedExternalIds) {
          const inUnique = uniqueUrls.some((url) => symplaExternalIdFromUrl(url) === traceId);
          const fromApi = apiEventsById.get(traceId);
          const apiComplete = fromApi ? isSymplaApiEventDetailComplete(fromApi, citySlug) : false;
          const enqueued = toEnqueue.some((url) => symplaExternalIdFromUrl(url) === traceId);
          symplaTraceLog(
            tracedExternalIds,
            traceId,
            'listagem_resumo',
            `inUniqueUrls=${inUnique} inApiCatalog=${Boolean(fromApi)} apiDetailComplete=${apiComplete} ` +
              `listingRejected=${listingRejectedIds.has(traceId)} freshMongo=${freshMongoIds.has(traceId)} ` +
              `collected=${collectedIds.has(traceId)} enqueuedPageScrape=${enqueued} ` +
              `earlyStop=${listingEarlyStop.tripped} slotsRestantes=${remainingEventPageSlots}`
          );
        }

        eventPagesSkippedFreshMongo += skippedFreshThisBatch;
        if (skippedFreshThisBatch > 0) {
          log.info(
            `[Sympla Mongo] ${skippedFreshThisBatch} link(s) de página individual ignorado(s) (já atualizados <24h).`
          );
        }

        if (toEnqueue.length === 0) {
          log.info(
            `Sympla: nenhuma página individual enfileirada (salvos=${collected.length}, ` +
              `ignoradosFiltro=${eventsSkippedFilter}, freshMongo=${skippedFreshThisBatch}, ` +
              `maxEventPages=${maxEventPages}${crawlState.aborted ? ', circuitBreaker' : ''}).`
          );
        }
        syncCounters();
        return;
      }

      if (label === EVENT_LABEL || isSymplaEventRequestUrl(request.url)) {
        await jitterSleep(SYMPLA_EVENT_PAGE_DELAY_MS);
        await page.waitForLoadState('domcontentloaded', { timeout: 60_000 }).catch(() => undefined);
        if (/bileto\.sympla\.com\.br\/event\//i.test(request.url)) {
          await page.waitForSelector('h1, meta[property="og:title"]', { timeout: 45_000 }).catch(() => undefined);
        }

        const block = await detectSymplaBlock(page);
        if (block.blocked) {
          noteHttpBlock(circuitBreaker, undefined, block.reason);
          if (circuitBreaker.tripped) {
            crawlState.aborted = true;
            log.warning(`[Sympla circuit breaker] Evento: ${block.reason}`);
            syncCounters();
            return;
          }
          log.error(`[Sympla bloqueio] Evento ${request.url}: ${block.reason}`);
          throw new Error(block.reason);
        }
        circuitBreaker.resetOnSuccess();

        const scrapedAt = new Date().toISOString();
        const ticketUrl = normalizeSymplaEventUrl(request.url) ?? request.url;
        const parsed = await parseSymplaEventPage(page, ticketUrl, citySlug, scrapedAt);
        if (!parsed) {
          const failedId = symplaExternalIdFromUrl(ticketUrl);
          if (failedId) {
            rememberSymplaListingRejectForScrape(
              runtime,
              failedId,
              'event_page_extraction_failed'
            );
          }
          log.warning(`Não foi possível extrair evento: ${request.url}`);
          syncCounters();
          await flushListingRejectCache(scrapedAt);
          return;
        }

        await acceptSymplaEvent(runtime, parsed, tracedExternalIds);
        syncCounters();
        await flushListingRejectCache(scrapedAt);
        return;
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
      maxRetries: 1,
    },
  ]);

  await flushListingRejectCache(new Date().toISOString());

  const saved = await saveEvents(collected, { citySlug, outputDir });
  return {
    citySlug,
    listingUrl,
    eventLinksFound,
    eventsScraped: saved.count,
    eventsParsed,
    eventsSkippedFilter,
    eventPagesSkippedFreshMongo,
    circuitBreakerTripped: circuitBreaker.tripped,
    filterFromYmd: filterMode.filterByDate ? filterMode.window.fromYmd : undefined,
    filterToYmd: filterMode.filterByDate ? filterMode.window.toYmd : undefined,
    listingFromYmd: listingDateWindow.fromYmd,
    listingToYmd: listingDateWindow.toYmd,
    listingEarlyStop: listingEarlyStop.tripped,
    outputFile: saved.path,
    events: saved.events,
    quarantined: symplaQuarantineList(quarantineById),
  };
}