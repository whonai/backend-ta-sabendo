export type MeuBilheteListingCard = {
  externalId: string;
  eventId: string;
  slug?: string;
  title: string;
  sourceUrl: string;
};

export type MeuBilheteNormalizedEvent = {
  externalId: string;
  eventId: string;
  slug?: string;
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
  imageUrl?: string;
  sourceUrl: string;
  ticketUrl: string;
  priceMin?: number;
  priceText?: string;
  isFree: boolean;
  categoryNames: string[];
  artistHints: string[];
};