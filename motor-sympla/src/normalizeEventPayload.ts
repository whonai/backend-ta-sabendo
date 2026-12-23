import {
  computeExpiresAtFromStart,
  extractCitySlugFromAddressOrText,
  municipalityToCitySlug,
  startDateFromIsoString,
} from './eventsCollectionSchema.js';
import { cityGeoTargetFromSlug, type GeoPrecision } from './ingestGeoValidation.js';
import { classifyAndNormalizeEventCategory } from './eventAppCategory.js';
import {
  assertEventGeoQueryable,
  readEventGeoPoint,
  syncEventLocationGeoJson,
  writeEventGeoPoint,
} from './eventGeoIntegrity.js';
import { applyTouristDistrictMunicipalityRemap } from './touristDistrictMunicipalityAliases.js';
import { sanitizeArtistsList } from './sanitizeArtistsList.js';

const DEFAULT_CITY_SLUG = 'feira-de-santana-ba';

const CURATORIAL_STATUSES = new Set([
  'pending',
  'rejected',
  'filtered_out',
]);

export type NormalizeEventIngestOptions = {
  /** Mantém status de curadoria (pending/rejected/filtered_out). */
  preserveCuratorialStatus?: boolean;
  /** Slug da coleta quando o documento não traz cidade. */
  fallbackCitySlug?: string;
};

function applyGeo(
  doc: Record<string, unknown>,
  lat: number,
  lng: number,
  geoPrecision?: GeoPrecision
): void {
  writeEventGeoPoint(doc, lat, lng);
  if (geoPrecision) doc.geoPrecision = geoPrecision;
}

function finishNormalizedEvent(doc: Record<string, unknown>): Record<string, unknown> {
  syncEventLocationGeoJson(doc);
  assertEventGeoQueryable(doc);
  return doc;
}

function resolveCitySlug(doc: Record<string, unknown>, fallbackCitySlug?: string): string {
  const direct = String(doc.citySlug || doc.city_slug || '').trim().toLowerCase();
  if (direct) return direct;

  const name = String(doc.municipalityName || '').trim();
  const uf = String(doc.municipalityUf || '').trim();
  if (name && uf) {
    return municipalityToCitySlug(name, uf);
  }

  const fromAddress = extractCitySlugFromAddressOrText(String(doc.address || ''));
  if (fromAddress) return fromAddress;

  const fromVenue = extractCitySlugFromAddressOrText(String(doc.venueName || ''));
  if (fromVenue) return fromVenue;

  const fb = (fallbackCitySlug || DEFAULT_CITY_SLUG).trim().toLowerCase();
  return fb || DEFAULT_CITY_SLUG;
}

function resolveStartDate(doc: Record<string, unknown>): Date {
  const raw = doc.startDate;
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    try {
      return startDateFromIsoString(raw);
    } catch {
      const parsed = new Date(raw);
      if (!Number.isNaN(parsed.getTime())) return parsed;
    }
  }
  const legacyDate = String(doc.date || '').trim();
  const legacyStart = String(doc.startTime || '20:00').trim();
  if (legacyDate && /^\d{4}-\d{2}-\d{2}$/.test(legacyDate)) {
    const [y, m, d] = legacyDate.split('-').map(Number);
    const [h, min] = legacyStart.split(':').map(Number);
    const pad = (n: number) => String(n).padStart(2, '0');
    const iso = `${y}-${pad(m)}-${pad(d)}T${pad(h)}:${pad(min)}:00-03:00`;
    const dt = new Date(iso);
    if (!Number.isNaN(dt.getTime())) return dt;
  }
  return new Date();
}

/**
 * Porta única de normalização antes de persistir na coleção `events`.
 */
export function normalizeEventIngestPayload(
  input: Record<string, unknown>,
  options: NormalizeEventIngestOptions = {}
): Record<string, unknown> {
  const doc = { ...input };
  let citySlug = resolveCitySlug(doc, options.fallbackCitySlug);
  doc.citySlug = citySlug;
  applyTouristDistrictMunicipalityRemap(doc);
  citySlug = String(doc.citySlug || citySlug).trim().toLowerCase();
  doc.citySlug = citySlug;

  const target = cityGeoTargetFromSlug(citySlug);
  if (!String(doc.municipalityName || '').trim()) {
    doc.municipalityName = target.cityName;
  }
  if (!String(doc.municipalityUf || '').trim()) {
    doc.municipalityUf = target.stateCode;
  }

  const startDate = resolveStartDate(doc);
  doc.startDate = startDate;

  let expiresAt = doc.expiresAt;
  if (!(expiresAt instanceof Date) || Number.isNaN(expiresAt.getTime())) {
    if (typeof expiresAt === 'string' && expiresAt.trim()) {
      const parsed = new Date(expiresAt);
      expiresAt = Number.isNaN(parsed.getTime()) ? null : parsed;
    } else {
      expiresAt = null;
    }
  }
  if (!expiresAt) {
    const endRaw =
      typeof doc.end_date === 'string'
        ? doc.end_date
        : typeof doc.endTime === 'string'
          ? `${String(doc.date || '')}T${doc.endTime}:00-03:00`
          : null;
    expiresAt = computeExpiresAtFromStart(startDate, endRaw);
  }
  doc.expiresAt = expiresAt;

  let coords = readEventGeoPoint(doc);
  if (!coords) {
    applyGeo(doc, target.centerLat, target.centerLng, 'city_center');
    coords = { lat: target.centerLat, lng: target.centerLng };
  } else {
    const precision =
      (doc.geoPrecision as GeoPrecision | undefined) ||
      ('exact' as GeoPrecision);
    applyGeo(doc, coords.lat, coords.lng, precision);
  }

  const status = String(doc.status || '').trim();
  const preserve = options.preserveCuratorialStatus !== false;
  if (preserve && CURATORIAL_STATUSES.has(status)) {
    return finishNormalizedEvent(doc);
  }

  if (status === 'pending_location') {
    doc.status = 'published';
  }

  doc.category = classifyAndNormalizeEventCategory(doc);

  if (doc.artists != null) {
    try {
      const artists = sanitizeArtistsList(doc.artists);
      if (artists.length > 0) {
        doc.artists = artists;
      } else {
        delete doc.artists;
      }
    } catch {
      delete doc.artists;
    }
  }

  return finishNormalizedEvent(doc);
}