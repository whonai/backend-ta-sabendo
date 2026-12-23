import { lookupTouristDistrictByPlaceName } from '@ta-rolando/motor-sympla';
import { municipalityToCitySlug } from '../../utils/eventsIngestSchedule';

const CITY_UF_LINE = /^(.+?)\s*-\s*([A-Z]{2})$/;

export function parseBilheteriaDigitalCityLine(cityLine: string): {
  municipalityName: string;
  stateUf: string;
  citySlug: string;
} {
  const normalized = cityLine.replace(/\s+/g, ' ').trim();
  const match = normalized.match(CITY_UF_LINE);
  if (match) {
    const rawName = match[1]!.trim();
    const stateUf = match[2]!.toUpperCase();
    const district = lookupTouristDistrictByPlaceName(rawName, stateUf);
    if (district) {
      return {
        municipalityName: district.municipalityName,
        stateUf: district.municipalityUf,
        citySlug: municipalityToCitySlug(district.municipalityName, district.municipalityUf),
      };
    }
    return {
      municipalityName: rawName,
      stateUf,
      citySlug: municipalityToCitySlug(rawName, stateUf),
    };
  }
  return {
    municipalityName: normalized || 'Desconhecido',
    stateUf: '',
    citySlug: municipalityToCitySlug(normalized || 'desconhecido', 'br'),
  };
}

export function buildBilheteriaDigitalAddress(parts: {
  venueName: string;
  addressLine?: string;
  cityLine: string;
}): string {
  const venue = parts.venueName.trim();
  const extra = parts.addressLine?.trim();
  const city = parts.cityLine.trim();
  if (extra) return extra.includes(city) ? extra : `${extra}, ${city}`;
  if (venue && city) return `${venue}, ${city}`;
  return city || venue || 'Local a confirmar';
}