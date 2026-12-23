import * as cheerio from 'cheerio';

export type ShotgunEventDetailHtmlExtract = {
  scheduleText?: string;
  title?: string;
  description?: string;
  venueName?: string;
  imageUrl?: string;
  lineupArtistNames: string[];
  lat?: number;
  lng?: number;
};

const WEEKDAY_PREFIX =
  /^(?:segunda|terça|terca|quarta|quinta|sexta|sábado|sabado|domingo)(?:-feira)?\s+/i;

/** Trechos de data/hora como exibidos na UI da Shotgun. */
const SHOTGUN_SCHEDULE_SNIPPET =
  /(?:\b(?:segunda|terça|terca|quarta|quinta|sexta|sábado|sabado|domingo)\b\s+)?\d{1,2}(?:\s+de\s+|\s+)[a-zà-ú]{3,9}\.?[^|\n]{0,48}(?:\d{1,2}:\d{2}|(?:\||de)\s*\d{1,2}:\d{2})/i;

function readNumberFromQuery(value: string | undefined): number | undefined {
  if (!value?.trim()) return undefined;
  const n = Number(value.replace(',', '.'));
  return Number.isFinite(n) ? n : undefined;
}

function extractCoordsFromStaticMapSrc(src: string): { lat?: number; lng?: number } {
  let decoded = src;
  try {
    decoded = decodeURIComponent(src);
  } catch {
    decoded = src;
  }
  const lat =
    readNumberFromQuery(decoded.match(/[?&]lat=([^&]+)/i)?.[1]) ??
    readNumberFromQuery(decoded.match(/center=([^,&]+)/i)?.[1]);
  const lng =
    readNumberFromQuery(decoded.match(/[?&]lng=([^&]+)/i)?.[1]) ??
    readNumberFromQuery(decoded.match(/center=[^,]+,([^&]+)/i)?.[1]);
  return { lat, lng };
}

function pushUniqueName(names: string[], raw: string | undefined): void {
  const name = raw?.replace(/\s+/g, ' ').trim();
  if (!name || name.length < 2 || name.length > 120) return;
  if (/^(line-?up|artistas?|dj|live)$/i.test(name)) return;
  const key = name.toLowerCase();
  if (names.some((n) => n.toLowerCase() === key)) return;
  names.push(name);
}

function extractLineupArtistNames($: cheerio.CheerioAPI): string[] {
  const names: string[] = [];

  $('a[href*="/artists/"], a[href*="/artist/"]').each((_, el) => {
    pushUniqueName(names, $(el).text());
  });

  $('h1, h2, h3, h4, h5, h6, div, span, p').each((_, el) => {
    const label = $(el).text().replace(/\s+/g, ' ').trim();
    if (!/^line-?up$/i.test(label)) return;
    const container = $(el).closest('section, article, div').first();
    const scope = container.length > 0 ? container : $(el).parent();
    scope.find('a[href*="/artists/"], a[href*="/artist/"], li, p, span').each((__, child) => {
      const tag = (child as cheerio.TagElement).name?.toLowerCase();
      if (tag === 'a') {
        pushUniqueName(names, $(child).text());
        return;
      }
      const text = $(child).text().replace(/\s+/g, ' ').trim();
      if (text && text.length <= 80 && !/^line-?up$/i.test(text)) {
        pushUniqueName(names, text);
      }
    });
  });

  return names;
}

function pickScheduleText(plainText: string): string | undefined {
  const normalized = plainText.replace(/\s+/g, ' ').trim();
  const match = normalized.match(SHOTGUN_SCHEDULE_SNIPPET);
  if (!match?.[0]) return undefined;
  return match[0].replace(WEEKDAY_PREFIX, '').trim() || match[0].trim();
}

function readMeta($: cheerio.CheerioAPI, key: string): string | undefined {
  const content =
    $(`meta[property="${key}"]`).attr('content')?.trim() ??
    $(`meta[name="${key}"]`).attr('content')?.trim();
  return content || undefined;
}

export function extractShotgunEventDetailFromHtml(html: string): ShotgunEventDetailHtmlExtract {
  const $ = cheerio.load(html);
  const plainText = $('body').text().replace(/\s+/g, ' ').trim();

  let lat: number | undefined;
  let lng: number | undefined;
  $('img[src*="api/maps/static"], img[src*="maps/static"]').each((_, el) => {
    if (lat != null && lng != null) return;
    const src = $(el).attr('src')?.trim();
    if (!src) return;
    const hit = extractCoordsFromStaticMapSrc(src);
    if (hit.lat != null) lat = hit.lat;
    if (hit.lng != null) lng = hit.lng;
  });

  return {
    scheduleText: pickScheduleText(plainText),
    title: readMeta($, 'og:title') ?? ($('h1').first().text().replace(/\s+/g, ' ').trim() || undefined),
    description: readMeta($, 'og:description') ?? readMeta($, 'description'),
    venueName: undefined,
    imageUrl: readMeta($, 'og:image'),
    lineupArtistNames: extractLineupArtistNames($),
    lat,
    lng,
  };
}