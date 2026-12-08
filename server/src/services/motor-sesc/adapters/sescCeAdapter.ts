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

const UF_CE = 'CE';
const SESC_CE_PROGRAMACAO_LIST =
  'https://www.fecomercio-ce.com.br/sescce/programacao/';

type CeListingCard = {
  href: string;
  title: string;
  teaser: string;
  venueHint: string;
  imageUrl: string;
};

const CE_CITY_RULES: Array<{ pattern: RegExp; city: string }> = [
  { pattern: /iparana|aquiraz|eusébio|eusebio/i, city: 'Aquiraz' },
  { pattern: /crato/i, city: 'Crato' },
  { pattern: /juazeiro/i, city: 'Juazeiro do Norte' },
  { pattern: /sobral/i, city: 'Sobral' },
  { pattern: /iguatu/i, city: 'Iguatu' },
  { pattern: /fortaleza|beira mar|aldeota|messejana/i, city: 'Fortaleza' },
];

function resolveCeCity(blob: string): string {
  for (const rule of CE_CITY_RULES) {
    if (rule.pattern.test(blob)) return rule.city;
  }
  return 'Fortaleza';
}

function externalIdFromCeUrl(href: string): string {
  const numeric = href.match(/\/programacao\/(\d+)\/?$/);
  if (numeric?.[1]) return `${UF_CE}:${numeric[1]}`;
  const slugMatch = href.match(/\/programacao\/([^/]+)\/?$/);
  const slug = slugMatch?.[1] || href;
  return `${UF_CE}:${slug}`;
}

function parseCeScheduleText(
  text: string,
  referenceYear: number
): { date: Date; timeTbd: boolean } | null {
  const normalized = text.replace(/\s+/g, ' ');

  const slash = normalized.match(/(\d{1,2}\/\d{1,2}\/\d{4})/);
  if (slash) {
    const base = parseBrazilianSlashDate(slash[1]!);
    if (base && !Number.isNaN(base.getTime())) {
      const hm =
        parseHmFromText(normalized) ??
        (() => {
          const loose = normalized.match(/\b(\d{1,2})h\b/i);
          return loose
            ? { hour: Number.parseInt(loose[1]!, 10), minute: 0 }
            : null;
        })();
      const when = buildBrazilDate(
        base.getFullYear(),
        base.getMonth() + 1,
        base.getDate(),
        hm
      );
      return { date: when, timeTbd: !hm };
    }
  }

  const dayMonth = normalized.match(/dia\s+(\d{1,2})\s+de\s+([A-Za-zÀ-ú]+)(?:\s+de\s+(\d{4}))?/i);
  if (dayMonth) {
    const year = dayMonth[3] ? Number.parseInt(dayMonth[3], 10) : referenceYear;
    const parsed = parseDayMonthText(`${dayMonth[1]} ${dayMonth[2]}`, year);
    if (parsed) {
      const hm =
        parseHmFromText(normalized) ??
        (() => {
          const loose = normalized.match(/\b(\d{1,2})h\b/i);
          return loose
            ? { hour: Number.parseInt(loose[1]!, 10), minute: 0 }
            : null;
        })();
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

function parseCeListing(html: string): CeListingCard[] {
  const $ = cheerio.load(html);
  const out: CeListingCard[] = [];
  const seen = new Set<string>();

  $('a[href*="/sescce/programacao/"]').each((_i, anchor) => {
    const href = String($(anchor).attr('href') || '').trim();
    if (!href || href.endsWith('/sescce/programacao/')) return;
    if (seen.has(href)) return;
    seen.add(href);

    const item = $(anchor).find('.programation__item').first().length
      ? $(anchor).find('.programation__item').first()
      : $(anchor).closest('.programation__item');

    const title = formatEventTitle(
      (item.find('h2').first().text() || $(anchor).text()).replace(/\s+/g, ' ').trim()
    );
    if (!title || title.length < 4) return;

    const teaser = item.find('p').first().text().replace(/\s+/g, ' ').trim();
    const venueHint = item
      .find('i.fa-location-dot')
      .first()
      .parent()
      .find('p')
      .first()
      .text()
      .replace(/\s+/g, ' ')
      .trim();
    const imageUrl = item.find('img').first().attr('src') || '';

    out.push({ href, title, teaser, venueHint, imageUrl });
  });

  return out;
}

function parseCeDetail(html: string, card: CeListingCard): SescNormalizedEvent | null {
  const $ = cheerio.load(html);
  const ogDescription = $('meta[property="og:description"]').attr('content') || '';
  const bodyText = $('.entry-content, .post-content, article')
    .first()
    .text()
    .replace(/\s+/g, ' ')
    .trim();
  const scheduleBlob = `${ogDescription} ${bodyText} ${card.teaser}`;
  const year = new Date().getFullYear();
  const schedule = parseCeScheduleText(scheduleBlob, year);
  if (!schedule) return null;

  const title =
    formatEventTitle($('h1').first().text().replace(/\s+/g, ' ').trim()) || card.title;
  if (!title) return null;

  const venueFromIcons: string[] = [];
  $('i.fa-location-dot')
    .parent()
    .find('p')
    .each((_i, node) => {
      const label = $(node).text().replace(/\s+/g, ' ').trim();
      if (label && !venueFromIcons.includes(label)) venueFromIcons.push(label);
    });

  const venueName =
    venueFromIcons.find((v) => !/^sesc\s+crato$/i.test(v) && v.length > 4) ||
    card.venueHint ||
    venueFromIcons[0] ||
    'Unidade Sesc Ceará';

  const cityName = resolveCeCity(`${venueName} ${title} ${scheduleBlob}`);
  const imageUrl =
    $('meta[property="og:image"]').attr('content') || card.imageUrl || '';
  const isFree =
    scheduleBlob.toLowerCase().includes('gratuit') ||
    detectSescIsFree('', `${title} ${scheduleBlob}`);

  return {
    externalId: externalIdFromCeUrl(card.href),
    title,
    description: (bodyText || card.teaser || ogDescription || title).slice(0, 4_000),
    date: schedule.date,
    timeTbd: schedule.timeTbd,
    venueName,
    cityName,
    uf: UF_CE,
    address: `${venueName}, ${cityName} - ${UF_CE}`,
    isFree,
    priceText: isFree ? 'Gratuito' : '',
    imageUrl: String(imageUrl).trim(),
    sourceUrl: card.href,
    categoryHints: ['Cultura'],
  };
}

export const sescCeAdapter: SescRegionalAdapter = {
  uf: UF_CE,
  label: 'Sesc Ceará',
  async collectEvents(): Promise<SescNormalizedEvent[]> {
    const window = sescCollectWindow();
    const listingHtml = await sescFetchText(SESC_CE_PROGRAMACAO_LIST);
    const cards = parseCeListing(listingHtml);
    const out: SescNormalizedEvent[] = [];

    for (let index = 0; index < cards.length; index += 1) {
      const card = cards[index]!;
      if (index > 0) await sleepMs(SESC_DETAIL_PAGE_DELAY_MS);
      try {
        const html = await sescFetchText(card.href);
        const mapped = parseCeDetail(html, card);
        if (!mapped) continue;
        if (!isSescEventInCollectRange(mapped.date, window)) continue;
        out.push(mapped);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        console.warn(`[collect:sesc] Sesc CE skip ${card.href}: ${message}`);
      }
    }

    return out;
  },
};