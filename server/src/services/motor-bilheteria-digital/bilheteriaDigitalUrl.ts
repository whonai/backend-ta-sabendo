import { BILHETERIA_DIGITAL_SITE_ORIGIN } from './bilheteriaDigitalConstants';

const STATE_PATH = /^\/[A-Z]{2}\/?$/i;

export function absolutizeBilheteriaDigitalUrl(href: string | undefined | null): string | undefined {
  const raw = href?.trim();
  if (!raw) return undefined;
  if (raw.startsWith('http://') || raw.startsWith('https://')) return raw;
  if (raw.startsWith('//')) return `https:${raw}`;
  const path = raw.startsWith('/') ? raw : `/${raw}`;
  return `${BILHETERIA_DIGITAL_SITE_ORIGIN}${path}`;
}

export function bilheteriaDigitalSlugFromPath(pathOrUrl: string): string | null {
  try {
    const url = pathOrUrl.includes('://')
      ? new URL(pathOrUrl)
      : new URL(pathOrUrl, BILHETERIA_DIGITAL_SITE_ORIGIN);
    const segments = url.pathname.split('/').filter(Boolean);
    if (segments.length === 0) return null;
    if (segments.length === 1 && STATE_PATH.test(`/${segments[0]}/`)) return null;
    return segments.join('/');
  } catch {
    return null;
  }
}

export function bilheteriaDigitalExternalIdFromSlug(slug: string): string {
  return slug.trim().toLowerCase();
}

export function bilheteriaDigitalExternalIdFromEventoId(eventoId: string | number): string {
  return String(eventoId).trim();
}

export function isBilheteriaDigitalEventPath(href: string): boolean {
  const slug = bilheteriaDigitalSlugFromPath(href);
  return Boolean(slug);
}