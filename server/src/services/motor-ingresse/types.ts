import type { IngresseUf } from './ingresseConstants';

export type IngresseSearchScope = {
  label: string;
  stateUf?: IngresseUf | string;
  city?: string;
};

export type IngresseListingCard = {
  externalId: string;
  slug: string;
  title: string;
  sourceUrl: string;
};

export type IngresseNormalizedEvent = {
  externalId: string;
  slug: string;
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
  categoryNames: string[];
  isFree: boolean;
  priceText?: string;
};