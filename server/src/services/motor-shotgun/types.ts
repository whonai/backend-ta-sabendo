export type ShotgunListingCard = {
  externalId: string;
  eventSlug: string;
  title: string;
  startDateIso?: string;
  endDateIso?: string;
  venueName?: string;
  cityName?: string;
  citySlug?: string;
  stateUf?: string;
  imageUrl?: string;
  sourceUrl: string;
  priceText?: string;
  isFree?: boolean;
  /** Cidade varrida na listagem (slug Shotgun). */
  listingCitySlug: string;
};

export type ShotgunNormalizedEvent = {
  externalId: string;
  eventSlug: string;
  title: string;
  description: string;
  date: Date;
  endDate?: Date;
  timeTbd: boolean;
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
  lineupArtistNames: string[];
};