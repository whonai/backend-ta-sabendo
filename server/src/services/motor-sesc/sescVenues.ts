import {
  extractCitySlugFromAddressOrText,
  municipalityToCitySlug,
} from '../../utils/eventsIngestSchedule';
import { resolveMunicipalityByCitySlug } from '../geo/municipalityResolver';

export type SescVenueRecord = {
  name: string;
  address: string;
  citySlug: string;
  /** GeoJSON Point — [lng, lat] */
  coordinates: [number, number];
};

function foldVenueKey(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

const SESC_VENUES: SescVenueRecord[] = [
  {
    name: 'Centro Cultural Sesc Feira de Santana',
    address: 'Av. Getúlio Vargas, Feira de Santana - BA',
    citySlug: 'feira-de-santana-ba',
    coordinates: [-38.9669, -12.2578],
  },
  {
    name: 'Sesc Feira de Santana Tomba',
    address: 'Av. Artêmia Pires Freitas, Tomba, Feira de Santana - BA',
    citySlug: 'feira-de-santana-ba',
    coordinates: [-38.9436, -12.2786],
  },
  {
    name: 'Teatro Sesc Casa do Comércio',
    address: 'Rua México, Centro, Salvador - BA',
    citySlug: 'salvador-ba',
    coordinates: [-38.5125, -12.9742],
  },
  {
    name: 'Teatro Sesc-Senac Pelourinho',
    address: 'Largo Terreiro de Jesus, Pelourinho, Salvador - BA',
    citySlug: 'salvador-ba',
    coordinates: [-38.5108, -12.9714],
  },
  {
    name: 'Sesc Rua Chile',
    address: 'Rua Chile, 13, Pelourinho, Salvador - BA',
    citySlug: 'salvador-ba',
    coordinates: [-38.5156, -12.9778],
  },
  {
    name: 'Sesc Aquidabã',
    address: 'Av. Aquidabã, Brotas, Salvador - BA',
    citySlug: 'salvador-ba',
    coordinates: [-38.4925, -13.0036],
  },
  {
    name: 'Sesc Santo Antônio de Jesus',
    address: 'Av. Getúlio Vargas, Santo Antônio de Jesus - BA',
    citySlug: 'santo-antonio-de-jesus-ba',
    coordinates: [-39.0883, -12.9692],
  },
  {
    name: 'Sesc Vitória da Conquista',
    address: 'Av. Brumado, Vitória da Conquista - BA',
    citySlug: 'vitoria-da-conquista-ba',
    coordinates: [-40.8394, -14.8615],
  },
  {
    name: 'Sesc Porto Seguro',
    address: 'Rua do Dendê, Porto Seguro - BA',
    citySlug: 'porto-seguro-ba',
    coordinates: [-39.0647, -16.4497],
  },
  {
    name: 'Sesc Barreiras',
    address: 'Av. Barão do Rio Branco, Barreiras - BA',
    citySlug: 'barreiras-ba',
    coordinates: [-44.9903, -12.1527],
  },
  {
    name: 'Sesc Pompeia',
    address: 'Rua Clélia, 93, São Paulo - SP',
    citySlug: 'sao-paulo-sp',
    coordinates: [-46.6863, -23.5258],
  },
  {
    name: 'Sesc Consolação',
    address: 'Rua Dr. Vila Nova, 245, São Paulo - SP',
    citySlug: 'sao-paulo-sp',
    coordinates: [-46.6594, -23.5492],
  },
  {
    name: 'Sesc Pinheiros',
    address: 'Rua Paes Leme, 195, São Paulo - SP',
    citySlug: 'sao-paulo-sp',
    coordinates: [-46.6917, -23.5672],
  },
  {
    name: 'Parque Sesc Nogueira',
    address: 'Estrada da Barra da Tijuca, 2320, Rio de Janeiro - RJ',
    citySlug: 'rio-de-janeiro-rj',
    coordinates: [-43.3681, -23.0036],
  },
  {
    name: 'Sesc Tijuca',
    address: 'Rua Mariz e Barros, 1022, Rio de Janeiro - RJ',
    citySlug: 'rio-de-janeiro-rj',
    coordinates: [-43.2289, -22.9214],
  },
  {
    name: 'Sesc Palladium',
    address: 'Rua Rio de Janeiro, 1256, Belo Horizonte - MG',
    citySlug: 'belo-horizonte-mg',
    coordinates: [-43.9386, -19.9167],
  },
  {
    name: 'Sesc Tupinambás',
    address: 'Rua Tupinambás, 956, Belo Horizonte - MG',
    citySlug: 'belo-horizonte-mg',
    coordinates: [-43.9408, -19.9231],
  },
];

const VENUE_INDEX = new Map<string, SescVenueRecord>();
for (const row of SESC_VENUES) {
  VENUE_INDEX.set(foldVenueKey(row.name), row);
}

export function lookupSescVenue(venueName: string): SescVenueRecord | null {
  const key = foldVenueKey(venueName);
  if (!key) return null;

  const exact = VENUE_INDEX.get(key);
  if (exact) return exact;

  for (const [indexKey, record] of VENUE_INDEX.entries()) {
    if (key.includes(indexKey) || indexKey.includes(key)) {
      return record;
    }
  }
  return null;
}

export type ResolvedSescLocation =
  | {
      kind: 'exact';
      citySlug: string;
      venueName: string;
      address: string;
      lng: number;
      lat: number;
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

export function resolveSescLocation(input: {
  venueName?: string | null;
  cityName?: string | null;
  uf?: string | null;
  address?: string | null;
}): ResolvedSescLocation {
  const venueName = String(input.venueName || '').trim() || 'Local a confirmar';
  const uf = String(input.uf || '').trim().toUpperCase();
  const cityName = String(input.cityName || '').trim();
  const staticVenue = lookupSescVenue(venueName);

  if (staticVenue) {
    const [lng, lat] = staticVenue.coordinates;
    return {
      kind: 'exact',
      citySlug: staticVenue.citySlug,
      venueName: staticVenue.name,
      address: staticVenue.address,
      lng,
      lat,
    };
  }

  let citySlug: string | null = null;
  if (cityName && uf) {
    const slug = municipalityToCitySlug(cityName, uf);
    if (resolveMunicipalityByCitySlug(slug)) citySlug = slug;
  }
  if (!citySlug) {
    citySlug = extractCitySlugFromAddressOrText(String(input.address || ''));
  }

  const address =
    String(input.address || '').trim() ||
    (cityName && uf ? `${venueName}, ${cityName} - ${uf}` : venueName);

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