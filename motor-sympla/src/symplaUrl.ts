const EVENT_PATH = '/evento/';

export function symplaListingUrl(citySlug: string): string {
  const slug = citySlug.trim().replace(/^\/+|\/+$/g, '');
  const url = new URL(`https://www.sympla.com.br/eventos/${slug}`);
  url.searchParams.set('sort', 'date');
  return url.toString();
}

export function symplaExternalIdFromUrl(url: string): string | null {
  try {
    const parsed = new URL(url, 'https://www.sympla.com.br');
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
    if (!parsed.pathname.includes(EVENT_PATH)) return null;
    const externalId = symplaExternalIdFromUrl(parsed.href);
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
    return parsed.hostname.includes('sympla.com.br') && parsed.pathname.includes(EVENT_PATH);
  } catch {
    return false;
  }
}