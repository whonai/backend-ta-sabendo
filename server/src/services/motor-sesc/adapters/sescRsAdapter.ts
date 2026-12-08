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
  sescFetchJson,
  sescFetchText,
  sleepMs,
} from '../sescHttp';
import type { SescNormalizedEvent, SescRegionalAdapter } from '../types';

const UF_RS = 'RS';
const SESC_RS_NOTICIAS_API = 'https://www.sesc-rs.com.br/wp-json/sesc/v1/noticias';

type RsNoticiaCategory = { id: number; slug: string; name: string };
type RsNoticiaItem = {
  id: number;
  title: string;
  link: string;
  date?: string;
  resumo?: string;
  thumbnail?: string;
  categories?: RsNoticiaCategory[];
};

type RsNoticiaPage = {
  page: number;
  per_page: number;
  items: RsNoticiaItem[];
};

const RS_EVENT_CATEGORY_SLUGS = new Set([
  'cultura',
  'musica',
  'esporte',
  'lazer',
  'teatro',
  'cinema',
  'danca',
  'literatura',
]);

const RS_CITY_RULES: Array<{ pattern: RegExp; city: string }> = [
  { pattern: /porto alegre/i, city: 'Porto Alegre' },
  { pattern: /caxias do sul/i, city: 'Caxias do Sul' },
  { pattern: /pelotas/i, city: 'Pelotas' },
  { pattern: /santa maria/i, city: 'Santa Maria' },
  { pattern: /canoas/i, city: 'Canoas' },
  { pattern: /passo fundo/i, city: 'Passo Fundo' },
  { pattern: /santa cruz do sul/i, city: 'Santa Cruz do Sul' },
  { pattern: /novo hamburgo/i, city: 'Novo Hamburgo' },
  { pattern: /são leopoldo|sao leopoldo/i, city: 'São Leopoldo' },
  { pattern: /bagé|bage/i, city: 'Bagé' },
  { pattern: /uruguaiana/i, city: 'Uruguaiana' },
  { pattern: /bento gonçalves|bento goncalves/i, city: 'Bento Gonçalves' },
  { pattern: /erechim/i, city: 'Erechim' },
  { pattern: /taquara/i, city: 'Taquara' },
  { pattern: /osório|osorio/i, city: 'Osório' },
  { pattern: /gramado/i, city: 'Gramado' },
  { pattern: /frederico westphalen/i, city: 'Frederico Westphalen' },
];

function resolveRsCity(blob: string): string {
  for (const rule of RS_CITY_RULES) {
    if (rule.pattern.test(blob)) return rule.city;
  }
  return 'Porto Alegre';
}

function shouldConsiderRsItem(item: RsNoticiaItem): boolean {
  const cats = item.categories ?? [];
  const meaningful = cats.filter((cat) => RS_EVENT_CATEGORY_SLUGS.has(cat.slug));
  if (meaningful.length === 0) return false;
  const blob = `${item.title} ${item.resumo ?? ''}`.toLowerCase();
  return /programa|show|espet|exposi|oficina|workshop|festival|corrida|apresenta|exibi|teatro|musical|cinema|evento/.test(
    blob
  );
}

function parseRsScheduleText(
  text: string,
  referenceYear: number
): { date: Date; timeTbd: boolean } | null {
  const normalized = text.replace(/\s+/g, ' ');

  const slash = normalized.match(/(\d{1,2}\/\d{1,2}\/\d{4})/);
  if (slash) {
    const base = parseBrazilianSlashDate(slash[1]!);
    if (base) {
      const hm = parseHmFromText(normalized);
      const when = buildBrazilDate(
        base.getFullYear(),
        base.getMonth() + 1,
        base.getDate(),
        hm
      );
      if (!Number.isNaN(when.getTime())) return { date: when, timeTbd: !hm };
    }
  }

  const slashShort = normalized.match(/\b(\d{1,2})\/(\d{1,2})\b/);
  if (slashShort) {
    const day = Number.parseInt(slashShort[1]!, 10);
    const month = Number.parseInt(slashShort[2]!, 10);
    const hm = parseHmFromText(normalized);
    const when = buildBrazilDate(referenceYear, month, day, hm);
    if (!Number.isNaN(when.getTime())) return { date: when, timeTbd: !hm };
  }

  const dayMonth = normalized.match(/(\d{1,2})\s+de\s+([A-Za-zÀ-ú]+)(?:\s+de\s+(\d{4}))?/i);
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

async function fetchRsNoticiasPage(page: number): Promise<RsNoticiaItem[]> {
  const qs = new URLSearchParams({
    page: String(page),
    per_page: '30',
    exclude_term: 'aldeia-sesc-caxias-do-sul',
  });
  const payload = await sescFetchJson<RsNoticiaPage>(`${SESC_RS_NOTICIAS_API}?${qs.toString()}`);
  return payload.items ?? [];
}

async function parseRsDetail(
  item: RsNoticiaItem
): Promise<{ schedule: { date: Date; timeTbd: boolean } | null; description: string; venueHint: string }> {
  const html = await sescFetchText(item.link);
  const $ = cheerio.load(html);
  const body = $('article .entry-content, .post-content, article')
    .first()
    .text()
    .replace(/\s+/g, ' ')
    .trim();
  const ogDescription = $('meta[property="og:description"]').attr('content') || '';
  const text = `${item.title} ${item.resumo ?? ''} ${ogDescription} ${body}`;
  const year = new Date().getFullYear();
  const schedule = parseRsScheduleText(text, year);
  const venueHint =
    body.match(/sesc [^,.]+/i)?.[0] ||
    body.match(/teatro [^,.]+/i)?.[0] ||
    '';
  return {
    schedule,
    description: (body || item.resumo || item.title).slice(0, 4_000),
    venueHint,
  };
}

export const sescRsAdapter: SescRegionalAdapter = {
  uf: UF_RS,
  label: 'Sesc Rio Grande do Sul',
  async collectEvents(): Promise<SescNormalizedEvent[]> {
    const window = sescCollectWindow();
    const candidates: RsNoticiaItem[] = [];

    for (let page = 1; page <= 8; page += 1) {
      const items = await fetchRsNoticiasPage(page);
      if (items.length === 0) break;
      for (const item of items) {
        if (!shouldConsiderRsItem(item)) continue;
        const quick = parseRsScheduleText(`${item.title} ${item.resumo ?? ''}`, new Date().getFullYear());
        if (!quick) continue;
        if (!isSescEventInCollectRange(quick.date, window)) continue;
        candidates.push(item);
      }
    }

    const out: SescNormalizedEvent[] = [];
    const slice = candidates.slice(0, 70);

    for (let index = 0; index < slice.length; index += 1) {
      const item = slice[index]!;
      if (index > 0) await sleepMs(SESC_DETAIL_PAGE_DELAY_MS);
      try {
        const detail = await parseRsDetail(item);
        if (!detail.schedule) continue;
        if (!isSescEventInCollectRange(detail.schedule.date, window)) continue;

        const title = formatEventTitle(item.title);
        if (!title) continue;

        const categoryHints = (item.categories ?? [])
          .map((cat) => cat.name)
          .filter((name) => name && name.toLowerCase() !== 'notícias');

        const cityName = resolveRsCity(`${title} ${detail.description} ${item.resumo ?? ''}`);
        const venueName = detail.venueHint
          ? formatEventTitle(detail.venueHint)
          : `Unidade Sesc ${cityName}`;

        const isFree =
          detail.description.toLowerCase().includes('gratuit') ||
          detectSescIsFree('', `${title} ${detail.description}`);

        out.push({
          externalId: `${UF_RS}:noticia-${item.id}`,
          title,
          description: detail.description,
          date: detail.schedule.date,
          timeTbd: detail.schedule.timeTbd,
          venueName,
          cityName,
          uf: UF_RS,
          address: `${venueName}, ${cityName} - ${UF_RS}`,
          isFree,
          priceText: isFree ? 'Gratuito' : '',
          imageUrl: String(item.thumbnail || '').trim(),
          sourceUrl: item.link,
          categoryHints,
        });
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        console.warn(`[collect:sesc] Sesc RS skip ${item.link}: ${message}`);
      }
    }

    return out;
  },
};