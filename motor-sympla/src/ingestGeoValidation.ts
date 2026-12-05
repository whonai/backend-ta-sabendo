import { symplaCityCenter, type SymplaCityCenter } from './symplaCityCenters.js';

export const INGEST_GEO_MAX_RADIUS_KM = 45;

export type GeoPrecision = 'exact' | 'approximate';

export type CityGeoTarget = {
  citySlug: string;
  centerLat: number;
  centerLng: number;
  cityName: string;
  stateName: string;
  stateCode: string;
};

const UF_STATE_NAMES: Record<string, string> = {
  AC: 'Acre',
  AL: 'Alagoas',
  AM: 'Amazonas',
  AP: 'Amapá',
  BA: 'Bahia',
  CE: 'Ceará',
  DF: 'Distrito Federal',
  ES: 'Espírito Santo',
  GO: 'Goiás',
  MA: 'Maranhão',
  MG: 'Minas Gerais',
  MS: 'Mato Grosso do Sul',
  MT: 'Mato Grosso',
  PA: 'Pará',
  PB: 'Paraíba',
  PE: 'Pernambuco',
  PI: 'Piauí',
  PR: 'Paraná',
  RJ: 'Rio de Janeiro',
  RN: 'Rio Grande do Norte',
  RO: 'Rondônia',
  RR: 'Roraima',
  RS: 'Rio Grande do Sul',
  SC: 'Santa Catarina',
  SE: 'Sergipe',
  SP: 'São Paulo',
  TO: 'Tocantins',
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
  const center: SymplaCityCenter = symplaCityCenter(citySlug);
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
  if (st === code.toLowerCase()) return true;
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

/** Primeira linha do endereço (evita string única ambígua no Nominatim). */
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