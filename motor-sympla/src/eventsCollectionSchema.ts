import type { GeoPrecision } from './ingestGeoValidation.js';
import { normalizeEventIngestPayload } from './normalizeEventPayload.js';
import type { NormalizedSymplaEvent } from './types.js';
import { parseSymplaEventArtists } from './symplaEventArtistsExtraction.js';

/** Campos legados/telemetria removidos na ingestão (Instagram e Sympla). */
export const EVENTS_INGEST_LEGACY_UNSET: string[] = [
  'artist',
  'dayLabel',
  'detectedAt',
  'incompleteFields',
  'extractionConfidence',
  'eventPushNotifiedAt',
  'eventPushLastSent',
  'eventPushLastSubscriptionCount',
  'interestedCount',
  'goingCount',
  'currentAttendees',
  'confirmationsCount',
  'disputesCount',
  'evidenceCount',
  'date',
  'startTime',
  'endTime',
  'start_date',
  'end_date',
  'expires_at',
  'external_id',
  'city_slug',
  'origin',
  'sympla_category',
  'app_category',
  'ticket_url',
  'is_free',
  'scraped_at',
  'is_online',
  'sourceInstagramUsername',
  'sourceMediaId',
  'extractedText',
  'description',
  'possibleDuplicateOf',
  'reliabilityScore',
  'hasUserRsvpGoing',
  'hasUserRsvpInterested',
  'hasUserCheckedIn',
  'hasUserConfirmed',
  'createdBy',
  'venueId',
];

export const EVENTS_EXPIRES_TTL_SECONDS = 86_400;
export const EVENTS_EXPIRES_TTL_INDEX = 'events_expires_at_ttl';
export const SOURCE_EXTERNAL_ID_INDEX = 'events_source_external_id_unique';
export const EVENTS_CITY_SLUG_UPDATED_AT_INDEX = 'events_citySlug_updatedAt';

const TZ_OFFSET = '-03:00';

export function bahiaYmdHmToStartDate(ymd: string, hm: string): Date {
  const pad = (n: number) => String(n).padStart(2, '0');
  const [y, m, d] = ymd.split('-').map(Number);
  const [h, min] = hm.split(':').map(Number);
  const iso = `${y}-${pad(m)}-${pad(d)}T${pad(h)}:${pad(min)}:00${TZ_OFFSET}`;
  const dt = new Date(iso);
  return Number.isNaN(dt.getTime()) ? new Date() : dt;
}

export function startDateFromIsoString(iso: string): Date {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) {
    throw new Error(`startDate ISO inválido: ${iso}`);
  }
  return dt;
}

/** Fim do evento ou início + 12h (padrão ingestão). */
export function computeExpiresAtFromStart(start: Date, endIso?: string | null): Date {
  if (endIso) {
    const end = new Date(endIso);
    if (!Number.isNaN(end.getTime()) && end.getTime() > start.getTime()) {
      return end;
    }
  }
  return new Date(start.getTime() + 12 * 60 * 60 * 1000);
}

export function computeSymplaEventExpiresAt(event: NormalizedSymplaEvent): Date {
  const start = startDateFromIsoString(event.start_date);
  return computeExpiresAtFromStart(start, event.end_date);
}

export function municipalityToCitySlug(name: string, uf: string): string {
  const slug = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const ufSlug = uf.trim().toLowerCase();
  return slug && ufSlug ? `${slug}-${ufSlug}` : slug || ufSlug;
}

/** Ex.: "Salvador - BA", "Feira de Santana, BA" → citySlug sympla. */
export function extractCitySlugFromAddressOrText(text: string): string | null {
  const t = text.trim();
  if (!t) return null;

  const dash = t.match(
    /([A-Za-zÀ-ú][A-Za-zÀ-ú\s]{2,40}?)\s*[-–,]\s*(BA|SP|RJ|MG|PE|CE|DF|GO|PR|RS|SC|ES|PA|AM|MT|MS|PB|RN|AL|SE|PI|MA|TO|RO|AC|AP|RR)\b/i
  );
  if (dash) {
    return municipalityToCitySlug(dash[1].trim(), dash[2].toUpperCase());
  }
  return null;
}

export type IngestEventsCollectionDoc = {
  id?: string;
  externalId: string;
  source: 'instagram' | 'sympla';
  title: string;
  artists?: string[];
  category: string;
  startDate: Date;
  expiresAt: Date;
  venueName: string;
  neighborhood?: string;
  address?: string;
  citySlug: string;
  location?: { type: 'Point'; coordinates: [number, number] };
  price?: string;
  isFree: boolean;
  imageUrl?: string;
  externalLink: string;
  status: string;
  geoPrecision?: GeoPrecision;
  createdAt?: string;
  updatedAt?: string;
};

function geoPointFromLatLng(
  lat: number | null | undefined,
  lng: number | null | undefined
): { type: 'Point'; coordinates: [number, number] } | undefined {
  if (lat == null || lng == null || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    return undefined;
  }
  return { type: 'Point', coordinates: [lng, lat] };
}

export type SymplaFilteredOutEventsDoc = IngestEventsCollectionDoc & {
  filterReason: string;
  id: string;
  createdAt: string;
  updatedAt: string;
};

export function symplaEventToFilteredOutDoc(
  event: NormalizedSymplaEvent,
  filterReason: string
): SymplaFilteredOutEventsDoc {
  const startDate = startDateFromIsoString(event.start_date);
  const expiresAt = computeSymplaEventExpiresAt(event);
  const now = event.scraped_at;
  const appId = `sympla-${event.external_id}`;

  return {
    id: appId,
    externalId: event.external_id,
    source: 'sympla',
    title: event.title,
    category: event.app_category,
    startDate,
    expiresAt,
    venueName: event.venue_name?.trim() || 'Local a confirmar',
    address: event.address?.trim() || undefined,
    citySlug: event.city_slug,
    price: event.is_free ? 'Gratuito' : undefined,
    isFree: event.is_free,
    imageUrl: event.image_url?.trim() || undefined,
    externalLink: event.ticket_url,
    status: 'filtered_out',
    filterReason,
    createdAt: now,
    updatedAt: now,
  };
}

export function symplaEventToEventsCollectionDoc(event: NormalizedSymplaEvent): IngestEventsCollectionDoc & {
  id: string;
  createdAt: string;
  updatedAt: string;
} {
  const startDate = startDateFromIsoString(event.start_date);
  const expiresAt = computeSymplaEventExpiresAt(event);
  const lat = event.latitude;
  const lng = event.longitude;
  const location =
    geoPointFromLatLng(lat, lng) ??
    (event.coordinates
      ? { type: 'Point' as const, coordinates: event.coordinates }
      : undefined);

  const now = event.scraped_at;
  const appId = `sympla-${event.external_id}`;

  const description = (event.description || '').trim();
  const artists = parseSymplaEventArtists({
    title: event.title,
    description,
    appCategory: event.app_category,
  });

  const draft: Record<string, unknown> = {
    id: appId,
    externalId: event.external_id,
    source: 'sympla',
    title: event.title,
    ...(description ? { description } : {}),
    ...(artists.length ? { artists } : {}),
    category: event.app_category,
    startDate,
    expiresAt,
    venueName: event.venue_name?.trim() || 'Local a confirmar',
    address: event.address?.trim() || undefined,
    citySlug: event.city_slug,
    ...(location ? { location } : {}),
    ...(lat != null && lng != null ? { coordinates: { lat, lng } } : {}),
    price: event.is_free ? 'Gratuito' : undefined,
    isFree: event.is_free,
    imageUrl: event.image_url?.trim() || undefined,
    externalLink: event.ticket_url,
    status: 'published',
    ...(event.geo_precision ? { geoPrecision: event.geo_precision } : {}),
    createdAt: now,
    updatedAt: now,
  };

  return normalizeEventIngestPayload(draft, {
    fallbackCitySlug: event.city_slug,
    preserveCuratorialStatus: false,
  }) as IngestEventsCollectionDoc & {
    id: string;
    createdAt: string;
    updatedAt: string;
  };
}

export function legacyUnsetPayload(): Record<string, ''> {
  const out: Record<string, ''> = {};
  for (const key of EVENTS_INGEST_LEGACY_UNSET) {
    out[key] = '';
  }
  return out;
}

export function symplaIngestMongoUpdate(
  doc: Record<string, unknown>
): { $set: Record<string, unknown>; $unset: Record<string, ''> } {
  const unset = legacyUnsetPayload();
  for (const key of Object.keys(doc)) {
    if (key in unset) {
      delete unset[key];
    }
  }
  return { $set: doc, $unset: unset };
}