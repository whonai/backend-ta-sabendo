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
  {
    name: 'Sesc 24 de Maio',
    address: 'Rua Vinte e Quatro de Maio, 109, São Paulo - SP',
    citySlug: 'sao-paulo-sp',
    coordinates: [-46.6328, -23.5486],
  },
  {
    name: 'Sesc Belenzinho',
    address: 'Rua Padre Adelino, 1000, São Paulo - SP',
    citySlug: 'sao-paulo-sp',
    coordinates: [-46.5936, -23.5375],
  },
  {
    name: 'Sesc Campinas',
    address: 'Av. Andrade Neves, 345, Campinas - SP',
    citySlug: 'campinas-sp',
    coordinates: [-47.0628, -22.9042],
  },
  {
    name: 'Sesc Santos',
    address: 'Av. Conselheiro Nébias, 399, Santos - SP',
    citySlug: 'santos-sp',
    coordinates: [-46.3264, -23.9358],
  },
  {
    name: 'Sesc Sorocaba',
    address: 'Rua XV de Novembro, 145, Sorocaba - SP',
    citySlug: 'sorocaba-sp',
    coordinates: [-47.4586, -23.5014],
  },
  {
    name: 'Sesc Ribeirão Preto',
    address: 'Rua Barão do Amazonas, 515, Ribeirão Preto - SP',
    citySlug: 'ribeirao-preto-sp',
    coordinates: [-47.8125, -21.1764],
  },
  {
    name: 'Sesc Copacabana',
    address: 'Av. Nossa Senhora de Copacabana, 540, Rio de Janeiro - RJ',
    citySlug: 'rio-de-janeiro-rj',
    coordinates: [-43.3831, -22.9711],
  },
  {
    name: 'Sesc Madureira',
    address: 'Rua Soweto, 660, Rio de Janeiro - RJ',
    citySlug: 'rio-de-janeiro-rj',
    coordinates: [-43.3378, -22.8744],
  },
  {
    name: 'Sesc Niterói',
    address: 'Rua Visconde do Rio Branco, 328, Niterói - RJ',
    citySlug: 'niteroi-rj',
    coordinates: [-43.1036, -22.9036],
  },
  {
    name: 'Sesc Uberlândia',
    address: 'Av. Afonso Pena, 4000, Uberlândia - MG',
    citySlug: 'uberlandia-mg',
    coordinates: [-48.2778, -18.9186],
  },
  {
    name: 'Sesc Juiz de Fora',
    address: 'Av. Rio Branco, 1840, Juiz de Fora - MG',
    citySlug: 'juiz-de-fora-mg',
    coordinates: [-43.3508, -21.7642],
  },
  {
    name: 'Teatro Sesc Casa Amarela',
    address: 'Estrada do Encanamento, 700, Recife - PE',
    citySlug: 'recife-pe',
    coordinates: [-34.9367, -8.0356],
  },
  {
    name: 'Sesc Casa Amarela',
    address: 'Estrada do Encanamento, 700, Recife - PE',
    citySlug: 'recife-pe',
    coordinates: [-34.9367, -8.0356],
  },
  {
    name: 'Sesc Boa Viagem',
    address: 'Av. Boa Viagem, 1080, Recife - PE',
    citySlug: 'recife-pe',
    coordinates: [-34.8942, -8.1194],
  },
  {
    name: 'Centro Cultural Sesc Garanhuns',
    address: 'Rua Duque de Caxias, Garanhuns - PE',
    citySlug: 'garanhuns-pe',
    coordinates: [-36.4939, -8.8828],
  },
  {
    name: 'Sesc Ler Caruaru',
    address: 'Av. Agamenon Magalhães, Caruaru - PE',
    citySlug: 'caruaru-pe',
    coordinates: [-35.9761, -8.2839],
  },
  {
    name: 'Sesc Petrolina',
    address: 'Av. da Integração, Petrolina - PE',
    citySlug: 'petrolina-pe',
    coordinates: [-40.5008, -9.3886],
  },
  {
    name: 'Sesc Olinda',
    address: 'Rua do Sol, Olinda - PE',
    citySlug: 'olinda-pe',
    coordinates: [-34.8553, -8.0089],
  },
  {
    name: 'Sesc Beira Mar',
    address: 'Av. Beira Mar, 2900, Fortaleza - CE',
    citySlug: 'fortaleza-ce',
    coordinates: [-38.4847, -3.7236],
  },
  {
    name: 'Sesc Iparana Ecoresort',
    address: 'Av. Iparana, Aquiraz - CE',
    citySlug: 'aquiraz-ce',
    coordinates: [-38.3931, -3.9014],
  },
  {
    name: 'Sesc Iparana Hotel Ecológico',
    address: 'Av. Iparana, Aquiraz - CE',
    citySlug: 'aquiraz-ce',
    coordinates: [-38.3931, -3.9014],
  },
  {
    name: 'Sesc Crato',
    address: 'Rua Coronel Manoel Alves, Crato - CE',
    citySlug: 'crato-ce',
    coordinates: [-39.4094, -7.2306],
  },
  {
    name: 'Sesc Sobral',
    address: 'Rua Coronel Fabrício, Sobral - CE',
    citySlug: 'sobral-ce',
    coordinates: [-40.3494, -3.6889],
  },
  {
    name: 'Sesc Juazeiro do Norte',
    address: 'Av. Padre Cícero, Juazeiro do Norte - CE',
    citySlug: 'juazeiro-do-norte-ce',
    coordinates: [-39.3156, -7.2131],
  },
  {
    name: 'Sesc Paço da Liberdade',
    address: 'Praça Nossa Senhora da Salette, Curitiba - PR',
    citySlug: 'curitiba-pr',
    coordinates: [-49.2731, -25.4284],
  },
  {
    name: 'Sesc Água Verde',
    address: 'Rua Buenos Aires, 1260, Curitiba - PR',
    citySlug: 'curitiba-pr',
    coordinates: [-49.2922, -25.455],
  },
  {
    name: 'Sesc Londrina',
    address: 'Av. Prefeito Moacyr Lupion, Londrina - PR',
    citySlug: 'londrina-pr',
    coordinates: [-51.1736, -23.3194],
  },
  {
    name: 'Sesc Maringá',
    address: 'Av. Duque de Caxias, Maringá - PR',
    citySlug: 'maringa-pr',
    coordinates: [-51.9406, -23.4205],
  },
  {
    name: 'Sesc Cascavel',
    address: 'Rua Minas Gerais, Cascavel - PR',
    citySlug: 'cascavel-pr',
    coordinates: [-53.4553, -24.9558],
  },
  {
    name: 'Sesc Foz do Iguaçu',
    address: 'Av. Juscelino Kubitschek, Foz do Iguaçu - PR',
    citySlug: 'foz-do-iguacu-pr',
    coordinates: [-54.5881, -25.5163],
  },
  {
    name: 'Sesc Alberto Bins',
    address: 'Rua Alberto Bins, 665, Porto Alegre - RS',
    citySlug: 'porto-alegre-rs',
    coordinates: [-51.2214, -30.0346],
  },
  {
    name: 'Sesc Protásio Alves',
    address: 'Av. Protásio Alves, 6200, Porto Alegre - RS',
    citySlug: 'porto-alegre-rs',
    coordinates: [-51.1719, -30.0267],
  },
  {
    name: 'Sesc 4º Distrito',
    address: 'Av. José de Alencar, 396, Porto Alegre - RS',
    citySlug: 'porto-alegre-rs',
    coordinates: [-51.2322, -30.0433],
  },
  {
    name: 'Sesc Caxias do Sul',
    address: 'Rua Os Dezoito do Forte, Caxias do Sul - RS',
    citySlug: 'caxias-do-sul-rs',
    coordinates: [-51.1797, -29.1681],
  },
  {
    name: 'Sesc Pelotas',
    address: 'Av. Domingos de Almeida, Pelotas - RS',
    citySlug: 'pelotas-rs',
    coordinates: [-52.3386, -31.7653],
  },
  {
    name: 'Sesc Santa Maria',
    address: 'Av. Rio Branco, 1565, Santa Maria - RS',
    citySlug: 'santa-maria-rs',
    coordinates: [-53.8069, -29.6842],
  },
  {
    name: 'Teatro Sesc Prainha',
    address: 'Av. Beira-Mar Norte, Florianópolis - SC',
    citySlug: 'florianopolis-sc',
    coordinates: [-48.5488, -27.6024],
  },
  {
    name: 'Unidade Sesc Prainha',
    address: 'Av. Beira-Mar Norte, Florianópolis - SC',
    citySlug: 'florianopolis-sc',
    coordinates: [-48.5488, -27.6024],
  },
  {
    name: 'Sesc Beira-Mar Florianópolis',
    address: 'Av. Beira-Mar Norte, 3066, Florianópolis - SC',
    citySlug: 'florianopolis-sc',
    coordinates: [-48.5019, -27.5844],
  },
  {
    name: 'Sesc Rio do Sul',
    address: 'Rua 15 de Novembro, Rio do Sul - SC',
    citySlug: 'rio-do-sul-sc',
    coordinates: [-49.6436, -27.2153],
  },
  {
    name: 'Sesc Joinville',
    address: 'Rua Visconde de Taunay, Joinville - SC',
    citySlug: 'joinville-sc',
    coordinates: [-48.8456, -26.3045],
  },
  {
    name: 'Sesc Blumenau',
    address: 'Rua Floriano Peixoto, Blumenau - SC',
    citySlug: 'blumenau-sc',
    coordinates: [-49.0669, -26.9194],
  },
  {
    name: 'Teatro do Sesc Gama',
    address: 'QI 1, Gama - DF',
    citySlug: 'gama-df',
    coordinates: [-48.0458, -16.0069],
  },
  {
    name: 'Sesc Asa Norte',
    address: 'STN, Asa Norte, Brasília - DF',
    citySlug: 'brasilia-df',
    coordinates: [-47.8828, -15.764],
  },
  {
    name: 'Sesc 504 Sul',
    address: 'SGAS 504, Asa Sul, Brasília - DF',
    citySlug: 'brasilia-df',
    coordinates: [-47.9156, -15.8],
  },
  {
    name: 'Sesc Taguatinga Norte',
    address: 'CNB 12, Taguatinga - DF',
    citySlug: 'taguatinga-df',
    coordinates: [-48.0583, -15.8311],
  },
  {
    name: 'Sesc Ceilândia',
    address: 'QNM 36, Ceilândia - DF',
    citySlug: 'ceilandia-df',
    coordinates: [-48.1128, -15.8228],
  },
  {
    name: 'Theatro Sebastião Pompeu de Pina',
    address: 'Rua do Rosário, Pirenópolis - GO',
    citySlug: 'pirenopolis-go',
    coordinates: [-48.9575, -15.8514],
  },
  {
    name: 'Sesc Goiânia',
    address: 'Av. T-4, Goiânia - GO',
    citySlug: 'goiania-go',
    coordinates: [-49.2556, -16.6869],
  },
  {
    name: 'Sesc Faísa',
    address: 'Av. 85, Goiânia - GO',
    citySlug: 'goiania-go',
    coordinates: [-49.2683, -16.6994],
  },
  {
    name: 'Sesc Aparecida de Goiânia',
    address: 'Av. Independência, Aparecida de Goiânia - GO',
    citySlug: 'aparecida-de-goiania-go',
    coordinates: [-49.2431, -16.8194],
  },
  {
    name: 'Sesc Rio Verde',
    address: 'Av. Pres. Vargas, Rio Verde - GO',
    citySlug: 'rio-verde-go',
    coordinates: [-50.9264, -17.7942],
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