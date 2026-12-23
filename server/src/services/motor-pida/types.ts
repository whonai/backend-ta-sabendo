export type PidaListingCard = {
  externalId: string;
  title: string;
  locationText: string;
  dateToken: string;
  imageUrl?: string;
  sourceUrl: string;
};

export type PidaNormalizedEvent = {
  externalId: string;
  title: string;
  description: string;
  date: Date;
  timeTbd: boolean;
  locationText: string;
  imageUrl?: string;
  sourceUrl: string;
  ticketUrl?: string;
  isFree: boolean;
};