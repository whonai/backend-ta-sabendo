import { computeExpiresAtFromStart } from '../../utils/eventsIngestSchedule';
import { sanitizeEventDescription, sanitizeEventTitle } from '../../utils/sanitizePublicEventText';
import { extractAttractionNamesFromEventTitle } from '../../utils/extractAttractionFromEventTitle';
import { normalizeEventArtistsFromValues } from '../../utils/normalizeEventArtists';
import { normalizeEventPayload } from '../events/normalizeEventPayload';
import { attachPublicListScheduleFields } from '../motor-football/apiFootballIngestSchedule';
import {
  ARENA_FONTENOVA_ADDRESS,
  ARENA_FONTENOVA_CITY_SLUG,
  ARENA_FONTENOVA_GEO,
  ARENA_FONTENOVA_SOURCE,
  ARENA_FONTENOVA_VENUE_NAME,
} from './arenaFontenovaConstants';
import { classifyArenaFontenovaCategory } from './arenaFontenovaCategory';
import type { ArenaFontenovaNormalizedEvent } from './types';

export type MappedArenaFontenovaEvent = {
  draft: Record<string, unknown>;
  outcome: 'published' | 'skipped';
  skipReason?: string;
};

export function mapArenaFontenovaEventToEventDraft(
  event: ArenaFontenovaNormalizedEvent,
  nowIso: string
): MappedArenaFontenovaEvent {
  const externalId = event.externalId.trim();
  if (!externalId) {
    return { draft: {}, outcome: 'skipped', skipReason: 'externalId ausente' };
  }

  const category = classifyArenaFontenovaCategory(
    event.tipoEventoSlug,
    event.title,
    event.description
  );
  const expiresAt = computeExpiresAtFromStart(event.date);
  const appId = `arena-fontenova-${externalId}`;

  const title = sanitizeEventTitle(event.title);
  const description = sanitizeEventDescription(event.description || '', title).trim().slice(0, 4000);
  const artists = normalizeEventArtistsFromValues(extractAttractionNamesFromEventTitle(title));

  const externalLink = (event.ticketUrl || event.sourceUrl).trim();

  const baseDraft: Record<string, unknown> = {
    id: appId,
    externalId,
    source: ARENA_FONTENOVA_SOURCE,
    title,
    ...(description ? { description } : {}),
    ...(artists ? { artists } : {}),
    category,
    startDate: event.date,
    timeTbd: event.timeTbd,
    expiresAt,
    venueName: ARENA_FONTENOVA_VENUE_NAME,
    address: ARENA_FONTENOVA_ADDRESS,
    citySlug: ARENA_FONTENOVA_CITY_SLUG,
    isFree: event.isFree,
    price: event.isFree ? 'Gratuito' : event.priceText || 'Ingressos',
    imageUrl: event.imageUrl?.trim() || undefined,
    externalLink,
    status: 'published',
    location: { type: 'Point', coordinates: [ARENA_FONTENOVA_GEO.lng, ARENA_FONTENOVA_GEO.lat] },
    coordinates: { lat: ARENA_FONTENOVA_GEO.lat, lng: ARENA_FONTENOVA_GEO.lng },
    geoPrecision: 'exact',
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const normalized = normalizeEventPayload(baseDraft, {
    fallbackCitySlug: ARENA_FONTENOVA_CITY_SLUG,
    preserveCuratorialStatus: false,
  });
  normalized.category = category;
  normalized.id = appId;
  attachPublicListScheduleFields(normalized);
  return { draft: normalized, outcome: 'published' };
}