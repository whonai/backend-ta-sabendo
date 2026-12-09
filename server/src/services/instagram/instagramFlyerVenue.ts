export const FLYER_TECHNICAL_VENUE_PREFIX = 'venue_ig_flyer_';

/** Venue técnico de divulgador (@ sem tag de local no IG). */
export function isFlyerTechnicalVenueId(venueId: string | undefined | null): boolean {
  return String(venueId ?? '').trim().startsWith(FLYER_TECHNICAL_VENUE_PREFIX);
}