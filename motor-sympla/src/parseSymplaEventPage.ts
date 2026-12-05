import type { Page } from 'playwright';
import type { NormalizedSymplaEvent } from './types.js';
import { symplaExternalIdFromUrl } from './symplaUrl.js';

type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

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
  if (types.some((t) => t === 'Event' || t === 'SocialEvent')) return obj;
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

function priceIsFree(offers: JsonValue | undefined): boolean {
  if (offers == null) return false;
  const list = Array.isArray(offers) ? offers : [offers];
  for (const item of list) {
    if (item == null || typeof item !== 'object' || Array.isArray(item)) continue;
    const o = item as Record<string, JsonValue>;
    const price = o.price ?? o.lowPrice ?? o.highPrice;
    if (price === 0 || price === '0') return true;
    const num = typeof price === 'number' ? price : price != null ? Number(price) : NaN;
    if (Number.isFinite(num) && num === 0) return true;
  }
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

async function domFallback(page: Page): Promise<{
  title: string | null;
  image_url: string | null;
  start_date: string | null;
  end_date: string | null;
  venue_name: string | null;
  address: string | null;
}> {
  return page.evaluate(() => {
    const meta = (prop: string) =>
      document.querySelector(`meta[property="${prop}"]`)?.getAttribute('content')?.trim() || null;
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
    const venue_name =
      document.querySelector('[data-testid="event-location-name"]')?.textContent?.trim() ||
      document.querySelector('[class*="location"] h2')?.textContent?.trim() ||
      null;
    const address =
      document.querySelector('[data-testid="event-location-address"]')?.textContent?.trim() ||
      document.querySelector('[class*="address"]')?.textContent?.trim() ||
      null;
    return {
      title,
      image_url,
      start_date: datetimes[0] ?? null,
      end_date: datetimes[1] ?? null,
      venue_name,
      address,
    };
  });
}

export async function parseSymplaEventPage(
  page: Page,
  ticketUrl: string,
  citySlug: string,
  scrapedAtIso: string
): Promise<NormalizedSymplaEvent | null> {
  const external_id = symplaExternalIdFromUrl(ticketUrl);
  if (!external_id) return null;

  const jsonLd = await readJsonLdEvent(page);
  const dom = await domFallback(page);

  const title = asString(jsonLd?.name) ?? dom.title;
  const start_date = asString(jsonLd?.startDate) ?? dom.start_date;
  if (!title || !start_date) return null;

  const end_date = asString(jsonLd?.endDate) ?? dom.end_date;
  const imageFromLd = jsonLd?.image;
  let image_url: string | null = null;
  if (typeof imageFromLd === 'string') image_url = imageFromLd;
  else if (Array.isArray(imageFromLd) && typeof imageFromLd[0] === 'string') image_url = imageFromLd[0];
  else if (imageFromLd && typeof imageFromLd === 'object' && !Array.isArray(imageFromLd)) {
    image_url = asString((imageFromLd as Record<string, JsonValue>).url);
  }
  image_url = image_url ?? dom.image_url;

  const { lat, lng, venueName, address } = geoFromLocation(jsonLd?.location);
  const venue_name = venueName ?? dom.venue_name;
  const addressFormatted = address ?? dom.address;

  return {
    external_id,
    source: 'sympla',
    title,
    start_date,
    end_date: end_date ?? null,
    venue_name,
    address: addressFormatted,
    latitude: lat,
    longitude: lng,
    image_url,
    is_free: priceIsFree(jsonLd?.offers),
    ticket_url: ticketUrl,
    scraped_at: scrapedAtIso,
    city_slug: citySlug,
  };
}