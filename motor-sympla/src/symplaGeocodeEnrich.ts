import type { NormalizedSymplaEvent } from './types.js';
import type { CityGeoTarget, GeoPrecision } from './ingestGeoValidation.js';
import {
  buildFreeformGeocodeQueries,
  cityGeoTargetFromSlug,
  cleanSymplaAddressForGeocode,
  parseStreetLineForGeocode,
  validateGeocodeForCityTarget,
} from './ingestGeoValidation.js';
import {
  geocodeAddressNominatim,
  geocodeStructuredNominatim,
} from './symplaNominatimGeocode.js';

const KNOWN_CENTER_SLUGS = new Set([
  'salvador-ba',
  'feira-de-santana-ba',
  'vitoria-da-conquista-ba',
  'rio-de-janeiro-rj',
  'sao-paulo-sp',
  'recife-pe',
  'fortaleza-ce',
]);

const cityCenterCoordCache = new Map<string, { lat: number; lng: number }>();

function hasSourceGeo(event: NormalizedSymplaEvent): boolean {
  const lat = event.latitude;
  const lng = event.longitude;
  return lat != null && lng != null && Number.isFinite(lat) && Number.isFinite(lng);
}

export type ResolvedSymplaGeo = {
  lat: number;
  lng: number;
  precision: GeoPrecision;
};

async function resolveCityGeoTarget(citySlug: string): Promise<CityGeoTarget> {
  const base = cityGeoTargetFromSlug(citySlug);
  if (KNOWN_CENTER_SLUGS.has(base.citySlug)) return base;

  const cached = cityCenterCoordCache.get(base.citySlug);
  if (cached) {
    return { ...base, centerLat: cached.lat, centerLng: cached.lng };
  }

  const hit = await geocodeAddressNominatim(
    `${base.cityName}, ${base.stateName}, Brasil`
  );
  if (hit) {
    cityCenterCoordCache.set(base.citySlug, hit);
    return { ...base, centerLat: hit.lat, centerLng: hit.lng };
  }

  return base;
}

async function tryStructuredStreet(
  street: string | undefined,
  suburb: string | undefined,
  target: CityGeoTarget
): Promise<ResolvedSymplaGeo | null> {
  if (!street) return null;
  const hit = await geocodeStructuredNominatim({
    street,
    ...(suburb ? { suburb } : {}),
    city: target.cityName,
    state: target.stateName,
  });
  if (
    hit &&
    validateGeocodeForCityTarget(hit.lat, hit.lng, target, hit.address)
  ) {
    return { lat: hit.lat, lng: hit.lng, precision: 'exact' };
  }
  return null;
}

async function tryFreeformQueries(
  queries: string[],
  target: CityGeoTarget
): Promise<ResolvedSymplaGeo | null> {
  for (const q of queries) {
    const hit = await geocodeAddressNominatim(q);
    if (
      hit &&
      validateGeocodeForCityTarget(hit.lat, hit.lng, target)
    ) {
      return { lat: hit.lat, lng: hit.lng, precision: 'exact' };
    }
  }
  return null;
}

function cityCenterFallback(target: CityGeoTarget): ResolvedSymplaGeo {
  return {
    lat: target.centerLat,
    lng: target.centerLng,
    precision: 'city_center',
  };
}

/** Resolve geo: fonte → endereço limpo → venue → centro da cidade (sempre publicável). */
export async function resolveSymplaEventGeo(
  event: NormalizedSymplaEvent
): Promise<ResolvedSymplaGeo> {
  const target = await resolveCityGeoTarget(event.city_slug);

  if (hasSourceGeo(event)) {
    const lat = event.latitude!;
    const lng = event.longitude!;
    if (validateGeocodeForCityTarget(lat, lng, target)) {
      return { lat, lng, precision: 'exact' };
    }
  }

  const cleaned = cleanSymplaAddressForGeocode(event.address);
  const fromStreet = await tryStructuredStreet(
    cleaned.streetLine,
    cleaned.suburbLine,
    target
  );
  if (fromStreet) return fromStreet;

  const streetOnly = parseStreetLineForGeocode(event.address, null);
  if (streetOnly && streetOnly !== cleaned.streetLine) {
    const retry = await tryStructuredStreet(streetOnly, undefined, target);
    if (retry) return retry;
  }

  const freeform = await tryFreeformQueries(
    buildFreeformGeocodeQueries(event, target),
    target
  );
  if (freeform) return freeform;

  const venue = (event.venue_name || '').trim();
  if (venue) {
    const hit = await geocodeStructuredNominatim({
      street: venue,
      city: target.cityName,
      state: target.stateName,
    });
    if (
      hit &&
      validateGeocodeForCityTarget(hit.lat, hit.lng, target, hit.address)
    ) {
      return { lat: hit.lat, lng: hit.lng, precision: 'approximate' };
    }
  }

  return cityCenterFallback(target);
}

/** Preenche latitude/longitude; fallback no centro da cidade → `published`. */
export async function enrichSymplaEventGeo(
  event: NormalizedSymplaEvent
): Promise<NormalizedSymplaEvent> {
  const resolved = await resolveSymplaEventGeo(event);

  return {
    ...event,
    latitude: resolved.lat,
    longitude: resolved.lng,
    coordinates: [resolved.lng, resolved.lat],
    geo_precision: resolved.precision,
  };
}