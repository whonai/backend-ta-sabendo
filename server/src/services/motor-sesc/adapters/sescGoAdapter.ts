import * as cheerio from 'cheerio';
import { formatEventTitle } from '../formatEventTitle';
import { detectSescIsFree } from '../sescIsFree';
import {
  buildBrazilDate,
  parseBrazilianSlashDate,
  parseDayMonthText,
  parseHmFromText,
  stripHtmlToText,
} from '../sescDateParse';
import { isSescEventInCollectRange, sescCollectWindow } from '../sescIngestWindow';
import {
  SESC_DETAIL_PAGE_DELAY_MS,
  sescFetchJson,
  sescFetchText,
  sleepMs,
} from '../sescHttp';
import type { SescNormalizedEvent, SescRegionalAdapter } from '../types';

const UF_GO = 'GO';
const SESC_GO_EVENTOS_API = 'https://www.sescgo.com.br/wp-json/wp/v2/eventos';
const SESC_GO_SITE = 'https://www.sescgo.com.br';

type GoEventoRow = {
  id: number;
  slug: string;
  link: string;
  title?: { rendered?: string };
  content?: { rendered?: string };
  featured_media?: number;
};

const GO_CITY_RULES: Array<{ pattern: RegExp; city: string }> = [
  { pattern: /pirenópolis|pirenopolis/i, city: 'Pirenópolis' },
  { pattern: /caldas novas/i, city: 'Caldas Novas' },
  { pattern: /anápolis|anapolis/i, city: 'Anápolis' },
  { pattern: /aparecida de goiânia|aparecida de goiania/i, city: 'Aparecida de Goiânia' },
  { pattern: /rio verde/i, city: 'Rio Verde' },
  { pattern: /jataí|jatai/i, city: 'Jataí' },
  { pattern: /luziânia|luziania/i, city: 'Luziânia' },
  { pattern: /goiânia|goiania|bueno|marista|faísa|faisa/i, city: 'Goiânia' },
];

function resolveGoCity(blob: string): string {
  for (const rule of GO_CITY_RULES) {
    if (rule.pattern.test(blob)) return rule.city;
  }
  return 'Goiânia';
}

function resolveGoVenue(blob: string, cityName: string): string {
  const theater = blob.match(/theatro [^,.]+/i)?.[0];
  if (theater) return formatEventTitle(theater);
  const unit = blob.match(/unidade sesc [^,.]+/i)?.[0];
  if (unit) return formatEventTitle(unit);
  return `Unidade Sesc ${cityName}`;
}

function parseGoScheduleText(
  text: string,
  referenceYear: number
): { date: Date; timeTbd: boolean } | null {
  const normalized = text.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ');

  const slashWithHm = normalized.match(
    /(\d{1,2}\/\d{1,2}\/\d{4})(?:[^0-9]{0,20}(?:às|as)?\s*(\d{1,2})h(?:\s*(\d{2}))?)?/i
  );
  if (slashWithHm) {
    const base = parseBrazilianSlashDate(slashWithHm[1]!);
    if (base) {
      const hm = slashWithHm[2]
        ? {
            hour: Number.parseInt(slashWithHm[2], 10),
            minute: slashWithHm[3] ? Number.parseInt(slashWithHm[3], 10) : 0,
          }
        : parseHmFromText(normalized);
      const when = buildBrazilDate(
        base.getFullYear(),
        base.getMonth() + 1,
        base.getDate(),
        hm
      );
      if (!Number.isNaN(when.getTime())) return { date: when, timeTbd: !hm };
    }
  }

  const dayMonth = normalized.match(
    /(?:dias?|dia)\s+(\d{1,2})(?:\s+e\s+\d{1,2})?\s+de\s+([A-Za-zÀ-ú]+)(?:\s+de\s+(\d{4}))?/i
  );
  if (dayMonth) {
    const year = dayMonth[3] ? Number.parseInt(dayMonth[3], 10) : referenceYear;
    const parsed = parseDayMonthText(`${dayMonth[1]} ${dayMonth[2]}`, year);
    if (parsed) {
      const hm = parseHmFromText(normalized);
      const when = buildBrazilDate(
        parsed.getFullYear(),
        parsed.getMonth() + 1,
        parsed.getDate(),
        hm
      );
      if (!Number.isNaN(when.getTime())) return { date: when, timeTbd: !hm };
    }
  }

  return null;
}

async function fetchGoMediaUrl(mediaId: number): Promise<string> {
  if (!mediaId) return '';
  try {
    const media = await sescFetchJson<{ source_url?: string }>(
      `${SESC_GO_SITE}/wp-json/wp/v2/media/${mediaId}?_fields=source_url`
    );
    return String(media.source_url || '').trim();
  } catch {
    return '';
  }
}

async function fetchGoEventsPage(page: number): Promise<GoEventoRow[]> {
  const qs = new URLSearchParams({
    per_page: '30',
    page: String(page),
    orderby: 'date',
    order: 'desc',
    _fields: 'id,slug,link,title,content,featured_media',
  });
  return sescFetchJson<GoEventoRow[]>(`${SESC_GO_EVENTOS_API}?${qs.toString()}`);
}

function mapGoRow(row: GoEventoRow, imageUrl: string): SescNormalizedEvent | null {
  const title = formatEventTitle(String(row.title?.rendered || '').replace(/<[^>]+>/g, ' '));
  if (!title) return null;
  const html = String(row.content?.rendered || '');
  const plain = stripHtmlToText(html);
  const year = new Date().getFullYear();
  const schedule = parseGoScheduleText(plain, year);
  if (!schedule) return null;

  const cityName = resolveGoCity(`${title} ${plain}`);
  const venueName = resolveGoVenue(plain, cityName);
  const isFree =
    plain.toLowerCase().includes('gratuit') || detectSescIsFree('', `${title} ${plain}`);

  return {
    externalId: `${UF_GO}:${row.id}`,
    title,
    description: plain.slice(0, 4_000) || title,
    date: schedule.date,
    timeTbd: schedule.timeTbd,
    venueName,
    cityName,
    uf: UF_GO,
    address: `${venueName}, ${cityName} - ${UF_GO}`,
    isFree,
    priceText: isFree ? 'Gratuito' : '',
    imageUrl,
    sourceUrl: row.link.startsWith('http') ? row.link : `${SESC_GO_SITE}${row.link}`,
    categoryHints: ['Cultura'],
  };
}

export const sescGoAdapter: SescRegionalAdapter = {
  uf: UF_GO,
  label: 'Sesc Goiás',
  async collectEvents(): Promise<SescNormalizedEvent[]> {
    const window = sescCollectWindow();
    const out: SescNormalizedEvent[] = [];

    for (let page = 1; page <= 8; page += 1) {
      let rows: GoEventoRow[] = [];
      try {
        rows = await fetchGoEventsPage(page);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        if (message.includes('HTTP 400')) break;
        throw err;
      }
      if (rows.length === 0) break;

      for (let index = 0; index < rows.length; index += 1) {
        const row = rows[index]!;
        if (index > 0) await sleepMs(SESC_DETAIL_PAGE_DELAY_MS);
        let imageUrl = '';
        if (row.featured_media) {
          imageUrl = await fetchGoMediaUrl(row.featured_media);
        }
        if (!imageUrl && row.link) {
          try {
            const html = await sescFetchText(row.link);
            const $ = cheerio.load(html);
            imageUrl =
              $('meta[property="og:image"]').attr('content') ||
              $('meta[name="twitter:image"]').attr('content') ||
              '';
          } catch {
            imageUrl = '';
          }
        }
        const mapped = mapGoRow(row, String(imageUrl).trim());
        if (!mapped) continue;
        if (!isSescEventInCollectRange(mapped.date, window)) continue;
        out.push(mapped);
      }
    }

    return out;
  },
};