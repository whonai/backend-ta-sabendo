import { symplaCityCenter, type SymplaCityCenter } from './symplaCityCenters.js';

export const INGEST_GEO_MAX_RADIUS_KM = 45;

export type GeoPrecision = 'exact' | 'approximate' | 'city_center';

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

/** Remove CEP, sala/bloco e ruído comum em endereços Sympla. */
export function cleanSymplaAddressForGeocode(address: string | null | undefined): {
  streetLine?: string;
  suburbLine?: string;
} {
  const raw = (address || '').trim();
  if (!raw) return {};

  let normalized = raw
    .replace(/\b\d{5}-?\d{3}\b/g, ' ')
    .replace(/\b(sala|sl\.?|bloco|bl\.?|apt|apto|andar|conj\.?)\b[^,]*/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const parts = normalized
    .split(',')
    .map((p) => p.trim())
    .filter((p) => p.length >= 2);

  const streetLine = parts[0];
  const suburbLine =
    parts.length >= 2 && !/^\d+$/.test(parts[1]!) ? parts[1] : undefined;

  return {
    ...(streetLine && streetLine.length >= 3 ? { streetLine } : {}),
    ...(suburbLine && suburbLine.length >= 2 ? { suburbLine } : {}),
  };
}

/** Primeira linha do endereço (evita string única ambígua no Nominatim). */
export function parseStreetLineForGeocode(
  address: string | null | undefined,
  venueName: string | null | undefined
): string | undefined {
  const cleaned = cleanSymplaAddressForGeocode(address);
  if (cleaned.streetLine) return cleaned.streetLine;
  const v = (venueName || '').trim();
  return v.length >= 3 ? v : undefined;
}

export function buildFreeformGeocodeQueries(
  event: { address: string | null; venue_name: string | null },
  target: CityGeoTarget
): string[] {
  const out: string[] = [];
  const { streetLine, suburbLine } = cleanSymplaAddressForGeocode(event.address);
  const city = target.cityName;
  const state = target.stateName;
  const tail = `${city}, ${state}, Brasil`;

  if (streetLine && suburbLine) {
    out.push(`${streetLine}, ${suburbLine}, ${tail}`);
  }
  if (streetLine) {
    out.push(`${streetLine}, ${tail}`);
  }
  const venue = (event.venue_name || '').trim();
  if (venue.length >= 3) {
    out.push(`${venue}, ${tail}`);
  }
  return out;
}