import { throttleNominatim } from './nominatimStructuredGeocode';

const NOMINATIM_SEARCH_URL = 'https://nominatim.openstreetmap.org/search';
const DEFAULT_USER_AGENT = 'TaRolandoBackend/1.0 (flyer-ia-geocode)';

export type NominatimFreeformHit = {
  lat: number;
  lng: number;
  displayName?: string;
  address?: Record<string, string>;
};

/** @deprecated Prefer geocodeAddressNominatim (retorna displayName). */
export async function geocodeAddressToCoordinates(
  query: string
): Promise<{ lat: number; lng: number } | null> {
  const hit = await geocodeAddressNominatim(query);
  return hit ? { lat: hit.lat, lng: hit.lng } : null;
}

export async function geocodeAddressNominatim(
  query: string
): Promise<NominatimFreeformHit | null> {
  const q = query.trim();
  if (!q) return null;

  await throttleNominatim();

  const url = new URL(NOMINATIM_SEARCH_URL);
  url.searchParams.set('q', q);
  url.searchParams.set('format', 'json');
  url.searchParams.set('limit', '1');
  url.searchParams.set('countrycodes', 'br');
  url.searchParams.set('addressdetails', '1');

  let res: Response;
  try {
    res = await fetch(url.toString(), {
      headers: {
        'User-Agent': process.env.NOMINATIM_USER_AGENT || DEFAULT_USER_AGENT,
        Accept: 'application/json',
      },
    });
  } catch (networkErr: unknown) {
    const hint =
      networkErr instanceof Error ? networkErr.message : String(networkErr ?? 'fetch failed');
    // eslint-disable-next-line no-console
    console.warn(`[nominatim] rede indisponível (${hint}) — query ignorada`);
    return null;
  }
  if (!res.ok) return null;

  const data = (await res.json()) as {
    lat?: string;
    lon?: string;
    display_name?: string;
    address?: Record<string, string>;
  }[];
  if (!Array.isArray(data) || data.length === 0) return null;

  const lat = Number(data[0].lat);
  const lng = Number(data[0].lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return {
    lat,
    lng,
    displayName: data[0].display_name,
    address: data[0].address,
  };
}