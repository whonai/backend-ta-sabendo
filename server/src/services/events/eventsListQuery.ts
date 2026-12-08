import { INGEST_GEO_MAX_RADIUS_KM, normalizeAppEventCategory } from '@ta-rolando/motor-sympla';
import {
  resolveMunicipalityByCoordinates,
  resolveMunicipalityById,
  type MunicipalityFields,
} from '../geo/municipalityResolver';
import { OFFICIAL_VIBE_TAGS } from '../../utils/eventVibeTags';

export const PUBLIC_EVENTS_DEFAULT_RADIUS_KM = INGEST_GEO_MAX_RADIUS_KM;

export type EventsListScopeMeta = MunicipalityFields & {
  citySlug?: string;
  mode: 'all' | 'citySlug' | 'municipality' | 'geo' | 'bbox';
};

export function parseEventsListQuery(query: Record<string, string | undefined>): {
  filter: Record<string, unknown>;
  scope: EventsListScopeMeta | null;
} {
  const filter: Record<string, unknown> = {};
  let scope: EventsListScopeMeta | null = null;

  const { category, date, neighborhood, municipality, municipalityIbgeId, citySlug } = query;
  const categoryKey = (category || '').trim();
  if (categoryKey && categoryKey !== 'all') {
    filter.category = normalizeAppEventCategory(categoryKey);
  }
  if (date) filter.date = date;
  if (neighborhood) filter.neighborhood = neighborhood;

  const vibeTag = (query.vibeTag || '').trim();
  if (vibeTag && (OFFICIAL_VIBE_TAGS as readonly string[]).includes(vibeTag)) {
    filter.vibeTags = vibeTag;
  }

  const municipalityId = (municipalityIbgeId || municipality || '').trim();
  if (municipalityId) {
    filter.municipalityIbgeId = municipalityId;
    const fields = resolveMunicipalityById(municipalityId);
    scope = {
      mode: 'municipality',
      municipalityIbgeId: municipalityId,
      municipalityName: fields?.municipalityName || '',
      municipalityUf: fields?.municipalityUf || '',
    };
  }

  const slug = (citySlug || '').trim().toLowerCase();
  if (slug) {
    filter.citySlug = slug;
    scope = {
      mode: 'citySlug',
      citySlug: slug,
      municipalityIbgeId: '',
      municipalityName: '',
      municipalityUf: '',
    };
  }

  const lat = Number(query.lat);
  const lng = Number(query.lng);
  const radiusKm = Number(query.radiusKm) || PUBLIC_EVENTS_DEFAULT_RADIUS_KM;
  if (Number.isFinite(lat) && Number.isFinite(lng)) {
    const radiusRadians = radiusKm / 6378.1;
    const geoSphere = {
      $geoWithin: {
        $centerSphere: [[lng, lat], radiusRadians],
      },
    };
    const latDelta = radiusKm / 111.32;
    const cosLat = Math.cos((lat * Math.PI) / 180);
    const lngDelta = radiusKm / (111.32 * Math.max(cosLat, 0.15));
    filter.$or = [
      { location: geoSphere },
      {
        $and: [
          { 'coordinates.lat': { $gte: lat - latDelta, $lte: lat + latDelta } },
          { 'coordinates.lng': { $gte: lng - lngDelta, $lte: lng + lngDelta } },
        ],
      },
    ];
    const fields = resolveMunicipalityByCoordinates({ lat, lng });
    scope = { mode: 'geo', ...fields };
  }

  const south = Number(query.south);
  const west = Number(query.west);
  const north = Number(query.north);
  const east = Number(query.east);
  if (
    [south, west, north, east].every(Number.isFinite) &&
    south < north &&
    !filter.$or
  ) {
    filter.location = {
      $geoWithin: {
        $box: [
          [west, south],
          [east, north],
        ],
      },
    };
    scope = { mode: 'bbox', municipalityIbgeId: '', municipalityName: '', municipalityUf: '' };
  }

  return { filter, scope };
}