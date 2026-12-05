import type { NormalizedSymplaEvent } from './types.js';

export type SymplaQualityRejectReason = 'online_event' | 'no_physical_address';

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