import * as cheerio from 'cheerio';
import {
  absolutizeClickFeiraUrl,
  clickFeiraExternalIdFromSlug,
  clickFeiraSlugFromEventUrl,
  isClickFeiraEventListingHref,
} from './clickfeiraUrl';
import type { ClickFeiraListingCard } from './types';

export type ClickFeiraListingParseResult = {
  cards: ClickFeiraListingCard[];
  hasNextPage: boolean;
};

export function parseClickFeiraListingPage(html: string): ClickFeiraListingParseResult {
  const $ = cheerio.load(html);
  const cards: ClickFeiraListingCard[] = [];

  $('article.agenda-card').each((_, el) => {
    const $card = $(el);
    const href = $card.find('a.agenda-card-link').first().attr('href')?.trim();
    if (!href || !isClickFeiraEventListingHref(href)) return;

    const sourceUrl = absolutizeClickFeiraUrl(href);
    if (!sourceUrl) return;

    const slug = clickFeiraSlugFromEventUrl(sourceUrl);
    if (!slug) return;

    const title = $card.find('h2').first().text().replace(/\s+/g, ' ').trim();
    if (!title) return;

    const locationText = $card
      .find('.agenda-card-local span')
      .first()
      .text()
      .replace(/\s+/g, ' ')
      .trim();
    const dateText = $card
      .find('.agenda-card-data-text span')
      .first()
      .text()
      .replace(/\s+/g, ' ')
      .trim();

    const img = $card.find('.agenda-card-imagem img').first();
    const imageUrl =
      absolutizeClickFeiraUrl(img.attr('src')?.trim()) ||
      absolutizeClickFeiraUrl(img.attr('data-src')?.trim());

    const isBateVolta =
      $card.find('.agenda-card-batevolta').length > 0 ||
      /\bbate[\s-]?volta\b/i.test($card.find('.agenda-card-batevolta span').text());

    cards.push({
      slugExternalId: clickFeiraExternalIdFromSlug(slug),
      title,
      locationText,
      dateText,
      imageUrl,
      sourceUrl,
      isBateVolta,
    });
  });

  const hasNextPage = $('nav.agenda-paginacao a.next.page-numbers').length > 0;

  return { cards, hasNextPage };
}