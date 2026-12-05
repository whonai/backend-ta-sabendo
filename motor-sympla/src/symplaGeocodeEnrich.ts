import type { NormalizedSymplaEvent } from './types.js';
import type { GeoPrecision } from './ingestGeoValidation.js';
import {
  cityGeoTargetFromSlug,
  parseStreetLineForGeocode,
  validateGeocodeForCityTarget,
} from './ingestGeoValidation.js';
import { geocodeStructuredNominatim } from './symplaNominatimGeocode.js';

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

/** Resolve geo com prioridade: fonte → endereço estruturado → venue + cidade. */
export async function resolveSymplaEventGeo(
  event: NormalizedSymplaEvent
): Promise<ResolvedSymplaGeo | null> {
  const target = cityGeoTargetFromSlug(event.city_slug);

  if (hasSourceGeo(event)) {
    const lat = event.latitude!;
    const lng = event.longitude!;
    if (validateGeocodeForCityTarget(lat, lng, target)) {
      return { lat, lng, precision: 'exact' };
    }
    return null;
  }

  const streetFromAddress = parseStreetLineForGeocode(event.address, null);
  if (streetFromAddress) {
    const hit = await geocodeStructuredNominatim({
      street: streetFromAddress,
      city: target.cityName,
      state: target.stateName,
    });
    if (
      hit &&
      validateGeocodeForCityTarget(hit.lat, hit.lng, target, hit.address)
    ) {
      return { lat: hit.lat, lng: hit.lng, precision: 'exact' };
    }
  }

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

  return null;
}

/** Preenche latitude/longitude quando validado; senão limpa geo (pending_location no Mongo). */
export async function enrichSymplaEventGeo(
  event: NormalizedSymplaEvent
): Promise<NormalizedSymplaEvent> {
  const resolved = await resolveSymplaEventGeo(event);
  if (!resolved) {
    return {
      ...event,
      latitude: null,
      longitude: null,
      coordinates: null,
      geo_precision: null,
    };
  }

  return {
    ...event,
    latitude: resolved.lat,
    longitude: resolved.lng,
    coordinates: [resolved.lng, resolved.lat],
    geo_precision: resolved.precision,
  };
}