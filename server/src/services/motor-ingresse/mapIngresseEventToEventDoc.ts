import { resolveOfficialCitySlugFromDistrictSlug } from '@ta-rolando/motor-sympla';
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
import { formatEventTitle } from '../motor-sesc/formatEventTitle';
import { INGRESSE_SOURCE } from './ingresseConstants';
import type { IngresseNormalizedEvent } from './types';

export type MappedIngresseEvent = {
  draft: Record<string, unknown>;
  outcome: 'published' | 'pending_location' | 'skipped';
  skipReason?: string;
};

async function resolveCoordinates(
  event: IngresseNormalizedEvent
): Promise<{ lat: number; lng: number; geoPrecision: 'exact' | 'approximate' | 'city_center' } | null> {
  if (event.lat != null && event.lng != null) {
    return { lat: event.lat, lng: event.lng, geoPrecision: 'exact' };
  }
  if (process.env.INGRESSE_DRY_RUN?.trim() === '1') {
    const center = ingestCityCenter(event.citySlug);
    return { lat: center.lat, lng: center.lng, geoPrecision: 'city_center' };
  }
  const query = `${event.venueName}, ${event.address}, ${event.municipalityName}, ${event.stateUf}, Brasil`;
  const hit = await geocodeAddressNominatim(query);
  if (!hit) return null;
  return { lat: hit.lat, lng: hit.lng, geoPrecision: 'approximate' };
}

function resolveAppCitySlug(event: IngresseNormalizedEvent): string {
  const raw = event.citySlug.trim().toLowerCase();
  if (!raw) return raw;
  const official = resolveOfficialCitySlugFromDistrictSlug(raw);
  return official || raw;
}

export async function mapIngresseEventToEventDraft(
  event: IngresseNormalizedEvent,
  nowIso: string
): Promise<MappedIngresseEvent> {
  const externalId = event.externalId.trim();
  if (!externalId) {
    return { draft: {}, outcome: 'skipped', skipReason: 'externalId ausente' };
  }

  const citySlug = resolveAppCitySlug(event);
  if (!citySlug) {
    return { draft: {}, outcome: 'skipped', skipReason: 'citySlug ausente' };
  }

  const venueHints = applyFeiraKnownVenueHints({
    venueName: event.venueName,
    citySlug,
    municipalityName: event.municipalityName,
  });

  const category = classifySescEventCategory(event.categoryNames, event.title);
  const expiresAt =
    event.endDate && event.endDate.getTime() > event.date.getTime()
      ? event.endDate
      : computeExpiresAtFromStart(event.date);
  const appId = `ingresse-${externalId}`;
  const title = sanitizeEventTitle(formatEventTitle(event.title));
  const description = sanitizeEventDescription(event.description || '', title).trim().slice(0, 4000);
  const artists = normalizeEventArtistsFromValues(
    extractAttractionNamesFromEventTitleAndDescription(title, description)
  );

  const priceLabel = event.isFree
    ? 'Gratuito'
    : event.priceText?.trim() || 'Ingressos';

  const baseDraft: Record<string, unknown> = {
    id: appId,
    externalId,
    source: INGRESSE_SOURCE,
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
    externalLink: event.sourceUrl,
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