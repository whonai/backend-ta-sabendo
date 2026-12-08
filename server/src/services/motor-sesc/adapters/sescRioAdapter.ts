import * as cheerio from 'cheerio';
import { formatEventTitle } from '../formatEventTitle';
import { detectSescIsFree } from '../sescIsFree';
import {
  buildBrazilDate,
  parseBrazilianSlashDate,
  parseDayMonthText,
  parseHmFromText,
} from '../sescDateParse';
import {
  SESC_DETAIL_PAGE_DELAY_MS,
  sescFetchText,
  sleepMs,
} from '../sescHttp';
import type { SescNormalizedEvent, SescRegionalAdapter } from '../types';

const UF_RJ = 'RJ';
const SESC_RJ_RSS = 'https://sescrio.org.br/programacao/?feed=rss2';

type RssItem = {
  id: string;
  title: string;
  link: string;
  description: string;
};

function parseRssItems(xml: string): RssItem[] {
  const $ = cheerio.load(xml, { xmlMode: true });
  const items: RssItem[] = [];
  $('item').each((_i, node) => {
    const link = $(node).find('link').first().text().trim();
    const title = $(node).find('title').first().text().replace(/\s+/g, ' ').trim();
    const guid = $(node).find('guid').first().text().trim();
    const idMatch = guid.match(/[?&]p=(\d+)/) || link.match(/(\d{4,})/);
    const id = idMatch?.[1] || link;
    const description = $(node).find('description').first().text();
    if (!link || !title) return;
    items.push({ id, title, link, description });
  });
  return items;
}

function parseRjDetailSchedule(mainText: string): { date: Date; timeTbd: boolean } | null {
  const year = new Date().getFullYear();
  const slash = mainText.match(/(\d{1,2}\/\d{1,2})\s*[-–]\s*(\d{1,2}:\d{2})/);
  if (slash) {
    const datePart = `${slash[1]}/${year}`;
    const base = parseBrazilianSlashDate(datePart);
    if (base && !Number.isNaN(base.getTime())) {
      const hm = parseHmFromText(slash[2] || '');
      const when = buildBrazilDate(
        base.getFullYear(),
        base.getMonth() + 1,
        base.getDate(),
        hm
      );
      return { date: when, timeTbd: !hm };
    }
  }

  const monthLine = mainText.match(
    /(\d{1,2})\s+(Janeiro|Fevereiro|Março|Abril|Maio|Junho|Julho|Agosto|Setembro|Outubro|Novembro|Dezembro)/i
  );
  if (monthLine) {
    const dayMonth = parseDayMonthText(`${monthLine[1]} ${monthLine[2]}`, year);
    if (dayMonth && !Number.isNaN(dayMonth.getTime())) {
      const hm = parseHmFromText(mainText);
      const when = buildBrazilDate(
        dayMonth.getFullYear(),
        dayMonth.getMonth() + 1,
        dayMonth.getDate(),
        hm
      );
      return { date: when, timeTbd: !hm };
    }
  }

  return null;
}

function parseRjDetail(html: string, item: RssItem): SescNormalizedEvent | null {
  const $ = cheerio.load(html);
  const mainText = $('main').first().text().replace(/\s+/g, ' ').trim();
  const schedule = parseRjDetailSchedule(mainText);
  if (!schedule) return null;

  const title = formatEventTitle(item.title);
  const categoryTags: string[] = [];
  $('main .card-tag, main [class*="tag"]').each((_i, el) => {
    const label = $(el).text().replace(/\s+/g, ' ').trim();
    if (label) categoryTags.push(label);
  });

  const unitMatch = mainText.match(/Unidades\s+gratuito\s+([^0-9]{3,80}?)(?:\d{1,2}\s+Dezembro|\d{1,2}\/)/i);
  const venueName = (unitMatch?.[1] || 'Unidade Sesc RJ').replace(/\s+/g, ' ').trim();

  const description = cheerio.load(item.description).text().replace(/\s+/g, ' ').trim() || title;
  const imageUrl =
    $('meta[property="og:image"]').attr('content') ||
    $('meta[name="twitter:image"]').attr('content') ||
    '';

  const cityName = /nogueira|tijuca|centro|copacabana|barra/i.test(venueName)
    ? 'Rio de Janeiro'
    : 'Rio de Janeiro';

  const priceHint = mainText.toLowerCase();
  const isFree =
    priceHint.includes('gratuito') || detectSescIsFree('', `${title} ${mainText}`);

  return {
    externalId: `${UF_RJ}:${item.id}`,
    title,
    description: description.slice(0, 4_000),
    date: schedule.date,
    timeTbd: schedule.timeTbd,
    venueName,
    cityName,
    uf: UF_RJ,
    address: `${venueName}, ${cityName} - ${UF_RJ}`,
    isFree,
    priceText: isFree ? 'Gratuito' : '',
    imageUrl: String(imageUrl).trim(),
    sourceUrl: item.link,
    categoryHints: categoryTags,
  };
}

export const sescRioAdapter: SescRegionalAdapter = {
  uf: UF_RJ,
  label: 'Sesc Rio',
  async collectEvents(): Promise<SescNormalizedEvent[]> {
    const xml = await sescFetchText(SESC_RJ_RSS, {
      headers: { Accept: 'application/rss+xml, application/xml, text/xml' },
    });
    const items = parseRssItems(xml).slice(0, 80);
    const out: SescNormalizedEvent[] = [];

    for (let index = 0; index < items.length; index += 1) {
      const item = items[index]!;
      if (index > 0) {
        await sleepMs(SESC_DETAIL_PAGE_DELAY_MS);
      }
      try {
        const html = await sescFetchText(item.link);
        const mapped = parseRjDetail(html, item);
        if (mapped) out.push(mapped);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        console.warn(`[collect:sesc] Sesc RJ skip ${item.link}: ${message}`);
      }
    }

    return out;
  },
};