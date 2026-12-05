import type { AppEvent } from '../../types';
import type { EventsListScopeMeta } from './eventsListQuery';

export type PublicEventsListPayload = {
  events: AppEvent[];
  scope: EventsListScopeMeta | null;
};

const CACHE_TTL_MS = 45_000;
const store = new Map<string, { expiresAt: number; payload: PublicEventsListPayload }>();

export function buildPublicEventsListCacheKey(
  query: Record<string, string | undefined>,
  userId: string | null
): string {
  const normalized = Object.keys(query)
    .sort()
    .reduce<Record<string, string>>((acc, key) => {
      const value = query[key];
      if (value != null && String(value).trim() !== '') {
        acc[key] = String(value).trim();
      }
      return acc;
    }, {});
  return JSON.stringify({ q: normalized, userId: userId ?? '' });
}

export function getPublicEventsListCache(key: string): PublicEventsListPayload | null {
  const entry = store.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    store.delete(key);
    return null;
  }
  return entry.payload;
}

export function setPublicEventsListCache(key: string, payload: PublicEventsListPayload): void {
  store.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, payload });
}

export function invalidatePublicEventsListCache(): void {
  store.clear();
}