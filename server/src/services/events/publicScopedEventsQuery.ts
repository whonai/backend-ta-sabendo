import EventModel from '../../models/event';
import { buildPublicEventsListMongoFilter } from './publicEventsListFilter';
import { PUBLIC_PULSE_VENUES_EVENT_SELECT } from './publicEventsListFields';

export const PUBLIC_SCOPED_EVENTS_CACHE_TTL_MS = 90_000;

export function publicScopedEventsCacheKey(
  query: Record<string, string | undefined>
): string {
  const slug = (query.citySlug || '').trim().toLowerCase();
  if (slug) return `city:${slug}`;
  const ibge = (query.municipalityIbgeId || query.municipality || '').trim();
  if (ibge) return `ibge:${ibge}`;
  const lat = (query.lat || '').trim();
  const lng = (query.lng || '').trim();
  if (lat && lng) {
    return `geo:${lat},${lng},${(query.radiusKm || '').trim()}`;
  }
  return 'all';
}

export async function findPublicScopedEventsLean(
  query: Record<string, string | undefined>
): Promise<Record<string, unknown>[]> {
  const { filter } = buildPublicEventsListMongoFilter(query);
  return EventModel.find(filter).select(PUBLIC_PULSE_VENUES_EVENT_SELECT).lean();
}