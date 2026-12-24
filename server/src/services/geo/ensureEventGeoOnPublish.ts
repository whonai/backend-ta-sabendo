import type { GeoPrecision } from './ingestGeoValidation';
import { resolveInstagramIngestGeo } from './instagramIngestGeo';
import {
  cityGeoTargetFromSlug,
  isMapPublishableEventCoordinate,
  isPlausibleEventCoordinate,
  readCitySlugFromDocument,
} from './ingestGeoValidation';
import { isPublicEventStatus } from '../../utils/publicEvents';
import { isCoordOnCityTerrestrialLand } from './cityTerrestrialGeo';
import {
  applyEventGeoResolutionToDoc,
  resolveEventGeoZeroLoss,
} from './eventGeoResolution';
import type { EventGeoStatus } from './eventGeoTypes';
import { buildFlyerAddressRaw } from '../eventExtractor/flyerLocationCandidates';

function readCoordinates(row: Record<string, unknown>): { lat: number; lng: number } | null {
  const coords = row.coordinates as { lat?: unknown; lng?: unknown } | undefined;
  const lat = coords?.lat != null ? Number(coords.lat) : Number.NaN;
  const lng = coords?.lng != null ? Number(coords.lng) : Number.NaN;
  if (Number.isFinite(lat) && Number.isFinite(lng)) {
    return { lat, lng };
  }
  const loc = row.location as { coordinates?: unknown[] } | undefined;
  const arr = loc?.coordinates;
  if (Array.isArray(arr) && arr.length >= 2) {
    const lngFromLoc = Number(arr[0]);
    const latFromLoc = Number(arr[1]);
    if (Number.isFinite(latFromLoc) && Number.isFinite(lngFromLoc)) {
      return { lat: latFromLoc, lng: lngFromLoc };
    }
  }
  return null;
}

function deriveGeoStatusFromPrecision(
  precision: GeoPrecision | string | undefined,
  mapPinVisible: boolean
): EventGeoStatus {
  if (!mapPinVisible) return 'needs_review';
  if (precision === 'city_center') return 'fallback_center';
  return 'verified';
}

function applyGeoToDoc(
  doc: Record<string, unknown>,
  lat: number,
  lng: number,
  geoPrecision?: GeoPrecision,
  geoStatus?: EventGeoStatus
): void {
  doc.coordinates = { lat, lng };
  doc.location = { type: 'Point', coordinates: [lng, lat] };
  if (geoPrecision) {
    doc.geoPrecision = geoPrecision;
  }
  if (geoStatus) {
    doc.geoStatus = geoStatus;
  }
}

export function hasGeocodePlaceHint(doc: Record<string, unknown>): boolean {
  const address = String(doc.address || '').trim();
  const venueName = String(doc.venueName || '').trim();
  return (
    address.length >= 4 ||
    (venueName.length >= 2 && venueName !== 'Local a confirmar')
  );
}

/** Pin já refinado em terra — não forçar nova busca salvo centro genérico com endereço/local. */
function shouldKeepExistingCoordinates(
  doc: Record<string, unknown>,
  existing: { lat: number; lng: number },
  citySlug: string
): boolean {
  if (!isPlausibleEventCoordinate(existing.lat, existing.lng, citySlug)) {
    return false;
  }
  if (!isCoordOnCityTerrestrialLand(citySlug, existing.lat, existing.lng)) {
    return false;
  }
  const precision = String(doc.geoPrecision ?? '').trim();
  if (
    precision === 'exact' ||
    precision === 'approximate' ||
    precision === 'neighborhood'
  ) {
    return true;
  }
  if (
    (precision === 'city_center' || precision === 'pending' || !precision) &&
    hasGeocodePlaceHint(doc)
  ) {
    return false;
  }
  return true;
}

function ensureAddressRaw(doc: Record<string, unknown>): void {
  if (String(doc.addressRaw || '').trim()) return;
  const raw = buildFlyerAddressRaw({
    venueName: String(doc.venueName || ''),
    neighborhood: String(doc.neighborhood || ''),
    suggestedAddress: String(doc.address || ''),
    city: String(doc.municipalityName || ''),
    state: String(doc.municipalityUf || ''),
  });
  if (raw) doc.addressRaw = raw;
}

/**
 * Garante geo ao publicar/curar sem bloquear o fluxo: sempre retorna documento atualizado.
 */
export async function ensureEventGeoOnPublish(
  row: Record<string, unknown>
): Promise<{ doc: Record<string, unknown>; geocodedOnPublish: boolean }> {
  const doc = { ...row };
  ensureAddressRaw(doc);
  const citySlug = readCitySlugFromDocument(doc);
  const existing = readCoordinates(doc);

  if (existing && shouldKeepExistingCoordinates(doc, existing, citySlug)) {
    const status =
      (doc.geoStatus as EventGeoStatus | undefined) ||
      deriveGeoStatusFromPrecision(String(doc.geoPrecision || 'exact'), true);
    applyGeoToDoc(doc, existing.lat, existing.lng, doc.geoPrecision as GeoPrecision | undefined, status);
    return { doc, geocodedOnPublish: false };
  }

  if (existing) {
    delete doc.coordinates;
    delete doc.location;
    doc.geoPrecision = 'pending';
  }

  const address = String(doc.address || '').trim();
  const venueName = String(doc.venueName || '').trim() || 'Local a confirmar';
  const neighborhood = String(doc.neighborhood || '').trim();

  try {
    const ingestHit = await resolveInstagramIngestGeo({
      lat: Number.NaN,
      lng: Number.NaN,
      address,
      venueName,
      citySlug,
    });

    if (ingestHit) {
      const geoStatus = deriveGeoStatusFromPrecision(ingestHit.geoPrecision, true);
      applyGeoToDoc(doc, ingestHit.lat, ingestHit.lng, ingestHit.geoPrecision, geoStatus);
      return { doc, geocodedOnPublish: true };
    }

    const target = cityGeoTargetFromSlug(citySlug);
    const municipalityName = String(doc.municipalityName || target.cityName || '').trim();
    const municipalityUf = String(doc.municipalityUf || target.stateCode || 'BA')
      .trim()
      .toUpperCase()
      .slice(0, 2);

    const locationCandidates = Array.isArray(doc.locationCandidates)
      ? (doc.locationCandidates as Parameters<typeof resolveEventGeoZeroLoss>[0]['locationCandidates'])
      : undefined;

    const resolution = await resolveEventGeoZeroLoss({
      suggestedAddress: address,
      venueName,
      neighborhood,
      city: municipalityName || target.cityName,
      state: municipalityUf || target.stateCode,
      locationCandidates,
      enableWebSearchVenueFallback: true,
    });

    applyEventGeoResolutionToDoc(doc, resolution);
    doc.geoStatus = resolution.geoStatus;
    if (!doc.citySlug) {
      doc.citySlug = resolution.citySlug;
    }
    return { doc, geocodedOnPublish: true };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    // eslint-disable-next-line no-console
    console.error(`[Events] Geocode na publicação (zero-loss): ${message}`);
    applyEventGeoResolutionToDoc(doc, {
      lat: null,
      lng: null,
      geoPrecision: 'pending',
      geoStatus: 'needs_review',
      citySlug,
      resolvedAddress: address,
      mapPinVisible: false,
    });
    return { doc, geocodedOnPublish: false };
  }
}

export function shouldRefreshGeocodeOnAdminPatch(
  patch: Record<string, unknown>,
  ctx: {
    locationFieldsTouched: boolean;
    coordinatesInBody: boolean;
    effectiveStatus: string;
    isPublishing: boolean;
  }
): boolean {
  if (ctx.isPublishing) return true;

  const status = ctx.effectiveStatus.trim();
  const eligible =
    status === 'pending' ||
    status === 'pending_location' ||
    isPublicEventStatus(status);
  if (!eligible) return false;

  if (ctx.locationFieldsTouched && !ctx.coordinatesInBody) return true;

  const existing = readCoordinates(patch);
  const citySlug = readCitySlugFromDocument(patch);
  const coordsInvalid =
    !existing || !isMapPublishableEventCoordinate(existing.lat, existing.lng, citySlug);
  if (coordsInvalid && hasGeocodePlaceHint(patch) && !ctx.coordinatesInBody) {
    return true;
  }
  return false;
}

export function clearCoordinatesForGeocodeRefresh(patch: Record<string, unknown>): void {
  delete patch.coordinates;
  delete patch.location;
  patch.geoPrecision = 'pending';
  patch.geoStatus = 'needs_review';
}

export function syncEventLocationFromCoordinates(patch: Record<string, unknown>): void {
  const coords = patch.coordinates as { lat?: unknown; lng?: unknown } | undefined;
  if (!coords) return;
  const lat = Number(coords.lat);
  const lng = Number(coords.lng);
  const citySlug = readCitySlugFromDocument(patch);
  if (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    isPlausibleEventCoordinate(lat, lng, citySlug) &&
    isCoordOnCityTerrestrialLand(citySlug, lat, lng)
  ) {
    patch.location = { type: 'Point', coordinates: [lng, lat] };
    const precision = String(patch.geoPrecision || 'exact');
    patch.geoStatus = deriveGeoStatusFromPrecision(precision, true);
    return;
  }
  delete patch.coordinates;
  delete patch.location;
  patch.geoPrecision = 'pending';
  patch.geoStatus = 'needs_review';
}