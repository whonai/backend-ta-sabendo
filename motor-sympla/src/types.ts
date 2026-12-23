import type { SymplaAppCategory } from './symplaAppCategory.js';
import type { GeoPrecision } from './ingestGeoValidation.js';
import type { SymplaQuarantinedEvent } from './symplaQuarantine.js';

export type NormalizedSymplaEvent = {
  external_id: string;
  source: 'sympla';
  title: string;
  /** Texto da página Sympla (JSON-LD / metadados), quando disponível. */
  description?: string | null;
  start_date: string;
  end_date: string | null;
  venue_name: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  /** GeoJSON order: [longitude, latitude] */
  coordinates: [number, number] | null;
  image_url: string | null;
  is_free: boolean;
  is_online: boolean;
  sympla_category: string | null;
  app_category: SymplaAppCategory;
  ticket_url: string;
  scraped_at: string;
  city_slug: string;
  /** Cidade/UF vindos do JSON da listagem (discovery-bff), quando disponíveis. */
  listing_city_name?: string | null;
  listing_state_code?: string | null;
  /** Preenchido na ingestão após validação geográfica. */
  geo_precision?: GeoPrecision | null;
};

export type CrawlSymplaOptions = {
  citySlug: string;
  maxConcurrency?: number;
  maxEventPages?: number;
  /** Orçamento HTTP por cidade (padrão `resolveSymplaMaxRequestsPerCity(maxEventPages)`). */
  maxRequestsPerCity?: number;
  listingMaxScrolls?: number;
  outputDir?: string;
};

export type CrawlSymplaResult = {
  citySlug: string;
  listingUrl: string;
  eventLinksFound: number;
  eventsScraped: number;
  eventsParsed?: number;
  eventsSkippedFilter?: number;
  /** Páginas individuais não abertas — external_id já no Mongo com updatedAt nas últimas 24h. */
  eventPagesSkippedFreshMongo?: number;
  filterFromYmd?: string;
  filterToYmd?: string;
  listingFromYmd?: string;
  listingToYmd?: string;
  listingEarlyStop?: boolean;
  outputFile: string;
  events: NormalizedSymplaEvent[];
  /** Blacklist na janela de 14 dias — persistir como filtered_out no Mongo. */
  quarantined?: SymplaQuarantinedEvent[];
  mongo?: { upserted: number; modified: number; matched: number };
  circuitBreakerTripped?: boolean;
};