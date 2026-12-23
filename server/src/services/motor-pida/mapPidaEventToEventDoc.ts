import { computeExpiresAtFromStart } from '../../utils/eventsIngestSchedule';
import { sanitizeEventDescription, sanitizeEventTitle } from '../../utils/sanitizePublicEventText';
import { extractAttractionNamesFromEventTitleAndDescription } from '../../utils/extractAttractionNamesFromEventText';
import { normalizeEventArtistsFromValues } from '../../utils/normalizeEventArtists';
import { normalizeEventPayload } from '../events/normalizeEventPayload';
import { attachPublicListScheduleFields } from '../motor-football/apiFootballIngestSchedule';
import { applyFeiraKnownVenueHints } from '../geo/feiraKnownVenues';
import { ingestCityCenter } from '../geo/ingestCityCenters';
import { geocodeAddressNominatim } from '../geo/nominatimGeocode';
import { classifySescEventCategory } from '../motor-sesc/sescCategory';
import { PIDA_DEFAULT_CITY_SLUG, PIDA_SOURCE } from './pidaConstants';
import type { PidaNormalizedEvent } from './types';

export type MappedPidaEvent = {
  draft: Record<string, unknown>;
  outcome: 'published' | 'pending_location' | 'skipped';
  skipReason?: string;
};

async function resolveCoordinates(
  venueName: string,
  address: string,
  citySlug: typeof PIDA_DEFAULT_CITY_SLUG
): Promise<{ lat: number; lng: number; geoPrecision: 'exact' | 'approximate' | 'city_center' } | null> {
  if (process.env.PIDA_DRY_RUN?.trim() === '1') {
    const center = ingestCityCenter(citySlug);
    return { lat: center.lat, lng: center.lng, geoPrecision: 'city_center' };
  }
  const query = `${venueName}, ${address}, Salvador, BA, Brasil`;
  const hit = await geocodeAddressNominatim(query);
  if (!hit) return null;
  return { lat: hit.lat, lng: hit.lng, geoPrecision: 'approximate' };
}

export async function mapPidaEventToEventDraft(
  event: PidaNormalizedEvent,
  nowIso: string
): Promise<MappedPidaEvent> {
  const externalId = event.externalId.trim();
  if (!externalId) {
    return { draft: {}, outcome: 'skipped', skipReason: 'externalId ausente' };
  }

  const citySlug = PIDA_DEFAULT_CITY_SLUG;
  const locationText = event.locationText.trim() || 'Salvador/BA';
  const venueHints = applyFeiraKnownVenueHints({
    venueName: locationText,
    citySlug,
    municipalityName: 'Salvador',
  });

  const category = classifySescEventCategory([], event.title);
  const expiresAt = computeExpiresAtFromStart(event.date);
  const appId = `pida-${externalId}`;
  const title = sanitizeEventTitle(event.title);
  const description = sanitizeEventDescription(event.description || '', title).trim().slice(0, 4000);
  const artists = normalizeEventArtistsFromValues(
    extractAttractionNamesFromEventTitleAndDescription(title, description)
  );

  const baseDraft: Record<string, unknown> = {
    id: appId,
    externalId,
    source: PIDA_SOURCE,
    title,
    ...(description ? { description } : {}),
    ...(artists ? { artists } : {}),
    category,
    startDate: event.date,
    timeTbd: event.timeTbd,
    expiresAt,
    venueName: venueHints.venueName || locationText,
    address: locationText.includes('/') ? locationText : `${locationText}, Salvador/BA`,
    citySlug,
    isFree: event.isFree,
    price: event.isFree ? 'Gratuito' : event.ticketUrl ? 'Ingressos' : 'Consultar',
    imageUrl: event.imageUrl?.trim() || undefined,
    externalLink: event.ticketUrl || event.sourceUrl,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const coords = await resolveCoordinates(
    String(baseDraft.venueName || ''),
    String(baseDraft.address || ''),
    citySlug
  );

  if (coords) {
    baseDraft.status = 'published';
    baseDraft.location = { type: 'Point', coordinates: [coords.lng, coords.lat] };
    baseDraft.coordinates = { lat: coords.lat, lng: coords.lng };
    baseDraft.geoPrecision = coords.geoPrecision;
    const normalized = normalizeEventPayload(baseDraft, {
      fallbackCitySlug: citySlug,
      preserveCuratorialStatus: false,
    });
    normalized.category = category;
    normalized.id = appId;
    attachPublicListScheduleFields(normalized);
    return { draft: normalized, outcome: 'published' };
  }

  const pendingDraft: Record<string, unknown> = {
    ...baseDraft,
    status: 'pending_location',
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
  attachPublicListScheduleFields(normalized);
  return { draft: normalized, outcome: 'pending_location' };
}