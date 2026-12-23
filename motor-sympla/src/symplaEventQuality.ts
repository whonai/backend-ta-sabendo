import type { NormalizedSymplaEvent } from './types.js';
import { symplaEventTargetCityStatus } from './symplaEventCityMatch.js';
import { normalizeSymplaMatchText } from './symplaTextNormalize.js';

function eventDiscoveredFromTargetCityListing(
  event: NormalizedSymplaEvent,
  targetCitySlug: string
): boolean {
  const target = normalizeSymplaMatchText(targetCitySlug);
  if (!target) return false;
  return normalizeSymplaMatchText(event.city_slug) === target;
}

export type SymplaQualityRejectReason =
  | 'online_event'
  | 'no_physical_address'
  | 'wrong_city'
  | 'city_unconfirmed';

export function rejectSymplaEventForPresencialApp(
  event: NormalizedSymplaEvent
): SymplaQualityRejectReason | null {
  if (event.is_online) return 'online_event';
  const address = (event.address ?? '').trim();
  const venue = (event.venue_name ?? '').trim();
  if (address.length < 8 && venue.length < 2) return 'no_physical_address';
  if (/^online$/i.test(address) || /evento\s*online/i.test(address)) return 'online_event';
  return null;
}

export function rejectSymplaEventForTargetCity(
  event: NormalizedSymplaEvent,
  targetCitySlug: string
): 'wrong_city' | 'city_unconfirmed' | null {
  const status = symplaEventTargetCityStatus(event, targetCitySlug);
  if (status === 'mismatch') return 'wrong_city';
  if (status === 'confirmed') return null;
  if (
    !event.is_online &&
    eventDiscoveredFromTargetCityListing(event, targetCitySlug)
  ) {
    return null;
  }
  return 'city_unconfirmed';
}