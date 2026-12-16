import * as cheerio from 'cheerio';
import type { ArenaFontenovaListingCard } from './types';

function absolutizeUrl(href: string | undefined): string | undefined {
  const trimmed = href?.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith('http')) return trimmed;
  return `https://www.arenafontenova.com.br${trimmed.startsWith('/') ? '' : '/'}${trimmed}`;
}

function buttonText($el: cheerio.Cheerio<cheerio.Element>): string {
  return $el.find('.elementor-button-text').text().replace(/\s+/g, ' ').trim().toLowerCase();
}

export function parseArenaAgendaListingPage(html: string): ArenaFontenovaListingCard[] {
  const $ = cheerio.load(html);
  const cards: ArenaFontenovaListingCard[] = [];

  $('.jet-listing-grid__item').each((_, el) => {
    const $item = $(el);
    const postId = $item.attr('data-post-id')?.trim();
    if (!postId) return;

    const fieldNodes = $item.find('.jet-listing-dynamic-field__content');
    const scheduleLine = fieldNodes.eq(0).text().replace(/\s+/g, ' ').trim();
    const title = fieldNodes.eq(1).text().replace(/\s+/g, ' ').trim();
    if (!title) return;

    const img = $item.find('.jet-listing-dynamic-image__img').first();
    const imageUrl = img.attr('src')?.trim() || img.attr('data-src')?.trim();

    let sourceUrl: string | undefined;
    let ticketUrl: string | undefined;

    $item.find('a.elementor-button-link[href]').each((__, anchor) => {
      const $a = $(anchor);
      const href = absolutizeUrl($a.attr('href'));
      if (!href) return;
      const label = buttonText($a);
      if (!sourceUrl && (label.includes('detalhe') || href.includes('/agenda/'))) {
        sourceUrl = href;
      }
      if (
        !ticketUrl &&
        (label.includes('comprar') || $a.attr('target') === '_blank')
      ) {
        ticketUrl = href;
      }
    });

    if (!sourceUrl) {
      const fallback = $item.find('a[href*="/agenda/"]').first().attr('href');
      sourceUrl = absolutizeUrl(fallback);
    }

    if (!sourceUrl) return;

    cards.push({
      postId,
      title,
      scheduleLine,
      imageUrl,
      sourceUrl,
      ticketUrl,
    });
  });

  return cards;
}