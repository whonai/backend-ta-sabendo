import { computeExpiresAtFromStart } from '../../utils/eventsIngestSchedule';
import { sanitizeEventDescription, sanitizeEventTitle } from '../../utils/sanitizePublicEventText';
import { extractAttractionNamesFromEventTitle } from '../../utils/extractAttractionFromEventTitle';
import { extractAttractionNamesFromExplicitAttractionBlock } from '../../utils/extractAttractionNamesFromEventText';
import { normalizeEventArtistsFromValues } from '../../utils/normalizeEventArtists';
import { normalizeEventPayload } from '../events/normalizeEventPayload';
import { attachPublicListScheduleFields } from '../motor-football/apiFootballIngestSchedule';
import { applyFeiraKnownVenueHints } from '../geo/feiraKnownVenues';
import { ingestCityCenter } from '../geo/ingestCityCenters';
import { geocodeAddressNominatim } from '../geo/nominatimGeocode';
import { classifySescEventCategory } from '../motor-sesc/sescCategory';
import { formatEventTitle } from '../motor-sesc/formatEventTitle';
import { isClickFeiraFeiraLocalEvent } from './clickfeiraLocation';
import { CLICKFEIRA_SOURCE } from './clickfeiraConstants';
import type { ClickFeiraNormalizedEvent } from './types';

export type MappedClickFeiraEvent = {
  draft: Record<string, unknown>;
  outcome: 'published' | 'pending_location' | 'skipped';
  skipReason?: string;
};

async function resolveCoordinates(
  event: ClickFeiraNormalizedEvent
): Promise<{ lat: number; lng: number; geoPrecision: 'exact' | 'approximate' | 'city_center' } | null> {
  if (process.env.CLICKFEIRA_DRY_RUN?.trim() === '1') {
    const center = ingestCityCenter(event.citySlug);
    return { lat: center.lat, lng: center.lng, geoPrecision: 'city_center' };
  }
  const query = `${event.venueName}, ${event.address}, ${event.municipalityName}, ${event.stateUf}, Brasil`;
  const hit = await geocodeAddressNominatim(query);
  if (!hit) return null;
  return { lat: hit.lat, lng: hit.lng, geoPrecision: 'approximate' };
}

export async function mapClickFeiraEventToEventDraft(
  event: ClickFeiraNormalizedEvent,
  nowIso: string
): Promise<MappedClickFeiraEvent> {
  const externalId = event.externalId.trim();
  if (!externalId) {
    return { draft: {}, outcome: 'skipped', skipReason: 'externalId ausente' };
  }

  if (
    !isClickFeiraFeiraLocalEvent({
      title: event.title,
      locationText: event.venueName,
    })
  ) {
    return { draft: {}, outcome: 'skipped', skipReason: 'fora de Feira de Santana' };
  }

  const citySlug = event.citySlug.trim().toLowerCase();
  const venueHints = applyFeiraKnownVenueHints({
    venueName: event.venueName,
    citySlug,
    municipalityName: event.municipalityName,
  });

  const category = classifySescEventCategory([], event.title);
  const expiresAt = computeExpiresAtFromStart(event.date);
  const appId = `clickfeira-${externalId}`;
  const title = sanitizeEventTitle(formatEventTitle(event.title));
  const description = sanitizeEventDescription(event.description || '', title).trim().slice(0, 4000);
  const artists = normalizeEventArtistsFromValues([
    ...extractAttractionNamesFromEventTitle(title),
    ...(event.structuredAttractionText
      ? extractAttractionNamesFromExplicitAttractionBlock(event.structuredAttractionText)
      : []),
  ]);

  const externalLink = event.ticketUrl?.trim() || event.sourceUrl;
  const priceLabel = event.isFree ? 'Gratuito' : 'Informações';

  const baseDraft: Record<string, unknown> = {
    id: appId,
    externalId,
    source: CLICKFEIRA_SOURCE,
    title,
    ...(description ? { description } : {}),
    ...(artists ? { artists } : {}),
    category,
    startDate: event.date,
    timeTbd: event.timeTbd,
    expiresAt,
    venueName: venueHints.venueName || event.venueName,
    address: event.address,
    citySlug,
    isFree: event.isFree,
    price: priceLabel,
    imageUrl: event.imageUrl?.trim() || undefined,
    externalLink,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const coords = await resolveCoordinates(event);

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