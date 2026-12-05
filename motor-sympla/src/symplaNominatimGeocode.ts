const NOMINATIM_SEARCH_URL = 'https://nominatim.openstreetmap.org/search';
const DEFAULT_USER_AGENT =
  'TaRolandoMotorSympla/1.0 (sympla-event-geocode; contact@tarolando.app)';

let lastRequestMs = 0;
const MIN_INTERVAL_MS = 1_100;

async function throttleNominatim(): Promise<void> {
  const now = Date.now();
  const wait = MIN_INTERVAL_MS - (now - lastRequestMs);
  if (wait > 0) {
    await new Promise((r) => setTimeout(r, wait));
  }
  lastRequestMs = Date.now();
}

export type NominatimGeocodeHit = {
  lat: number;
  lng: number;
  address?: Record<string, string>;
};

type NominatimRow = {
  lat?: string;
  lon?: string;
  address?: Record<string, string>;
};

export async function geocodeStructuredNominatim(params: {
  street?: string;
  suburb?: string;
  city: string;
  state: string;
  country?: string;
}): Promise<NominatimGeocodeHit | null> {
  const city = params.city.trim();
  const state = params.state.trim();
  if (!city || !state) return null;

  await throttleNominatim();

  const url = new URL(NOMINATIM_SEARCH_URL);
  const street = params.street?.trim();
  if (street) url.searchParams.set('street', street);
  const suburb = params.suburb?.trim();
  if (suburb) url.searchParams.set('suburb', suburb);
  url.searchParams.set('city', city);
  url.searchParams.set('state', state);
  url.searchParams.set('country', params.country?.trim() || 'Brasil');
  url.searchParams.set('format', 'json');
  url.searchParams.set('limit', '1');
  url.searchParams.set('countrycodes', 'br');

  const res = await fetch(url.toString(), {
    headers: {
      'User-Agent': process.env.NOMINATIM_USER_AGENT || DEFAULT_USER_AGENT,
      Accept: 'application/json',
    },
  });
  if (!res.ok) return null;

  const data = (await res.json()) as NominatimRow[];
  if (!Array.isArray(data) || data.length === 0) return null;

  const lat = Number(data[0].lat);
  const lng = Number(data[0].lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { lat, lng, address: data[0].address };
}

export async function geocodeAddressNominatim(
  query: string
): Promise<{ lat: number; lng: number } | null> {
  const q = query.trim();
  if (!q) return null;

  await throttleNominatim();

  const url = new URL(NOMINATIM_SEARCH_URL);
  url.searchParams.set('q', q);
  url.searchParams.set('format', 'json');
  url.searchParams.set('limit', '1');
  url.searchParams.set('countrycodes', 'br');

  const res = await fetch(url.toString(), {
    headers: {
      'User-Agent': process.env.NOMINATIM_USER_AGENT || DEFAULT_USER_AGENT,
      Accept: 'application/json',
    },
  });
  if (!res.ok) return null;

  const data = (await res.json()) as { lat?: string; lon?: string }[];
  if (!Array.isArray(data) || data.length === 0) return null;

  const lat = Number(data[0].lat);
  const lng = Number(data[0].lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { lat, lng };
}