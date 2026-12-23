import type { GeoPrecision } from './ingestGeoValidation';
import {
  cityGeoTargetFromSlug,
  validateGeocodeForCityTarget,
} from './ingestGeoValidation';
import { geocodeAddressNominatim } from './nominatimGeocode';
import { municipalityToCitySlug } from '../../utils/eventsIngestSchedule';
import { isCoordOnCityTerrestrialLand } from './cityTerrestrialGeo';
import type {
  EventGeoResolution,
  EventGeoStatus,
  FlyerLocationCandidate,
} from './eventGeoTypes';
import { buildFlyerIaGeocodeCascade } from './flyerIaGeocode';
import { tryResolveFlyerVenueViaWebSearch } from './webSearchVenueAddress';

type GeocodeHit = {
  lat: number;
  lng: number;
  geoPrecision: GeoPrecision;
  displayName?: string;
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

function deriveGeoStatus(geoPrecision: GeoPrecision, mapPinVisible: boolean): EventGeoStatus {
  if (!mapPinVisible) return 'needs_review';
  if (geoPrecision === 'city_center') return 'fallback_center';
  return 'verified';
}

function terrestrialGeocodeValid(
  lat: number,
  lng: number,
  target: ReturnType<typeof cityGeoTargetFromSlug>,
  nominatimAddress?: Record<string, string>
): boolean {
  if (!validateGeocodeForCityTarget(lat, lng, target, nominatimAddress)) return false;
  return isCoordOnCityTerrestrialLand(target.citySlug, lat, lng);
}

async function tryGeocodeQuery(
  query: string,
  precision: GeoPrecision,
  target: ReturnType<typeof cityGeoTargetFromSlug>
): Promise<GeocodeHit | null> {
  if (!query.trim()) return null;
  try {
    const hit = await geocodeAddressNominatim(query);
    if (hit && terrestrialGeocodeValid(hit.lat, hit.lng, target, hit.address)) {
      return {
        lat: hit.lat,
        lng: hit.lng,
        geoPrecision: precision,
        displayName: hit.displayName,
      };
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    // eslint-disable-next-line no-console
    console.warn(`[EventGeo] nominatim falhou (${query.slice(0, 80)}): ${msg.slice(0, 120)}`);
  }
  return null;
}

function buildCandidateCascadeSteps(
  candidates: FlyerLocationCandidate[] | undefined,
  target: ReturnType<typeof cityGeoTargetFromSlug>
): Array<{ query: string; precision: GeoPrecision }> {
  if (!candidates?.length) return [];
  const tail = `${target.cityName}, ${target.stateCode}, Brazil`;
  return candidates.map((c) => {
    const q = c.queryNormalizada.trim();
    const hasTail = q.toLowerCase().includes(target.cityName.toLowerCase());
    return {
      query: hasTail ? q : `${q}, ${tail}`,
      precision: c.geoConfidence === 'high' ? 'exact' : 'approximate',
    };
  });
}

export async function resolveEventGeoZeroLoss(input: {
  suggestedAddress?: string;
  venueName: string;
  neighborhood?: string;
  city: string;
  state: string;
  locationCandidates?: FlyerLocationCandidate[];
  enableWebSearchVenueFallback?: boolean;
}): Promise<EventGeoResolution> {
  const city = input.city.trim() || 'Feira de Santana';
  const state = input.state.trim().toUpperCase().slice(0, 2) || 'BA';
  const citySlug = municipalityToCitySlug(city, state);
  const target = cityGeoTargetFromSlug(citySlug);

  const suburb = (input.neighborhood || '').trim();
  const venue = (input.venueName || '').trim();
  const suggested = (input.suggestedAddress || '').trim();

  const steps = [
    ...buildCandidateCascadeSteps(input.locationCandidates, target),
    ...buildFlyerIaGeocodeCascade({
      suggestedAddress: suggested,
      venueName: venue,
      neighborhood: suburb,
      city: target.cityName,
      state: target.stateCode,
    }),
  ];

  const venueCityFallbackQuery = joinQuery([
    venue !== 'Local a confirmar' ? venue : '',
    target.cityName,
    target.stateCode,
    'Brazil',
  ]);

  if (venueCityFallbackQuery.length >= 8) {
    const alreadyHasVenueCity = steps.some((s) => s.query === venueCityFallbackQuery);
    if (!alreadyHasVenueCity) {
      steps.push({ query: venueCityFallbackQuery, precision: 'approximate' });
    }
  }

  for (const step of steps) {
    const hit = await tryGeocodeQuery(step.query, step.precision, target);
    if (hit) {
      const mapPinVisible = true;
      return {
        lat: hit.lat,
        lng: hit.lng,
        geoPrecision: hit.geoPrecision,
        geoStatus: deriveGeoStatus(hit.geoPrecision, mapPinVisible),
        citySlug,
        resolvedAddress: formatResolvedAddress({
          displayName: hit.displayName,
          suggestedAddress: suggested,
          venueName: venue,
          neighborhood: suburb,
          city: target.cityName,
          state: target.stateCode,
        }),
        mapPinVisible,
      };
    }
  }

  if (input.enableWebSearchVenueFallback) {
    try {
      const webHit = await tryResolveFlyerVenueViaWebSearch({
        venueName: venue,
        neighborhood: suburb,
        city: target.cityName,
        state: target.stateCode,
      });
      if (webHit) {
        const { lat, lng, geoPrecision } = webHit.geo;
        if (terrestrialGeocodeValid(lat, lng, target)) {
          const mapPinVisible = true;
          return {
            lat,
            lng,
            geoPrecision,
            geoStatus: deriveGeoStatus(geoPrecision, mapPinVisible),
            citySlug,
            resolvedAddress: webHit.geo.resolvedAddress,
            mapPinVisible,
          };
        }
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      // eslint-disable-next-line no-console
      console.warn(`[EventGeo] web search venue falhou: ${msg.slice(0, 120)}`);
    }
  }

  const centerLat = target.centerLat;
  const centerLng = target.centerLng;
  const centerOnLand = isCoordOnCityTerrestrialLand(citySlug, centerLat, centerLng);

  if (centerOnLand) {
    return {
      lat: centerLat,
      lng: centerLng,
      geoPrecision: 'city_center',
      geoStatus: 'fallback_center',
      citySlug,
      resolvedAddress: formatResolvedAddress({
        suggestedAddress: suggested,
        venueName: venue,
        neighborhood: suburb,
        city: target.cityName,
        state: target.stateCode,
      }),
      mapPinVisible: true,
    };
  }

  return {
    lat: null,
    lng: null,
    geoPrecision: 'pending',
    geoStatus: 'needs_review',
    citySlug,
    resolvedAddress: formatResolvedAddress({
      suggestedAddress: suggested,
      venueName: venue,
      neighborhood: suburb,
      city: target.cityName,
      state: target.stateCode,
    }),
    mapPinVisible: false,
  };
}

export function applyEventGeoResolutionToDoc(
  doc: Record<string, unknown>,
  resolution: EventGeoResolution
): void {
  doc.geoStatus = resolution.geoStatus;
  doc.citySlug = resolution.citySlug;

  if (
    resolution.mapPinVisible &&
    resolution.lat != null &&
    resolution.lng != null &&
    Number.isFinite(resolution.lat) &&
    Number.isFinite(resolution.lng)
  ) {
    doc.coordinates = { lat: resolution.lat, lng: resolution.lng };
    doc.location = {
      type: 'Point',
      coordinates: [resolution.lng, resolution.lat],
    };
    doc.geoPrecision = resolution.geoPrecision;
    return;
  }

  delete doc.coordinates;
  delete doc.location;
  doc.geoPrecision = resolution.geoPrecision;
}

export function resolutionToFlyerIaResolvedGeo(
  resolution: EventGeoResolution
): {
  lat: number;
  lng: number;
  geoPrecision: GeoPrecision;
  citySlug: string;
  location: { type: 'Point'; coordinates: [number, number] };
  resolvedAddress: string;
  geoStatus: EventGeoStatus;
} {
  const target = cityGeoTargetFromSlug(resolution.citySlug);
  const lat = resolution.lat ?? target.centerLat;
  const lng = resolution.lng ?? target.centerLng;
  return {
    lat,
    lng,
    geoPrecision: resolution.geoPrecision,
    citySlug: resolution.citySlug,
    location: { type: 'Point', coordinates: [lng, lat] },
    resolvedAddress: resolution.resolvedAddress,
    geoStatus: resolution.geoStatus,
  };
}