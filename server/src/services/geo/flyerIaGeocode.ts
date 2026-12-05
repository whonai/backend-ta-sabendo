import type { GeoPrecision } from './ingestGeoValidation';
import {
  cityGeoTargetFromSlug,
  validateGeocodeForCityTarget,
} from './ingestGeoValidation';
import { geocodeStructuredNominatim } from './nominatimStructuredGeocode';
import { municipalityToCitySlug } from '../../utils/eventsIngestSchedule';

export type FlyerIaResolvedGeo = {
  lat: number;
  lng: number;
  geoPrecision: GeoPrecision;
  citySlug: string;
  location: { type: 'Point'; coordinates: [number, number] };
};

export async function resolveFlyerIaGeo(input: {
  venueName: string;
  neighborhood?: string;
  city: string;
  state: string;
}): Promise<FlyerIaResolvedGeo | null> {
  const citySlug = municipalityToCitySlug(input.city.trim(), input.state.trim());
  const target = cityGeoTargetFromSlug(citySlug);
  const suburb = (input.neighborhood || '').trim();
  const venue = (input.venueName || '').trim();

  if (venue && venue !== 'Local a confirmar') {
    const withSuburb = await geocodeStructuredNominatim({
      street: venue,
      ...(suburb ? { suburb } : {}),
      city: target.cityName,
      state: target.stateName,
    });
    if (
      withSuburb &&
      validateGeocodeForCityTarget(withSuburb.lat, withSuburb.lng, target, withSuburb.address)
    ) {
      return {
        lat: withSuburb.lat,
        lng: withSuburb.lng,
        geoPrecision: suburb ? 'exact' : 'approximate',
        citySlug,
        location: { type: 'Point', coordinates: [withSuburb.lng, withSuburb.lat] },
      };
    }

    const venueOnly = await geocodeStructuredNominatim({
      street: venue,
      city: target.cityName,
      state: target.stateName,
    });
    if (
      venueOnly &&
      validateGeocodeForCityTarget(venueOnly.lat, venueOnly.lng, target, venueOnly.address)
    ) {
      return {
        lat: venueOnly.lat,
        lng: venueOnly.lng,
        geoPrecision: 'approximate',
        citySlug,
        location: { type: 'Point', coordinates: [venueOnly.lng, venueOnly.lat] },
      };
    }
  }

  if (suburb) {
    const suburbHit = await geocodeStructuredNominatim({
      street: suburb,
      city: target.cityName,
      state: target.stateName,
    });
    if (
      suburbHit &&
      validateGeocodeForCityTarget(suburbHit.lat, suburbHit.lng, target, suburbHit.address)
    ) {
      return {
        lat: suburbHit.lat,
        lng: suburbHit.lng,
        geoPrecision: 'approximate',
        citySlug,
        location: { type: 'Point', coordinates: [suburbHit.lng, suburbHit.lat] },
      };
    }
  }

  return null;
}