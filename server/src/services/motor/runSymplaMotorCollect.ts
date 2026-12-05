import path from 'node:path';
import { upsertMotorSymplaEvents } from './upsertMotorSymplaEvents';
import type { SymplaMotorNormalizedEvent } from './symplaMotorEventTypes';
import { loadSymplaMotorPackage } from './symplaMotorEventTypes';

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
  mongo: { upserted: number; modified: number; matched: number };
  motorMirror?: { upserted: number; matched: number };
};

/** Import dinâmico: pacote Crawlee é ESM. */
export async function runSymplaMotorCollect(
  params: RunSymplaMotorCollectParams
): Promise<RunSymplaMotorCollectResult> {
  const motor = await loadSymplaMotorPackage();

  const citySlug = params.citySlug.trim() || motor.DEFAULT_CITY_SLUG;
  const outputDir =
    params.outputDir?.trim() || path.join(process.cwd(), 'motor-sympla-output');

  const crawl = await motor.crawlSymplaCity({
    citySlug,
    maxEventPages: params.maxEventPages,
    outputDir,
    maxConcurrency: 1,
  });

  const mongo = await motor.upsertSymplaEventsToMongo(crawl.events);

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
  };
}