export type ArenaFontenovaListingCard = {
  postId: string;
  title: string;
  scheduleLine: string;
  imageUrl?: string;
  sourceUrl: string;
  ticketUrl?: string;
};

export type ArenaFontenovaNormalizedEvent = {
  externalId: string;
  title: string;
  description: string;
  date: Date;
  timeTbd: boolean;
  imageUrl?: string;
  sourceUrl: string;
  ticketUrl?: string;
  tipoEventoSlug?: string;
  priceText?: string;
  isFree: boolean;
};