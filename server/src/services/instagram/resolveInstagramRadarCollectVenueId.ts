import VenueModel from '../../models/venue';
import InstagramRadarProfileModel from '../../models/instagramRadarProfile';
import { ensureContentSourceFlyerVenue } from './ensureContentSourceFlyerVenue';
import { isFlyerTechnicalVenueId } from './instagramFlyerVenue';

/** Venue do mapa vinculado ao Radar IG; fallback para venue técnico de divulgador. */
export async function resolveInstagramRadarCollectVenueId(username: string): Promise<string> {
  const handle = username.replace(/^@/, '').trim().toLowerCase();
  if (!handle) {
    return ensureContentSourceFlyerVenue(username);
  }

  const profile = await InstagramRadarProfileModel.findOne({ handle }).lean();
  const linkedVenueId = String((profile as Record<string, unknown> | null)?.venueId ?? '').trim();
  if (linkedVenueId && !isFlyerTechnicalVenueId(linkedVenueId)) {
    const venue = await VenueModel.findOne({ id: linkedVenueId }).lean();
    if (venue) {
      const coords = (venue as Record<string, unknown>).coordinates as
        | { lat?: number; lng?: number }
        | undefined;
      if (
        coords &&
        Number.isFinite(coords.lat) &&
        Number.isFinite(coords.lng)
      ) {
        return linkedVenueId;
      }
    }
  }

  return ensureContentSourceFlyerVenue(username);
}