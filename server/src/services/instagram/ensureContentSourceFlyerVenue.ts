import VenueModel from '../../models/venue';
import { APIFY_INSTAGRAM_VENUE_SOURCE } from '../geo/venueMapLocationPolicy';
import { ensureMunicipalityOnRecord } from '../geo/municipalityResolver';

const PLACEHOLDER_PHOTO =
  'https://images.unsplash.com/photo-1514933651103-005eec06c04b?auto=format&fit=crop&w=600&q=80';

/**
 * Venue técnico quando o post não tem tag de local no IG.
 * O nome/endereço reais vêm do OCR/Gemini + revisão humana.
 */
export async function ensureContentSourceFlyerVenue(username: string): Promise<string> {
  const clean = username.replace(/^@/, '').trim().toLowerCase();
  const safe = clean.replace(/[^a-z0-9._]/g, '_');
  const venueId = `venue_ig_flyer_${safe}`;

  const existing = await VenueModel.findOne({ id: venueId }).lean();
  if (existing) return venueId;

  const now = new Date().toISOString();
  const venueDoc: Record<string, unknown> = {
    id: venueId,
    source: APIFY_INSTAGRAM_VENUE_SOURCE,
    name: `Agenda @${clean} (local no flyer)`,
    category: 'Divulgador (OCR/Gemini)',
    isVerified: false,
    address: 'Rua Senador Paulo Souto, 100, Centro',
    neighborhood: 'Centro',
    coordinates: { lat: -12.2578, lng: -38.9655 },
    photoUrl: PLACEHOLDER_PHOTO,
    description: `Posts de @${clean} sem tag de local no Instagram — eventos extraídos do flyer.`,
    openingHours: '',
    activeEventsCount: 0,
    claimedByOwner: false,
    instagramUsername: clean,
    instagramSource: APIFY_INSTAGRAM_VENUE_SOURCE,
    createdAt: now,
    updatedAt: now,
  };
  ensureMunicipalityOnRecord(venueDoc);
  await VenueModel.findOneAndUpdate({ id: venueId }, venueDoc, { upsert: true, new: true });
  return venueId;
}