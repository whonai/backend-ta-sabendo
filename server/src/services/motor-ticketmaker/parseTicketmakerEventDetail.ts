import * as cheerio from 'cheerio';
import { stripHtmlToText } from '../motor-sesc/sescDateParse';
import { resolveTicketmakerCityFromLocationText } from './ticketmakerCityFilter';
import { parseTicketmakerDetailDateTime } from './ticketmakerDateParse';
import { canonicalTicketmakerEventUrl } from './ticketmakerUrl';

export type TicketmakerParsedDetail = {
  title: string;
  description: string;
  locationText: string;
  addressText?: string;
  scheduleText: string;
  startDate: Date;
  endDate?: Date;
  timeTbd: boolean;
  imageUrl?: string;
  sourceUrl: string;
  minPriceBrl?: number;
  lat?: number;
  lng?: number;
};

function readOg($: cheerio.CheerioAPI, prop: string): string {
  return $(`meta[property="${prop}"]`).attr('content')?.trim() || '';
}

function parseMapsEmbedLatLng(html: string): { lat: number; lng: number } | null {
  const match3d2d = html.match(/!3d(-?\d+(?:\.\d+)?)!2d(-?\d+(?:\.\d+)?)/);
  if (match3d2d) {
    const lat = Number(match3d2d[1]);
    const lng = Number(match3d2d[2]);
    if (Number.isFinite(lat) && Number.isFinite(lng)) return { lat, lng };
  }
  const match2d3d = html.match(/!2d(-?\d+(?:\.\d+)?)!3d(-?\d+(?:\.\d+)?)/);
  if (match2d3d) {
    const lng = Number(match2d3d[1]);
    const lat = Number(match2d3d[2]);
    if (Number.isFinite(lat) && Number.isFinite(lng)) return { lat, lng };
  }
  const alt = html.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
  if (alt) {
    const lat = Number(alt[1]);
    const lng = Number(alt[2]);
    if (Number.isFinite(lat) && Number.isFinite(lng)) return { lat, lng };
  }
  return null;
}

function readMinTicketPrice($: cheerio.CheerioAPI): number | undefined {
  let min: number | undefined;
  $('input[data-itemValor]').each((_, el) => {
    const raw = $(el).attr('data-itemValor')?.replace(',', '.') ?? '';
    const value = Number(raw);
    if (!Number.isFinite(value) || value <= 0) return;
    if (min == null || value < min) min = value;
  });
  return min;
}

function cleanTitle(raw: string): string {
  return raw
    .replace(/^compre seu ingresso\s*[-–:]\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function collapseDescriptionText(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

function isBoilerplateDescription(text: string, title: string): boolean {
  const t = text.trim();
  if (t.length < 12) return true;
  const titleNorm = title.trim().toLocaleLowerCase('pt-BR');
  const bodyNorm = t.toLocaleLowerCase('pt-BR');
  if (titleNorm && bodyNorm === titleNorm) return true;
  if (/^compre seu ingresso\b/i.test(t) && t.length < 80) return true;
  return false;
}

function readDescriptionFromLabeledBlock($: cheerio.CheerioAPI): string {
  const chunks: string[] = [];

  $('h2, h3, h4, h5, strong, b, label').each((_, el) => {
    const label = $(el).text().replace(/\s+/g, ' ').trim();
    if (!/^descri[cç][aã]o/i.test(label)) return;

    const scope = $(el).closest('.col-12, .col-md-8, .g-px-20, .g-py-20, section, article, div');
    const inner = scope.find('p, li').toArray();
    if (inner.length > 0) {
      for (const node of inner) {
        const line = collapseDescriptionText($(node).text());
        if (line.length >= 8) chunks.push(line);
      }
      return;
    }

    const siblingText = collapseDescriptionText($(el).parent().text());
    if (siblingText.length >= 20) chunks.push(siblingText);
  });

  return collapseDescriptionText(chunks.join('\n'));
}

/** Texto completo da descrição do evento (HTML da página de vendas). */
export function readTicketmakerDetailDescriptionText(
  $: cheerio.CheerioAPI,
  title: string
): string {
  const candidates: string[] = [];

  const byId = collapseDescriptionText(
    $('#Descricao, #descricao, #descricaoEvento, [id*="descricao"]').text()
  );
  if (byId) candidates.push(byId);

  const labeled = readDescriptionFromLabeledBlock($);
  if (labeled) candidates.push(labeled);

  const richBlock = collapseDescriptionText(
    $('.g-px-20.g-py-20, .g-px-30.g-py-30')
      .find('p, li')
      .toArray()
      .map((el) => $(el).text())
      .join('\n')
  );
  if (richBlock.length >= 40) candidates.push(richBlock);

  const ogDescription = collapseDescriptionText(readOg($, 'og:description'));
  if (ogDescription) candidates.push(ogDescription);

  const metaDescription = collapseDescriptionText(
    $('meta[name="description"]').attr('content')?.trim() || ''
  );
  if (metaDescription) candidates.push(metaDescription);

  const longest = candidates
    .filter((c) => !isBoilerplateDescription(c, title))
    .sort((a, b) => b.length - a.length)[0];

  if (longest) return longest;

  const fallbackHtml = stripHtmlToText(
    $('main, .container, body')
      .first()
      .html() || ''
  );
  const fallback = collapseDescriptionText(fallbackHtml);
  if (fallback.length >= 40 && !isBoilerplateDescription(fallback, title)) {
    return fallback;
  }

  return '';
}

function normalizeLocationLine(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

/** Ícone de local fica ao lado do span certo; `.parent().find('span').last()` pegava classificação etária. */
export function readTicketmakerDetailLocationText($: cheerio.CheerioAPI): string {
  const candidates: string[] = [];

  $('i.fa-map-marker').each((_, el) => {
    const icon = $(el);
    const sibling = normalizeLocationLine(icon.next('span').text());
    if (sibling) candidates.push(sibling);

    const row = normalizeLocationLine(icon.closest('.col-12, .col-md-4, .g-pl-20, div').find('span.g-ml-10').first().text());
    if (row && !candidates.includes(row)) candidates.push(row);
  });

  for (const line of candidates) {
    if (/classifica[cç][aã]o\s+et[aá]ria/i.test(line)) continue;
    if (resolveTicketmakerCityFromLocationText(line)) return line;
  }

  for (const line of candidates) {
    if (/classifica[cç][aã]o\s+et[aá]ria/i.test(line)) continue;
    if (/\b(salvador|feira\s+de\s+santana|\/\s*ba)\b/i.test(line)) return line;
  }

  const locMatch = $.html().match(/fa-map-marker[\s\S]{0,120}?<span[^>]*class="[^"]*g-ml-10[^"]*"[^>]*>([^<]+)<\/span>/i);
  const fromRegex = normalizeLocationLine(locMatch?.[1] ?? '');
  if (fromRegex && !/classifica[cç][aã]o\s+et[aá]ria/i.test(fromRegex)) return fromRegex;

  return candidates.find((line) => !/classifica[cç][aã]o\s+et[aá]ria/i.test(line)) ?? '';
}

/** Página de convite (PCD/sócio): redireciona para CPF — sem título/data/local do evento no HTML. */
export function isTicketmakerPrivateGuestPage(html: string): boolean {
  if (/\/Home\/LinkPrivado/i.test(html)) return true;
  if (/ValidarDocumento/i.test(html) && /Identifique-se/i.test(html)) return true;
  if (/property="og:url"[^>]*content="[^"]*\?ct=\d+/i.test(html) && /Identifique-se/i.test(html)) {
    return true;
  }
  return false;
}

export function parseTicketmakerEventDetailPage(
  html: string,
  fallbackUrl: string
): TicketmakerParsedDetail | null {
  const $ = cheerio.load(html);
  const canonical =
    canonicalTicketmakerEventUrl($('link[rel="canonical"]').attr('href') || fallbackUrl) ||
    canonicalTicketmakerEventUrl(fallbackUrl);
  if (!canonical) return null;

  const ogTitle = readOg($, 'og:title');
  const h2Title = $('h2.u-heading-v1__title').first().text().trim();
  const title = cleanTitle(ogTitle || h2Title);
  if (!title || /^identifique-se$/i.test(title)) return null;

  const imageUrl = readOg($, 'og:image') || undefined;
  const calendarMatch = html.match(
    /\d{2}\/\d{2}\/\d{4}(?:\s+\d{2}:\d{2})?(?:\s*-\s*\d{2}\/\d{2}\/\d{4}(?:\s+\d{2}:\d{2})?)?/
  );
  let calendarBlock = calendarMatch?.[0] ?? '';
  if (!calendarBlock) {
    calendarBlock = $('i.fa-calendar').first().parent().text().replace(/\s+/g, ' ').trim();
  }
  let locationText = readTicketmakerDetailLocationText($);

  const scheduleParts = calendarBlock.split(/\s*-\s*/);
  const startParsed = parseTicketmakerDetailDateTime(scheduleParts[0] || calendarBlock);
  if (!startParsed) return null;
  let endDate: Date | undefined;
  if (scheduleParts[1]) {
    const endParsed = parseTicketmakerDetailDateTime(scheduleParts[1]!);
    if (endParsed) endDate = endParsed.date;
  }

  const embedCoords = parseMapsEmbedLatLng(html);
  const addressFromModal = $('iframe[src*="google.com/maps"]')
    .first()
    .attr('src');

  const description =
    readTicketmakerDetailDescriptionText($, title) || title;
  const minPriceBrl = readMinTicketPrice($);

  return {
    title,
    description,
    locationText,
    addressText: addressFromModal ? locationText : undefined,
    scheduleText: calendarBlock,
    startDate: startParsed.date,
    endDate,
    timeTbd: startParsed.timeTbd,
    imageUrl,
    sourceUrl: canonical,
    minPriceBrl,
    lat: embedCoords?.lat,
    lng: embedCoords?.lng,
  };
}