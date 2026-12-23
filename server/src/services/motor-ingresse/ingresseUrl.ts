import { INGRESSE_SITE_ORIGIN } from './ingresseConstants';

export function ingresseExternalIdFromEventId(eventId: string | number): string {
  return String(eventId).trim();
}

export function ingresseEventPublicUrl(eventId: string | number, slug: string): string {
  const id = ingresseExternalIdFromEventId(eventId);
  const slugPart = slug.trim().toLowerCase().replace(/^\/+|\/+$/g, '');
  return `${INGRESSE_SITE_ORIGIN}/event/${id}-${slugPart}`;
}