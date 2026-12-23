import type { GeoPrecision } from './ingestGeoValidation';
import {
  cityGeoTargetFromSlug,
  parseStreetLineForGeocode,
  validateGeocodeForCityTarget,
} from './ingestGeoValidation';
import { geocodeStructuredNominatim } from './nominatimStructuredGeocode';
import { isCoordOnCityTerrestrialLand } from './cityTerrestrialGeo';

export type ResolvedInstagramGeo = {
  lat: number;
  lng: number;
  geoPrecision: GeoPrecision;
};

export async function resolveInstagramIngestGeo(input: {
  lat: number;
  lng: number;
  address: string;
  venueName: string;
  citySlug: string;
}): Promise<ResolvedInstagramGeo | null> {
  const target = cityGeoTargetFromSlug(input.citySlug);

  const coordOnLand = (lat: number, lng: number): boolean =>
    validateGeocodeForCityTarget(lat, lng, target) &&
    isCoordOnCityTerrestrialLand(target.citySlug, lat, lng);

  if (Number.isFinite(input.lat) && Number.isFinite(input.lng)) {
    if (coordOnLand(input.lat, input.lng)) {
      return { lat: input.lat, lng: input.lng, geoPrecision: 'exact' };
    }
  }

  const streetFromAddress = parseStreetLineForGeocode(input.address, null);
  if (streetFromAddress) {
    const hit = await geocodeStructuredNominatim({
      street: streetFromAddress,
      city: target.cityName,
      state: target.stateName,
    });
    if (
      hit &&
      validateGeocodeForCityTarget(hit.lat, hit.lng, target, hit.address) &&
      isCoordOnCityTerrestrialLand(target.citySlug, hit.lat, hit.lng)
    ) {
      return { lat: hit.lat, lng: hit.lng, geoPrecision: 'exact' };
    }
  }

  const venue = input.venueName.trim();
  if (venue) {
    const hit = await geocodeStructuredNominatim({
      street: venue,
      city: target.cityName,
      state: target.stateName,
    });
    if (
      hit &&
      validateGeocodeForCityTarget(hit.lat, hit.lng, target, hit.address) &&
      isCoordOnCityTerrestrialLand(target.citySlug, hit.lat, hit.lng)
    ) {
      return { lat: hit.lat, lng: hit.lng, geoPrecision: 'approximate' };
    }
  }

  return null;
}