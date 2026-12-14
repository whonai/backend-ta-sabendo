import { computeExpiresAtFromStart } from '../../utils/eventsIngestSchedule';
import { sanitizeEventDescription, sanitizeEventTitle } from '../../utils/sanitizePublicEventText';
import { extractAttractionNamesFromEventTitle } from '../../utils/extractAttractionFromEventTitle';
import { normalizeEventArtistsFromValues } from '../../utils/normalizeEventArtists';
import { normalizeEventPayload } from '../events/normalizeEventPayload';
import { attachPublicListScheduleFields } from '../motor-football/apiFootballIngestSchedule';
import { classifySescEventCategory } from './sescCategory';
import { resolveSescLocation } from './sescVenues';
import type { SescNormalizedEvent } from './types';

export type MappedSescEvent = {
  draft: Record<string, unknown>;
  outcome: 'published' | 'pending_location' | 'skipped';
  skipReason?: string;
};

export function mapSescEventToEventDraft(
  event: SescNormalizedEvent,
  nowIso: string
): MappedSescEvent {
  const externalId = event.externalId.trim();
  if (!externalId) {
    return { draft: {}, outcome: 'skipped', skipReason: 'externalId ausente' };
  }

  const location = resolveSescLocation({
    venueName: event.venueName,
    cityName: event.cityName,
    uf: event.uf,
    address: event.address,
  });

  if (location.kind === 'unknown') {
    return {
      draft: {},
      outcome: 'skipped',
      skipReason: `município não resolvido (${event.cityName}/${event.uf})`,
    };
  }

  const category = classifySescEventCategory(event.categoryHints, event.title);
  const expiresAt = computeExpiresAtFromStart(event.date);
  const appId = `sesc-${externalId.replace(':', '-').toLowerCase()}`;

  const title = sanitizeEventTitle(event.title);
  const description = sanitizeEventDescription(event.description || '', title).trim().slice(0, 4000);
  const artists = normalizeEventArtistsFromValues(
    extractAttractionNamesFromEventTitle(title)
  );

  const baseDraft: Record<string, unknown> = {
    id: appId,
    externalId,
    source: 'sesc',
    title,
    ...(description ? { description } : {}),
    ...(artists ? { artists } : {}),
    category,
    startDate: event.date,
    timeTbd: event.timeTbd,
    expiresAt,
    venueName: location.venueName,
    address: location.address,
    citySlug: location.kind === 'exact' ? location.citySlug : location.citySlug,
    isFree: event.isFree,
    price: event.isFree ? 'Gratuito' : event.priceText || 'Ingressos',
    imageUrl: event.imageUrl?.trim() || undefined,
    externalLink: event.sourceUrl,
    status: location.kind === 'exact' ? 'published' : 'pending_location',
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  if (location.kind === 'exact') {
    const { lat, lng } = location;
    baseDraft.location = { type: 'Point', coordinates: [lng, lat] };
    baseDraft.coordinates = { lat, lng };
    baseDraft.geoPrecision = 'exact';
    const normalized = normalizeEventPayload(baseDraft, {
      fallbackCitySlug: location.citySlug,
      preserveCuratorialStatus: false,
    });
    normalized.category = category;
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
    fallbackCitySlug: location.citySlug,
    preserveCuratorialStatus: false,
  });
  normalized.category = category;
  normalized.id = appId;
  attachPublicListScheduleFields(normalized);
  return { draft: normalized, outcome: 'pending_location' };
}