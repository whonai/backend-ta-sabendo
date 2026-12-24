import { MEUBILHETE_SITE_ORIGIN } from './meuBilheteConstants';

export function meuBilheteCleanTicketUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const url = new URL(trimmed);
    for (const key of [...url.searchParams.keys()]) {
      if (key.toLowerCase().startsWith('utm_')) {
        url.searchParams.delete(key);
      }
    }
    url.hash = '';
    return url.toString();
  } catch {
    return trimmed;
  }
}

export function meuBilheteExternalIdFromEvent(parts: {
  slug?: string | null;
  id?: string | number | null;
}): string {
  const slug = String(parts.slug || '').trim().toLowerCase();
  if (slug) return slug;
  const id = String(parts.id ?? '').trim();
  return id;
}

export function meuBilheteEventPublicUrl(
  siteOrigin: string,
  parts: { slug?: string | null; id: string | number }
): string {
  const origin = (siteOrigin || MEUBILHETE_SITE_ORIGIN).replace(/\/$/, '');
  const slug = String(parts.slug || '').trim().replace(/^\//, '');
  const id = String(parts.id).trim();
  const path = slug || `event/${id}`;
  return meuBilheteCleanTicketUrl(`${origin}/${path}`);
}