import { CLICKFEIRA_SITE_ORIGIN } from './clickfeiraConstants';

export function absolutizeClickFeiraUrl(href: string | undefined | null): string | undefined {
  const raw = href?.trim();
  if (!raw) return undefined;
  if (raw.startsWith('http://') || raw.startsWith('https://')) return raw;
  if (raw.startsWith('//')) return `https:${raw}`;
  const path = raw.startsWith('/') ? raw : `/${raw}`;
  return `${CLICKFEIRA_SITE_ORIGIN}${path}`;
}

export function clickFeiraSlugFromEventUrl(pathOrUrl: string): string | null {
  try {
    const url = pathOrUrl.includes('://')
      ? new URL(pathOrUrl)
      : new URL(pathOrUrl, CLICKFEIRA_SITE_ORIGIN);
    const segments = url.pathname.split('/').filter(Boolean);
    const eventosIdx = segments.indexOf('eventos');
    if (eventosIdx < 0 || eventosIdx >= segments.length - 1) return null;
    const slug = segments[eventosIdx + 1]?.trim();
    return slug || null;
  } catch {
    return null;
  }
}

export function clickFeiraExternalIdFromSlug(slug: string): string {
  return slug.trim().toLowerCase();
}

export function clickFeiraExternalIdFromWpPostId(postId: string | number): string {
  return String(postId).trim();
}

export function isClickFeiraEventListingHref(href: string): boolean {
  return Boolean(clickFeiraSlugFromEventUrl(href));
}

export function readClickFeiraWpPostIdFromHtml(html: string): string | undefined {
  const shortlinkMatch = html.match(/<link\s+rel=['"]shortlink['"]\s+href=['"][^'"]+\?p=(\d+)/i);
  if (shortlinkMatch?.[1]) return clickFeiraExternalIdFromWpPostId(shortlinkMatch[1]);

  const bodyMatch = html.match(/<body[^>]*class=['"][^'"]*\bpostid-(\d+)\b/i);
  if (bodyMatch?.[1]) return clickFeiraExternalIdFromWpPostId(bodyMatch[1]);

  return undefined;
}