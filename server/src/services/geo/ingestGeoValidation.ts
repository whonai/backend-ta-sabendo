import { ingestCityCenter } from './ingestCityCenters';
import { isCoordOnCityTerrestrialLand } from './cityTerrestrialGeo';

export const INGEST_GEO_MAX_RADIUS_KM = 45;

/** Raio máximo para confiar em pin no card / mapa urbano (ex.: aba Rolando). */
export const REGIONAL_COORD_MAX_KM = 80;

/** Baía aproximada — rejeita [0,0] e geocodes em outros estados. */
export const BAHIA_BBOX = {
  minLat: -18.6,
  maxLat: -8.0,
  minLng: -47.0,
  maxLng: -36.5,
} as const;

export type GeoPrecision =
  | 'exact'
  | 'approximate'
  | 'neighborhood'
  | 'city_center'
  | 'pending';

export type CityGeoTarget = {
  citySlug: string;
  centerLat: number;
  centerLng: number;
  cityName: string;
  stateName: string;
  stateCode: string;
};

const UF_STATE_NAMES: Record<string, string> = {
  BA: 'Bahia',
  RJ: 'Rio de Janeiro',
  SP: 'São Paulo',
  PE: 'Pernambuco',
  CE: 'Ceará',
};

export function haversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function cityGeoTargetFromSlug(citySlug: string): CityGeoTarget {
  const center = ingestCityCenter(citySlug);
  return {
    citySlug: citySlug.trim().toLowerCase(),
    centerLat: center.lat,
    centerLng: center.lng,
    cityName: center.cityName,
    stateName: center.stateName,
    stateCode: center.stateCode,
  };
}

export function isCoordWithinCityRadius(
  lat: number,
  lng: number,
  target: CityGeoTarget,
  maxKm = INGEST_GEO_MAX_RADIUS_KM
): boolean {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  return haversineKm(lat, lng, target.centerLat, target.centerLng) <= maxKm;
}

export function isDegenerateGeoCoordinate(lat: number, lng: number): boolean {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return true;
  if (Math.abs(lat) < 0.02 && Math.abs(lng) < 0.02) return true;
  return false;
}

export function isWithinBahiaBoundingBox(lat: number, lng: number): boolean {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  return (
    lat >= BAHIA_BBOX.minLat &&
    lat <= BAHIA_BBOX.maxLat &&
    lng >= BAHIA_BBOX.minLng &&
    lng <= BAHIA_BBOX.maxLng
  );
}

export function isPlausibleEventCoordinate(
  lat: number,
  lng: number,
  citySlug: string,
  maxKm = REGIONAL_COORD_MAX_KM
): boolean {
  if (isDegenerateGeoCoordinate(lat, lng)) return false;
  if (!isWithinBahiaBoundingBox(lat, lng)) return false;
  const target = cityGeoTargetFromSlug(citySlug);
  return isCoordWithinCityRadius(lat, lng, target, maxKm);
}

/** Pin publicável no mapa: região válida + terra firme (exclui baía/mar em Salvador). */
export function isMapPublishableEventCoordinate(
  lat: number,
  lng: number,
  citySlug: string,
  maxKm = REGIONAL_COORD_MAX_KM
): boolean {
  if (!isPlausibleEventCoordinate(lat, lng, citySlug, maxKm)) return false;
  return isCoordOnCityTerrestrialLand(citySlug, lat, lng);
}

export function readCitySlugFromDocument(raw: Record<string, unknown>): string {
  const slug = String(raw.citySlug ?? raw.city_slug ?? 'feira-de-santana-ba').trim();
  return slug || 'feira-de-santana-ba';
}

/** Coordenadas seguras para API pública; inválidas viram ausentes + geoPrecision pending. */
export function sanitizeEventCoordinatesForApi(
  lat: number,
  lng: number,
  citySlug: string
): { lat: number; lng: number } | null {
  if (!isMapPublishableEventCoordinate(lat, lng, citySlug)) return null;
  return { lat, lng };
}

export function nominatimAddressMatchesUf(
  address: Record<string, string> | undefined,
  stateCode: string
): boolean {
  if (!address) return true;
  const code = stateCode.trim().toUpperCase();
  const iso = address['ISO3166-2-lvl4']?.trim().toUpperCase();
  if (iso === `BR-${code}`) return true;
  const expectedName = UF_STATE_NAMES[code];
  const st = (address.state || '').trim().toLowerCase();
  if (expectedName && st.includes(expectedName.toLowerCase())) return true;
  return false;
}

export function validateGeocodeForCityTarget(
  lat: number,
  lng: number,
  target: CityGeoTarget,
  nominatimAddress?: Record<string, string>
): boolean {
  if (!isCoordWithinCityRadius(lat, lng, target)) return false;
  return nominatimAddressMatchesUf(nominatimAddress, target.stateCode);
}

export function parseStreetLineForGeocode(
  address: string | null | undefined,
  venueName: string | null | undefined
): string | undefined {
  const a = (address || '').trim();
  if (a) {
    const first = a.split(',')[0]?.trim();
    if (first && first.length >= 3) return first;
  }
  const v = (venueName || '').trim();
  return v.length >= 3 ? v : undefined;
}