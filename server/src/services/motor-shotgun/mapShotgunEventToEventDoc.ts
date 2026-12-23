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
import { resolveOfficialCitySlugFromDistrictSlug } from '@ta-rolando/motor-sympla';
import { SHOTGUN_SOURCE } from './shotgunConstants';
import { normalizeShotgunMunicipality } from './shotgunLocation';
import type { ShotgunNormalizedEvent } from './types';

export type MappedShotgunEvent = {
  draft: Record<string, unknown>;
  outcome: 'published' | 'pending_location' | 'skipped';
  skipReason?: string;
};

async function resolveCoordinates(
  event: ShotgunNormalizedEvent
): Promise<{ lat: number; lng: number; geoPrecision: 'exact' | 'approximate' | 'city_center' } | null> {
  if (event.lat != null && event.lng != null) {
    return { lat: event.lat, lng: event.lng, geoPrecision: 'exact' };
  }
  if (process.env.SHOTGUN_DRY_RUN?.trim() === '1') {
    const center = ingestCityCenter(event.citySlug);
    return { lat: center.lat, lng: center.lng, geoPrecision: 'city_center' };
  }
  const query = `${event.venueName}, ${event.address}, ${event.municipalityName}, ${event.stateUf}, Brasil`;
  const hit = await geocodeAddressNominatim(query);
  if (!hit) return null;
  return { lat: hit.lat, lng: hit.lng, geoPrecision: 'approximate' };
}

function resolveAppCitySlug(event: ShotgunNormalizedEvent): string {
  const raw = event.citySlug.trim().toLowerCase();
  if (!raw) {
    return normalizeShotgunMunicipality({
      municipalityName: event.municipalityName,
      stateUf: event.stateUf,
    }).citySlug;
  }
  const official = resolveOfficialCitySlugFromDistrictSlug(raw);
  return official || raw;
}

export async function mapShotgunEventToEventDraft(
  event: ShotgunNormalizedEvent,
  nowIso: string
): Promise<MappedShotgunEvent> {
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

  const category = classifySescEventCategory(event.lineupArtistNames, event.title);
  const expiresAt =
    event.endDate && event.endDate.getTime() > event.date.getTime()
      ? event.endDate
      : computeExpiresAtFromStart(event.date);
  const appId = `shotgun-${externalId}`;
  const title = sanitizeEventTitle(formatEventTitle(event.title));
  const description = sanitizeEventDescription(event.description || '', title).trim().slice(0, 4000);

  const artists = normalizeEventArtistsFromValues([
    ...event.lineupArtistNames,
    ...extractAttractionNamesFromEventTitleAndDescription(title, description),
  ]);

  const priceLabel = event.isFree
    ? 'Gratuito'
    : event.priceText?.trim() || 'Ingressos';

  const baseDraft: Record<string, unknown> = {
    id: appId,
    externalId,
    source: SHOTGUN_SOURCE,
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

  const coords = await resolveCoordinates({ ...event, citySlug });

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