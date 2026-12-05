export type NormalizedSymplaEvent = {
  external_id: string;
  source: 'sympla';
  title: string;
  start_date: string;
  end_date: string | null;
  venue_name: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  image_url: string | null;
  is_free: boolean;
  ticket_url: string;
  scraped_at: string;
  city_slug: string;
};

export type CrawlSymplaOptions = {
  citySlug: string;
  maxConcurrency?: number;
  maxEventPages?: number;
  listingMaxScrolls?: number;
  outputDir?: string;
};

export type CrawlSymplaResult = {
  citySlug: string;
  listingUrl: string;
  eventLinksFound: number;
  /** Eventos que passaram no filtro (data + festa) e foram salvos. */
  eventsScraped: number;
  /** Páginas de evento lidas com sucesso antes do filtro. */
  eventsParsed?: number;
  /** Descartados por data ou tipo (não festa). */
  eventsSkippedFilter?: number;
  filterFromYmd?: string;
  filterToYmd?: string;
  outputFile: string;
  events: NormalizedSymplaEvent[];
};