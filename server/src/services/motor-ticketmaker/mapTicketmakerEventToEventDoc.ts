import { computeExpiresAtFromStart } from '../../utils/eventsIngestSchedule';
import { sanitizeEventDescription, sanitizeEventTitle } from '../../utils/sanitizePublicEventText';
import { normalizeEventArtistsFromValues } from '../../utils/normalizeEventArtists';
import { normalizeEventPayload } from '../events/normalizeEventPayload';
import { attachPublicListScheduleFields } from '../motor-football/apiFootballIngestSchedule';
import { applyFeiraKnownVenueHints } from '../geo/feiraKnownVenues';
import { ingestCityCenter } from '../geo/ingestCityCenters';
import { geocodeAddressNominatim } from '../geo/nominatimGeocode';
import { classifySescEventCategory } from '../motor-sesc/sescCategory';
import { detectSescIsFree } from '../motor-sesc/sescIsFree';
import { formatEventTitle } from '../motor-sesc/formatEventTitle';
import { resolveTicketmakerCityFromLocationText } from './ticketmakerCityFilter';
import { TICKETMAKER_SOURCE } from './ticketmakerConstants';
import type { TicketmakerNormalizedEvent } from './types';
import {
  TICKETMAKER_ARTISTS_REVIEW_REASON,
  resolveTicketmakerEventArtists,
} from './ticketmakerResolveEventArtists';

export type MappedTicketmakerEvent = {
  draft: Record<string, unknown>;
  outcome: 'published' | 'pending_location' | 'skipped';
  skipReason?: string;
};

function splitVenueAndCity(locationText: string): { venueName: string; address: string } {
  const parts = locationText.split(/\s*-\s*/).map((p) => p.trim()).filter(Boolean);
  if (parts.length >= 2) {
    return { venueName: parts.slice(0, -1).join(' - '), address: locationText };
  }
  return { venueName: locationText || 'Local a confirmar', address: locationText || 'Salvador/BA' };
}

async function resolveCoordinates(
  event: TicketmakerNormalizedEvent
): Promise<{ lat: number; lng: number; geoPrecision: 'exact' | 'approximate' | 'city_center' } | null> {
  if (event.lat != null && event.lng != null) {
    return { lat: event.lat, lng: event.lng, geoPrecision: 'exact' };
  }
  if (process.env.TICKETMAKER_DRY_RUN?.trim() === '1') {
    const center = ingestCityCenter(event.citySlug);
    return { lat: center.lat, lng: center.lng, geoPrecision: 'city_center' };
  }
  const query = `${event.venueName}, ${event.address}, ${event.citySlug.includes('feira') ? 'Feira de Santana' : 'Salvador'}, BA, Brasil`;
  const hit = await geocodeAddressNominatim(query);
  if (!hit) return null;
  return { lat: hit.lat, lng: hit.lng, geoPrecision: 'approximate' };
}

export async function mapTicketmakerEventToEventDraft(
  event: TicketmakerNormalizedEvent,
  nowIso: string
): Promise<MappedTicketmakerEvent> {
  const externalId = event.externalId.trim();
  if (!externalId) {
    return { draft: {}, outcome: 'skipped', skipReason: 'externalId ausente' };
  }

  const citySlug =
    resolveTicketmakerCityFromLocationText(event.locationText) ||
    (event.citySlug as 'salvador-ba' | 'feira-de-santana-ba');
  if (!citySlug) {
    return { draft: {}, outcome: 'skipped', skipReason: 'cidade fora do escopo' };
  }

  const split = splitVenueAndCity(event.locationText);
  const venueHints = applyFeiraKnownVenueHints({
    venueName: split.venueName,
    citySlug,
    municipalityName: citySlug.includes('feira') ? 'Feira de Santana' : 'Salvador',
  });

  const category = classifySescEventCategory([], event.title);
  const expiresAt =
    event.endDate && event.endDate.getTime() > event.date.getTime()
      ? event.endDate
      : computeExpiresAtFromStart(event.date);
  const appId = `ticketmaker-${externalId}`;
  const title = sanitizeEventTitle(formatEventTitle(event.title));
  const rawDescription = (event.description || '').trim();
  const description = sanitizeEventDescription(rawDescription, title).trim().slice(0, 4000);

  const artistResolution = await resolveTicketmakerEventArtists({
    externalId,
    sourceUrl: event.sourceUrl,
    title,
    description: rawDescription || description,
    imageUrl: event.imageUrl,
  });
  const artists = normalizeEventArtistsFromValues(artistResolution.artists);
  const needsArtistReview = artistResolution.needsArtistReview && !artists?.length;

  const isFree = event.isFree || detectSescIsFree(`${description} ${title}`, event.sourceUrl);

  const baseDraft: Record<string, unknown> = {
    id: appId,
    externalId,
    source: TICKETMAKER_SOURCE,
    ticketmakerContentHash: event.contentHash,
    title,
    ...(description ? { description } : {}),
    artists: artists ?? [],
    ...(needsArtistReview
      ? {
          reviewReason: TICKETMAKER_ARTISTS_REVIEW_REASON,
          incompleteFields: ['artists'],
        }
      : {}),
    category,
    startDate: event.date,
    timeTbd: event.timeTbd,
    expiresAt,
    venueName: venueHints.venueName || split.venueName,
    address: event.address || split.address,
    citySlug,
    isFree,
    price: isFree ? 'Gratuito' : event.priceText || 'Ingressos',
    imageUrl: event.imageUrl?.trim() || undefined,
    externalLink: event.sourceUrl,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const coords = await resolveCoordinates({
    ...event,
    venueName: String(baseDraft.venueName || ''),
    address: String(baseDraft.address || ''),
    citySlug,
  });

  if (coords) {
    baseDraft.status = needsArtistReview ? 'pending' : 'published';
    baseDraft.location = { type: 'Point', coordinates: [coords.lng, coords.lat] };
    baseDraft.coordinates = { lat: coords.lat, lng: coords.lng };
    baseDraft.geoPrecision = coords.geoPrecision;
    const normalized = normalizeEventPayload(baseDraft, {
      fallbackCitySlug: citySlug,
      preserveCuratorialStatus: false,
    });
    normalized.category = category;
    normalized.id = appId;
    if (needsArtistReview) normalized.artists = [];
    attachPublicListScheduleFields(normalized);
    return { draft: normalized, outcome: 'published' };
  }

  const pendingDraft: Record<string, unknown> = {
    ...baseDraft,
    status: needsArtistReview ? 'pending' : 'pending_location',
  };
  delete pendingDraft.location;
  delete pendingDraft.coordinates;
  delete pendingDraft.geoPrecision;

  const normalized = normalizeEventPayload(pendingDraft, {
    fallbackCitySlug: citySlug,
    preserveCuratorialStatus: false,
  });
  normalized.category = category;
  normalized.id = appId;
  if (needsArtistReview) normalized.artists = [];
  attachPublicListScheduleFields(normalized);
  return { draft: normalized, outcome: 'pending_location' };
}