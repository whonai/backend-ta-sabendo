import * as cheerio from 'cheerio';
import { detectSescIsFree } from '../motor-sesc/sescIsFree';
import { parseClickFeiraDetailDateText } from './clickfeiraDateParse';
import { resolveClickFeiraGeoFromLocation } from './clickfeiraLocation';
import {
  absolutizeClickFeiraUrl,
  readClickFeiraWpPostIdFromHtml,
} from './clickfeiraUrl';

const TICKET_HREF =
  /ingresso|ticket|sympla|ingresse|bilheteria|eventim|vendas\.|letsgo|totalacesso|blacktag|wegow/i;

export type ClickFeiraEventDetailPage = {
  wpPostId?: string;
  description: string;
  structuredAttractionText: string;
  schedule?: { date: Date; timeTbd: boolean };
  geo: ReturnType<typeof resolveClickFeiraGeoFromLocation>;
  imageUrl?: string;
  ticketUrl?: string;
  isFree: boolean;
};

function readInfoCardValue($: cheerio.CheerioAPI, label: string): string {
  let value = '';
  $('.evento-detalhe-info-card').each((_, el) => {
    if (value) return;
    const $card = $(el);
    const small = $card.find('small').first().text().replace(/\s+/g, ' ').trim().toLowerCase();
    if (small !== label.toLowerCase()) return;
    value = $card.find('strong').first().text().replace(/\s+/g, ' ').trim();
  });
  return value;
}

function readJsonLdEvent(html: string): Record<string, unknown> | null {
  const match = html.match(
    /<script\s+type=["']application\/ld\+json["']>([\s\S]*?)<\/script>/i
  );
  if (!match?.[1]) return null;
  try {
    const parsed = JSON.parse(match[1]) as { '@graph'?: unknown[] } | Record<string, unknown>;
    if (parsed && typeof parsed === 'object' && Array.isArray(parsed['@graph'])) {
      const eventNode = parsed['@graph'].find(
        (node) =>
          node &&
          typeof node === 'object' &&
          String((node as Record<string, unknown>)['@type'] || '').toLowerCase() === 'event'
      );
      return (eventNode as Record<string, unknown>) ?? null;
    }
    if (String((parsed as Record<string, unknown>)['@type'] || '').toLowerCase() === 'event') {
      return parsed as Record<string, unknown>;
    }
  } catch {
    /* ignore */
  }
  return null;
}

export function parseClickFeiraEventDetailPage(
  html: string,
  context?: { listingDateText?: string; listingLocationText?: string; title?: string }
): ClickFeiraEventDetailPage {
  const $ = cheerio.load(html);
  const wpPostId = readClickFeiraWpPostIdFromHtml(html);

  const dateText =
    readInfoCardValue($, 'Data') || context?.listingDateText?.trim() || '';
  const hourText = readInfoCardValue($, 'Horário') || '';
  const localText =
    readInfoCardValue($, 'Local') || context?.listingLocationText?.trim() || '';

  const schedule =
    parseClickFeiraDetailDateText(dateText, hourText) ??
    (context?.listingDateText
      ? parseClickFeiraDetailDateText(context.listingDateText, hourText)
      : null) ??
    undefined;

  const structuredAttractionText = $('.evento-detalhe-atracoes-box')
    .first()
    .text()
    .replace(/\s+/g, ' ')
    .trim();

  const metaDescription =
    $('meta[name="description"]').attr('content')?.replace(/\s+/g, ' ').trim() || '';
  const descriptionParts = [structuredAttractionText, metaDescription].filter(Boolean);
  const description = [...new Set(descriptionParts)].join('\n\n').slice(0, 4_000);

  let ticketUrl: string | undefined;
  $('main.evento-detalhe-page a[href]').each((_, anchor) => {
    if (ticketUrl) return;
    const href = absolutizeClickFeiraUrl($(anchor).attr('href'));
    if (!href || href.includes('clickfeira.com.br')) return;
    if (TICKET_HREF.test(href)) ticketUrl = href;
  });

  const ogImage = $('meta[property="og:image"]').attr('content')?.trim();
  const hero = $('figure.evento-detalhe-banner img').first().attr('src')?.trim();
  const imageUrl = absolutizeClickFeiraUrl(ogImage) || absolutizeClickFeiraUrl(hero);

  const jsonLd = readJsonLdEvent(html);
  const jsonLocationName =
    jsonLd && typeof jsonLd.location === 'object' && jsonLd.location !== null
      ? String((jsonLd.location as Record<string, unknown>).name || '').trim()
      : '';

  const geo = resolveClickFeiraGeoFromLocation(localText || jsonLocationName);

  const title = context?.title?.trim() || $('h1').first().text().replace(/\s+/g, ' ').trim();
  const isFree = detectSescIsFree(`${description} ${title}`, ticketUrl || '');

  return {
    wpPostId,
    description,
    structuredAttractionText,
    schedule,
    geo,
    imageUrl,
    ticketUrl,
    isFree,
  };
}