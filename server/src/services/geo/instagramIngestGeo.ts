import type { GeoPrecision } from './ingestGeoValidation';
import {
  cityGeoTargetFromSlug,
  parseStreetLineForGeocode,
  validateGeocodeForCityTarget,
} from './ingestGeoValidation';
import { geocodeStructuredNominatim } from './nominatimStructuredGeocode';
import { isCoordOnCityTerrestrialLand } from './cityTerrestrialGeo';
import { lookupValidatedVenueLocation } from './flyerValidatedLocationService';
import { lookupVenueByName } from './resolveVenueByName';
import { resolveFlyerIaGeo } from './flyerIaGeocode';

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
  neighborhood?: string;
  citySlug: string;
}): Promise<ResolvedInstagramGeo | null> {
  const target = cityGeoTargetFromSlug(input.citySlug);

  const coordOnLand = (lat: number, lng: number): boolean =>
    validateGeocodeForCityTarget(lat, lng, target) &&
    isCoordOnCityTerrestrialLand(target.citySlug, lat, lng);

  // 1. Coordenada já informada e válida
  if (Number.isFinite(input.lat) && Number.isFinite(input.lng)) {
    if (coordOnLand(input.lat, input.lng)) {
      return { lat: input.lat, lng: input.lng, geoPrecision: 'exact' };
    }
  }

  const venue = input.venueName.trim();

  // 2. Consulta locais já validados ou cadastrados no MongoDB (Brasil todo)
  if (venue && !/^local a confirmar$/i.test(venue)) {
    const validatedMatch = await lookupValidatedVenueLocation({
      venueName: venue,
      municipalityName: target.cityName,
    });
    if (validatedMatch && coordOnLand(validatedMatch.lat, validatedMatch.lng)) {
      return {
        lat: validatedMatch.lat,
        lng: validatedMatch.lng,
        geoPrecision: 'exact',
      };
    }

    const venueMatch = await lookupVenueByName(venue, target.cityName);
    if (venueMatch && coordOnLand(venueMatch.lat, venueMatch.lng)) {
      return {
        lat: venueMatch.lat,
        lng: venueMatch.lng,
        geoPrecision: 'exact',
      };
    }
  }

  // 3. Busca estruturada no Nominatim quando há nome de rua/logradouro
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

  // 4. Busca inteligente por nome de estabelecimento + web search fallback (reaproveitando o motor de flyers)
  if (venue && !/^local a confirmar$/i.test(venue)) {
    const flyerGeo = await resolveFlyerIaGeo(
      {
        suggestedAddress: input.address,
        venueName: venue,
        neighborhood: input.neighborhood || '',
        city: target.cityName,
        state: target.stateName,
      },
      { enableWebSearchVenueFallback: true }
    );

    if (
      flyerGeo.lat != null &&
      flyerGeo.lng != null &&
      Number.isFinite(flyerGeo.lat) &&
      Number.isFinite(flyerGeo.lng) &&
      coordOnLand(flyerGeo.lat, flyerGeo.lng)
    ) {
      return {
        lat: flyerGeo.lat,
        lng: flyerGeo.lng,
        geoPrecision: flyerGeo.geoPrecision || 'approximate',
      };
    }
  }

  return null;
}
