import path from 'node:path';
import { upsertMotorSymplaEvents } from './upsertMotorSymplaEvents';

export type RunSymplaMotorCollectParams = {
  citySlug: string;
  maxEventPages?: number;
  outputDir?: string;
};

export type RunSymplaMotorCollectResult = {
  citySlug: string;
  listingUrl: string;
  eventLinksFound: number;
  eventsScraped: number;
  outputFile: string;
  mongo: { upserted: number; matched: number };
};

/** Import dinâmico: pacote Crawlee é ESM. */
export async function runSymplaMotorCollect(
  params: RunSymplaMotorCollectParams
): Promise<RunSymplaMotorCollectResult> {
  const { crawlSymplaCity, DEFAULT_CITY_SLUG } = await import('@ta-rolando/motor-sympla');
  const citySlug = params.citySlug.trim() || DEFAULT_CITY_SLUG;
  const outputDir =
    params.outputDir?.trim() || path.join(process.cwd(), 'motor-sympla-output');

  const crawl = await crawlSymplaCity({
    citySlug,
    maxEventPages: params.maxEventPages,
    outputDir,
    maxConcurrency: 1,
  });

  const mongo = await upsertMotorSymplaEvents(crawl.events);

  return {
    citySlug: crawl.citySlug,
    listingUrl: crawl.listingUrl,
    eventLinksFound: crawl.eventLinksFound,
    eventsScraped: crawl.eventsScraped,
    outputFile: crawl.outputFile,
    mongo,
  };
}