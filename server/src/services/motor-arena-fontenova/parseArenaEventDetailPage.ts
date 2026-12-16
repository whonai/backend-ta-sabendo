import * as cheerio from 'cheerio';
import { parseArenaDetailScheduleFromHtmlText } from './arenaFontenovaDateParse';

export type ArenaFontenovaDetailPage = {
  description: string;
  schedule?: { date: Date; timeTbd: boolean };
  ticketUrl?: string;
  imageUrl?: string;
};

function absolutizeUrl(href: string | undefined): string | undefined {
  const trimmed = href?.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith('http')) return trimmed;
  return `https://www.arenafontenova.com.br${trimmed.startsWith('/') ? '' : '/'}${trimmed}`;
}

function stripHtmlToText(html: string): string {
  return cheerio.load(html).text().replace(/\s+/g, ' ').trim();
}

export function parseArenaEventDetailPage(html: string): ArenaFontenovaDetailPage {
  const $ = cheerio.load(html);

  const paragraphs: string[] = [];
  $('.elementor-widget-text-editor p').each((_, el) => {
    const text = stripHtmlToText($(el).html() || '');
    if (text) paragraphs.push(text);
  });

  const description = paragraphs.join('\n\n').trim().slice(0, 4_000);

  let schedule: { date: Date; timeTbd: boolean } | undefined;
  for (const block of paragraphs) {
    if (!/data:/i.test(block)) continue;
    const parsed = parseArenaDetailScheduleFromHtmlText(block);
    if (parsed) {
      schedule = parsed;
      break;
    }
  }

  let ticketUrl: string | undefined;
  $('a.elementor-button-link[href]').each((_, anchor) => {
    if (ticketUrl) return;
    const $a = $(anchor);
    const label = $a.find('.elementor-button-text').text().replace(/\s+/g, ' ').trim().toLowerCase();
    const href = absolutizeUrl($a.attr('href'));
    if (!href) return;
    if (
      label.includes('comprar') ||
      $a.attr('target') === '_blank' ||
      /eventim|ingresso|feverup|ticketmaster|bilheteria/i.test(href)
    ) {
      ticketUrl = href;
    }
  });

  const ogImage = $('meta[property="og:image"]').attr('content')?.trim();
  const hero = $('.jet-listing-dynamic-image__img, .wp-post-image').first().attr('src')?.trim();
  const imageUrl = ogImage || hero;

  return { description, schedule, ticketUrl, imageUrl };
}