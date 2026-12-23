export const CLICKFEIRA_SOURCE = 'clickfeira' as const;

export const CLICKFEIRA_SITE_ORIGIN = 'https://www.clickfeira.com.br';

export const CLICKFEIRA_AGENDA_LISTING_PATH = '/evento/';

export const CLICKFEIRA_TARGET_CITY_SLUG = 'feira-de-santana-ba' as const;

export const CLICKFEIRA_MUNICIPALITY_NAME = 'Feira de Santana';

export const CLICKFEIRA_STATE_UF = 'BA';

export function clickFeiraListingUrlForPage(page: number): string {
  const n = Math.max(1, Math.floor(page));
  if (n === 1) {
    return `${CLICKFEIRA_SITE_ORIGIN}${CLICKFEIRA_AGENDA_LISTING_PATH}`;
  }
  return `${CLICKFEIRA_SITE_ORIGIN}${CLICKFEIRA_AGENDA_LISTING_PATH}page/${n}/`;
}