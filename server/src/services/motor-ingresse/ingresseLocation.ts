import { lookupTouristDistrictByPlaceName } from '@ta-rolando/motor-sympla';
import { municipalityToCitySlug } from '../../utils/eventsIngestSchedule';

const BRAZIL_UF_SET = new Set([
  'AC',
  'AL',
  'AP',
  'AM',
  'BA',
  'CE',
  'DF',
  'ES',
  'GO',
  'MA',
  'MT',
  'MS',
  'MG',
  'PA',
  'PB',
  'PR',
  'PE',
  'PI',
  'RJ',
  'RN',
  'RS',
  'RO',
  'RR',
  'SC',
  'SP',
  'SE',
  'TO',
]);

export type IngressePlacePayload = {
  name?: string;
  city?: string;
  state?: string;
  street?: string;
  zip?: string;
  latitude?: number;
  longitude?: number;
  location?: { lat?: number; lon?: number };
};

export function normalizeIngresseMunicipality(parts: {
  municipalityName: string;
  stateUf: string;
  districtHint?: string;
}): { municipalityName: string; stateUf: string; citySlug: string } {
  const rawName = parts.municipalityName.replace(/\s+/g, ' ').trim();
  const stateUf = parts.stateUf.trim().toUpperCase();
  const districtHint = parts.districtHint?.replace(/\s+/g, ' ').trim();

  if (districtHint && stateUf) {
    const byVenue = lookupTouristDistrictByPlaceName(districtHint, stateUf);
    if (byVenue) {
      return {
        municipalityName: byVenue.municipalityName,
        stateUf: byVenue.municipalityUf,
        citySlug: municipalityToCitySlug(byVenue.municipalityName, byVenue.municipalityUf),
      };
    }
  }

  if (rawName && stateUf) {
    const byCity = lookupTouristDistrictByPlaceName(rawName, stateUf);
    if (byCity) {
      return {
        municipalityName: byCity.municipalityName,
        stateUf: byCity.municipalityUf,
        citySlug: municipalityToCitySlug(byCity.municipalityName, byCity.municipalityUf),
      };
    }
  }

  return {
    municipalityName: rawName || 'Desconhecido',
    stateUf: BRAZIL_UF_SET.has(stateUf) ? stateUf : '',
    citySlug: municipalityToCitySlug(rawName || 'desconhecido', stateUf || 'br'),
  };
}

export function ingresseLocationFromPlace(place: IngressePlacePayload | null | undefined): {
  municipalityName: string;
  stateUf: string;
  citySlug: string;
  cityLine: string;
  venueName: string;
  address: string;
  lat?: number;
  lng?: number;
} {
  const venueName = place?.name?.replace(/\s+/g, ' ').trim() || 'Local a confirmar';
  const cityRaw = place?.city?.replace(/\s+/g, ' ').trim() || '';
  const stateUf = place?.state?.trim().toUpperCase() || '';
  const geo = normalizeIngresseMunicipality({
    municipalityName: cityRaw || 'Desconhecido',
    stateUf,
    districtHint: venueName !== 'Local a confirmar' ? venueName : undefined,
  });

  const cityLine =
    geo.municipalityName && geo.stateUf
      ? `${geo.municipalityName} - ${geo.stateUf}`
      : geo.municipalityName;

  const street = place?.street?.trim();
  const zip = place?.zip?.trim();
  const addressParts = [street, zip, cityLine].filter(Boolean);
  const address =
    addressParts.length > 0
      ? addressParts.join(', ')
      : venueName && cityLine
        ? `${venueName}, ${cityLine}`
        : cityLine || venueName || 'Local a confirmar';

  const lat = place?.location?.lat ?? place?.latitude;
  const lng = place?.location?.lon ?? place?.longitude;

  return {
    ...geo,
    cityLine,
    venueName,
    address,
    lat: typeof lat === 'number' && Number.isFinite(lat) ? lat : undefined,
    lng: typeof lng === 'number' && Number.isFinite(lng) ? lng : undefined,
  };
}