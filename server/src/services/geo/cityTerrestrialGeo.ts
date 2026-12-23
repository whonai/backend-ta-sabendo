/** Polígonos simplificados (bbox + exclusões) para evitar pin na baía/mar em Salvador. */

type GeoBbox = {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
};

const FEIRA_TERRESTRIAL_BBOX: GeoBbox = {
  minLat: -12.55,
  maxLat: -11.95,
  minLng: -39.25,
  maxLng: -38.65,
};

/** Área urbana terrestre de Salvador — exclui faixa aberta da Baía de Todos os Santos a leste. */
const SALVADOR_TERRESTRIAL_BBOX: GeoBbox = {
  minLat: -13.25,
  maxLat: -12.55,
  minLng: -38.75,
  maxLng: -38.22,
};

/** Retângulos de água dentro do envelope urbano (geocodes espúrios na baía). */
const SALVADOR_WATER_EXCLUSION_ZONES: GeoBbox[] = [
  { minLat: -13.05, maxLat: -12.68, minLng: -38.42, maxLng: -38.12 },
  { minLat: -12.7, maxLat: -12.56, minLng: -38.58, maxLng: -38.38 },
];

const TERRESTRIAL_BBOX_BY_CITY_SLUG: Record<string, GeoBbox> = {
  'salvador-ba': SALVADOR_TERRESTRIAL_BBOX,
  'feira-de-santana-ba': FEIRA_TERRESTRIAL_BBOX,
};

const WATER_EXCLUSION_BY_CITY_SLUG: Record<string, GeoBbox[]> = {
  'salvador-ba': SALVADOR_WATER_EXCLUSION_ZONES,
};

function inBbox(lat: number, lng: number, box: GeoBbox): boolean {
  return (
    lat >= box.minLat &&
    lat <= box.maxLat &&
    lng >= box.minLng &&
    lng <= box.maxLng
  );
}

/** Coordenada plausível em terra firme para o município suportado (Salvador / Feira). */
export function isCoordOnCityTerrestrialLand(
  citySlug: string,
  lat: number,
  lng: number
): boolean {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  const slug = citySlug.trim().toLowerCase();
  const envelope = TERRESTRIAL_BBOX_BY_CITY_SLUG[slug];
  if (envelope && !inBbox(lat, lng, envelope)) return false;
  const waterZones = WATER_EXCLUSION_BY_CITY_SLUG[slug];
  if (waterZones?.some((zone) => inBbox(lat, lng, zone))) return false;
  return true;
}