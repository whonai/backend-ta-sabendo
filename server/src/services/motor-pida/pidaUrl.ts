import { PIDA_SITE_ORIGIN } from './pidaConstants';

export function absolutizePidaUrl(href: string | undefined): string | undefined {
  const trimmed = href?.trim();
  if (!trimmed || trimmed.startsWith('javascript:')) return undefined;
  if (trimmed.startsWith('http')) return trimmed;
  return `${PIDA_SITE_ORIGIN}${trimmed.startsWith('/') ? '' : '/'}${trimmed}`;
}

/** Slug estável a partir de `https://www.pida.com.br/evento/meu-evento`. */
export function pidaExternalIdFromEventUrl(eventUrl: string): string {
  const normalized = eventUrl.trim();
  try {
    const path = new URL(normalized).pathname.replace(/\/$/, '');
    const slug = path.split('/').filter(Boolean).pop() ?? '';
    if (slug) return slug;
  } catch {
    /* fallback abaixo */
  }
  return normalized.replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 120);
}