import VenueModel from '../../models/venue';
import { hashString } from '../../utils/mediaDownload';
import { ensureMunicipalityOnRecord } from './municipalityResolver';
import {
  venueRecordHasMapReadyLocation,
  WEB_SEARCH_AI_VENUE_SOURCE,
} from './venueMapLocationPolicy';

const PLACEHOLDER_PHOTO =
  'https://images.unsplash.com/photo-1514933651103-005eec06c04b?auto=format&fit=crop&w=600&q=80';

export function webSearchVenueIdFor(normalizedCacheKey: string): string {
  return `venue_ws_${hashString(normalizedCacheKey).slice(0, 20)}`;
}

export async function upsertWebSearchVenue(input: {
  normalizedCacheKey: string;
  name: string;
  address: string;
  neighborhood: string;
  lat: number;
  lng: number;
  municipalityName: string;
  municipalityUf: string;
}): Promise<string> {
  const venueId = webSearchVenueIdFor(input.normalizedCacheKey);
  const now = new Date().toISOString();
  const venueDoc: Record<string, unknown> = {
    id: venueId,
    source: WEB_SEARCH_AI_VENUE_SOURCE,
    name: input.name.trim(),
    category: 'Local (busca web + IA)',
    isVerified: false,
    address: input.address.trim(),
    neighborhood: input.neighborhood.trim(),
    coordinates: { lat: input.lat, lng: input.lng },
    municipalityName: input.municipalityName.trim(),
    municipalityUf: input.municipalityUf.trim().toUpperCase().slice(0, 2),
    photoUrl: PLACEHOLDER_PHOTO,
    description: 'Cadastro automático via Tavily + Gemini + Nominatim (flyer sem endereço).',
    openingHours: '',
    activeEventsCount: 0,
    claimedByOwner: false,
    updatedAt: now,
  };

  if (!venueRecordHasMapReadyLocation(venueDoc)) {
    return venueId;
  }

  ensureMunicipalityOnRecord(venueDoc);

  await VenueModel.updateOne(
    { id: venueId },
    {
      $set: venueDoc,
      $setOnInsert: { createdAt: now },
    },
    { upsert: true }
  );

  return venueId;
}