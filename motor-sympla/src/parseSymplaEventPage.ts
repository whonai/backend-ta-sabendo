import type { Page } from 'playwright';
import type { NormalizedSymplaEvent } from './types.js';
import { readSymplaEventFromNextData } from './symplaEventPageNextData.js';
import { isSymplaBiletoEventUrl, symplaExternalIdFromUrl } from './symplaUrl.js';
import { readSymplaCategoryFromDom } from './symplaDomCategory.js';
import { mapSymplaCategoryToApp } from './symplaAppCategory.js';
import {
  mergeSymplaLocalStreetWithCity,
  parseSymplaPortugueseProseDateRange,
  parseSymplaPresencialLocationLine,
} from './symplaEventPageTextExtract.js';

type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

const EVENT_TYPES = new Set([
  'Event',
  'SocialEvent',
  'MusicEvent',
  'Festival',
  'TheaterEvent',
  'SportsEvent',
  'EducationEvent',
  'BusinessEvent',
]);

function findEventNode(data: JsonValue): Record<string, JsonValue> | null {
  if (data == null || typeof data !== 'object') return null;
  if (Array.isArray(data)) {
    for (const item of data) {
      const found = findEventNode(item);
      if (found) return found;
    }
    return null;
  }
  const obj = data as Record<string, JsonValue>;
  if (obj['@graph']) {
    const fromGraph = findEventNode(obj['@graph']);
    if (fromGraph) return fromGraph;
  }
  const typeField = obj['@type'];
  const types = Array.isArray(typeField) ? typeField : typeField ? [typeField] : [];
  for (const t of types) {
    if (typeof t === 'string' && (EVENT_TYPES.has(t) || t.endsWith('Event'))) return obj;
  }
  return null;
}

function asString(value: JsonValue | undefined): string | null {
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return null;
}

function formatPostalAddress(address: JsonValue | undefined): string | null {
  if (!address) return null;
  if (typeof address === 'string' && address.trim()) return address.trim();
  if (typeof address !== 'object' || address === null || Array.isArray(address)) return null;
  const a = address as Record<string, JsonValue>;
  const parts = [
    asString(a.streetAddress),
    asString(a.addressLocality),
    asString(a.addressRegion),
    asString(a.postalCode),
  ].filter(Boolean);
  return parts.length ? parts.join(', ') : null;
}

function geoFromLocation(location: JsonValue | undefined): {
  lat: number | null;
  lng: number | null;
  venueName: string | null;
  address: string | null;
} {
  if (!location || typeof location !== 'object' || Array.isArray(location)) {
    return { lat: null, lng: null, venueName: null, address: null };
  }
  const loc = location as Record<string, JsonValue>;
  const venueName = asString(loc.name);
  const address = formatPostalAddress(loc.address);
  const geo = loc.geo;
  if (geo && typeof geo === 'object' && !Array.isArray(geo)) {
    const g = geo as Record<string, JsonValue>;
    const latRaw = g.latitude ?? g.lat;
    const lngRaw = g.longitude ?? g.lng;
    const lat = typeof latRaw === 'number' ? latRaw : latRaw != null ? Number(latRaw) : NaN;
    const lng = typeof lngRaw === 'number' ? lngRaw : lngRaw != null ? Number(lngRaw) : NaN;
    return {
      lat: Number.isFinite(lat) ? lat : null,
      lng: Number.isFinite(lng) ? lng : null,
      venueName,
      address,
    };
  }
  return { lat: null, lng: null, venueName, address };
}

function lowestOfferPrice(offers: JsonValue | undefined): number | null {
  if (offers == null) return null;
  const list = Array.isArray(offers) ? offers : [offers];
  const prices: number[] = [];
  for (const item of list) {
    if (item == null || typeof item !== 'object' || Array.isArray(item)) continue;
    const o = item as Record<string, JsonValue>;
    for (const key of ['price', 'lowPrice', 'highPrice'] as const) {
      const p = o[key];
      if (p === 0 || p === '0') prices.push(0);
      else if (typeof p === 'number' && Number.isFinite(p)) prices.push(p);
      else if (typeof p === 'string' && p.trim()) {
        const n = Number(p);
        if (Number.isFinite(n)) prices.push(n);
      }
    }
  }
  if (!prices.length) return null;
  return Math.min(...prices);
}

function isFreeFromOffers(offers: JsonValue | undefined): boolean {
  const low = lowestOfferPrice(offers);
  return low === 0;
}

function isOnlineFromJsonLd(jsonLd: Record<string, JsonValue> | null): boolean {
  if (!jsonLd) return false;
  const mode = asString(jsonLd.eventAttendanceMode) ?? '';
  if (/OnlineEventAttendanceMode|online/i.test(mode)) return true;
  const loc = jsonLd.location;
  if (typeof loc === 'string' && /online/i.test(loc)) return true;
  return false;
}

async function readJsonLdEvent(page: Page): Promise<Record<string, JsonValue> | null> {
  const rawScripts = await page.$$eval('script[type="application/ld+json"]', (nodes) =>
    nodes.map((n) => n.textContent || '')
  );
  for (const raw of rawScripts) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    try {
      const parsed = JSON.parse(trimmed) as JsonValue;
      const eventNode = findEventNode(parsed);
      if (eventNode) return eventNode;
    } catch {
      /* try next script */
    }
  }
  return null;
}

async function domFallback(
  page: Page,
  isBileto: boolean
): Promise<{
  title: string | null;
  image_url: string | null;
  start_date: string | null;
  end_date: string | null;
  venue_name: string | null;
  address: string | null;
  is_online: boolean;
  body_text_sample: string;
  local_street_line: string | null;
  local_venue_name: string | null;
  meta_description: string | null;
}> {
  return page.evaluate((biletoPage) => {
    const meta = (prop: string) =>
      document.querySelector(`meta[property="${prop}"]`)?.getAttribute('content')?.trim() || null;
    const bodyText = document.body?.innerText ?? '';
    const meta_description =
      meta('og:description') ||
      document.querySelector('meta[name="description"]')?.getAttribute('content')?.trim() ||
      null;
    const title =
      document.querySelector('h1')?.textContent?.trim() ||
      meta('og:title') ||
      document.title?.trim() ||
      null;
    const image_url = meta('og:image');
    const timeEls = Array.from(document.querySelectorAll('time[datetime]'));
    const datetimes = timeEls
      .map((el) => el.getAttribute('datetime')?.trim())
      .filter((d): d is string => Boolean(d));

    const proseDateLine =
      bodyText.match(/De\s+\d{1,2}\s+de\s+[^\n;]+(?:;\s*até\s+[^\n.]+)?/i)?.[0]?.trim() ?? null;

    let venue_name =
      document.querySelector('[data-testid="event-location-name"]')?.textContent?.trim() ||
      document.querySelector('[class*="location"] h2')?.textContent?.trim() ||
      document.querySelector('[class*="location"] h3')?.textContent?.trim() ||
      null;
    let address =
      document.querySelector('[data-testid="event-location-address"]')?.textContent?.trim() ||
      document.querySelector('[class*="address"]')?.textContent?.trim() ||
      null;

    if (biletoPage && (!venue_name || !address)) {
      const biletoLocLine =
        bodyText.match(/evento\s+presencial\s+em\s+[^\n]+/i)?.[0] ??
        bodyText.match(/local\s*:\s*[^\n]+/i)?.[0] ??
        null;
      if (biletoLocLine && !venue_name) {
        const stripped = biletoLocLine.replace(/^local\s*:\s*/i, '').trim();
        venue_name = stripped.split(',')[0]?.trim() || stripped;
      }
    }

    let local_street_line: string | null = null;
    let local_venue_name: string | null = null;
    const localHeading = Array.from(document.querySelectorAll('h2, h3')).find((el) =>
      /^local$/i.test((el.textContent ?? '').trim())
    );
    if (localHeading) {
      const lines: string[] = [];
      let node: Element | null = localHeading.nextElementSibling;
      for (let i = 0; i < 8 && node; i++) {
        const tag = node.tagName.toLowerCase();
        if (tag === 'h2' || tag === 'h3') break;
        const t = (node.textContent ?? '').replace(/\s+/g, ' ').trim();
        if (t) lines.push(t);
        node = node.nextElementSibling;
      }
      const venueFromBlock = lines[0] ?? null;
      if (venueFromBlock && !/^local$/i.test(venueFromBlock)) {
        local_venue_name = venueFromBlock;
      }
      const streetCandidate = lines.find((line) =>
        /\d|r\.|rua|av\.|avenida|largo|praça|rodovi/i.test(line)
      );
      local_street_line = streetCandidate ?? lines[1] ?? null;
    }

    const is_online =
      /evento\s+online|transmiss[aã]o\s+online/i.test(bodyText.slice(0, 6000)) &&
      !/evento\s+presencial/i.test(bodyText.slice(0, 6000));

    const startFromProse = proseDateLine;
    return {
      title,
      image_url,
      start_date: datetimes[0] ?? startFromProse ?? null,
      end_date: datetimes[1] ?? null,
      venue_name,
      address,
      is_online,
      body_text_sample: bodyText.slice(0, 14_000),
      local_street_line,
      local_venue_name,
      meta_description,
    };
  }, isBileto);
}

function domDatesFromText(dom: {
  start_date: string | null;
  end_date: string | null;
  body_text_sample: string;
}): { start_date: string | null; end_date: string | null } {
  const startLooksIso = dom.start_date && /^\d{4}-\d{2}-\d{2}/.test(dom.start_date);
  if (startLooksIso) {
    return { start_date: dom.start_date, end_date: dom.end_date };
  }
  const prose =
    parseSymplaPortugueseProseDateRange(dom.start_date ?? '') ??
    parseSymplaPortugueseProseDateRange(dom.body_text_sample);
  if (!prose) return { start_date: dom.start_date, end_date: dom.end_date };
  return { start_date: prose.start_date, end_date: prose.end_date };
}

function domLocationFromText(dom: {
  venue_name: string | null;
  address: string | null;
  body_text_sample: string;
  local_street_line: string | null;
  local_venue_name: string | null;
}): {
  venue_name: string | null;
  address: string | null;
  listing_city_name: string | null;
  listing_state_code: string | null;
} {
  const fromLine = parseSymplaPresencialLocationLine(dom.body_text_sample);
  let venue_name =
    dom.venue_name ?? dom.local_venue_name ?? fromLine?.venue_name ?? null;
  let address = dom.address ?? fromLine?.address ?? null;
  let listing_city_name = fromLine?.city_name ?? null;
  let listing_state_code = fromLine?.state_code ?? null;

  if (dom.local_street_line && listing_city_name && listing_state_code) {
    const merged = mergeSymplaLocalStreetWithCity(
      dom.local_street_line,
      listing_city_name,
      listing_state_code
    );
    if (merged) address = merged;
  }

  if (!venue_name && fromLine?.venue_name) venue_name = fromLine.venue_name;
  return { venue_name, address, listing_city_name, listing_state_code };
}

function toIsoDate(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toISOString();
}

function trimDescription(value: string | null | undefined): string | null {
  if (!value?.trim()) return null;
  const normalized = value.replace(/\s+/g, ' ').trim();
  return normalized.length >= 8 ? normalized.slice(0, 4000) : null;
}

function firstNonEmptyString(...values: Array<string | null | undefined>): string | null {
  for (const value of values) {
    const trimmed = value?.trim();
    if (trimmed) return trimmed;
  }
  return null;
}

function mergeSymplaParsedEventPages(
  base: NormalizedSymplaEvent,
  overlay: {
    jsonLd: Record<string, JsonValue> | null;
    dom: Awaited<ReturnType<typeof domFallback>>;
    sympla_category: string | null;
    app_category: NormalizedSymplaEvent['app_category'];
    ticketUrl: string;
    citySlug: string;
    scrapedAtIso: string;
  }
): NormalizedSymplaEvent {
  const { jsonLd, dom, sympla_category, app_category, ticketUrl, citySlug, scrapedAtIso } = overlay;
  const domDates = domDatesFromText(dom);
  const domLoc = domLocationFromText(dom);

  const title = firstNonEmptyString(asString(jsonLd?.name), dom.title, base.title) ?? base.title;
  const startRaw =
    firstNonEmptyString(asString(jsonLd?.startDate), domDates.start_date, base.start_date) ??
    base.start_date;
  const start_date = /^\d{4}-\d{2}-\d{2}/.test(startRaw) ? toIsoDate(startRaw) : startRaw;
  const endRaw =
    firstNonEmptyString(asString(jsonLd?.endDate), domDates.end_date, dom.end_date, base.end_date) ??
    null;
  const end_date = endRaw
    ? /^\d{4}-\d{2}-\d{2}/.test(endRaw)
      ? toIsoDate(endRaw)
      : endRaw
    : null;

  const { lat, lng, venueName, address } = geoFromLocation(jsonLd?.location);
  const venue_name = firstNonEmptyString(venueName, domLoc.venue_name, base.venue_name);
  const addressFormatted = firstNonEmptyString(address, domLoc.address, base.address);

  const imageFromLd = jsonLd?.image;
  let image_url: string | null = base.image_url;
  if (typeof imageFromLd === 'string') image_url = imageFromLd;
  else if (Array.isArray(imageFromLd) && typeof imageFromLd[0] === 'string') image_url = imageFromLd[0];
  else if (imageFromLd && typeof imageFromLd === 'object' && !Array.isArray(imageFromLd)) {
    image_url = asString((imageFromLd as Record<string, JsonValue>).url) ?? image_url;
  }
  image_url = image_url ?? dom.image_url;

  const description = trimDescription(
    firstNonEmptyString(asString(jsonLd?.description), dom.meta_description, base.description)
  );

  const coordinates: [number, number] | null =
    lat != null && lng != null
      ? [lng, lat]
      : base.latitude != null && base.longitude != null
        ? [base.longitude, base.latitude]
        : base.coordinates;

  const is_online = isOnlineFromJsonLd(jsonLd) || dom.is_online || base.is_online;
  const is_free = jsonLd != null ? isFreeFromOffers(jsonLd.offers) : base.is_free;

  return {
    ...base,
    title,
    description,
    start_date,
    end_date,
    venue_name,
    address: addressFormatted,
    latitude: lat ?? base.latitude,
    longitude: lng ?? base.longitude,
    coordinates,
    image_url,
    is_free,
    is_online,
    sympla_category: sympla_category ?? base.sympla_category,
    app_category,
    ticket_url: ticketUrl,
    scraped_at: scrapedAtIso,
    city_slug: citySlug,
    listing_city_name: domLoc.listing_city_name ?? base.listing_city_name,
    listing_state_code: domLoc.listing_state_code ?? base.listing_state_code,
  };
}

export async function parseSymplaEventPage(
  page: Page,
  ticketUrl: string,
  citySlug: string,
  scrapedAtIso: string
): Promise<NormalizedSymplaEvent | null> {
  const external_id = symplaExternalIdFromUrl(ticketUrl);
  if (!external_id) return null;

  const isBileto = isSymplaBiletoEventUrl(ticketUrl);
  let fromNextData: NormalizedSymplaEvent | null = null;
  if (isBileto) {
    fromNextData = await readSymplaEventFromNextData(page, ticketUrl, citySlug, scrapedAtIso);
  }

  const jsonLd = await readJsonLdEvent(page);
  const dom = await domFallback(page, isBileto);
  const sympla_category = await readSymplaCategoryFromDom(page);
  const mappedCategory = mapSymplaCategoryToApp(sympla_category);
  const app_category = mappedCategory ?? fromNextData?.app_category ?? 'shows';

  if (fromNextData) {
    return mergeSymplaParsedEventPages(
      { ...fromNextData, external_id, ticket_url: ticketUrl },
      {
        jsonLd,
        dom,
        sympla_category,
        app_category,
        ticketUrl,
        citySlug,
        scrapedAtIso,
      }
    );
  }

  const title = asString(jsonLd?.name) ?? dom.title;
  const domDates = domDatesFromText(dom);
  const startRaw = asString(jsonLd?.startDate) ?? domDates.start_date;
  if (!title || !startRaw) return null;

  const start_date = /^\d{4}-\d{2}-\d{2}/.test(startRaw) ? toIsoDate(startRaw) : startRaw;
  const endRaw = asString(jsonLd?.endDate) ?? domDates.end_date ?? dom.end_date;
  const end_date = endRaw
    ? /^\d{4}-\d{2}-\d{2}/.test(endRaw)
      ? toIsoDate(endRaw)
      : endRaw
    : null;

  const imageFromLd = jsonLd?.image;
  let image_url: string | null = null;
  if (typeof imageFromLd === 'string') image_url = imageFromLd;
  else if (Array.isArray(imageFromLd) && typeof imageFromLd[0] === 'string') image_url = imageFromLd[0];
  else if (imageFromLd && typeof imageFromLd === 'object' && !Array.isArray(imageFromLd)) {
    image_url = asString((imageFromLd as Record<string, JsonValue>).url);
  }
  image_url = image_url ?? dom.image_url;

  const { lat, lng, venueName, address } = geoFromLocation(jsonLd?.location);
  const domLoc = domLocationFromText(dom);
  const venue_name = venueName ?? domLoc.venue_name;
  const addressFormatted = address ?? domLoc.address;
  const listing_city_name = domLoc.listing_city_name;
  const listing_state_code = domLoc.listing_state_code;

  const is_online = isOnlineFromJsonLd(jsonLd) || dom.is_online;
  const coordinates: [number, number] | null =
    lat != null && lng != null ? [lng, lat] : null;

  const description = trimDescription(
    firstNonEmptyString(asString(jsonLd?.description), dom.meta_description)
  );

  return {
    external_id,
    source: 'sympla',
    title,
    description,
    start_date,
    end_date,
    venue_name,
    address: addressFormatted,
    latitude: lat,
    longitude: lng,
    coordinates,
    image_url,
    is_free: isFreeFromOffers(jsonLd?.offers),
    is_online,
    sympla_category,
    app_category,
    ticket_url: ticketUrl,
    scraped_at: scrapedAtIso,
    city_slug: citySlug,
    listing_city_name,
    listing_state_code,
  };
}