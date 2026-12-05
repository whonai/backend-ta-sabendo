import type { GeoPrecision } from './ingestGeoValidation';
import {
  cityGeoTargetFromSlug,
  validateGeocodeForCityTarget,
} from './ingestGeoValidation';
import { geocodeAddressNominatim } from './nominatimGeocode';
import { municipalityToCitySlug } from '../../utils/eventsIngestSchedule';

export type FlyerIaResolvedGeo = {
  lat: number;
  lng: number;
  geoPrecision: GeoPrecision;
  citySlug: string;
  location: { type: 'Point'; coordinates: [number, number] };
  resolvedAddress: string;
};

function joinQuery(parts: (string | undefined)[]): string {
  return parts
    .map((p) => (p || '').trim())
    .filter((p) => p.length > 0)
    .join(', ');
}

function formatResolvedAddress(input: {
  displayName?: string;
  suggestedAddress: string;
  venueName: string;
  neighborhood: string;
  city: string;
  state: string;
}): string {
  if (input.displayName?.trim()) return input.displayName.trim();
  const fromSuggested = input.suggestedAddress.trim();
  if (fromSuggested.length >= 6) {
    return joinQuery([fromSuggested, input.city, input.state, 'Brazil']);
  }
  return joinQuery([
    input.venueName !== 'Local a confirmar' ? input.venueName : '',
    input.neighborhood,
    input.city,
    input.state,
    'Brazil',
  ]);
}

type CascadeStep = { query: string; precision: GeoPrecision };

/** Ordem fixa de tentativas de geocodificação (Flyer IA). */
export function buildFlyerIaGeocodeCascade(input: {
  suggestedAddress?: string;
  venueName: string;
  neighborhood?: string;
  city: string;
  state: string;
}): CascadeStep[] {
  const city = input.city.trim();
  const state = input.state.trim().toUpperCase().slice(0, 2);
  const suburb = (input.neighborhood || '').trim();
  const venue = (input.venueName || '').trim();
  const suggested = (input.suggestedAddress || '').trim();
  const tail = `${city}, ${state}, Brazil`;

  const steps: CascadeStep[] = [];

  if (suggested) {
    steps.push({ query: `${suggested}, ${tail}`, precision: 'exact' });
  }
  if (venue && venue !== 'Local a confirmar') {
    if (suburb) {
      steps.push({
        query: joinQuery([venue, suburb, city, state, 'Brazil']),
        precision: 'exact',
      });
    }
    steps.push({
      query: joinQuery([venue, city, state, 'Brazil']),
      precision: 'exact',
    });
  }
  if (suburb) {
    steps.push({
      query: joinQuery([suburb, city, state, 'Brazil']),
      precision: 'neighborhood',
    });
  }

  return steps;
}

/** Resposta imediata na extração — pin refinado na publicação. */
export function buildFlyerIaGeoPreview(input: {
  suggestedAddress?: string;
  venueName: string;
  neighborhood?: string;
  city: string;
  state: string;
}): FlyerIaResolvedGeo {
  const city = input.city.trim() || 'Feira de Santana';
  const state = input.state.trim().toUpperCase().slice(0, 2) || 'BA';
  const citySlug = municipalityToCitySlug(city, state);
  const target = cityGeoTargetFromSlug(citySlug);
  const suburb = (input.neighborhood || '').trim();
  const venue = (input.venueName || '').trim();
  const suggested = (input.suggestedAddress || '').trim();

  return {
    lat: target.centerLat,
    lng: target.centerLng,
    geoPrecision: 'city_center',
    citySlug,
    location: { type: 'Point', coordinates: [target.centerLng, target.centerLat] },
    resolvedAddress: formatResolvedAddress({
      suggestedAddress: suggested,
      venueName: venue,
      neighborhood: suburb,
      city: target.cityName,
      state: target.stateCode,
    }),
  };
}

export async function resolveFlyerIaGeo(input: {
  suggestedAddress?: string;
  venueName: string;
  neighborhood?: string;
  city: string;
  state: string;
}): Promise<FlyerIaResolvedGeo> {
  const city = input.city.trim();
  const state = input.state.trim().toUpperCase().slice(0, 2) || 'BA';
  const citySlug = municipalityToCitySlug(city || 'Feira de Santana', state);
  const target = cityGeoTargetFromSlug(citySlug);

  const suburb = (input.neighborhood || '').trim();
  const venue = (input.venueName || '').trim();
  const suggested = (input.suggestedAddress || '').trim();

  const cascade = buildFlyerIaGeocodeCascade({
    suggestedAddress: suggested,
    venueName: venue,
    neighborhood: suburb,
    city: target.cityName,
    state: target.stateCode,
  });

  for (const step of cascade) {
    const hit = await geocodeAddressNominatim(step.query);
    if (
      hit &&
      validateGeocodeForCityTarget(hit.lat, hit.lng, target, hit.address)
    ) {
      // Para na primeira coordenada válida — não dispara buscas seguintes na cascata.
      return {
        lat: hit.lat,
        lng: hit.lng,
        geoPrecision: step.precision,
        citySlug,
        location: { type: 'Point', coordinates: [hit.lng, hit.lat] },
        resolvedAddress: formatResolvedAddress({
          displayName: hit.displayName,
          suggestedAddress: suggested,
          venueName: venue,
          neighborhood: suburb,
          city: target.cityName,
          state: target.stateCode,
        }),
      };
    }
  }

  return {
    lat: target.centerLat,
    lng: target.centerLng,
    geoPrecision: 'city_center',
    citySlug,
    location: {
      type: 'Point',
      coordinates: [target.centerLng, target.centerLat],
    },
    resolvedAddress: formatResolvedAddress({
      suggestedAddress: suggested,
      venueName: venue,
      neighborhood: suburb,
      city: target.cityName,
      state: target.stateCode,
    }),
  };
}