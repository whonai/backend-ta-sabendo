/** Centro da cidade alvo — cerca geográfica (raio 45 km) e geocode estruturado. */
export type SymplaCityCenter = {
  lat: number;
  lng: number;
  geocodeQuery: string;
  cityName: string;
  stateName: string;
  stateCode: string;
};

const UF_NAMES: Record<string, string> = {
  BA: 'Bahia',
  RJ: 'Rio de Janeiro',
  SP: 'São Paulo',
  PE: 'Pernambuco',
  CE: 'Ceará',
};

const KNOWN: Record<string, SymplaCityCenter> = {
  'salvador-ba': {
    lat: -12.9714,
    lng: -38.5014,
    geocodeQuery: 'Salvador, Bahia, Brasil',
    cityName: 'Salvador',
    stateName: 'Bahia',
    stateCode: 'BA',
  },
  'feira-de-santana-ba': {
    lat: -12.2664,
    lng: -38.9663,
    geocodeQuery: 'Feira de Santana, Bahia, Brasil',
    cityName: 'Feira de Santana',
    stateName: 'Bahia',
    stateCode: 'BA',
  },
  'vitoria-da-conquista-ba': {
    lat: -14.8615,
    lng: -40.8442,
    geocodeQuery: 'Vitória da Conquista, Bahia, Brasil',
    cityName: 'Vitória da Conquista',
    stateName: 'Bahia',
    stateCode: 'BA',
  },
  'rio-de-janeiro-rj': {
    lat: -22.9068,
    lng: -43.1729,
    geocodeQuery: 'Rio de Janeiro, RJ, Brasil',
    cityName: 'Rio de Janeiro',
    stateName: 'Rio de Janeiro',
    stateCode: 'RJ',
  },
  'sao-paulo-sp': {
    lat: -23.5505,
    lng: -46.6333,
    geocodeQuery: 'São Paulo, SP, Brasil',
    cityName: 'São Paulo',
    stateName: 'São Paulo',
    stateCode: 'SP',
  },
  'recife-pe': {
    lat: -8.0476,
    lng: -34.877,
    geocodeQuery: 'Recife, PE, Brasil',
    cityName: 'Recife',
    stateName: 'Pernambuco',
    stateCode: 'PE',
  },
  'fortaleza-ce': {
    lat: -3.7319,
    lng: -38.5267,
    geocodeQuery: 'Fortaleza, CE, Brasil',
    cityName: 'Fortaleza',
    stateName: 'Ceará',
    stateCode: 'CE',
  },
};

function slugToCityParts(citySlug: string): {
  cityName: string;
  stateCode: string;
  stateName: string;
  geocodeQuery: string;
} {
  const parts = citySlug.trim().toLowerCase().split('-');
  if (parts.length < 2) {
    return {
      cityName: citySlug,
      stateCode: 'BA',
      stateName: 'Bahia',
      geocodeQuery: `${citySlug}, Brasil`,
    };
  }
  const stateCode = parts[parts.length - 1]!.toUpperCase();
  const cityName = parts
    .slice(0, -1)
    .join(' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
  const stateName = UF_NAMES[stateCode] || stateCode;
  return {
    cityName,
    stateCode,
    stateName,
    geocodeQuery: `${cityName}, ${stateName}, Brasil`,
  };
}

export function symplaCityCenter(citySlug: string): SymplaCityCenter {
  const slug = citySlug.trim().toLowerCase();
  const known = KNOWN[slug];
  if (known) return known;
  const parts = slugToCityParts(slug);
  /** Centro desconhecido — `resolveCityGeoTarget` geocodifica antes da validação. */
  return {
    lat: -14.235,
    lng: -51.9253,
    geocodeQuery: parts.geocodeQuery,
    cityName: parts.cityName,
    stateName: parts.stateName,
    stateCode: parts.stateCode,
  };
}