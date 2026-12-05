/** Centro aproximado por slug Sympla — fallback quando Nominatim não resolve o endereço. */
export type SymplaCityCenter = { lat: number; lng: number; geocodeQuery: string };

const KNOWN: Record<string, SymplaCityCenter> = {
  'salvador-ba': { lat: -12.9714, lng: -38.5014, geocodeQuery: 'Salvador, Bahia, Brasil' },
  'feira-de-santana-ba': {
    lat: -12.2664,
    lng: -38.9663,
    geocodeQuery: 'Feira de Santana, Bahia, Brasil',
  },
  'vitoria-da-conquista-ba': {
    lat: -14.8615,
    lng: -40.8442,
    geocodeQuery: 'Vitória da Conquista, Bahia, Brasil',
  },
  'rio-de-janeiro-rj': { lat: -22.9068, lng: -43.1729, geocodeQuery: 'Rio de Janeiro, RJ, Brasil' },
  'sao-paulo-sp': { lat: -23.5505, lng: -46.6333, geocodeQuery: 'São Paulo, SP, Brasil' },
  'recife-pe': { lat: -8.0476, lng: -34.877, geocodeQuery: 'Recife, PE, Brasil' },
  'fortaleza-ce': { lat: -3.7319, lng: -38.5267, geocodeQuery: 'Fortaleza, CE, Brasil' },
};

function slugToGeocodeQuery(citySlug: string): string {
  const parts = citySlug.trim().toLowerCase().split('-');
  if (parts.length < 2) return `${citySlug}, Brasil`;
  const uf = parts[parts.length - 1]!.toUpperCase();
  const cityName = parts
    .slice(0, -1)
    .join(' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
  return `${cityName}, ${uf}, Brasil`;
}

export function symplaCityCenter(citySlug: string): SymplaCityCenter {
  const known = KNOWN[citySlug.trim().toLowerCase()];
  if (known) return known;
  const query = slugToGeocodeQuery(citySlug);
  return { lat: -12.2664, lng: -38.9663, geocodeQuery: query };
}