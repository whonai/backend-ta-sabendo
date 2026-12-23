import type { CLICKFEIRA_TARGET_CITY_SLUG } from './clickfeiraConstants';

export type ClickFeiraListingCard = {
  slugExternalId: string;
  title: string;
  locationText: string;
  dateText: string;
  imageUrl?: string;
  sourceUrl: string;
  isBateVolta: boolean;
};

export type ClickFeiraNormalizedEvent = {
  externalId: string;
  slugExternalId: string;
  title: string;
  description: string;
  date: Date;
  timeTbd: boolean;
  municipalityName: string;
  stateUf: string;
  citySlug: typeof CLICKFEIRA_TARGET_CITY_SLUG;
  venueName: string;
  address: string;
  structuredAttractionText?: string;
  imageUrl?: string;
  sourceUrl: string;
  ticketUrl?: string;
  isFree: boolean;
};