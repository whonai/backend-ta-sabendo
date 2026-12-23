import * as cheerio from 'cheerio';
import { detectSescIsFree } from '../motor-sesc/sescIsFree';
import { parseBilheteriaDigitalDetailSchedule } from './bilheteriaDigitalDateParse';
import {
  absolutizeBilheteriaDigitalUrl,
  bilheteriaDigitalExternalIdFromEventoId,
} from './bilheteriaDigitalUrl';
import { buildBilheteriaDigitalAddress, parseBilheteriaDigitalCityLine } from './bilheteriaDigitalLocation';

export type BilheteriaDigitalEventDetailPage = {
  eventoId?: string;
  description: string;
  schedule?: { date: Date; endDate?: Date; timeTbd: boolean };
  venueName: string;
  cityLine: string;
  municipalityName: string;
  stateUf: string;
  citySlug: string;
  address: string;
  lat?: number;
  lng?: number;
  imageUrl?: string;
  priceText?: string;
  isFree: boolean;
};

function readEventoId($: cheerio.CheerioAPI): string | undefined {
  const fromInput = $('#bd-web-tracker-id').attr('value')?.trim();
  if (fromInput) return bilheteriaDigitalExternalIdFromEventoId(fromInput);

  const fromData = $('[data-evento-id]').first().attr('data-evento-id')?.trim();
  if (fromData) return bilheteriaDigitalExternalIdFromEventoId(fromData);

  const scriptText = $('script')
    .map((_, el) => $(el).html() || '')
    .get()
    .join('\n');
  const scriptMatch = scriptText.match(/var\s+_data_eve\s*=\s*(\d+)/);
  if (scriptMatch) return bilheteriaDigitalExternalIdFromEventoId(scriptMatch[1]!);

  return undefined;
}

function readCoordinates($: cheerio.CheerioAPI): { lat?: number; lng?: number } {
  const raw = $('#coordenadas').attr('value')?.trim() || $('input[name="coordenadas"]').attr('value')?.trim();
  if (!raw) return {};
  const [latStr, lngStr] = raw.split(',').map((p) => p.trim());
  const lat = Number.parseFloat(latStr ?? '');
  const lng = Number.parseFloat(lngStr ?? '');
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return {};
  return { lat, lng };
}

function readMinTicketPrice($: cheerio.CheerioAPI): string | undefined {
  const valores: number[] = [];
  $('[data-ingresso-valor]').each((_, el) => {
    const v = Number.parseFloat($(el).attr('data-ingresso-valor') || '');
    if (Number.isFinite(v)) valores.push(v);
  });

  const badgeText = $('.badge-valor').first().text().replace(/\s+/g, ' ').trim();
  if (valores.length > 0) {
    const min = Math.min(...valores);
    if (min <= 0) return 'Gratuito';
    return `A partir de R$ ${min.toFixed(2).replace('.', ',')}`;
  }
  if (badgeText) return badgeText;
  return undefined;
}

function isGenericOgImage(url: string | undefined): boolean {
  if (!url) return true;
  return /logo-bd-og\.png/i.test(url);
}

function normalizeBlockText(raw: string): string {
  return raw.replace(/\u2060/g, '').replace(/\s+/g, ' ').trim();
}

/** Texto informativo completo (vários blocos `.conteudo-longo-texto` quando existirem). */
function readEventDescription($: cheerio.CheerioAPI): string {
  const parts: string[] = [];

  const pushUnique = (text: string) => {
    const normalized = normalizeBlockText(text);
    if (!normalized) return;
    if (parts.some((existing) => existing === normalized)) return;
    parts.push(normalized);
  };

  $('#bloco-informacoes-evento .conteudo-longo-texto').each((_, el) => {
    pushUnique($(el).text());
  });

  if (parts.length === 0) {
    $('.conteudo-longo-texto').each((_, el) => {
      pushUnique($(el).text());
    });
  }

  return parts.join('\n\n').slice(0, 4_000);
}

/** Badges / subtítulos com nomes de atração, quando a página expõe fora do bloco longo. */
function readAttractionHintText($: cheerio.CheerioAPI): string {
  const hints: string[] = [];
  const selectors = [
    '.badge-atracao',
    '.atracao-evento',
    '.box-atracoes',
    '[class*="atracao"]',
    '[class*="line-up"]',
    '[class*="lineup"]',
  ];

  for (const selector of selectors) {
    $(selector).each((_, el) => {
      const text = normalizeBlockText($(el).text());
      if (text.length >= 2 && text.length <= 240) hints.push(text);
    });
  }

  return [...new Set(hints)].join('\n').slice(0, 1_000);
}

export function parseBilheteriaDigitalEventDetailPage(
  html: string,
  listingContext?: {
    dateText?: string;
    cityLine?: string;
    venuePreview?: string;
    title?: string;
  }
): BilheteriaDigitalEventDetailPage {
  const $ = cheerio.load(html);

  const descriptionBody = readEventDescription($);
  const attractionHints = readAttractionHintText($);
  const description = [descriptionBody, attractionHints].filter(Boolean).join('\n\n').slice(0, 4_000);

  const title =
    $('h1.title').first().text().replace(/\s+/g, ' ').trim() || listingContext?.title?.trim() || '';

  const topoDay = Number.parseInt($('.topo-data-group .topo-data .data').first().text().trim(), 10);
  const topoMonthToken = $('.topo-data-group .topo-data .mes').first().text().trim();

  const textinfoHtml = $('h3.textinfo').first().html() || '';
  const cityLineFromTopo = textinfoHtml
    .split(/<br\s*\/?>/i)[0]
    ?.replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  const cityLine = cityLineFromTopo || listingContext?.cityLine?.trim() || '';
  const geo = parseBilheteriaDigitalCityLine(cityLine);

  const venueFromTopo = $('h3.textinfo span.small').first().text().replace(/\s+/g, ' ').trim();
  const venueName = venueFromTopo || listingContext?.venuePreview?.trim() || 'Local a confirmar';

  const topoDayHour = $('span.topo-dia-hora').first().text().replace(/\s+/g, ' ').trim();

  const schedule = parseBilheteriaDigitalDetailSchedule(
    {
      listingDateText: listingContext?.dateText,
      topoDayHour,
      descriptionText: description,
      topoDay: Number.isFinite(topoDay) ? topoDay : undefined,
      topoMonthToken: topoMonthToken || undefined,
    },
    new Date()
  );

  const ogImage = $('meta[property="og:image"]').first().attr('content')?.trim();
  const heroImg = $('figure img').first().attr('src')?.trim() || $('figure img').first().attr('data-src')?.trim();
  const imageCandidate = absolutizeBilheteriaDigitalUrl(
    !isGenericOgImage(ogImage) ? ogImage : heroImg
  );

  const coords = readCoordinates($);
  const address = buildBilheteriaDigitalAddress({
    venueName,
    cityLine: cityLine || `${geo.municipalityName} - ${geo.stateUf}`.trim(),
  });

  const priceText = readMinTicketPrice($);
  const isFree =
    detectSescIsFree(`${description} ${title} ${priceText ?? ''}`, '') ||
    priceText?.toLowerCase().includes('gratuit') === true;

  return {
    eventoId: readEventoId($),
    description,
    schedule: schedule ?? undefined,
    venueName,
    cityLine: cityLine || `${geo.municipalityName} - ${geo.stateUf}`.trim(),
    municipalityName: geo.municipalityName,
    stateUf: geo.stateUf,
    citySlug: geo.citySlug,
    address,
    lat: coords.lat,
    lng: coords.lng,
    imageUrl: imageCandidate,
    priceText,
    isFree,
  };
}