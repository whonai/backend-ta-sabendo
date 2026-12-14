import type { AppEvent } from '../../types';
import { buildCardContextPreview } from './cardContextPreview';

/** Capa padrão na listagem — evita trafegar `data:image/...;base64` no GET /events. */
export const PUBLIC_EVENTS_LIST_PLACEHOLDER_IMAGE =
  'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?auto=format&fit=crop&w=480&q=75';

const DATA_IMAGE_RE = /^data:image\/[a-z0-9.+-]+;base64,/i;
const HTTP_IMAGE_RE = /^https?:\/\//i;

export function imageUrlForPublicEventsList(raw: string | undefined): string {
  const url = String(raw || '').trim();
  if (url.length >= 12 && HTTP_IMAGE_RE.test(url)) return url;
  if (DATA_IMAGE_RE.test(url)) return PUBLIC_EVENTS_LIST_PLACEHOLDER_IMAGE;
  return PUBLIC_EVENTS_LIST_PLACEHOLDER_IMAGE;
}

/** Remove campos pesados ou redundantes antes de serializar a listagem pública. */
export function slimAppEventForPublicList(event: AppEvent): AppEvent {
  const cardContextPreview = buildCardContextPreview(event.description, event.title);
  return {
    ...event,
    description: '',
    ...(cardContextPreview ? { cardContextPreview } : {}),
    imageUrl: imageUrlForPublicEventsList(event.imageUrl),
  };
}