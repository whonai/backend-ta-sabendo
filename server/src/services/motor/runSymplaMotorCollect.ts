import path from 'node:path';
import { persistSymplaEventsWithEnrichment } from './persistSymplaEventsWithEnrichment';
import { upsertMotorSymplaEvents } from './upsertMotorSymplaEvents';
import type { SymplaMotorNormalizedEvent } from './symplaMotorEventTypes';
import { loadSymplaMotorPackage } from './symplaMotorEventTypes';
import { resolveSymplaCollectCitySlugs } from './resolveSymplaCollectCitySlugs';

export type RunSymplaMotorCollectParams = {
  citySlug: string;
  maxEventPages?: number;
  outputDir?: string;
  persistMotorMirror?: boolean;
};

export type RunSymplaMotorCollectResult = {
  citySlug: string;
  listingUrl: string;
  eventLinksFound: number;
  eventsScraped: number;
  outputFile: string;
  events: SymplaMotorNormalizedEvent[];
  mongo: {
    upserted: number;
    modified: number;
    matched: number;
    savedPublished: number;
    savedPendingLocation: number;
    savedFilteredOut: number;
  };
  quarantineTitles?: string[];
  motorMirror?: { upserted: number; matched: number };
  circuitBreakerTripped?: boolean;
  listingEarlyStop?: boolean;
  eventsSkippedFilter?: number;
  eventPagesSkippedFreshMongo?: number;
};

export type RunSymplaMotorCollectBatchSummary = {
  citySlugs: string[];
  maxEventPages: number;
  maxRequestsPerCrawl: number;
  maxRequestsPerCity: number;
  results: RunSymplaMotorCollectResult[];
  citiesSucceeded: number;
  citiesFailed: number;
  circuitBreakerStopped: boolean;
};

/** Import dinâmico: pacote Crawlee é ESM. */
export async function runSymplaMotorCollect(
  params: RunSymplaMotorCollectParams
): Promise<RunSymplaMotorCollectResult> {
  const motor = await loadSymplaMotorPackage();

  const citySlug = params.citySlug.trim() || motor.DEFAULT_CITY_SLUG;
  const outputDir =
    params.outputDir?.trim() || path.join(process.cwd(), 'motor-sympla-output');

  const maxEventPagesResolved =
    params.maxEventPages ?? motor.resolveMaxEventPagesFromEnv();
  const maxRequestsPerCity = motor.resolveSymplaMaxRequestsPerCity(maxEventPagesResolved);

  const crawl = await motor.crawlSymplaCity({
    citySlug,
    maxEventPages: params.maxEventPages,
    maxRequestsPerCity,
    outputDir,
    maxConcurrency: 1,
  });

  const quarantined = crawl.quarantined ?? [];
  const hasMongoWork = crawl.events.length > 0 || quarantined.length > 0;
  const mongo = hasMongoWork
    ? await persistSymplaEventsWithEnrichment({ motor, events: crawl.events, quarantined })
    : {
        upserted: 0,
        modified: 0,
        matched: 0,
        savedPublished: 0,
        savedPendingLocation: 0,
        savedFilteredOut: 0,
      };
  const quarantineTitles = quarantined.map((q) => q.event.title);

  let motorMirror: { upserted: number; matched: number } | undefined;
  if (params.persistMotorMirror) {
    const mirrored = await upsertMotorSymplaEvents(
      crawl.events.map((ev: SymplaMotorNormalizedEvent) => ({
        external_id: ev.external_id,
        source: 'sympla',
        city_slug: ev.city_slug,
        title: ev.title,
        start_date: ev.start_date,
        end_date: ev.end_date,
        venue_name: ev.venue_name,
        address: ev.address,
        latitude: ev.latitude,
        longitude: ev.longitude,
        image_url: ev.image_url,
        is_free: ev.is_free,
        ticket_url: ev.ticket_url,
        scraped_at: ev.scraped_at,
      }))
    );
    motorMirror = mirrored;
  }

  return {
    citySlug: crawl.citySlug,
    listingUrl: crawl.listingUrl,
    eventLinksFound: crawl.eventLinksFound,
    eventsScraped: crawl.eventsScraped,
    outputFile: crawl.outputFile,
    events: crawl.events,
    mongo,
    motorMirror,
    circuitBreakerTripped: crawl.circuitBreakerTripped,
    listingEarlyStop: crawl.listingEarlyStop,
    eventsSkippedFilter: crawl.eventsSkippedFilter,
    eventPagesSkippedFreshMongo: crawl.eventPagesSkippedFreshMongo,
    quarantineTitles,
  };
}

export function resolveSymplaMotorCollectCitySlugs(
  env: NodeJS.ProcessEnv = process.env
): Promise<string[]> {
  return loadSymplaMotorPackage().then((motor) => resolveSymplaCollectCitySlugs(motor, env));
}

/** Loop sequencial por cidade (TIER ou CITY única) com pausa anti-WAF entre cidades. */
export async function runSymplaMotorCollectBatch(
  env: NodeJS.ProcessEnv = process.env
): Promise<RunSymplaMotorCollectBatchSummary> {
  const motor = await loadSymplaMotorPackage();
  const citySlugs = resolveSymplaCollectCitySlugs(motor, env);
  const maxEventPages = motor.resolveMaxEventPagesFromEnv();
  const maxRequestsPerCrawl = motor.resolveSymplaMaxRequestsPerCrawl(maxEventPages);
  const maxRequestsPerCity = motor.resolveSymplaMaxRequestsPerCity(maxEventPages);

  const tierBatch = motor.describeSymplaTierBatch(env);
  if (tierBatch) {
    console.log(`[collect:sympla] ${tierBatch}`);
  }
  const batchLabel = env.BATCH?.trim() || env.SYMPLA_BATCH?.trim();
  if (batchLabel || citySlugs.length > 0) {
    console.log(
      `[collect:sympla] lote${batchLabel ? ` BATCH=${batchLabel}` : ''} → ${citySlugs.length} cidade(s): ${citySlugs.slice(0, 5).join(', ')}${citySlugs.length > 5 ? '…' : ''}`
    );
  }
  if (citySlugs.length === 0) {
    console.warn('[collect:sympla] nenhuma cidade nesta execução (ex.: tier 2 em domingo sem BATCH manual).');
  }

  const results: RunSymplaMotorCollectResult[] = [];
  let citiesSucceeded = 0;
  let citiesFailed = 0;
  let circuitBreakerStopped = false;

  for (let index = 0; index < citySlugs.length; index += 1) {
    const citySlug = citySlugs[index]!;
    if (index > 0) {
      await motor.jitterSleep(motor.SYMPLA_CITY_SWITCH_DELAY_MS);
    }

    try {
      const result = await runSymplaMotorCollect({ citySlug, maxEventPages });
      results.push(result);
      citiesSucceeded += 1;

      if (result.circuitBreakerTripped) {
        circuitBreakerStopped = true;
        break;
      }
    } catch (err: unknown) {
      citiesFailed += 1;
      const message = err instanceof Error ? err.message : String(err);
      console.error(`[collect:sympla] falha cidade=${citySlug}: ${message}`);
    }
  }

  return {
    citySlugs,
    maxEventPages,
    maxRequestsPerCrawl,
    maxRequestsPerCity,
    results,
    citiesSucceeded,
    citiesFailed,
    circuitBreakerStopped,
  };
}