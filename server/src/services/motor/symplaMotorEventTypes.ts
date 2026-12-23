/** Espelho do evento normalizado do motor-sympla (tipos locais para o tsc no Render). */
export type SymplaMotorAppCategory =
  | 'festas_shows'
  | 'cultura_leitura'
  | 'teatro_standup'
  | 'gastronomia'
  | 'infantil'
  | 'lazer_esporte';

export type SymplaMotorNormalizedEvent = {
  external_id: string;
  source: 'sympla';
  title: string;
  start_date: string;
  end_date: string | null;
  venue_name: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  coordinates: [number, number] | null;
  image_url: string | null;
  is_free: boolean;
  is_online: boolean;
  sympla_category: string | null;
  app_category: SymplaMotorAppCategory;
  ticket_url: string;
  scraped_at: string;
  city_slug: string;
};

export type SymplaMotorCrawlResult = {
  citySlug: string;
  listingUrl: string;
  eventLinksFound: number;
  eventsScraped: number;
  outputFile: string;
  events: SymplaMotorNormalizedEvent[];
  eventsParsed?: number;
  eventsSkippedFilter?: number;
  eventPagesSkippedFreshMongo?: number;
  circuitBreakerTripped?: boolean;
  listingEarlyStop?: boolean;
  quarantined?: Array<{ event: SymplaMotorNormalizedEvent; filterReason: string }>;
};

type SymplaMotorMongoUpsert = {
  upserted: number;
  modified: number;
  matched: number;
  savedPublished: number;
  savedPendingLocation: number;
  savedFilteredOut: number;
};

export type SymplaMotorCitySwitchDelayRange = { min: number; max: number };

/** Contrato mínimo do pacote @ta-rolando/motor-sympla para import dinâmico. */
export type SymplaMotorPackage = {
  crawlSymplaCity: (opts: {
    citySlug: string;
    maxEventPages?: number;
    maxRequestsPerCity?: number;
    outputDir?: string;
    maxConcurrency?: number;
  }) => Promise<SymplaMotorCrawlResult>;
  DEFAULT_CITY_SLUG: string;
  SYMPLA_MAX_REQUESTS_PER_CRAWL: number;
  SYMPLA_MAX_REQUESTS_PER_CITY: number;
  resolveSymplaMaxRequestsPerCrawl: (maxEventPages?: number) => number;
  resolveSymplaMaxRequestsPerCity: (maxEventPages: number) => number;
  upsertSymplaEventsToMongo: (
    events: SymplaMotorNormalizedEvent[],
    options?: string | { mongoUri?: string; quarantined?: Array<{ event: SymplaMotorNormalizedEvent; filterReason: string }> }
  ) => Promise<SymplaMotorMongoUpsert>;
  resolveCitySlugFromEnvOrArgv: () => string;
  resolveMaxEventPagesFromEnv: (env?: NodeJS.ProcessEnv) => number;
  resolveCitySlugsForTier: (env?: NodeJS.ProcessEnv) => string[] | null;
  describeSymplaTierBatch: (env?: NodeJS.ProcessEnv) => string | null;
  jitterSleep: (range: SymplaMotorCitySwitchDelayRange) => Promise<void>;
  SYMPLA_CITY_SWITCH_DELAY_MS: SymplaMotorCitySwitchDelayRange;
  enrichSymplaEventGeo: (event: SymplaMotorNormalizedEvent) => Promise<SymplaMotorNormalizedEvent & { geo_precision?: string }>;
  symplaEventToEventsCollectionDoc: (
    event: SymplaMotorNormalizedEvent & { geo_precision?: string }
  ) => Record<string, unknown> & { status: string };
};

export async function loadSymplaMotorPackage(): Promise<SymplaMotorPackage> {
  const mod = await import('@ta-rolando/motor-sympla');
  return mod as unknown as SymplaMotorPackage;
}