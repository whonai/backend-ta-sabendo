import { municipalityToCitySlug } from './eventsCollectionSchema.js';

export type TouristDistrictMunicipality = {
  /** Nome do distrito/vila para exibir em bairro ou endereço. */
  districtDisplayName: string;
  municipalityName: string;
  municipalityUf: string;
};

type DistrictRow = TouristDistrictMunicipality;

function foldPlaceKey(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Distritos turísticos e vilarejos → município oficial (IBGE). */
const DISTRICT_ROWS: DistrictRow[] = [
  // Bahia
  { districtDisplayName: 'Caraíva', municipalityName: 'Porto Seguro', municipalityUf: 'BA' },
  { districtDisplayName: 'Trancoso', municipalityName: 'Porto Seguro', municipalityUf: 'BA' },
  { districtDisplayName: "Arraial d'Ajuda", municipalityName: 'Porto Seguro', municipalityUf: 'BA' },
  { districtDisplayName: 'Morro de São Paulo', municipalityName: 'Cairu', municipalityUf: 'BA' },
  { districtDisplayName: 'Boipeba', municipalityName: 'Cairu', municipalityUf: 'BA' },
  { districtDisplayName: 'Praia do Forte', municipalityName: 'Mata de São João', municipalityUf: 'BA' },
  { districtDisplayName: 'Imbassaí', municipalityName: 'Mata de São João', municipalityUf: 'BA' },
  { districtDisplayName: 'Arembepe', municipalityName: 'Camaçari', municipalityUf: 'BA' },
  { districtDisplayName: 'Guarajuba', municipalityName: 'Camaçari', municipalityUf: 'BA' },
  { districtDisplayName: 'Itacimirim', municipalityName: 'Camaçari', municipalityUf: 'BA' },
  { districtDisplayName: 'Itacaré', municipalityName: 'Uruçuca', municipalityUf: 'BA' },
  { districtDisplayName: 'Serra Grande', municipalityName: 'Uruçuca', municipalityUf: 'BA' },
  { districtDisplayName: 'Lençóis', municipalityName: 'Palmeiras', municipalityUf: 'BA' },
  { districtDisplayName: 'Vale do Capão', municipalityName: 'Palmeiras', municipalityUf: 'BA' },
  { districtDisplayName: 'Cumuruxatiba', municipalityName: 'Prado', municipalityUf: 'BA' },
  // Brasil — destinos de festas
  { districtDisplayName: 'Jericoacoara', municipalityName: 'Jijoca de Jericoacoara', municipalityUf: 'CE' },
  { districtDisplayName: 'Canoa Quebrada', municipalityName: 'Aracati', municipalityUf: 'CE' },
  { districtDisplayName: 'Pipa', municipalityName: 'Tibau do Sul', municipalityUf: 'RN' },
  {
    districtDisplayName: 'São Miguel do Gostoso',
    municipalityName: 'São Miguel do Gostoso',
    municipalityUf: 'RN',
  },
  { districtDisplayName: 'Porto de Galinhas', municipalityName: 'Ipojuca', municipalityUf: 'PE' },
  { districtDisplayName: 'Carneiros', municipalityName: 'Tamandaré', municipalityUf: 'PE' },
  {
    districtDisplayName: 'Maragogi',
    municipalityName: 'São Miguel dos Milagres',
    municipalityUf: 'AL',
  },
  {
    districtDisplayName: 'São Miguel dos Milagres',
    municipalityName: 'São Miguel dos Milagres',
    municipalityUf: 'AL',
  },
  { districtDisplayName: 'Alter do Chão', municipalityName: 'Santarém', municipalityUf: 'PA' },
  { districtDisplayName: 'Búzios', municipalityName: 'Armação dos Búzios', municipalityUf: 'RJ' },
  { districtDisplayName: 'Paraty', municipalityName: 'Paraty', municipalityUf: 'RJ' },
  { districtDisplayName: 'Trindade', municipalityName: 'Paraty', municipalityUf: 'RJ' },
  { districtDisplayName: 'Ilhabela', municipalityName: 'Ilhabela', municipalityUf: 'SP' },
  { districtDisplayName: 'Maresias', municipalityName: 'São Sebastião', municipalityUf: 'SP' },
  { districtDisplayName: 'Jurerê', municipalityName: 'Florianópolis', municipalityUf: 'SC' },
  { districtDisplayName: 'Campeche', municipalityName: 'Florianópolis', municipalityUf: 'SC' },
  { districtDisplayName: 'Praia do Rosa', municipalityName: 'Imbituba', municipalityUf: 'SC' },
  { districtDisplayName: 'Rosa', municipalityName: 'Imbituba', municipalityUf: 'SC' },
];

const BY_PLACE_KEY = new Map<string, DistrictRow>();
const DISTRICT_SLUGS_BY_OFFICIAL_SLUG = new Map<string, string[]>();

for (const row of DISTRICT_ROWS) {
  const keys = new Set<string>([
    foldPlaceKey(row.districtDisplayName),
    foldPlaceKey(municipalityToCitySlug(row.districtDisplayName, row.municipalityUf)),
  ]);
  for (const key of keys) {
    if (key) BY_PLACE_KEY.set(key, row);
  }

  const officialSlug = municipalityToCitySlug(row.municipalityName, row.municipalityUf);
  const districtSlug = municipalityToCitySlug(row.districtDisplayName, row.municipalityUf);
  if (districtSlug !== officialSlug) {
    const list = DISTRICT_SLUGS_BY_OFFICIAL_SLUG.get(officialSlug) ?? [];
    if (!list.includes(districtSlug)) list.push(districtSlug);
    DISTRICT_SLUGS_BY_OFFICIAL_SLUG.set(officialSlug, list);
  }
}

export function lookupTouristDistrictByPlaceName(
  placeName: string,
  ufHint?: string
): TouristDistrictMunicipality | null {
  const key = foldPlaceKey(placeName);
  if (!key) return null;
  const row = BY_PLACE_KEY.get(key);
  if (!row) return null;
  const hint = (ufHint || '').trim().toUpperCase();
  if (hint && hint !== row.municipalityUf) return null;
  return {
    districtDisplayName: row.districtDisplayName,
    municipalityName: row.municipalityName,
    municipalityUf: row.municipalityUf,
  };
}

export function lookupTouristDistrictByCitySlug(citySlug: string): TouristDistrictMunicipality | null {
  const slug = citySlug.trim().toLowerCase();
  if (!slug) return null;
  const row = BY_PLACE_KEY.get(foldPlaceKey(slug));
  if (row) {
    return {
      districtDisplayName: row.districtDisplayName,
      municipalityName: row.municipalityName,
      municipalityUf: row.municipalityUf,
    };
  }
  const ufMatch = slug.match(/^(.+)-([a-z]{2})$/);
  if (!ufMatch) return null;
  const namePart = ufMatch[1]!.replace(/-/g, ' ');
  return lookupTouristDistrictByPlaceName(namePart, ufMatch[2]!.toUpperCase());
}

export type RemappedOfficialMunicipality = TouristDistrictMunicipality & {
  citySlug: string;
};

export function remapTouristDistrictToOfficialMunicipality(
  input: {
    citySlug?: string | null;
    municipalityName?: string | null;
    municipalityUf?: string | null;
  }
): RemappedOfficialMunicipality | null {
  const directSlug = String(input.citySlug || '').trim().toLowerCase();
  if (directSlug) {
    const fromSlug = lookupTouristDistrictByCitySlug(directSlug);
    if (fromSlug) {
      return {
        ...fromSlug,
        citySlug: municipalityToCitySlug(fromSlug.municipalityName, fromSlug.municipalityUf),
      };
    }
  }

  const name = String(input.municipalityName || '').trim();
  const uf = String(input.municipalityUf || '').trim().toUpperCase();
  if (name) {
    const fromName = lookupTouristDistrictByPlaceName(name, uf || undefined);
    if (fromName) {
      const officialSlug = municipalityToCitySlug(fromName.municipalityName, fromName.municipalityUf);
      const nameIsDistrict =
        foldPlaceKey(name) === foldPlaceKey(fromName.districtDisplayName);
      const slugIsDistrict = Boolean(directSlug && lookupTouristDistrictByCitySlug(directSlug));
      if (nameIsDistrict || slugIsDistrict || !directSlug || directSlug !== officialSlug) {
        return { ...fromName, citySlug: officialSlug };
      }
    }
  }

  return null;
}

function textIncludesFolded(haystack: string, needle: string): boolean {
  const h = foldPlaceKey(haystack);
  const n = foldPlaceKey(needle);
  return Boolean(n && h.includes(n));
}

/** Preserva o nome do distrito em bairro ou endereço quando ainda não aparece. */
export function preserveTouristDistrictLabelOnEventDoc(
  doc: Record<string, unknown>,
  districtDisplayName: string
): void {
  const label = districtDisplayName.trim();
  if (!label) return;

  const neighborhood = String(doc.neighborhood || '').trim();
  if (!neighborhood || !textIncludesFolded(neighborhood, label)) {
    doc.neighborhood = neighborhood ? `${neighborhood} (${label})` : label;
  }

  const address = String(doc.address || '').trim();
  if (address && !textIncludesFolded(address, label)) {
    const uf = String(doc.municipalityUf || '').trim();
    const suffix = uf ? `${label} - ${uf}` : label;
    if (!address.toLowerCase().includes(suffix.toLowerCase())) {
      doc.address = `${address}, ${suffix}`;
    }
  }
}

export function applyTouristDistrictMunicipalityRemap(doc: Record<string, unknown>): boolean {
  const remapped = remapTouristDistrictToOfficialMunicipality({
    citySlug: String(doc.citySlug || doc.city_slug || ''),
    municipalityName: String(doc.municipalityName || ''),
    municipalityUf: String(doc.municipalityUf || ''),
  });
  if (!remapped) return false;

  doc.citySlug = remapped.citySlug;
  if ('city_slug' in doc) doc.city_slug = remapped.citySlug;
  doc.municipalityName = remapped.municipalityName;
  doc.municipalityUf = remapped.municipalityUf;
  preserveTouristDistrictLabelOnEventDoc(doc, remapped.districtDisplayName);
  return true;
}

export function touristDistrictAliasCitySlugsForOfficialSlug(officialCitySlug: string): string[] {
  const slug = officialCitySlug.trim().toLowerCase();
  return DISTRICT_SLUGS_BY_OFFICIAL_SLUG.get(slug) ?? [];
}

export function resolveOfficialCitySlugFromDistrictSlug(citySlug: string): string {
  const remapped = remapTouristDistrictToOfficialMunicipality({ citySlug });
  return remapped?.citySlug ?? citySlug.trim().toLowerCase();
}