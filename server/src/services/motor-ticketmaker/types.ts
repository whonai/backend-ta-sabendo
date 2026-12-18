import type { TicketmakerListingStub } from './parseTicketmakerListingFragment';
import type { TicketmakerParsedDetail } from './parseTicketmakerEventDetail';

export type TicketmakerNormalizedEvent = {
  externalId: string;
  title: string;
  description: string;
  date: Date;
  endDate?: Date;
  timeTbd: boolean;
  imageUrl?: string;
  sourceUrl: string;
  locationText: string;
  citySlug: string;
  venueName: string;
  address: string;
  lat?: number;
  lng?: number;
  isFree: boolean;
  priceText: string;
  contentHash: string;
  listing?: Pick<
    TicketmakerListingStub,
    'title' | 'locationText' | 'scheduleLine' | 'imageUrl' | 'contentHash'
  >;
  detail?: TicketmakerParsedDetail;
};

export type TicketmakerIngestErrorRecord = {
  source: typeof import('./ticketmakerConstants').TICKETMAKER_SOURCE;
  externalId?: string;
  sourceUrl?: string;
  stage: 'discover' | 'listing_parse' | 'detail_fetch' | 'detail_parse' | 'map' | 'mongo' | 'image';
  errorCode: string;
  message: string;
  at: string;
};