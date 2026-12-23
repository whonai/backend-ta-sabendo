const CLASSIC_EVENT_PATH = '/evento/';
const BILETO_HOST_FRAGMENT = 'bileto.sympla.com.br';
const BILETO_EVENT_PATH = '/event/';
/** Prefixo em `external_id` — IDs numéricos do Bileto ≠ IDs no domínio principal. */
export const SYMPPLA_BILETO_EXTERNAL_ID_PREFIX = 'bileto-';

export function isSymplaBiletoHostname(hostname: string): boolean {
  return hostname.toLowerCase().includes(BILETO_HOST_FRAGMENT);
}

export function isSymplaBiletoEventUrl(url: string): boolean {
  try {
    const parsed = new URL(url, 'https://www.sympla.com.br');
    return (
      isSymplaBiletoHostname(parsed.hostname) && biletoEventIdFromPathname(parsed.pathname) != null
    );
  } catch {
    return false;
  }
}

function biletoEventIdFromPathname(pathname: string): string | null {
  const match = pathname.match(new RegExp(`${BILETO_EVENT_PATH.replace('/', '\\/')}(\\d+)`));
  return match?.[1] ?? null;
}

export function symplaListingUrl(citySlug: string): string {
  const slug = citySlug.trim().replace(/^\/+|\/+$/g, '');
  const url = new URL(`https://www.sympla.com.br/eventos/${slug}`);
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
    const parsed = new URL(url, 'https://www.sympla.com.br');
    if (isSymplaBiletoHostname(parsed.hostname)) {
      const biletoId = biletoEventIdFromPathname(parsed.pathname);
      return biletoId ? `${SYMPPLA_BILETO_EXTERNAL_ID_PREFIX}${biletoId}` : null;
    }
    const match = parsed.pathname.match(/(\d+)\/?$/);
    if (match?.[1]) return match[1];
    const segments = parsed.pathname.split('/').filter(Boolean);
    const last = segments[segments.length - 1];
    if (last && /^\d+$/.test(last)) return last;
  } catch {
    /* ignore */
  }
  return null;
}

export function normalizeSymplaEventUrl(href: string): string | null {
  try {
    const parsed = new URL(href, 'https://www.sympla.com.br');
    if (isSymplaBiletoHostname(parsed.hostname)) {
      const biletoId = biletoEventIdFromPathname(parsed.pathname);
      if (!biletoId) return null;
      return `https://${BILETO_HOST_FRAGMENT}${BILETO_EVENT_PATH}${biletoId}`;
    }
    if (!parsed.pathname.includes(CLASSIC_EVENT_PATH)) return null;
    const externalId = symplaExternalIdFromUrl(parsed.href);
    if (!externalId || externalId.startsWith(SYMPPLA_BILETO_EXTERNAL_ID_PREFIX)) return null;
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
    return parsed.pathname.includes(CLASSIC_EVENT_PATH);
  } catch {
    return false;
  }
}