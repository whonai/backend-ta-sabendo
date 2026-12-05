/** Espelho do evento normalizado do motor-sympla (tipos locais para o tsc no Render). */
export type SymplaMotorAppCategory =
  | 'shows_festas'
  | 'cultura_teatro'
  | 'gastronomia'
  | 'esportes'
  | 'infantil'
  | 'negocios'
  | 'outros';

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
};

type SymplaMotorMongoUpsert = {
  upserted: number;
  modified: number;
  matched: number;
};

/** Contrato mínimo do pacote @ta-rolando/motor-sympla para import dinâmico. */
export type SymplaMotorPackage = {
  crawlSymplaCity: (opts: {
    citySlug: string;
    maxEventPages?: number;
    outputDir?: string;
    maxConcurrency?: number;
  }) => Promise<SymplaMotorCrawlResult>;
  DEFAULT_CITY_SLUG: string;
  upsertSymplaEventsToMongo: (
    events: SymplaMotorNormalizedEvent[],
    mongoUri?: string
  ) => Promise<SymplaMotorMongoUpsert>;
  resolveCitySlugFromEnvOrArgv: () => string;
  resolveMaxEventPagesFromEnv: () => number;
};

export async function loadSymplaMotorPackage(): Promise<SymplaMotorPackage> {
  const mod = await import('@ta-rolando/motor-sympla');
  return mod as unknown as SymplaMotorPackage;
}