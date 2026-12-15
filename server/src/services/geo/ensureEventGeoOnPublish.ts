import type { GeoPrecision } from './ingestGeoValidation';
import { resolveFlyerIaGeo } from './flyerIaGeocode';
import { resolveInstagramIngestGeo } from './instagramIngestGeo';
import {
  cityGeoTargetFromSlug,
  isPlausibleEventCoordinate,
  readCitySlugFromDocument,
} from './ingestGeoValidation';
import { isPublicEventStatus } from '../../utils/publicEvents';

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

function applyGeoToDoc(
  doc: Record<string, unknown>,
  lat: number,
  lng: number,
  geoPrecision?: GeoPrecision
): void {
  doc.coordinates = { lat, lng };
  doc.location = { type: 'Point', coordinates: [lng, lat] };
  if (geoPrecision) {
    doc.geoPrecision = geoPrecision;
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

/** Pin já refinado — não forçar nova busca salvo centro genérico com endereço/local. */
function shouldKeepExistingCoordinates(
  doc: Record<string, unknown>,
  existing: { lat: number; lng: number },
  citySlug: string
): boolean {
  if (!isPlausibleEventCoordinate(existing.lat, existing.lng, citySlug)) {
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

/**
 * Garante pin no mapa ao publicar (approve / publish): geocode se faltar coordenada finita.
 */
export async function ensureEventGeoOnPublish(
  row: Record<string, unknown>
): Promise<{ doc: Record<string, unknown>; geocodedOnPublish: boolean }> {
  const doc = { ...row };
  const citySlug = readCitySlugFromDocument(doc);
  const existing = readCoordinates(doc);
  if (existing && shouldKeepExistingCoordinates(doc, existing, citySlug)) {
    applyGeoToDoc(doc, existing.lat, existing.lng, doc.geoPrecision as GeoPrecision | undefined);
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

  const ingestHit = await resolveInstagramIngestGeo({
    lat: Number.NaN,
    lng: Number.NaN,
    address,
    venueName,
    citySlug,
  });

  if (ingestHit) {
    applyGeoToDoc(doc, ingestHit.lat, ingestHit.lng, ingestHit.geoPrecision);
    // eslint-disable-next-line no-console
    console.log(
      `[Events] Geocode na publicação: ${venueName} → ${ingestHit.lat.toFixed(5)}, ${ingestHit.lng.toFixed(5)} (${ingestHit.geoPrecision})`
    );
    return { doc, geocodedOnPublish: true };
  }

  const target = cityGeoTargetFromSlug(citySlug);
  const municipalityName = String(doc.municipalityName || target.cityName || '').trim();
  const municipalityUf = String(doc.municipalityUf || target.stateCode || 'BA')
    .trim()
    .toUpperCase()
    .slice(0, 2);

  const flyerGeo = await resolveFlyerIaGeo({
    suggestedAddress: address,
    venueName,
    neighborhood,
    city: municipalityName || target.cityName,
    state: municipalityUf || target.stateCode,
  });

  applyGeoToDoc(doc, flyerGeo.lat, flyerGeo.lng, flyerGeo.geoPrecision);
  if (!doc.citySlug) {
    doc.citySlug = flyerGeo.citySlug;
  }
  // eslint-disable-next-line no-console
  console.log(
    `[Events] Geocode na publicação (cascata): ${venueName} → ${flyerGeo.lat.toFixed(5)}, ${flyerGeo.lng.toFixed(5)} (${flyerGeo.geoPrecision})`
  );
  return { doc, geocodedOnPublish: true };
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
    !existing || !isPlausibleEventCoordinate(existing.lat, existing.lng, citySlug);
  if (coordsInvalid && hasGeocodePlaceHint(patch) && !ctx.coordinatesInBody) {
    return true;
  }
  return false;
}

export function clearCoordinatesForGeocodeRefresh(patch: Record<string, unknown>): void {
  delete patch.coordinates;
  delete patch.location;
  patch.geoPrecision = 'pending';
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
    isPlausibleEventCoordinate(lat, lng, citySlug)
  ) {
    patch.location = { type: 'Point', coordinates: [lng, lat] };
    return;
  }
  delete patch.coordinates;
  delete patch.location;
  patch.geoPrecision = 'pending';
}