import * as cheerio from 'cheerio';
import { formatEventTitle } from '../motor-sesc/formatEventTitle';
import { MEUBILHETE_SITE_ORIGIN } from './meuBilheteConstants';
import { meuBilheteCleanTicketUrl } from './meuBilheteUrl';
import type { MeuBilheteListingCard } from './types';

const MEUBILHETE_EXCLUDED_PATH_PREFIXES = [
  '/login',
  '/cadastro',
  '/faq',
  '/termos',
  '/privacidade',
  '/meus-ingressos',
  '/api',
  '/assets',
  '/static',
  '/_nuxt',
  '/carrinho',
  '/checkout',
  '/busca',
  '/pesquisa',
];

export type MeuBilheteDomEventLink = {
  slug: string;
  url: string;
  title: string;
};

export function isMeuBilheteExcludedListingPath(pathname: string): boolean {
  const normalized = pathname.toLowerCase().replace(/\/$/, '') || '/';
  for (const prefix of MEUBILHETE_EXCLUDED_PATH_PREFIXES) {
    const p = prefix.toLowerCase();
    if (normalized === p || normalized.startsWith(`${p}/`)) return true;
  }
  return false;
}

/** Slug único na raiz — padrão de URL pública de evento no Meu Bilhete. */
export function isMeuBilheteLikelyEventListingPath(pathname: string): boolean {
  const normalized = pathname.replace(/\/$/, '') || '/';
  if (normalized === '/' || isMeuBilheteExcludedListingPath(normalized)) return false;
  const segments = normalized.split('/').filter(Boolean);
  if (segments.length !== 1) return false;
  const slug = segments[0]!;
  return /^[a-z0-9][a-z0-9-]*$/i.test(slug);
}

function resolveDomLinkHref(href: string, siteOrigin: string): string | null {
  const trimmed = href.trim();
  if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('javascript:')) return null;
  try {
    const url = new URL(trimmed, siteOrigin);
    if (url.origin !== new URL(siteOrigin).origin) return null;
    return meuBilheteCleanTicketUrl(url.toString());
  } catch {
    return null;
  }
}

export function extractMeuBilheteEventLinksFromHtml(
  html: string,
  siteOrigin: string = MEUBILHETE_SITE_ORIGIN
): MeuBilheteDomEventLink[] {
  const $ = cheerio.load(html);
  const bySlug = new Map<string, MeuBilheteDomEventLink>();

  $('a[href]').each((_idx, element) => {
    const href = $(element).attr('href') ?? '';
    const absolute = resolveDomLinkHref(href, siteOrigin);
    if (!absolute) return;

    let pathname: string;
    try {
      pathname = new URL(absolute).pathname;
    } catch {
      return;
    }
    if (!isMeuBilheteLikelyEventListingPath(pathname)) return;

    const slug = pathname.replace(/^\//, '').replace(/\/$/, '').toLowerCase();
    if (!slug || bySlug.has(slug)) return;

    const text = $(element).text().replace(/\s+/g, ' ').trim();
    const title = text ? formatEventTitle(text) : formatEventTitle(slug.replace(/-/g, ' '));
    bySlug.set(slug, { slug, url: absolute, title });
  });

  return [...bySlug.values()];
}

export function meuBilheteListingCardFromDomLink(
  link: MeuBilheteDomEventLink,
  _siteOrigin: string = MEUBILHETE_SITE_ORIGIN
): MeuBilheteListingCard {
  return {
    externalId: link.slug,
    eventId: link.slug,
    slug: link.slug,
    title: link.title,
    sourceUrl: link.url,
  };
}