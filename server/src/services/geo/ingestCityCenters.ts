/** Centros por citySlug (espelho do motor-sympla) para cerca de ingestão Instagram. */
export type IngestCityCenter = {
  lat: number;
  lng: number;
  cityName: string;
  stateName: string;
  stateCode: string;
};

const KNOWN: Record<string, IngestCityCenter> = {
  'salvador-ba': {
    lat: -12.9714,
    lng: -38.5014,
    cityName: 'Salvador',
    stateName: 'Bahia',
    stateCode: 'BA',
  },
  'feira-de-santana-ba': {
    lat: -12.2664,
    lng: -38.9663,
    cityName: 'Feira de Santana',
    stateName: 'Bahia',
    stateCode: 'BA',
  },
  'vitoria-da-conquista-ba': {
    lat: -14.8615,
    lng: -40.8442,
    cityName: 'Vitória da Conquista',
    stateName: 'Bahia',
    stateCode: 'BA',
  },
};

const UF_NAMES: Record<string, string> = {
  BA: 'Bahia',
  RJ: 'Rio de Janeiro',
  SP: 'São Paulo',
  PE: 'Pernambuco',
  CE: 'Ceará',
};

export function ingestCityCenter(citySlug: string): IngestCityCenter {
  const slug = citySlug.trim().toLowerCase();
  const known = KNOWN[slug];
  if (known) return known;

  const parts = slug.split('-');
  const stateCode = parts.length >= 2 ? parts[parts.length - 1]!.toUpperCase() : 'BA';
  const cityName = parts
    .slice(0, -1)
    .join(' ')
    .replace(/\b\w/g, (c) => c.toUpperCase()) || slug;
  return {
    lat: -12.2664,
    lng: -38.9663,
    cityName,
    stateName: UF_NAMES[stateCode] || stateCode,
    stateCode,
  };
}