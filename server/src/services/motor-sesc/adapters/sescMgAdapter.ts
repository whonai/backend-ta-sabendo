import * as cheerio from 'cheerio';
import { formatEventTitle } from '../formatEventTitle';
import { detectSescIsFree } from '../sescIsFree';
import {
  buildBrazilDate,
  parseDayMonthText,
  parseHmFromText,
} from '../sescDateParse';
import {
  SESC_DETAIL_PAGE_DELAY_MS,
  sescFetchJson,
  sescFetchText,
  sleepMs,
} from '../sescHttp';
import type { SescNormalizedEvent, SescRegionalAdapter } from '../types';

const UF_MG = 'MG';
const SESC_MG_PROGRAMACAO_API = 'https://sescmg.com.br/wp-json/sescmg/v1/programacao';

type SescMgProgramacaoPayload = {
  content?: string;
};

function absoluteMgUrl(href: string): string {
  const trimmed = href.trim();
  if (!trimmed) return 'https://sescmg.com.br/programacao/';
  if (trimmed.startsWith('http')) return trimmed;
  return `https://sescmg.com.br${trimmed.startsWith('/') ? trimmed : `/${trimmed}`}`;
}

function parseMgCardDate(raw: string, referenceYear: number): { date: Date; timeTbd: boolean } | null {
  const slash = raw.match(/(\d{1,2})\/(\d{1,2})(?:\s*[-–]\s*(\d{1,2}):(\d{2}))?/);
  if (slash) {
    const day = Number.parseInt(slash[1]!, 10);
    const month = Number.parseInt(slash[2]!, 10);
    const hm =
      slash[3] && slash[4]
        ? { hour: Number.parseInt(slash[3], 10), minute: Number.parseInt(slash[4], 10) }
        : parseHmFromText(raw);
    const when = buildBrazilDate(referenceYear, month, day, hm);
    if (!Number.isNaN(when.getTime())) {
      return { date: when, timeTbd: !hm };
    }
  }

  const dayMonth = parseDayMonthText(raw, referenceYear);
  if (!dayMonth || Number.isNaN(dayMonth.getTime())) return null;
  const hm = parseHmFromText(raw);
  if (hm) {
    const when = buildBrazilDate(
      dayMonth.getFullYear(),
      dayMonth.getMonth() + 1,
      dayMonth.getDate(),
      hm
    );
    return { date: when, timeTbd: false };
  }
  return {
    date: buildBrazilDate(
      dayMonth.getFullYear(),
      dayMonth.getMonth() + 1,
      dayMonth.getDate(),
      null
    ),
    timeTbd: true,
  };
}

function parseMgListing(html: string): SescNormalizedEvent[] {
  const $ = cheerio.load(html);
  const year = new Date().getFullYear();
  const out: SescNormalizedEvent[] = [];

  $('section.programacao').each((_i, section) => {
    const root = $(section);
    const href = root.find('a.notice__thumb, a.notice__title').first().attr('href') || '';
    const sourceUrl = absoluteMgUrl(href);
    const postIdMatch =
      sourceUrl.match(/programacao\/([^/]+)\/?$/) || sourceUrl.match(/[?&]p=(\d+)/);
    const slugId = postIdMatch?.[1] || sourceUrl;
    const title = formatEventTitle(root.find('h4').first().text().replace(/\s+/g, ' ').trim());
    if (!title) return;

    const tag = root.find('.notice__tag').first().text().replace(/\s+/g, ' ').trim();
    const dateRaw = root.find('.notice__date').first().text().replace(/\s+/g, ' ').trim();
    const schedule = parseMgCardDate(dateRaw, year);
    if (!schedule) return;

    const local = root
      .find('.dados .item')
      .filter((_j, el) => $(el).text().toLowerCase().includes('local'))
      .find('span')
      .first()
      .text()
      .replace(/\s+/g, ' ')
      .trim();

    const venueName = local || 'Unidade Sesc MG';
    const thumbStyle = root.find('a.notice__thumb').attr('style') || '';
    const imageMatch = thumbStyle.match(/url\(['"]?([^'")]+)/i);
    const imageUrl = imageMatch?.[1]?.trim() || '';

    const hints = [tag].filter(Boolean);
    const cityName = 'Belo Horizonte';

    out.push({
      externalId: `${UF_MG}:${slugId}`,
      title,
      description: title,
      date: schedule.date,
      timeTbd: schedule.timeTbd,
      venueName,
      cityName,
      uf: UF_MG,
      address: `${venueName}, ${cityName} - ${UF_MG}`,
      isFree: detectSescIsFree('', `${title} ${tag}`),
      priceText: '',
      imageUrl,
      sourceUrl,
      categoryHints: hints,
    });
  });

  return out;
}

async function enrichMgDetail(event: SescNormalizedEvent): Promise<SescNormalizedEvent> {
  try {
    const html = await sescFetchText(event.sourceUrl);
    const $ = cheerio.load(html);
    const h1 = formatEventTitle($('h1').first().text().replace(/\s+/g, ' ').trim());
    if (h1) event.title = h1;
    const unitBlock = $('strong')
      .filter((_i, el) => $(el).text().toLowerCase().includes('unidade'))
      .first()
      .parent()
      .text()
      .replace(/\s+/g, ' ')
      .trim();
    if (unitBlock) {
      const cleaned = unitBlock.replace(/unidade:?/i, '').trim();
      if (cleaned) event.venueName = cleaned;
    }
    const bodyText = $('.elementor-widget-theme-post-content, .entry-content')
      .first()
      .text()
      .replace(/\s+/g, ' ')
      .trim();
    if (bodyText) event.description = bodyText.slice(0, 4_000);
    event.isFree = detectSescIsFree(event.priceText, `${event.title} ${bodyText}`);
  } catch {
    /* listing já é utilizável */
  }
  return event;
}

export const sescMgAdapter: SescRegionalAdapter = {
  uf: UF_MG,
  label: 'Sesc Minas',
  async collectEvents(): Promise<SescNormalizedEvent[]> {
    const payload = await sescFetchJson<SescMgProgramacaoPayload>(SESC_MG_PROGRAMACAO_API);
    const listing = parseMgListing(String(payload.content || ''));
    const out: SescNormalizedEvent[] = [];
    for (let index = 0; index < listing.length; index += 1) {
      if (index > 0) await sleepMs(SESC_DETAIL_PAGE_DELAY_MS);
      out.push(await enrichMgDetail(listing[index]!));
    }
    return out;
  },
};