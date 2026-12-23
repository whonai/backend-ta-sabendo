import type { BilheteriaDigitalUf } from './bilheteriaDigitalConstants';

export type BilheteriaDigitalListingCard = {
  slugExternalId: string;
  title: string;
  cityLine: string;
  venuePreview: string;
  dateText: string;
  imageUrl?: string;
  sourceUrl: string;
  stateUf: BilheteriaDigitalUf | string;
};

export type BilheteriaDigitalNormalizedEvent = {
  externalId: string;
  eventoId?: string;
  title: string;
  description: string;
  date: Date;
  endDate?: Date;
  timeTbd: boolean;
  cityLine: string;
  municipalityName: string;
  stateUf: string;
  citySlug: string;
  venueName: string;
  address: string;
  lat?: number;
  lng?: number;
  imageUrl?: string;
  sourceUrl: string;
  priceText?: string;
  isFree: boolean;
};