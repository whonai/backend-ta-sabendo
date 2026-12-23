import { lookupTouristDistrictByPlaceName } from '@ta-rolando/motor-sympla';
import { municipalityToCitySlug } from '../../utils/eventsIngestSchedule';
import { formatBrazilianCityWithUf } from '../../utils/sanitizePublicEventText';

const CITY_UF_SUFFIX = /^(.+?)\s*[-–,]\s*([A-Z]{2})$/;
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

export function inferBrazilStateUf(parts: {
  stateUf?: string;
  countryIsoCode?: string;
  listingCitySlug?: string;
  municipalityName?: string;
}): string {
  const direct = parts.stateUf?.trim().toUpperCase();
  if (direct && BRAZIL_UF_SET.has(direct)) return direct;

  const country = parts.countryIsoCode?.trim().toUpperCase();
  if (country && country !== 'BR' && country !== 'BRA' && country !== 'BRAZIL') return '';

  const fromListing = ufFromListingCitySlug(parts.listingCitySlug);
  if (fromListing) return fromListing;

  return '';
}

function ufFromListingCitySlug(listingCitySlug: string | undefined): string {
  const slug = listingCitySlug?.trim().toLowerCase() ?? '';
  if (!slug) return '';

  const slugToUf: Record<string, string> = {
    salvador: 'BA',
    'porto-seguro': 'BA',
    trancoso: 'BA',
    caraiva: 'BA',
    'morro-de-sao-paulo': 'BA',
    'feira-de-santana': 'BA',
    ilheus: 'BA',
    'sao-paulo': 'SP',
    campinas: 'SP',
    santos: 'SP',
    'rio-de-janeiro': 'RJ',
    buzios: 'RJ',
    'armacao-dos-buzios': 'RJ',
    'belo-horizonte': 'MG',
    recife: 'PE',
    fortaleza: 'CE',
    jericoacoara: 'CE',
    brasilia: 'DF',
    curitiba: 'PR',
    'porto-alegre': 'RS',
    florianopolis: 'SC',
    goiania: 'GO',
    belem: 'PA',
    manaus: 'AM',
    vitoria: 'ES',
    natal: 'RN',
    pipa: 'RN',
    maceio: 'AL',
    'joao-pessoa': 'PB',
  };
  return slugToUf[slug] ?? '';
}

export function normalizeShotgunMunicipality(parts: {
  municipalityName?: string;
  stateUf?: string;
  listingCitySlug?: string;
}): { municipalityName: string; stateUf: string; citySlug: string } {
  const rawName = (parts.municipalityName ?? '').replace(/\s+/g, ' ').trim();
  let stateUf = inferBrazilStateUf({
    stateUf: parts.stateUf,
    municipalityName: rawName,
    listingCitySlug: parts.listingCitySlug,
  });

  const suffixMatch = rawName.match(CITY_UF_SUFFIX);
  let baseName = rawName;
  if (suffixMatch) {
    baseName = suffixMatch[1]!.trim();
    const uf = suffixMatch[2]!.toUpperCase();
    if (BRAZIL_UF_SET.has(uf)) stateUf = uf;
  }

  if (!baseName && parts.listingCitySlug) {
    baseName = parts.listingCitySlug.replace(/-/g, ' ');
  }

  const district = lookupTouristDistrictByPlaceName(baseName, stateUf);
  if (district) {
    return {
      municipalityName: district.municipalityName,
      stateUf: district.municipalityUf,
      citySlug: municipalityToCitySlug(district.municipalityName, district.municipalityUf),
    };
  }

  const municipalityName = baseName ? formatBrazilianCityWithUf(baseName) : 'Desconhecido';
  const uf = stateUf || 'BR';
  return {
    municipalityName,
    stateUf: uf,
    citySlug: municipalityToCitySlug(municipalityName, uf),
  };
}

export function buildShotgunAddress(parts: {
  venueName?: string;
  street?: string;
  municipalityName: string;
  stateUf: string;
}): string {
  const venue = parts.venueName?.trim();
  const street = parts.street?.trim();
  const cityChunk =
    parts.stateUf && parts.stateUf !== 'BR'
      ? `${parts.municipalityName} - ${parts.stateUf}`
      : parts.municipalityName;

  if (street && venue && !street.toLowerCase().includes(venue.toLowerCase())) {
    return `${venue}, ${street}, ${cityChunk}`;
  }
  if (street) return street.includes(cityChunk) ? street : `${street}, ${cityChunk}`;
  if (venue) return `${venue}, ${cityChunk}`;
  return cityChunk || 'Local a confirmar';
}