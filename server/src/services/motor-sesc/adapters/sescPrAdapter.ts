import * as cheerio from 'cheerio';
import { formatEventTitle } from '../formatEventTitle';
import { detectSescIsFree } from '../sescIsFree';
import { buildBrazilDate, parseBrazilianSlashDate, parseHmFromText } from '../sescDateParse';
import { isSescEventInCollectRange, sescCollectWindow } from '../sescIngestWindow';
import {
  SESC_DETAIL_PAGE_DELAY_MS,
  sescFetchJson,
  sescFetchText,
  sleepMs,
} from '../sescHttp';
import type { SescNormalizedEvent, SescRegionalAdapter } from '../types';

const UF_PR = 'PR';
const SESC_PR_ATIVIDADE_API = 'https://www.sescpr.com.br/wp-json/wp/v2/atividade';
const SESC_PR_SITE = 'https://www.sescpr.com.br';

type WpYoastHead = {
  title?: string;
  og_description?: string;
  og_title?: string;
};

type PrAtividadeRow = {
  id: number;
  slug: string;
  link: string;
  class_list?: string[];
  yoast_head_json?: WpYoastHead;
};

const PR_CITY_SLUG_ALIASES: Record<string, string> = {
  'foz-do-iguacu': 'Foz do Iguaçu',
  'sao-jose-dos-pinhais': 'São José dos Pinhais',
  'santo-antonio-da-platina': 'Santo Antônio da Platina',
  'sao-mateus-do-sul': 'São Mateus do Sul',
};

function humanizeTaxonomySlug(raw: string): string {
  const core = raw.replace(/^(cidade|unidade|category|area-de-atuacao)-/, '').trim();
  if (!core) return '';
  if (PR_CITY_SLUG_ALIASES[core]) return PR_CITY_SLUG_ALIASES[core]!;
  return core
    .split('-')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
    .replace(/\bDa\b/g, 'da')
    .replace(/\bDe\b/g, 'de')
    .replace(/\bDo\b/g, 'do')
    .replace(/\bDos\b/g, 'dos');
}

function pickClassToken(classList: string[] | undefined, prefix: string): string {
  const row = (classList ?? []).find((value) => value.startsWith(`${prefix}-`));
  return row ? humanizeTaxonomySlug(row) : '';
}

function parsePrAtividadeSlugSchedule(
  slug: string
): { date: Date; timeTbd: boolean } | null {
  const match = slug.match(/-(\d{2})-(\d{2})-(\d{4})-(\d{4})$/);
  if (!match) return null;
  const day = Number.parseInt(match[1]!, 10);
  const month = Number.parseInt(match[2]!, 10);
  const year = Number.parseInt(match[3]!, 10);
  const hmRaw = match[4]!;
  const hour = Number.parseInt(hmRaw.slice(0, 2), 10);
  const minute = Number.parseInt(hmRaw.slice(2, 4), 10);
  const hm =
    Number.isFinite(hour) && Number.isFinite(minute)
      ? { hour, minute }
      : null;
  const when = buildBrazilDate(year, month, day, hm);
  if (Number.isNaN(when.getTime())) return null;
  return { date: when, timeTbd: !hm };
}

function parsePrTitleSchedule(titleRaw: string): { date: Date; timeTbd: boolean } | null {
  const normalized = titleRaw.replace(/\s+/g, ' ').trim();
  const slash = normalized.match(/(\d{1,2}\/\d{1,2}\/\d{4})(?:\s*-\s*(\d{1,2}:\d{2}|\d{1,2}h))?/);
  if (!slash) return null;
  const base = parseBrazilianSlashDate(slash[1]!);
  if (!base) return null;
  const hm = slash[2] ? parseHmFromText(slash[2]) : null;
  const when = buildBrazilDate(
    base.getFullYear(),
    base.getMonth() + 1,
    base.getDate(),
    hm
  );
  if (Number.isNaN(when.getTime())) return null;
  return { date: when, timeTbd: !hm };
}

function resolvePrTitle(yoast: WpYoastHead | undefined, slug: string): string {
  const raw =
    yoast?.og_title ||
    yoast?.title ||
    slug.replace(/-\d{2}-\d{2}-\d{4}-\d{4}$/, '').replace(/-/g, ' ');
  const withoutSite = raw.replace(/\s*[-–]\s*Sesc Paraná.*$/i, '').trim();
  const withoutDate = withoutSite.replace(
    /\s*[-–]\s*\d{1,2}\/\d{1,2}\/\d{4}(?:\s*[-–]\s*\d{1,2}:\d{2})?.*$/i,
    ''
  );
  return formatEventTitle(withoutDate);
}

async function fetchPrAtividadePage(page: number): Promise<PrAtividadeRow[]> {
  const qs = new URLSearchParams({
    per_page: '50',
    page: String(page),
    orderby: 'modified',
    order: 'desc',
    _fields: 'id,slug,link,class_list,yoast_head_json',
  });
  return sescFetchJson<PrAtividadeRow[]>(`${SESC_PR_ATIVIDADE_API}?${qs.toString()}`);
}

async function enrichPrDetail(
  event: SescNormalizedEvent,
  link: string
): Promise<SescNormalizedEvent> {
  const html = await sescFetchText(link);
  const $ = cheerio.load(html);
  const h1 = formatEventTitle($('h1.entry-title, h1').first().text().replace(/\s+/g, ' ').trim());
  if (h1) event.title = h1;
  const body = $('.entry-content')
    .first()
    .text()
    .replace(/\s+/g, ' ')
    .trim();
  if (body) event.description = body.slice(0, 4_000);
  const imageUrl =
    $('meta[property="og:image"]').attr('content') ||
    $('meta[name="twitter:image"]').attr('content') ||
    '';
  if (imageUrl) event.imageUrl = imageUrl.trim();
  const priceLead = $('.lead').first().text().replace(/\s+/g, ' ').trim();
  event.isFree = detectSescIsFree(priceLead, `${event.title} ${body}`);
  if (event.isFree && !event.priceText) event.priceText = 'Gratuito';
  return event;
}

function mapPrRow(row: PrAtividadeRow): SescNormalizedEvent | null {
  if (!row.id || !row.link) return null;
  const schedule =
    parsePrAtividadeSlugSchedule(row.slug) ||
    parsePrTitleSchedule(row.yoast_head_json?.title || row.yoast_head_json?.og_title || '');
  if (!schedule) return null;

  const title = resolvePrTitle(row.yoast_head_json, row.slug);
  if (!title) return null;

  const cityName = pickClassToken(row.class_list, 'cidade') || 'Curitiba';
  const venueName = pickClassToken(row.class_list, 'unidade') || `Unidade Sesc ${cityName}`;
  const categoryHints = (row.class_list ?? [])
    .filter((token) => token.startsWith('category-') || token.startsWith('area-de-atuacao-'))
    .map((token) => humanizeTaxonomySlug(token))
    .filter(Boolean);

  const description =
    String(row.yoast_head_json?.og_description || '').trim() || title;

  return {
    externalId: `${UF_PR}:${row.id}`,
    title,
    description: description.slice(0, 4_000),
    date: schedule.date,
    timeTbd: schedule.timeTbd,
    venueName,
    cityName,
    uf: UF_PR,
    address: `${venueName}, ${cityName} - ${UF_PR}`,
    isFree: detectSescIsFree('', `${title} ${description}`),
    priceText: '',
    imageUrl: '',
    sourceUrl: row.link.startsWith('http') ? row.link : `${SESC_PR_SITE}${row.link}`,
    categoryHints,
  };
}

export const sescPrAdapter: SescRegionalAdapter = {
  uf: UF_PR,
  label: 'Sesc Paraná',
  async collectEvents(): Promise<SescNormalizedEvent[]> {
    const window = sescCollectWindow();
    const out: SescNormalizedEvent[] = [];
    const seen = new Set<string>();

    for (let page = 1; page <= 10; page += 1) {
      let rows: PrAtividadeRow[] = [];
      try {
        rows = await fetchPrAtividadePage(page);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        if (message.includes('HTTP 400')) break;
        throw err;
      }
      if (rows.length === 0) break;

      let pageHasFutureCandidate = false;
      for (const row of rows) {
        const mapped = mapPrRow(row);
        if (!mapped) continue;
        if (!isSescEventInCollectRange(mapped.date, window)) continue;
        pageHasFutureCandidate = true;
        if (seen.has(mapped.externalId)) continue;
        seen.add(mapped.externalId);
        out.push(mapped);
      }

      if (!pageHasFutureCandidate && page >= 3) break;
    }

    const enriched: SescNormalizedEvent[] = [];
    for (let index = 0; index < out.length; index += 1) {
      const item = out[index]!;
      if (index > 0) await sleepMs(SESC_DETAIL_PAGE_DELAY_MS);
      try {
        enriched.push(await enrichPrDetail({ ...item }, item.sourceUrl));
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        console.warn(`[collect:sesc] Sesc PR skip detail ${item.sourceUrl}: ${message}`);
        enriched.push(item);
      }
    }

    return enriched.slice(0, 120);
  },
};