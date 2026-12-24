export const MEUBILHETE_SOURCE = 'meubilhete' as const;

export const MEUBILHETE_SITE_ORIGIN = 'https://www.meubilhete.com.br';

/** Fallback quando o HTML/Nuxt não expõe `public.apiUrl`. */
export const MEUBILHETE_DEFAULT_API_BASE_URL = 'https://api.acessofacil.com/v2';

/** Documento completo no Mongo — não reenriquecer detalhe antes desta janela. */
export const MEUBILHETE_DETAIL_FRESH_MS = 24 * 60 * 60 * 1000;