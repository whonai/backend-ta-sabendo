import * as cheerio from 'cheerio';
import { formatEventTitle } from '../formatEventTitle';
import { detectSescIsFree } from '../sescIsFree';
import {
  buildBrazilDate,
  parseBrazilianSlashDate,
  parseDayMonthText,
  parseHmFromText,
} from '../sescDateParse';
import { isSescEventInCollectRange, sescCollectWindow } from '../sescIngestWindow';
import {
  SESC_DETAIL_PAGE_DELAY_MS,
  sescFetchText,
  sleepMs,
} from '../sescHttp';
import type { SescNormalizedEvent, SescRegionalAdapter } from '../types';

const UF_PE = 'PE';
const SESC_PE_RSS = 'https://sescpe.org.br/feed/';

type RssItem = {
  id: string;
  title: string;
  link: string;
  description: string;
  categories: string[];
  pubDate: Date | null;
};

const PE_SKIP_CATEGORY = /^(notícias|noticias|institucional|saúde|saude)$/i;

const PE_CITY_RULES: Array<{ pattern: RegExp; city: string }> = [
  { pattern: /garanhuns/i, city: 'Garanhuns' },
  { pattern: /caruaru/i, city: 'Caruaru' },
  { pattern: /petrolina/i, city: 'Petrolina' },
  { pattern: /arcoverde/i, city: 'Arcoverde' },
  { pattern: /belo jardim/i, city: 'Belo Jardim' },
  { pattern: /são lourenço|sao lourenco/i, city: 'São Lourenço da Mata' },
  { pattern: /olinda/i, city: 'Olinda' },
  { pattern: /jaboatão|jaboatao|boavista|boa viagem|recife|centro/i, city: 'Recife' },
];

function parseRssPubDate(raw: string): Date | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const dt = new Date(trimmed);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

function parseRssItems(xml: string): RssItem[] {
  const $ = cheerio.load(xml, { xmlMode: true });
  const items: RssItem[] = [];
  $('item').each((_i, node) => {
    const link = $(node).find('link').first().text().trim();
    const title = $(node).find('title').first().text().replace(/\s+/g, ' ').trim();
    const guid = $(node).find('guid').first().text().trim();
    const idMatch = guid.match(/[?&]p=(\d+)/) || link.match(/\?p=(\d+)/);
    const id = idMatch?.[1] || link;
    const description = $(node).find('description').first().text();
    const pubDate = parseRssPubDate($(node).find('pubDate').first().text());
    const categories: string[] = [];
    $(node)
      .find('category')
      .each((_j, catNode) => {
        const label = $(catNode).text().replace(/\s+/g, ' ').trim();
        if (label) categories.push(label);
      });
    if (!link || !title) return;
    items.push({ id, title, link, description, categories, pubDate });
  });
  return items;
}

function resolvePeCity(hint: string, categories: string[]): string {
  const blob = `${hint} ${categories.join(' ')}`;
  for (const rule of PE_CITY_RULES) {
    if (rule.pattern.test(blob)) return rule.city;
  }
  return 'Recife';
}

function resolvePeVenue(categories: string[], cityName: string): string {
  const unit = categories.find((c) => /sesc|centro cultural|cpc/i.test(c) && !PE_SKIP_CATEGORY.test(c));
  if (unit) return unit.replace(/\s+/g, ' ').trim();
  return `Unidade Sesc ${cityName}`;
}

function yearFromPub(pubDate: Date | null): number {
  return pubDate?.getFullYear() ?? new Date().getFullYear();
}

function parsePeHm(raw: string): { hour: number; minute: number } | null {
  const strict = parseHmFromText(raw);
  if (strict) return strict;
  const loose = raw.match(/\b(?:às|as|partir das)\s*(\d{1,2})h\b/i) ?? raw.match(/\b(\d{1,2})h\b/i);
  if (!loose) return null;
  return { hour: Number.parseInt(loose[1]!, 10), minute: 0 };
}

function monthFromPub(pubDate: Date | null): number {
  return (pubDate?.getMonth() ?? new Date().getMonth()) + 1;
}

/** Extrai data/hora de releases do portal PE (og:description + corpo). */
export function parsePeNewsEventSchedule(
  text: string,
  pubDate: Date | null
): { date: Date; timeTbd: boolean } | null {
  const normalized = text.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ');
  const refYear = yearFromPub(pubDate);

  const slashShort = normalized.match(/\((\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?\)/);
  if (slashShort) {
    const day = Number.parseInt(slashShort[1]!, 10);
    const month = Number.parseInt(slashShort[2]!, 10);
    const year = slashShort[3] ? Number.parseInt(slashShort[3], 10) : refYear;
    const hm = parsePeHm(normalized);
    const when = buildBrazilDate(year, month, day, hm);
    if (!Number.isNaN(when.getTime())) return { date: when, timeTbd: !hm };
  }

  const slashFull = normalized.match(/(\d{1,2}\/\d{1,2}\/\d{4})/);
  if (slashFull) {
    const base = parseBrazilianSlashDate(slashFull[1]!);
    if (base && !Number.isNaN(base.getTime())) {
      const hm = parsePeHm(normalized);
      const when = buildBrazilDate(
        base.getFullYear(),
        base.getMonth() + 1,
        base.getDate(),
        hm
      );
      return { date: when, timeTbd: !hm };
    }
  }

  const between = normalized.match(
    /entre\s+os\s+dias\s+(\d{1,2})\s+e\s+\d{1,2}\s+de\s+([A-Za-zÀ-ú]+)/i
  );
  if (between) {
    const day = Number.parseInt(between[1]!, 10);
    const monthText = between[2]!;
    const monthBase = parseDayMonthText(`1 ${monthText}`, refYear);
    if (monthBase) {
      const hm = parsePeHm(normalized);
      const when = buildBrazilDate(
        monthBase.getFullYear(),
        monthBase.getMonth() + 1,
        day,
        hm
      );
      if (!Number.isNaN(when.getTime())) return { date: when, timeTbd: !hm };
    }
  }

  const parenDay = normalized.match(/\((\d{1,2})\)/);
  if (parenDay && pubDate) {
    const day = Number.parseInt(parenDay[1]!, 10);
    const hm = parsePeHm(normalized);
    const when = buildBrazilDate(pubDate.getFullYear(), monthFromPub(pubDate), day, hm);
    if (!Number.isNaN(when.getTime())) return { date: when, timeTbd: !hm };
  }

  const dayMonthYear = normalized.match(/(\d{1,2})\s+de\s+([A-Za-zÀ-ú]+)\s+de\s+(\d{4})/i);
  if (dayMonthYear) {
    const parsed = parseDayMonthText(
      `${dayMonthYear[1]} ${dayMonthYear[2]}`,
      Number.parseInt(dayMonthYear[3]!, 10)
    );
    if (parsed) {
      const hm = parsePeHm(normalized);
      const when = buildBrazilDate(
        parsed.getFullYear(),
        parsed.getMonth() + 1,
        parsed.getDate(),
        hm
      );
      return { date: when, timeTbd: !hm };
    }
  }

  return null;
}

function shouldIngestPeItem(item: RssItem): boolean {
  if (item.categories.length === 0) return true;
  const meaningful = item.categories.filter((c) => !PE_SKIP_CATEGORY.test(c));
  return meaningful.length > 0;
}

function parsePeDetail(html: string, item: RssItem): SescNormalizedEvent | null {
  const $ = cheerio.load(html);
  const ogDescription =
    $('meta[property="og:description"]').attr('content') ||
    $('meta[name="description"]').attr('content') ||
    '';
  const bodyText = $('.entry-content, .post-content, article')
    .first()
    .text()
    .replace(/\s+/g, ' ')
    .trim();
  const scheduleText = `${ogDescription} ${bodyText}`;
  const schedule = parsePeNewsEventSchedule(scheduleText, item.pubDate);
  if (!schedule) return null;

  const title = formatEventTitle(item.title);
  if (!title) return null;

  const cityName = resolvePeCity(`${title} ${scheduleText} ${item.categories.join(' ')}`, item.categories);
  const venueName = resolvePeVenue(item.categories, cityName);
  const description =
    cheerio.load(item.description).text().replace(/\s+/g, ' ').trim() ||
    ogDescription ||
    title;
  const imageUrl =
    $('meta[property="og:image"]').attr('content') ||
    $('meta[name="twitter:image"]').attr('content') ||
    '';
  const hints = item.categories.filter((c) => !PE_SKIP_CATEGORY.test(c));
  const isFree =
    scheduleText.toLowerCase().includes('gratuit') ||
    detectSescIsFree('', `${title} ${scheduleText}`);

  return {
    externalId: `${UF_PE}:${item.id}`,
    title,
    description: description.slice(0, 4_000),
    date: schedule.date,
    timeTbd: schedule.timeTbd,
    venueName,
    cityName,
    uf: UF_PE,
    address: `${venueName}, ${cityName} - ${UF_PE}`,
    isFree,
    priceText: isFree ? 'Gratuito' : '',
    imageUrl: String(imageUrl).trim(),
    sourceUrl: item.link,
    categoryHints: hints,
  };
}

export const sescPeAdapter: SescRegionalAdapter = {
  uf: UF_PE,
  label: 'Sesc Pernambuco',
  async collectEvents(): Promise<SescNormalizedEvent[]> {
    const window = sescCollectWindow();
    const xml = await sescFetchText(SESC_PE_RSS, {
      headers: { Accept: 'application/rss+xml, application/xml, text/xml' },
    });
    const items = parseRssItems(xml).filter(shouldIngestPeItem).slice(0, 80);
    const out: SescNormalizedEvent[] = [];

    for (let index = 0; index < items.length; index += 1) {
      const item = items[index]!;
      if (index > 0) await sleepMs(SESC_DETAIL_PAGE_DELAY_MS);
      try {
        const html = await sescFetchText(item.link);
        const mapped = parsePeDetail(html, item);
        if (!mapped) continue;
        if (!isSescEventInCollectRange(mapped.date, window)) continue;
        out.push(mapped);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        console.warn(`[collect:sesc] Sesc PE skip ${item.link}: ${message}`);
      }
    }

    return out;
  },
};