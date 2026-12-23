import * as cheerio from 'cheerio';
import type { Element } from 'domhandler';
import { stripPidaViewsSuffix } from './pidaLocationText';
import { absolutizePidaUrl, pidaExternalIdFromEventUrl } from './pidaUrl';
import type { PidaListingCard } from './types';

function resolveCardEventUrl($figure: cheerio.Cheerio<Element>, $: cheerio.CheerioAPI): string | undefined {
  const fromShare = $figure.find('a.share[data-rel-url]').attr('data-rel-url')?.trim();
  if (fromShare) return absolutizePidaUrl(fromShare);

  let fromContent: string | undefined;
  $figure.find('a[href]').each((_, anchor) => {
    if (fromContent) return;
    const absolute = absolutizePidaUrl($(anchor).attr('href'));
    if (absolute?.includes('/evento/')) {
      fromContent = absolute;
    }
  });

  return fromContent;
}

export function parsePidaEventosListingPage(html: string): PidaListingCard[] {
  const $ = cheerio.load(html);
  const cards: PidaListingCard[] = [];

  $('figure.eventos').each((_, el) => {
    const $figure = $(el);
    const title = $figure.find('h2').first().text().replace(/\s+/g, ' ').trim();
    if (!title) return;

    const sourceUrl = resolveCardEventUrl($figure, $);
    if (!sourceUrl) return;

    const dateToken = $figure.find('span.data').first().text().replace(/\s+/g, '').trim();
    const locationRaw = $figure.find('figcaption .detalhes').first().text().replace(/\s+/g, ' ').trim();
    const locationText = stripPidaViewsSuffix(locationRaw);

    const img = $figure.find('img').first();
    const imageUrl =
      absolutizePidaUrl(img.attr('data-rel-image')?.trim()) ||
      absolutizePidaUrl(img.attr('src')?.trim());

    const externalId = pidaExternalIdFromEventUrl(sourceUrl);
    if (!externalId) return;

    cards.push({
      externalId,
      title,
      locationText,
      dateToken,
      imageUrl,
      sourceUrl,
    });
  });

  return cards;
}