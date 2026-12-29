const CLASSIC_EVENT_PATHS = ['/evento/', '/event/'] as const;
const BILETO_HOST_FRAGMENT = ['bileto', 'sympla', 'com', 'br'].join('.');
const BILETO_EVENT_PATH = '/event/';
/** Path único na raiz: `/game-con-bahia-2027__3651481` ou `/evento-x_3651481`. */
const ROOT_CUSTOM_EVENT_PATH_RE = /^\/[a-z0-9][a-z0-9-]*_{1,2}\d+\/?$/i;
/** Prefixo em `external_id` — IDs numéricos do Bileto ≠ IDs no domínio principal. */
export const SYMPPLA_BILETO_EXTERNAL_ID_PREFIX = 'bileto-';
const SYMPLA_WWW = ['www', 'sympla', 'com', 'br'].join('.');
const SYMPLA_BASE_URL = `https://${SYMPLA_WWW}`;
const SYMPPLA_DISCOVERY_EXCLUDED_PATH_MARKERS = [
  '/play/',
  '/produtor/',
  '/organizador/',
  '/ajuda/',
  '/conta/',
  '/meus-ingressos',
  '/carrinho',
  '/checkout',
] as const;

export function isSymplaBiletoHostname(hostname: string): boolean {
  return hostname.toLowerCase().includes(BILETO_HOST_FRAGMENT);
}

export function isSymplaBiletoEventUrl(url: string): boolean {
  try {
    const parsed = new URL(url, SYMPLA_BASE_URL);
    return (
      isSymplaBiletoHostname(parsed.hostname) && biletoEventIdFromPathname(parsed.pathname) != null
    );
  } catch {
    return false;
  }
}

function biletoEventIdFromPathname(pathname: string): string | null {
  const lower = pathname.toLowerCase();
  if (!lower.includes(BILETO_EVENT_PATH)) return null;
  // Aceita tanto `/event/127568` quanto `/event/nome-do-show/127568`
  const afterEvent = pathname.slice(lower.indexOf(BILETO_EVENT_PATH) + BILETO_EVENT_PATH.length);
  const match = afterEvent.match(/(?:^|\/)(\d+)(?:\/|$)/);
  return match?.[1] ?? null;
}

/** Rotas institucionais, vitrine (`/eventos`) e Sympla Play — não enfileirar como detalhe de evento. */
export function isSymplaExcludedDiscoveryPath(pathname: string): boolean {
  const normalized = pathname.replace(/\/+$/, '') || '/';
  const lower = normalized.toLowerCase();
  if (lower === '/eventos' || lower.startsWith('/eventos/')) return true;
  if (lower === '/play' || lower.startsWith('/play/')) return true;
  if (lower === '/evento-online' || lower.startsWith('/evento-online/')) return true;
  for (const marker of SYMPPLA_DISCOVERY_EXCLUDED_PATH_MARKERS) {
    if (lower.includes(marker)) return true;
  }
  return false;
}

function symplaMainSiteNumericIdFromPathname(pathname: string): string | null {
  if (isSymplaExcludedDiscoveryPath(pathname)) return null;

  const trimmed = pathname.replace(/\/+$/, '');
  const duMatch = trimmed.match(/_{1,2}(\d+)$/);
  if (duMatch?.[1]) return duMatch[1];

  const segments = trimmed.split('/').filter(Boolean);
  for (let i = segments.length - 1; i >= 0; i -= 1) {
    if (/^\d+$/.test(segments[i])) return segments[i];
  }
  return null;
}

export function isSymplaRootCustomEventPathname(pathname: string): boolean {
  if (isSymplaExcludedDiscoveryPath(pathname)) return false;
  const trimmed = pathname.replace(/\/+$/, '') || '/';
  return ROOT_CUSTOM_EVENT_PATH_RE.test(trimmed);
}

export function isSymplaMainSiteEventPathname(pathname: string): boolean {
  if (isSymplaExcludedDiscoveryPath(pathname)) return false;
  const lower = pathname.toLowerCase();
  if (CLASSIC_EVENT_PATHS.some((prefix) => lower.includes(prefix))) {
    return symplaMainSiteNumericIdFromPathname(pathname) != null;
  }
  return isSymplaRootCustomEventPathname(pathname);
}

/** Heurística rápida em strings (HTML/JSON) antes de `normalizeSymplaEventUrl`. */
export function looksLikeSymplaDiscoverableEventHref(href: string): boolean {
  if (/bileto\.sympla\.com\.br\/event\//i.test(href)) return true;
  if (href.includes('/evento/') || href.includes('/event/')) return true;
  if (/sympla\.com\.br\/[a-z0-9][a-z0-9-]*_{1,2}\d+/i.test(href)) return true;
  if (/^\/[a-z0-9][a-z0-9-]*_{1,2}\d+/i.test(href)) return true;
  return false;
}

export function symplaListingUrl(citySlug: string): string {
  const slug = citySlug.trim().replace(/^\/+|\/+$/g, '');
  const url = new URL(`${SYMPLA_BASE_URL}/eventos/${slug}`);
  url.searchParams.set('sort', 'date');
  return url.toString();
}


/** Vitrine paginada (`?page=2`…); página 1 = URL canônica sem `page`. */
export function symplaListingPageUrl(citySlug: string, page: number): string {
  const base = symplaListingUrl(citySlug);
  if (!Number.isFinite(page) || page <= 1) return base;
  const url = new URL(base);
  url.searchParams.set('page', String(Math.floor(page)));
  return url.toString();
}

export function symplaExternalIdFromUrl(url: string): string | null {
  try {
    const parsed = new URL(url, 'https://sympla.com.br');
    if (isSymplaBiletoHostname(parsed.hostname)) {
      const biletoId = biletoEventIdFromPathname(parsed.pathname);
      return biletoId ? `${SYMPPLA_BILETO_EXTERNAL_ID_PREFIX}${biletoId}` : null;
    }
    return symplaMainSiteNumericIdFromPathname(parsed.pathname);
  } catch {
    /* ignore */
  }
  return null;
}

export function normalizeSymplaEventUrl(href: string): string | null {
  try {
    const parsed = new URL(href, 'https://sympla.com.br');
    if (isSymplaBiletoHostname(parsed.hostname)) {
      const biletoId = biletoEventIdFromPathname(parsed.pathname);
      if (!biletoId) return null;
      return `https://${BILETO_HOST_FRAGMENT}${BILETO_EVENT_PATH}${biletoId}`;
    }
    if (!isSymplaMainSiteEventPathname(parsed.pathname)) return null;
    const externalId = symplaMainSiteNumericIdFromPathname(parsed.pathname);
    if (!externalId) return null;
    parsed.hash = '';
    parsed.search = '';
    return parsed.href.replace(/\/$/, '') || parsed.href;
  } catch {
    return null;
  }
}

export function isSymplaEventRequestUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (!parsed.hostname.includes('sympla.com.br')) return false;
    if (isSymplaBiletoHostname(parsed.hostname)) {
      return biletoEventIdFromPathname(parsed.pathname) != null;
    }
    return isSymplaMainSiteEventPathname(parsed.pathname);
  } catch {
    return false;
  }
}