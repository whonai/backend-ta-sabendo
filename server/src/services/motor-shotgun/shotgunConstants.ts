export const SHOTGUN_SOURCE = 'shotgun' as const;

export const SHOTGUN_SITE_ORIGIN = 'https://shotgun.live';
export const SHOTGUN_LOCALE_PREFIX = 'pt-br';

/**
 * Principais cidades e destinos turísticos no Brasil (slugs públicos da Shotgun).
 * Expansível via `SHOTGUN_CITIES`; filtro por UF via `SHOTGUN_UFS`.
 */
export const SHOTGUN_DEFAULT_BRAZIL_CITY_SLUGS = [
  'salvador',
  'sao-paulo',
  'rio-de-janeiro',
  'belo-horizonte',
  'recife',
  'fortaleza',
  'brasilia',
  'curitiba',
  'porto-alegre',
  'florianopolis',
  'goiania',
  'belem',
  'manaus',
  'vitoria',
  'natal',
  'maceio',
  'joao-pessoa',
  'campinas',
  'porto-seguro',
  'trancoso',
  'caraiva',
  'morro-de-sao-paulo',
  'jericoacoara',
  'pipa',
  'buzios',
  'armacao-dos-buzios',
] as const;

export type ShotgunCitySlug = (typeof SHOTGUN_DEFAULT_BRAZIL_CITY_SLUGS)[number] | string;

/** Slugs de cidade associados a cada UF (coleta quando `SHOTGUN_UFS` está definido). */
export const SHOTGUN_UF_CITY_SLUGS: Record<string, readonly string[]> = {
  AC: ['rio-branco'],
  AL: ['maceio'],
  AP: ['macapa'],
  AM: ['manaus'],
  BA: [
    'salvador',
    'porto-seguro',
    'trancoso',
    'caraiva',
    'morro-de-sao-paulo',
    'feira-de-santana',
    'ilheus',
  ],
  CE: ['fortaleza', 'jericoacoara'],
  DF: ['brasilia'],
  ES: ['vitoria'],
  GO: ['goiania'],
  MA: ['sao-luis'],
  MT: ['cuiaba'],
  MS: ['campo-grande'],
  MG: ['belo-horizonte'],
  PA: ['belem'],
  PB: ['joao-pessoa'],
  PR: ['curitiba'],
  PE: ['recife'],
  PI: ['teresina'],
  RJ: ['rio-de-janeiro', 'buzios', 'armacao-dos-buzios'],
  RN: ['natal', 'pipa'],
  RS: ['porto-alegre'],
  RO: ['porto-velho'],
  RR: ['boa-vista'],
  SC: ['florianopolis'],
  SP: ['sao-paulo', 'campinas', 'santos'],
  SE: ['aracaju'],
  TO: ['palmas'],
};

export function shotgunCityListingPageUrl(citySlug: string): string {
  const slug = citySlug.trim().toLowerCase();
  return `${SHOTGUN_SITE_ORIGIN}/${SHOTGUN_LOCALE_PREFIX}/cities/${encodeURIComponent(slug)}`;
}

export function shotgunCityEventsApiUrl(citySlug: string): string {
  const slug = citySlug.trim().toLowerCase();
  return `${SHOTGUN_SITE_ORIGIN}/api/cities/${encodeURIComponent(slug)}/events`;
}

export function shotgunEventPageUrl(eventSlug: string): string {
  const slug = eventSlug.trim().toLowerCase();
  return `${SHOTGUN_SITE_ORIGIN}/${SHOTGUN_LOCALE_PREFIX}/events/${encodeURIComponent(slug)}`;
}