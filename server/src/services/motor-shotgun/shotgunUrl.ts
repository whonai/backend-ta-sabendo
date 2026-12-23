import { SHOTGUN_SITE_ORIGIN } from './shotgunConstants';

const EVENT_PATH_RE = /\/events\/([a-z0-9][a-z0-9-]*)/i;

export function absolutizeShotgunUrl(href: string | undefined | null): string | undefined {
  const raw = href?.trim();
  if (!raw) return undefined;
  if (raw.startsWith('http://') || raw.startsWith('https://')) return raw;
  if (raw.startsWith('//')) return `https:${raw}`;
  const path = raw.startsWith('/') ? raw : `/${raw}`;
  return `${SHOTGUN_SITE_ORIGIN}${path}`;
}

export function shotgunEventSlugFromPath(pathOrUrl: string): string | null {
  try {
    const url = pathOrUrl.includes('://') ? new URL(pathOrUrl) : new URL(pathOrUrl, SHOTGUN_SITE_ORIGIN);
    const match = url.pathname.match(EVENT_PATH_RE);
    return match?.[1]?.trim().toLowerCase() ?? null;
  } catch {
    const match = pathOrUrl.match(EVENT_PATH_RE);
    return match?.[1]?.trim().toLowerCase() ?? null;
  }
}

export function shotgunExternalIdFromSlug(slug: string): string {
  return slug.trim().toLowerCase();
}

export function shotgunExternalIdFromNumericId(id: string | number): string {
  return String(id).trim();
}

export function isShotgunEventPath(href: string): boolean {
  return Boolean(shotgunEventSlugFromPath(href));
}