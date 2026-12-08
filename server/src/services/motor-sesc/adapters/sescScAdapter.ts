import * as cheerio from 'cheerio';
import { formatEventTitle } from '../formatEventTitle';
import { detectSescIsFree } from '../sescIsFree';
import { buildBrazilDate, parseBrazilianSlashDate, parseHmFromText } from '../sescDateParse';
import { isSescEventInCollectRange, sescCollectWindow } from '../sescIngestWindow';
import {
  SESC_DETAIL_PAGE_DELAY_MS,
  sescFetchText,
  sleepMs,
} from '../sescHttp';
import type { SescNormalizedEvent, SescRegionalAdapter } from '../types';

const UF_SC = 'SC';
const SESC_SC_AGENDA = 'https://www.sesc-sc.com.br/agenda/';
const SESC_SC_SITE = 'https://www.sesc-sc.com.br';

type ScAgendaCard = {
  href: string;
  title: string;
  dateText: string;
  tags: string[];
  imageUrl: string;
};

const SC_CITY_RULES: Array<{ pattern: RegExp; city: string }> = [
  { pattern: /blumenau/i, city: 'Blumenau' },
  { pattern: /joinville/i, city: 'Joinville' },
  { pattern: /chapecó|chapeco/i, city: 'Chapecó' },
  { pattern: /criciúma|criciuma/i, city: 'Criciúma' },
  { pattern: /lages/i, city: 'Lages' },
  { pattern: /balneário|balneario|camboriú|camboriu/i, city: 'Balneário Camboriú' },
  { pattern: /são josé|sao jose/i, city: 'São José' },
  { pattern: /rio do sul/i, city: 'Rio do Sul' },
  { pattern: /florianópolis|florianopolis|prainha|beira-mar/i, city: 'Florianópolis' },
];

function absoluteScUrl(href: string): string {
  const trimmed = href.trim();
  if (!trimmed) return SESC_SC_AGENDA;
  if (trimmed.startsWith('http')) return trimmed;
  return `${SESC_SC_SITE}${trimmed.startsWith('/') ? trimmed : `/${trimmed}`}`;
}

function resolveScCity(blob: string): string {
  for (const rule of SC_CITY_RULES) {
    if (rule.pattern.test(blob)) return rule.city;
  }
  return 'Florianópolis';
}

function parseScListingSchedule(
  dateText: string,
  window: ReturnType<typeof sescCollectWindow>
): { date: Date; timeTbd: boolean } | null {
  const normalized = dateText.replace(/\s+/g, ' ').trim();
  const range = normalized.match(/(\d{1,2}\/\d{1,2}\/\d{4})\s+a\s+(\d{1,2}\/\d{1,2}\/\d{4})/i);
  if (range) {
    const start = parseBrazilianSlashDate(range[1]!);
    const end = parseBrazilianSlashDate(range[2]!);
    if (start && end) {
      const startYmd = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`;
      const useStart = startYmd >= window.fromYmd && startYmd <= window.toYmd;
      const useEnd = !useStart;
      const pick = useStart ? start : useEnd ? end : start;
      const when = buildBrazilDate(pick.getFullYear(), pick.getMonth() + 1, pick.getDate(), null);
      return { date: when, timeTbd: true };
    }
  }
  const single = normalized.match(/(\d{1,2}\/\d{1,2}\/\d{4})/);
  if (single) {
    const base = parseBrazilianSlashDate(single[1]!);
    if (!base) return null;
    const when = buildBrazilDate(base.getFullYear(), base.getMonth() + 1, base.getDate(), null);
    return { date: when, timeTbd: true };
  }
  return null;
}

function parseScAgendaListing(html: string): ScAgendaCard[] {
  const $ = cheerio.load(html);
  const out: ScAgendaCard[] = [];
  const seen = new Set<string>();

  $('div.col-3.item, div.item.mb-5').each((_i, node) => {
    const root = $(node);
    const href = root.find('h3 a, a.white-button').first().attr('href') || '';
    const abs = absoluteScUrl(href);
    if (!abs.includes('/agenda/') || seen.has(abs)) return;
    seen.add(abs);

    const title = formatEventTitle(root.find('h3 a').first().text().replace(/\s+/g, ' ').trim());
    if (!title) return;

    const dateText = root.find('.data.children span').first().text().replace(/\s+/g, ' ').trim();
    const tags: string[] = [];
    root.find('.tag-but').each((_j, tagNode) => {
      const label = $(tagNode).text().replace(/\s+/g, ' ').trim();
      if (label) tags.push(label);
    });
    const imageUrl = root.find('img').first().attr('src') || '';
    out.push({
      href: abs,
      title,
      dateText,
      tags,
      imageUrl: absoluteScUrl(imageUrl),
    });
  });

  return out;
}

function parseScDetailSchedule(
  html: string,
  fallback: { date: Date; timeTbd: boolean } | null,
  window: ReturnType<typeof sescCollectWindow>
): { date: Date; timeTbd: boolean } | null {
  const $ = cheerio.load(html);
  const candidates: Array<{ date: Date; timeTbd: boolean }> = [];

  $('time[datetime]').each((_i, node) => {
    const raw = String($(node).attr('datetime') || '').trim();
    const slash = parseBrazilianSlashDate(raw);
    if (!slash) return;
    const parent = $(node).parent().text().replace(/\s+/g, ' ');
    const hm = parseHmFromText(parent) ?? parseHmFromText($.root().text());
    const when = buildBrazilDate(
      slash.getFullYear(),
      slash.getMonth() + 1,
      slash.getDate(),
      hm
    );
    if (!Number.isNaN(when.getTime())) {
      candidates.push({ date: when, timeTbd: !hm });
    }
  });

  for (const candidate of candidates) {
    if (isSescEventInCollectRange(candidate.date, window)) return candidate;
  }
  if (fallback && isSescEventInCollectRange(fallback.date, window)) return fallback;
  return candidates[0] ?? fallback;
}

function resolveScVenue(detailText: string, cityName: string): string {
  const localLine =
    detailText.match(/local:\s*([^<\n]+)/i)?.[1]?.trim() ||
    detailText.match(/unidade sesc[^<\n]+/i)?.[0]?.trim();
  if (localLine) return formatEventTitle(localLine.replace(/\s+/g, ' '));
  return `Unidade Sesc ${cityName}`;
}

function externalIdFromScUrl(href: string): string {
  const slug = href.replace(/\/$/, '').split('/').pop() || href;
  return `${UF_SC}:${slug}`;
}

async function parseScDetail(
  card: ScAgendaCard,
  window: ReturnType<typeof sescCollectWindow>
): Promise<SescNormalizedEvent | null> {
  const html = await sescFetchText(card.href);
  const $ = cheerio.load(html);
  const bodyText = $('#interna-detalhe-titulo')
    .parent()
    .text()
    .replace(/\s+/g, ' ')
    .trim();
  const fallbackSchedule = parseScListingSchedule(card.dateText, window);
  const schedule = parseScDetailSchedule(html, fallbackSchedule, window);
  if (!schedule) return null;

  const title =
    formatEventTitle($('#interna-detalhe-titulo').first().text().replace(/\s+/g, ' ').trim()) ||
    card.title;
  if (!title) return null;

  const blob = `${title} ${bodyText} ${card.tags.join(' ')}`;
  const cityName = resolveScCity(blob);
  const venueName = resolveScVenue(bodyText, cityName);
  const description =
  $('.conteudo-interna, .conteudo, article')
    .first()
    .text()
    .replace(/\s+/g, ' ')
    .trim() || bodyText || title;

  const isFree =
    card.tags.some((tag) => /gratuito/i.test(tag)) ||
    detectSescIsFree('', `${title} ${description}`);

  const ogImage =
    $('meta[property="og:image"]').attr('content') ||
    $('meta[name="twitter:image"]').attr('content') ||
    '';

  return {
    externalId: externalIdFromScUrl(card.href),
    title,
    description: description.slice(0, 4_000),
    date: schedule.date,
    timeTbd: schedule.timeTbd,
    venueName,
    cityName,
    uf: UF_SC,
    address: `${venueName}, ${cityName} - ${UF_SC}`,
    isFree,
    priceText: isFree ? 'Gratuito' : '',
    imageUrl: String(ogImage || card.imageUrl).trim(),
    sourceUrl: card.href,
    categoryHints: card.tags.length > 0 ? card.tags : ['Cultura'],
  };
}

export const sescScAdapter: SescRegionalAdapter = {
  uf: UF_SC,
  label: 'Sesc Santa Catarina',
  async collectEvents(): Promise<SescNormalizedEvent[]> {
    const window = sescCollectWindow();
    const cards: ScAgendaCard[] = [];

    for (let page = 1; page <= 12; page += 1) {
      const url = page === 1 ? SESC_SC_AGENDA : `${SESC_SC_AGENDA}?pagina=${page}`;
      const html = await sescFetchText(url);
      const batch = parseScAgendaListing(html);
      if (batch.length === 0) break;
      cards.push(...batch);
    }

    const unique = new Map<string, ScAgendaCard>();
    for (const card of cards) unique.set(card.href, card);

    const out: SescNormalizedEvent[] = [];
    const list = [...unique.values()].slice(0, 80);

    for (let index = 0; index < list.length; index += 1) {
      const card = list[index]!;
      const listingSchedule = parseScListingSchedule(card.dateText, window);
      if (
        listingSchedule &&
        !isSescEventInCollectRange(listingSchedule.date, window) &&
        !card.dateText.includes(' a ')
      ) {
        continue;
      }
      if (index > 0) await sleepMs(SESC_DETAIL_PAGE_DELAY_MS);
      try {
        const mapped = await parseScDetail(card, window);
        if (!mapped) continue;
        if (!isSescEventInCollectRange(mapped.date, window)) continue;
        out.push(mapped);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        console.warn(`[collect:sesc] Sesc SC skip ${card.href}: ${message}`);
      }
    }

    return out;
  },
};