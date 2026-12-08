/** Evento bruto normalizado por regional — antes do map para coleção `events`. */
export type SescNormalizedEvent = {
  externalId: string;
  title: string;
  description: string;
  date: Date;
  timeTbd: boolean;
  venueName: string;
  cityName: string;
  uf: string;
  address: string;
  isFree: boolean;
  priceText: string;
  imageUrl: string;
  sourceUrl: string;
  /** Texto de categorias/tags do portal (mapeamento posterior). */
  categoryHints: string[];
};

export type SescRegionalAdapter = {
  uf: string;
  label: string;
  collectEvents(): Promise<SescNormalizedEvent[]>;
};

export type SescRegionalCollectResult = {
  uf: string;
  label: string;
  fetched: number;
  accepted: number;
  skipped: number;
  errors: number;
};