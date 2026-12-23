import * as cheerio from 'cheerio';
import { stripHtmlToText } from '../motor-sesc/sescDateParse';

export type IngresseEventDetailParseResult = {
  description?: string;
  imageUrl?: string;
  lat?: number;
  lng?: number;
};

function metaContent($: cheerio.CheerioAPI, selector: string): string {
  return $(selector).attr('content')?.trim() || '';
}

function parseJsonLdCoordinates(raw: string): { lat?: number; lng?: number } {
  try {
    const data = JSON.parse(raw) as unknown;
    const rows = Array.isArray(data) ? data : [data];
    for (const row of rows) {
      if (!row || typeof row !== 'object') continue;
      const obj = row as Record<string, unknown>;
      const geo = obj.geo as Record<string, unknown> | undefined;
      const loc = obj.location as Record<string, unknown> | undefined;
      const lat =
        Number(geo?.latitude ?? loc?.latitude ?? (loc?.geo as Record<string, unknown>)?.latitude);
      const lng =
        Number(geo?.longitude ?? loc?.longitude ?? (loc?.geo as Record<string, unknown>)?.longitude);
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        return { lat, lng };
      }
    }
  } catch {
    /* ignore */
  }
  return {};
}

/**
 * Enriquecimento opcional quando a página do evento expõe metadados/JSON-LD (SSR).
 */
export function parseIngresseEventDetailPage(html: string): IngresseEventDetailParseResult {
  const $ = cheerio.load(html);
  const ogDescription = metaContent($, 'meta[property="og:description"]');
  const metaDescription = metaContent($, 'meta[name="description"]');
  const description = stripHtmlToText(ogDescription || metaDescription).replace(/\s+/g, ' ').trim();

  const imageUrl =
    metaContent($, 'meta[property="og:image"]') ||
    metaContent($, 'meta[name="twitter:image"]') ||
    undefined;

  let lat: number | undefined;
  let lng: number | undefined;

  $('script[type="application/ld+json"]').each((_idx, el) => {
    const raw = $(el).html() || '';
    const coords = parseJsonLdCoordinates(raw);
    if (coords.lat != null && coords.lng != null) {
      lat = coords.lat;
      lng = coords.lng;
    }
  });

  return {
    ...(description ? { description } : {}),
    ...(imageUrl ? { imageUrl } : {}),
    ...(lat != null && lng != null ? { lat, lng } : {}),
  };
}