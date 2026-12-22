export const TICKETMAKER_SOURCE = 'ticketmaker' as const;

export const TICKETMAKER_MARKETING_ORIGIN = 'https://ticketmaker.com.br';

/** Fallback quando a apex estiver lenta ou indisponível no runner. */
export const TICKETMAKER_MARKETING_ORIGIN_FALLBACK = 'https://www.ticketmaker.com.br';

export const TICKETMAKER_MARKETING_ORIGINS = [
  TICKETMAKER_MARKETING_ORIGIN,
  TICKETMAKER_MARKETING_ORIGIN_FALLBACK,
] as const;

export const TICKETMAKER_VENDAS_ORIGIN = 'https://vendas.ticketmaker.com.br';

export const TICKETMAKER_DEFAULT_ESTADO = 'Bahia';

export const TICKETMAKER_TARGET_CITY_SLUGS = ['salvador-ba', 'feira-de-santana-ba'] as const;

export const TICKETMAKER_CHECKPOINT_COLLECTION = 'ticketmaker_ingest_checkpoints';

export const TICKETMAKER_CHECKPOINT_ID = 'bahia-salvador-feira';