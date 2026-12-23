import * as cheerio from 'cheerio';
import {
  absolutizeBilheteriaDigitalUrl,
  bilheteriaDigitalExternalIdFromSlug,
  bilheteriaDigitalSlugFromPath,
  isBilheteriaDigitalEventPath,
} from './bilheteriaDigitalUrl';
import type { BilheteriaDigitalListingCard } from './types';

function readListingDateText($card: cheerio.Cheerio<cheerio.AnyNode>): string {
  return $card.find('p.data-evento-thumb').first().text().replace(/\s+/g, ' ').trim();
}

export function parseBilheteriaDigitalListingPage(
  html: string,
  stateUf: string
): BilheteriaDigitalListingCard[] {
  const $ = cheerio.load(html);
  const cards: BilheteriaDigitalListingCard[] = [];

  $('li.box-li-evento').each((_, el) => {
    const $li = $(el);
    const href = $li.find('a[href]').first().attr('href')?.trim();
    if (!href || !isBilheteriaDigitalEventPath(href)) return;

    const slug = bilheteriaDigitalSlugFromPath(href);
    if (!slug) return;

    const sourceUrl = absolutizeBilheteriaDigitalUrl(href);
    if (!sourceUrl) return;

    const title = $li.find('p.titulo-evento-thumb').first().text().replace(/\s+/g, ' ').trim();
    if (!title) return;

    const dateText = readListingDateText($li);
    const cityLine = $li.find('.cidade-box-evento').first().text().replace(/\s+/g, ' ').trim();
    const venuePreview = $li.find('.local-box-evento').first().text().replace(/\s+/g, ' ').trim();

    const img = $li.find('img').first();
    const imageUrl =
      absolutizeBilheteriaDigitalUrl(img.attr('data-src')?.trim()) ||
      absolutizeBilheteriaDigitalUrl(img.attr('src')?.trim());

    cards.push({
      slugExternalId: bilheteriaDigitalExternalIdFromSlug(slug),
      title,
      cityLine,
      venuePreview,
      dateText,
      imageUrl,
      sourceUrl,
      stateUf: stateUf.toUpperCase(),
    });
  });

  return cards;
}