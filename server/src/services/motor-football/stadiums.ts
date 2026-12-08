import {
  extractCitySlugFromAddressOrText,
  municipalityToCitySlug,
} from '../../utils/eventsIngestSchedule';
import { resolveMunicipalityByCitySlug } from '../geo/municipalityResolver';

export type BrazilianStadiumRecord = {
  name: string;
  address: string;
  citySlug: string;
  /** GeoJSON Point — [lng, lat] */
  coordinates: [number, number];
};

/** Chave canônica normalizada (sem acento, minúscula). */
function foldStadiumKey(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

const STADIUMS: BrazilianStadiumRecord[] = [
  {
    name: 'Arena Fonte Nova',
    address: 'Rua Lions Club, Nazaré, Salvador - BA',
    citySlug: 'salvador-ba',
    coordinates: [-38.5044, -12.9789],
  },
  {
    name: 'Itaipava Arena Fonte Nova',
    address: 'Rua Lions Club, Nazaré, Salvador - BA',
    citySlug: 'salvador-ba',
    coordinates: [-38.5044, -12.9789],
  },
  {
    name: 'Estádio Manoel Barradas',
    address: 'Rua Artêmio Castro Valente, Nossa Senhora da Vitória, Salvador - BA',
    citySlug: 'salvador-ba',
    coordinates: [-38.4275, -12.9194],
  },
  {
    name: 'Barradão',
    address: 'Rua Artêmio Castro Valente, Nossa Senhora da Vitória, Salvador - BA',
    citySlug: 'salvador-ba',
    coordinates: [-38.4275, -12.9194],
  },
  {
    name: 'Estádio Joia da Princesa',
    address: 'Av. Artêmio Castro Valente, Feira de Santana - BA',
    citySlug: 'feira-de-santana-ba',
    coordinates: [-38.9611, -12.2542],
  },
  {
    name: 'Arena Cajueiro',
    address: 'Av. Artêmio Castro Valente, Feira de Santana - BA',
    citySlug: 'feira-de-santana-ba',
    coordinates: [-38.9517, -12.2806],
  },
  {
    name: 'Estádio Municipal Joia da Princesa',
    address: 'Av. Artêmio Castro Valente, Feira de Santana - BA',
    citySlug: 'feira-de-santana-ba',
    coordinates: [-38.9611, -12.2542],
  },
  {
    name: 'Estádio Pituaçu',
    address: 'Av. Luís Viana Filho, Salvador - BA',
    citySlug: 'salvador-ba',
    coordinates: [-38.4131, -12.9196],
  },
  {
    name: 'Estádio Municipal Galdino Leite Filho',
    address: 'Vila Canária, Feira de Santana - BA',
    citySlug: 'feira-de-santana-ba',
    coordinates: [-38.9478, -12.2814],
  },
  {
    name: 'Academia do Leão',
    address: 'Barra, Salvador - BA',
    citySlug: 'salvador-ba',
    coordinates: [-38.5236, -13.0075],
  },
  {
    name: 'Estádio Municipal de Itapetinga',
    address: 'Itapetinga - BA',
    citySlug: 'itapetinga-ba',
    coordinates: [-40.2483, -15.2542],
  },
  {
    name: 'Maracanã',
    address: 'Av. Pres. Castelo Branco, Rio de Janeiro - RJ',
    citySlug: 'rio-de-janeiro-rj',
    coordinates: [-43.2302, -22.9122],
  },
  {
    name: 'Estádio Jornalista Mário Filho',
    address: 'Av. Pres. Castelo Branco, Rio de Janeiro - RJ',
    citySlug: 'rio-de-janeiro-rj',
    coordinates: [-43.2302, -22.9122],
  },
  {
    name: 'Allianz Parque',
    address: 'Av. Francisco Matarazzo, São Paulo - SP',
    citySlug: 'sao-paulo-sp',
    coordinates: [-46.6785, -23.5275],
  },
  {
    name: 'Neo Química Arena',
    address: 'Av. Miguel Inácio Curi, São Paulo - SP',
    citySlug: 'sao-paulo-sp',
    coordinates: [-46.4743, -23.5453],
  },
  {
    name: 'Morumbi',
    address: 'Praça Roberto Gomes Pedrosa, São Paulo - SP',
    citySlug: 'sao-paulo-sp',
    coordinates: [-46.7204, -23.5969],
  },
  {
    name: 'Estádio Mineirão',
    address: 'Av. Antonio Abrahão Caram, Belo Horizonte - MG',
    citySlug: 'belo-horizonte-mg',
    coordinates: [-43.9711, -19.8658],
  },
  {
    name: 'Arena MRV',
    address: 'Av. Otacílio Negrão de Lima, Belo Horizonte - MG',
    citySlug: 'belo-horizonte-mg',
    coordinates: [-43.9783, -19.9519],
  },
  {
    name: 'Arena da Baixada',
    address: 'R. Buenos Aires, Curitiba - PR',
    citySlug: 'curitiba-pr',
    coordinates: [-49.2769, -25.4482],
  },
  {
    name: 'Estádio Couto Pereira',
    address: 'R. Ubaldino do Amaral, Curitiba - PR',
    citySlug: 'curitiba-pr',
    coordinates: [-49.2596, -25.4244],
  },
  {
    name: 'Arena da Amazônia',
    address: 'Av. Constantino Nery, Manaus - AM',
    citySlug: 'manaus-am',
    coordinates: [-60.0169, -3.0833],
  },
  {
    name: 'Castelão',
    address: 'Av. Alberto Craveiro, Fortaleza - CE',
    citySlug: 'fortaleza-ce',
    coordinates: [-38.5247, -3.7763],
  },
  {
    name: 'Arena Pernambuco',
    address: 'Rod. BR-408, Recife - PE',
    citySlug: 'recife-pe',
    coordinates: [-35.0208, -8.0096],
  },
  {
    name: 'Ilha do Retiro',
    address: 'Av. Sport Club do Recife, Recife - PE',
    citySlug: 'recife-pe',
    coordinates: [-34.8994, -8.0622],
  },
  {
    name: 'Estádio Beira-Rio',
    address: 'Av. Padre Cacique, Porto Alegre - RS',
    citySlug: 'porto-alegre-rs',
    coordinates: [-51.2352, -30.0651],
  },
  {
    name: 'Arena do Grêmio',
    address: 'Av. Juscelino Kubitschek, Porto Alegre - RS',
    citySlug: 'porto-alegre-rs',
    coordinates: [-51.1708, -29.9739],
  },
  {
    name: 'Estádio Rei Pelé',
    address: 'Av. Fernandes Lima, Maceió - AL',
    citySlug: 'maceio-al',
    coordinates: [-35.7089, -9.6498],
  },
  {
    name: 'Estádio Barrão',
    address: 'R. Bela Vista, Vitória da Conquista - BA',
    citySlug: 'vitoria-da-conquista-ba',
    coordinates: [-40.8434, -14.8851],
  },
  {
    name: 'Estádio Carlos Zamith',
    address: 'Av. Paralela, Salvador - BA',
    citySlug: 'salvador-ba',
    coordinates: [-38.4278, -12.9256],
  },
  {
    name: 'Estádio Santa Cruz',
    address: 'Ribeirão Preto - SP',
    citySlug: 'ribeirao-preto-sp',
    coordinates: [-47.8153, -21.1617],
  },
  {
    name: 'Estádio Serra Dourada',
    address: 'Goiânia - GO',
    citySlug: 'goiania-go',
    coordinates: [-49.2542, -16.6428],
  },
  {
    name: 'Estádio Couto Pereira',
    address: 'Curitiba - PR',
    citySlug: 'curitiba-pr',
    coordinates: [-49.2596, -25.4244],
  },
  {
    name: 'Estádio Presidente Vargas',
    address: 'Rio de Janeiro - RJ',
    citySlug: 'rio-de-janeiro-rj',
    coordinates: [-43.1824, -22.8896],
  },
  {
    name: 'Engenhão',
    address: 'Rio de Janeiro - RJ',
    citySlug: 'rio-de-janeiro-rj',
    coordinates: [-43.3936, -22.8934],
  },
  {
    name: 'Estádio Luso-Brasileiro',
    address: 'Rio de Janeiro - RJ',
    citySlug: 'rio-de-janeiro-rj',
    coordinates: [-43.1922, -22.8158],
  },
  {
    name: 'Estádio Domingos Machado de Lima',
    address: 'Chapecó - SC',
    citySlug: 'chapeco-sc',
    coordinates: [-52.5997, -27.1028],
  },
  {
    name: 'Arena Pantanal',
    address: 'Cuiabá - MT',
    citySlug: 'cuiaba-mt',
    coordinates: [-56.0839, -15.604],
  },
  {
    name: 'Estádio Kleber Andrade',
    address: 'Cariacica - ES',
    citySlug: 'cariacica-es',
    coordinates: [-40.4215, -20.3542],
  },
];

const ALIASES: Record<string, string> = {
  'itaipava arena fonte nova': 'arena fonte nova',
  'estadio manuel barradas': 'estadio manoel barradas',
  'barradao': 'estadio manoel barradas',
  'estadio joia da princesa': 'estadio joia da princesa',
  'estadio municipal joia da princesa': 'estadio joia da princesa',
  'arena cajueiro': 'arena cajueiro',
  'estadio jornalista mario filho': 'estadio jornalista mario filho',
  'maracana': 'estadio jornalista mario filho',
  'neo quimica arena': 'neo quimica arena',
  'arena corinthians': 'neo quimica arena',
  'estadio cicero de souza marques': 'neo quimica arena',
  'estadio morumbi': 'morumbi',
  'estadio beira rio': 'estadio beira rio',
  'arena do gremio': 'arena do gremio',
  'galdino leite vila canaria': 'estadio municipal galdino leite filho',
  'galdino leite': 'estadio municipal galdino leite filho',
  'vila canaria': 'estadio municipal galdino leite filho',
  'academia do leao': 'academia do leao',
  'academia do leão': 'academia do leao',
  itapetinga: 'estadio municipal de itapetinga',
};

const BY_KEY = new Map<string, BrazilianStadiumRecord>();

for (const row of STADIUMS) {
  const keys = new Set<string>();
  keys.add(foldStadiumKey(row.name));
  for (const k of keys) {
    if (!BY_KEY.has(k)) BY_KEY.set(k, row);
  }
}

export function lookupBrazilianStadium(stadiumName: string | null | undefined): BrazilianStadiumRecord | null {
  const folded = foldStadiumKey(String(stadiumName || ''));
  if (!folded) return null;
  const aliasTarget = ALIASES[folded];
  const key = aliasTarget ?? folded;
  return BY_KEY.get(key) ?? BY_KEY.get(folded) ?? null;
}

export function resolveCitySlugFromVenueCity(
  venueCity: string | null | undefined,
  venueAddress?: string | null
): string | null {
  const city = String(venueCity || '').trim();
  if (city) {
    const withBahia = city.match(/^(.+?)\s*[-/,]\s*(BA|SP|RJ|MG|PR|RS|SC|PE|CE|GO|DF|ES|PA|AM|MT|MS|PB|RN|AL|SE|PI|MA|TO|RO|AC|AP|RR)$/i);
    if (withBahia) {
      const slug = municipalityToCitySlug(withBahia[1].trim(), withBahia[2].toUpperCase());
      if (resolveMunicipalityByCitySlug(slug)) return slug;
    }

    for (const uf of ['BA', 'SP', 'RJ', 'MG', 'RS', 'PR', 'PE', 'CE', 'GO', 'SC', 'ES', 'DF']) {
      const slug = municipalityToCitySlug(city, uf);
      if (resolveMunicipalityByCitySlug(slug)) return slug;
    }
  }

  const fromAddress = extractCitySlugFromAddressOrText(String(venueAddress || ''));
  return fromAddress;
}

export type ResolvedFixtureLocation =
  | {
      kind: 'exact';
      citySlug: string;
      venueName: string;
      address: string;
      lng: number;
      lat: number;
      geoPrecision: 'exact';
    }
  | {
      kind: 'pending';
      citySlug: string;
      venueName: string;
      address: string;
    }
  | {
      kind: 'unknown';
      venueName: string;
      address: string;
    };

export function resolveFixtureLocation(input: {
  stadiumName?: string | null;
  venueCity?: string | null;
  fallbackAddress?: string | null;
}): ResolvedFixtureLocation {
  const stadiumName = String(input.stadiumName || '').trim();
  const venueName = stadiumName || 'Local a confirmar';
  const stadium = lookupBrazilianStadium(stadiumName);

  if (stadium) {
    const [lng, lat] = stadium.coordinates;
    return {
      kind: 'exact',
      citySlug: stadium.citySlug,
      venueName: stadium.name,
      address: stadium.address,
      lng,
      lat,
      geoPrecision: 'exact',
    };
  }

  const citySlug = resolveCitySlugFromVenueCity(input.venueCity, input.fallbackAddress);
  const address =
    String(input.fallbackAddress || '').trim() ||
    (input.venueCity ? `${venueName}, ${input.venueCity}` : venueName);

  if (citySlug && resolveMunicipalityByCitySlug(citySlug)) {
    return {
      kind: 'pending',
      citySlug,
      venueName,
      address,
    };
  }

  return { kind: 'unknown', venueName, address };
}