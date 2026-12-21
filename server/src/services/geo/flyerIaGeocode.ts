import type { GeoPrecision } from './ingestGeoValidation';
import {
  cityGeoTargetFromSlug,
  validateGeocodeForCityTarget,
} from './ingestGeoValidation';
import { geocodeAddressNominatim } from './nominatimGeocode';
import { municipalityToCitySlug } from '../../utils/eventsIngestSchedule';
import type { FlyerIaResolvedGeo } from './flyerIaGeoTypes';
import { tryResolveFlyerVenueViaWebSearch } from './webSearchVenueAddress';

export type { FlyerIaResolvedGeo } from './flyerIaGeoTypes';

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

function normalizeLocationToken(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Geo exato a partir de um estabelecimento já cadastrado no mapa. */
export function buildFlyerIaResolvedGeoFromVenue(venue: Record<string, unknown>): FlyerIaResolvedGeo | null {
  const coords = venue.coordinates as { lat?: number; lng?: number } | undefined;
  const lat = coords?.lat;
  const lng = coords?.lng;
  if (lat == null || lng == null || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    return null;
  }

  const municipalityName = String(venue.municipalityName || '').trim() || 'Feira de Santana';
  const municipalityUf = String(venue.municipalityUf || 'BA')
    .trim()
    .toUpperCase()
    .slice(0, 2);
  const citySlug = municipalityToCitySlug(municipalityName, municipalityUf);
  const address = String(venue.address || '').trim();
  const neighborhood = String(venue.neighborhood || '').trim();
  const venueName = String(venue.name || '').trim();

  return {
    lat,
    lng,
    geoPrecision: 'exact',
    citySlug,
    location: { type: 'Point', coordinates: [lng, lat] },
    resolvedAddress: formatResolvedAddress({
      suggestedAddress: address,
      venueName: venueName || 'Local a confirmar',
      neighborhood,
      city: municipalityName,
      state: municipalityUf,
    }),
  };
}

/** Flyer aponta outro local que não o estabelecimento vinculado ao perfil Radar. */
export function flyerExtractIndicatesExplicitDistinctLocation(
  draft: {
    isOnline?: boolean;
    suggestedAddress?: string;
    venueName?: string;
  },
  linkedVenue: Record<string, unknown>
): boolean {
  if (draft.isOnline) return true;

  const suggested = String(draft.suggestedAddress || '').trim();
  if (suggested.length >= 6) return true;

  const extractVenue = normalizeLocationToken(String(draft.venueName || ''));
  const linkedName = normalizeLocationToken(String(linkedVenue.name || ''));
  if (!extractVenue || /^local a confirmar$/.test(extractVenue.replace(/\s+/g, ' '))) {
    return false;
  }
  if (!linkedName) return true;

  if (extractVenue === linkedName) return false;
  if (linkedName.includes(extractVenue) || extractVenue.includes(linkedName)) {
    return false;
  }

  return extractVenue.length >= 4;
}

const WEAK_GEO_PRECISIONS = new Set<GeoPrecision>([
  'city_center',
  'neighborhood',
  'approximate',
  'pending',
]);

export function isWeakFlyerIaGeoPrecision(precision: GeoPrecision | string | undefined): boolean {
  const p = String(precision || '').trim() as GeoPrecision;
  return !p || WEAK_GEO_PRECISIONS.has(p);
}

export async function resolveFlyerIaGeo(
  input: {
    suggestedAddress?: string;
    venueName: string;
    neighborhood?: string;
    city: string;
    state: string;
  },
  options?: { enableWebSearchVenueFallback?: boolean }
): Promise<FlyerIaResolvedGeo> {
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

  if (options?.enableWebSearchVenueFallback) {
    const webHit = await tryResolveFlyerVenueViaWebSearch({
      venueName: venue,
      neighborhood: suburb,
      city: target.cityName,
      state: target.stateCode,
    });
    if (webHit) {
      return {
        ...webHit.geo,
        canonicalVenueName: webHit.canonicalVenueName,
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