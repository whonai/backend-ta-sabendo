export const INGRESSE_SOURCE = 'ingresse' as const;

export const INGRESSE_SITE_ORIGIN = 'https://www.ingresse.com';
export const INGRESSE_EVENT_SEARCH_ORIGIN = 'https://event-search.ingresse.com';

/** Company padrão do catálogo público ingresse.com (Brasil). */
export const INGRESSE_DEFAULT_COMPANY_ID = 1;

export const INGRESSE_SEARCH_PAGE_SIZE = 50;
export const INGRESSE_SEARCH_ORDER_BY = 'sessions.dateTime';

export const INGRESSE_ALL_BRAZIL_UFS = [
  'AC',
  'AL',
  'AP',
  'AM',
  'BA',
  'CE',
  'DF',
  'ES',
  'GO',
  'MA',
  'MT',
  'MS',
  'MG',
  'PA',
  'PB',
  'PR',
  'PE',
  'PI',
  'RJ',
  'RN',
  'RS',
  'RO',
  'RR',
  'SC',
  'SP',
  'SE',
  'TO',
] as const;

export type IngresseUf = (typeof INGRESSE_ALL_BRAZIL_UFS)[number];