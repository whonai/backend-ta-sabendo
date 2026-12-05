import type { NormalizedSymplaEvent } from './types.js';
import { symplaCityCenter } from './symplaCityCenters.js';
import { geocodeAddressNominatim } from './symplaNominatimGeocode.js';

function hasGeo(event: NormalizedSymplaEvent): boolean {
  const lat = event.latitude;
  const lng = event.longitude;
  return lat != null && lng != null && Number.isFinite(lat) && Number.isFinite(lng);
}

function buildGeocodeQuery(event: NormalizedSymplaEvent): string {
  const parts: string[] = [];
  const address = (event.address || '').trim();
  const venue = (event.venue_name || '').trim();
  if (address) parts.push(address);
  else if (venue) parts.push(venue);
  const city = symplaCityCenter(event.city_slug);
  parts.push(city.geocodeQuery);
  return parts.join(', ');
}

/** Preenche latitude/longitude/coordinates quando a Sympla não envia geo no JSON-LD. */
export async function enrichSymplaEventGeo(
  event: NormalizedSymplaEvent
): Promise<NormalizedSymplaEvent> {
  if (hasGeo(event)) return event;

  const query = buildGeocodeQuery(event);
  let coords = await geocodeAddressNominatim(query);

  if (!coords) {
    const city = symplaCityCenter(event.city_slug);
    coords = { lat: city.lat, lng: city.lng };
  }

  return {
    ...event,
    latitude: coords.lat,
    longitude: coords.lng,
    coordinates: [coords.lng, coords.lat],
  };
}