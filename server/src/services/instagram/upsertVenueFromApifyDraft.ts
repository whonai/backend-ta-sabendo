import { v4 as uuidv4 } from 'uuid';
import type { ApifyVenueDraftFromProfile } from '../../instagram/apifyProfileVenueExtract';
import VenueModel from '../../models/venue';
import { geocodeAddressToCoordinates } from '../geo/nominatimGeocode';
import {
  APIFY_INSTAGRAM_VENUE_SOURCE,
  venueRecordHasMapReadyLocation,
  VenueLocationRequiredError,
} from '../geo/venueMapLocationPolicy';
import { ensureMunicipalityOnRecord } from '../geo/municipalityResolver';
import { hashString } from '../../utils/mediaDownload';

const PLACEHOLDER_PHOTO =
  'https://images.unsplash.com/photo-1514933651103-005eec06c04b?auto=format&fit=crop&w=600&q=80';

export function venueIdForApifyLocationDraft(draft: ApifyVenueDraftFromProfile): string {
  if (draft.locationTrack === 'post_location' && draft.coordinates) {
    const key = `${draft.coordinates.lat.toFixed(5)},${draft.coordinates.lng.toFixed(5)},${draft.address}`;
    return `venue_ig_loc_${hashString(key).slice(0, 20)}`;
  }
  const safe = draft.username.replace(/\./g, '_');
  return `venue_ig_${safe}`;
}

export async function upsertVenueFromApifyDraft(
  draft: ApifyVenueDraftFromProfile
): Promise<string> {
  let coordinates = draft.coordinates;
  if (!coordinates) {
    const query =
      draft.geocodeHint ||
      [draft.address, draft.neighborhood, 'Bahia, Brasil'].filter(Boolean).join(', ');
    coordinates = (await geocodeAddressToCoordinates(query)) ?? undefined;
  }
  if (!coordinates) {
    throw new VenueLocationRequiredError(
      `Não foi possível obter coordenadas para "${draft.address}" (pista=${draft.locationTrack}).`
    );
  }

  const venueId = venueIdForApifyLocationDraft(draft);
  const now = new Date().toISOString();
  const venueDoc: Record<string, unknown> = {
    id: venueId,
    source: APIFY_INSTAGRAM_VENUE_SOURCE,
    name: draft.name,
    category:
      draft.locationTrack === 'post_location'
        ? 'Local (tag no post IG)'
        : 'Estabelecimento (Apify Instagram)',
    isVerified: false,
    address: draft.address,
    neighborhood: draft.neighborhood,
    coordinates,
    photoUrl: PLACEHOLDER_PHOTO,
    description:
      draft.biography ||
      `Cadastro Apify pista=${draft.locationTrack}${draft.username ? ` · fonte @${draft.username}` : ''}`,
    openingHours: '',
    activeEventsCount: 0,
    claimedByOwner: false,
    instagramUsername: draft.locationTrack === 'post_location' ? '' : draft.username,
    instagramSource: APIFY_INSTAGRAM_VENUE_SOURCE,
    createdAt: now,
    updatedAt: now,
  };
  if (draft.postalCode) venueDoc.postalCode = draft.postalCode;
  if (draft.externalUrl) venueDoc.externalUrl = draft.externalUrl;

  if (!venueRecordHasMapReadyLocation(venueDoc)) {
    throw new VenueLocationRequiredError(`Venue "${venueId}" ainda genérico demais para o mapa.`);
  }

  ensureMunicipalityOnRecord(venueDoc);
  await VenueModel.findOneAndUpdate({ id: venueId }, venueDoc, { upsert: true, new: true });
  return venueId;
}