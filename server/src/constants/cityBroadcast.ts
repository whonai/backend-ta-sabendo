/** Tamanho máximo do texto da faixa global (caracteres, após trim). */
export const CITY_BROADCAST_MESSAGE_MAX_LENGTH = 480;

export const CITY_BROADCAST_STATUS = {
  ACTIVE: 'active',
  CLEARED: 'cleared',
} as const;

export type CityBroadcastStatus =
  (typeof CITY_BROADCAST_STATUS)[keyof typeof CITY_BROADCAST_STATUS];