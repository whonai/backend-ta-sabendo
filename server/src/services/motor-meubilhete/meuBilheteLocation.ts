import { lookupTouristDistrictByPlaceName } from '@ta-rolando/motor-sympla';
import { municipalityToCitySlug } from '../../utils/eventsIngestSchedule';

export function normalizeMeuBilheteCityToken(token: string): string {
  return token
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, '-');
}

export function resolveMeuBilheteCitySlug(parts: {
  city: string;
  stateUf: string;
}): { municipalityName: string; stateUf: string; citySlug: string } {
  const municipalityName = parts.city.replace(/\s+/g, ' ').trim() || 'Desconhecido';
  const stateUf = parts.stateUf.trim().toUpperCase();
  const district = lookupTouristDistrictByPlaceName(municipalityName, stateUf || undefined);
  if (district) {
    return {
      municipalityName: district.municipalityName,
      stateUf: district.municipalityUf,
      citySlug: municipalityToCitySlug(district.municipalityName, district.municipalityUf),
    };
  }
  return {
    municipalityName,
    stateUf,
    citySlug: municipalityToCitySlug(municipalityName, stateUf || 'br'),
  };
}

export function matchMeuBilheteLocationFilter(
  event: { citySlug: string; stateUf: string; municipalityName: string },
  filter: { ufs: string[]; citySlugs: string[] }
): boolean {
  const ufs = filter.ufs.map((uf) => uf.toUpperCase());
  const cities = filter.citySlugs.map((c) => normalizeMeuBilheteCityToken(c));
  if (ufs.length === 0 && cities.length === 0) return true;

  const eventUf = event.stateUf.trim().toUpperCase();
  const eventCitySlug = event.citySlug.trim().toLowerCase();
  const eventCityToken = normalizeMeuBilheteCityToken(event.municipalityName);

  const ufOk = ufs.length === 0 || (eventUf.length > 0 && ufs.includes(eventUf));
  const cityOk =
    cities.length === 0 ||
    cities.some(
      (token) =>
        token === eventCitySlug ||
        token === eventCityToken ||
        eventCitySlug.startsWith(`${token}-`) ||
        eventCitySlug.includes(token)
    );

  if (ufs.length > 0 && cities.length > 0) return ufOk && cityOk;
  if (ufs.length > 0) return ufOk;
  return cityOk;
}