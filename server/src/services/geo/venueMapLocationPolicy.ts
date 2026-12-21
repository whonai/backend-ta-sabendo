/** Local no mapa + cadastro admin completo (CEP) antes de monitorar Instagram. */

export const CITY_CENTER_COORDS = { lat: -12.2664, lng: -38.9663 };

const COORD_EPSILON = 0.0005;

const GENERIC_ADDRESS_PATTERNS = [
  /^feira de santana,?\s*ba$/i,
  /^feira de santana$/i,
];

export const ADMIN_VENUE_SOURCE = 'admin';
export const APIFY_INSTAGRAM_VENUE_SOURCE = 'apify_instagram';
export const WEB_SEARCH_AI_VENUE_SOURCE = 'web_search_ai';

export class VenueLocationRequiredError extends Error {
  readonly code = 'venue_location_required';

  constructor(message: string) {
    super(message);
    this.name = 'VenueLocationRequiredError';
  }
}

export function normalizePostalCode(raw: unknown): string {
  return String(raw ?? '')
    .replace(/\D/g, '')
    .slice(0, 8);
}

function coordsRoughlyEqual(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number }
): boolean {
  return Math.abs(a.lat - b.lat) < COORD_EPSILON && Math.abs(a.lng - b.lng) < COORD_EPSILON;
}

function isGenericAddress(address: unknown): boolean {
  const trimmed = String(address ?? '').trim();
  if (!trimmed) return true;
  return GENERIC_ADDRESS_PATTERNS.some((re) => re.test(trimmed));
}

export function venueRecordHasMapReadyLocation(venue: Record<string, unknown>): boolean {
  const coords = venue.coordinates as { lat?: number; lng?: number } | undefined;
  const lat = Number(coords?.lat);
  const lng = Number(coords?.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (coordsRoughlyEqual({ lat, lng }, CITY_CENTER_COORDS)) return false;
  if (isGenericAddress(venue.address)) return false;
  return true;
}

function venueEligibleAsAdminCadastro(venue: Record<string, unknown>): boolean {
  if (String(venue.source || '') !== ADMIN_VENUE_SOURCE) return false;
  if (normalizePostalCode(venue.postalCode).length !== 8) return false;
  if (!String(venue.municipalityIbgeId || '').trim()) return false;
  if (!String(venue.name || '').trim()) return false;
  return venueRecordHasMapReadyLocation(venue);
}

function venueEligibleAsApifyInstagram(venue: Record<string, unknown>): boolean {
  if (String(venue.source || '') !== APIFY_INSTAGRAM_VENUE_SOURCE) return false;
  if (!String(venue.name || '').trim()) return false;
  if (!String(venue.instagramUsername || '').trim()) return false;
  return venueRecordHasMapReadyLocation(venue);
}

/** Admin (CEP) ou cadastro derivado da mesma coleta Apify de posts. */
export function venueEligibleForInstagramMonitoring(venue: Record<string, unknown>): boolean {
  return venueEligibleAsAdminCadastro(venue) || venueEligibleAsApifyInstagram(venue);
}

export function assertVenueEligibleForInstagramMonitoring(
  venue: Record<string, unknown> | null | undefined,
  context: string
): void {
  if (!venue) {
    throw new VenueLocationRequiredError(
      `${context}: estabelecimento não encontrado. Cadastre em Curadoria → Estabelecimento (com CEP) e vincule o venueId ao @.`
    );
  }
  if (!venueEligibleForInstagramMonitoring(venue)) {
    const id = String(venue.id ?? '?');
    throw new VenueLocationRequiredError(
      `${context}: venue "${id}" inválido para Instagram (admin com CEP ou apify_instagram com endereço real no mapa).`
    );
  }
}