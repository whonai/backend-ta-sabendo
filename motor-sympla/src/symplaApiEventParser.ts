import type { NormalizedSymplaEvent } from './types.js';
import { mapSymplaCategoryToApp } from './symplaAppCategory.js';
import { symplaExternalIdFromUrl, normalizeSymplaEventUrl } from './symplaUrl.js';

function asRecord(value: unknown): Record<string, unknown> | null {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function pickString(obj: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const v = obj[key];
    if (typeof v === 'string' && v.trim()) return v.trim();
    if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  }
  return null;
}

function categoryFromApi(obj: Record<string, unknown>): string | null {
  const direct = pickString(obj, [
    'sympla_category',
    'category',
    'category_name',
    'categoryName',
    'event_category',
  ]);
  if (direct) return direct;
  const nested = obj.category;
  const catObj = asRecord(nested);
  if (catObj) {
    return pickString(catObj, ['name', 'title', 'label']);
  }
  const eventType = pickString(obj, ['event_type', 'type']);
  if (eventType && !/^normal$/i.test(eventType)) return eventType;
  return null;
}

function parseIsoDate(value: string | null): string | null {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toISOString();
}

function looksLikeSymplaTicketUrl(href: string): boolean {
  if (href.includes('/evento/')) return true;
  return /bileto\.sympla\.com\.br\/event\/\d+/i.test(href);
}

function eventUrlFromApiObject(obj: Record<string, unknown>): string | null {
  const direct = pickString(obj, ['url', 'event_url', 'ticket_url', 'link', 'permalink']);
  if (direct && looksLikeSymplaTicketUrl(direct)) {
    return normalizeSymplaEventUrl(direct);
  }
  const slug = pickString(obj, ['slug', 'event_slug', 'url_slug']);
  const id = obj.id ?? obj.event_id ?? obj.eventId;
  if (slug && (typeof id === 'string' || typeof id === 'number')) {
    const idStr = String(id).trim();
    if (/^\d+$/.test(idStr)) {
      return normalizeSymplaEventUrl(`https://www.sympla.com.br/evento/${slug}/${idStr}`);
    }
  }
  return null;
}

function geoFromApiLocation(obj: Record<string, unknown>): {
  lat: number | null;
  lng: number | null;
  venue_name: string | null;
  address: string | null;
} {
  const loc = asRecord(obj.location) ?? asRecord(obj.venue) ?? asRecord(obj.place);
  if (!loc) {
    const addressOnly = pickString(obj, ['address', 'full_address', 'location_name']);
    const venueOnly = pickString(obj, ['venue_name', 'venueName', 'place_name']);
    return { lat: null, lng: null, venue_name: venueOnly, address: addressOnly };
  }

  const venue_name = pickString(loc, ['name', 'venue_name']);
  const address =
    pickString(loc, ['address', 'full_address', 'street']) ??
    pickString(obj, ['address', 'full_address']);

  let lat: number | null = null;
  let lng: number | null = null;
  const geo = asRecord(loc.geo) ?? asRecord(loc.coordinates);
  if (geo) {
    const latRaw = geo.latitude ?? geo.lat;
    const lngRaw = geo.longitude ?? geo.lng;
    lat = typeof latRaw === 'number' ? latRaw : latRaw != null ? Number(latRaw) : NaN;
    lng = typeof lngRaw === 'number' ? lngRaw : lngRaw != null ? Number(lngRaw) : NaN;
    if (Number.isNaN(lat)) lat = null;
    if (Number.isNaN(lng)) lng = null;
  }
  if (lat == null || lng == null) {
    const latTop = loc.latitude ?? loc.lat;
    const lngTop = loc.longitude ?? loc.lon ?? loc.lng;
    const latN = typeof latTop === 'number' ? latTop : latTop != null ? Number(latTop) : NaN;
    const lngN = typeof lngTop === 'number' ? lngTop : lngTop != null ? Number(lngTop) : NaN;
    if (Number.isFinite(latN) && Number.isFinite(lngN)) {
      lat = latN;
      lng = lngN;
    }
  }

  return { lat, lng, venue_name, address };
}

function looksLikeApiEventObject(obj: Record<string, unknown>): boolean {
  const id = obj.id ?? obj.event_id ?? obj.eventId;
  const title = pickString(obj, ['title', 'name', 'event_name']);
  const hasId = typeof id === 'string' || typeof id === 'number';
  return Boolean(hasId && title);
}

function normalizedEventFromApiObject(
  obj: Record<string, unknown>,
  citySlug: string,
  scrapedAtIso: string
): NormalizedSymplaEvent | null {
  if (!looksLikeApiEventObject(obj)) return null;

  const ticketUrl = eventUrlFromApiObject(obj);
  const externalFromUrl = ticketUrl ? symplaExternalIdFromUrl(ticketUrl) : null;
  const idRaw = obj.id ?? obj.event_id ?? obj.eventId;
  const external_id = externalFromUrl ?? (idRaw != null ? String(idRaw).trim() : '');
  if (!external_id) return null;

  const title = pickString(obj, ['title', 'name', 'event_name']);
  const startRaw = pickString(obj, ['start_date', 'startDate', 'start', 'start_datetime']);
  if (!title || !startRaw) return null;

  const sympla_category = categoryFromApi(obj);
  const app_category = mapSymplaCategoryToApp(sympla_category);
  if (!app_category) {
    /* curadoria filtra depois; mantém app_category temporário se categoria mapeável falhar */
  }

  const endRaw = pickString(obj, ['end_date', 'endDate', 'end', 'end_datetime']);
  const { lat, lng, venue_name, address } = geoFromApiLocation(obj);

  const onlineFlags = [obj.is_online, obj.isOnline, obj.online, obj.event_type];
  const is_online = onlineFlags.some(
    (v) => v === true || (typeof v === 'string' && /online|virtual/i.test(v))
  );

  const image_url =
    pickString(obj, ['image_url', 'imageUrl', 'cover', 'banner']) ??
    (Array.isArray(obj.images) && typeof obj.images[0] === 'string' ? obj.images[0] : null);

  const is_free =
    obj.is_free === true ||
    obj.free === true ||
    (typeof obj.price === 'string' && /gr[aá]tis|free|0/i.test(obj.price));

  const ticket_url =
    ticketUrl ?? `https://www.sympla.com.br/evento/-/${external_id}`;

  const start_date = parseIsoDate(startRaw)!;
  const end_date = parseIsoDate(endRaw);
  const coordinates: [number, number] | null =
    lat != null && lng != null ? [lng, lat] : null;

  return {
    external_id,
    source: 'sympla',
    title,
    start_date,
    end_date,
    venue_name,
    address,
    latitude: lat,
    longitude: lng,
    coordinates,
    image_url,
    is_free,
    is_online,
    sympla_category,
    app_category: app_category ?? ('shows' as const),
    ticket_url,
    scraped_at: scrapedAtIso,
    city_slug: citySlug,
  };
}

export function extractSymplaEventsFromApiJson(
  json: unknown,
  citySlug: string,
  scrapedAtIso: string
): NormalizedSymplaEvent[] {
  const byId = new Map<string, NormalizedSymplaEvent>();

  const visit = (value: unknown): void => {
    if (value == null) return;
    if (Array.isArray(value)) {
      for (const item of value) visit(item);
      return;
    }
    const obj = asRecord(value);
    if (!obj) return;

    if (looksLikeApiEventObject(obj)) {
      const ev = normalizedEventFromApiObject(obj, citySlug, scrapedAtIso);
      if (ev) {
        const prev = byId.get(ev.external_id);
        if (!prev || (ev.address && !prev.address)) byId.set(ev.external_id, ev);
      }
    }

    for (const v of Object.values(obj)) visit(v);
  };

  visit(json);
  return [...byId.values()];
}

function startTimeMs(iso: string | undefined): number {
  if (!iso?.trim()) return Number.POSITIVE_INFINITY;
  const t = new Date(iso).getTime();
  return Number.isNaN(t) ? Number.POSITIVE_INFINITY : t;
}

/** Ordem cronológica (listagem Sympla) para early stop na paginação. */
export function sortSymplaEventsByStartDate(events: NormalizedSymplaEvent[]): NormalizedSymplaEvent[] {
  return [...events].sort((a, b) => startTimeMs(a.start_date) - startTimeMs(b.start_date));
}

/** Dados mínimos vindos da API (discovery-bff/search) para pular página de evento. */
export function isSymplaApiEventDetailComplete(event: NormalizedSymplaEvent): boolean {
  if (event.is_online) return false;
  const hasSchedule = Boolean(event.title && event.start_date && event.external_id);
  const hasAddressOrVenue =
    (event.address ?? '').trim().length >= 8 || (event.venue_name ?? '').trim().length >= 2;
  const hasCategory = (event.sympla_category ?? '').trim().length > 1;
  const hasGeoPin = event.latitude != null && event.longitude != null;
  const hasPlace = hasAddressOrVenue && (hasCategory || hasGeoPin);
  return hasSchedule && hasPlace;
}