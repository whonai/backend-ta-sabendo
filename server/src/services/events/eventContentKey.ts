import { normalizeHm } from '../../utils/eventSchedule';
import { eventCityKey, eventDateKey, isSameEventCity } from './eventIngestionMerge';

/** Nome usado quando o local não foi informado: não identifica lugar nenhum. */
const UNKNOWN_VENUE = 'local a confirmar';

/**
 * Chave "mesmo evento" por título, data, horário e local. É estrita de propósito:
 * só ignora caixa, acentos, pontuação e espaços (não descarta palavras).
 */
export type EventContentKey = {
  title: string;
  date: string;
  startTime: string;
  venueName: string;
  venueId: string;
  city: string;
};

export function normalizeKeyText(value: unknown): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function eventContentKey(doc: Record<string, unknown>): EventContentKey {
  const venueName = normalizeKeyText(doc.venueName);
  return {
    title: normalizeKeyText(doc.title),
    date: eventDateKey(doc),
    startTime: normalizeHm(doc.startTime, ''),
    venueName: venueName === UNKNOWN_VENUE ? '' : venueName,
    venueId: String(doc.venueId ?? '').trim(),
    city: eventCityKey(doc),
  };
}

export function sameEventContentKey(left: EventContentKey, right: EventContentKey): boolean {
  if (!left.title || !left.date || !left.startTime) return false;
  if (left.title !== right.title || left.date !== right.date) return false;
  if (left.startTime !== right.startTime) return false;
  if (left.city && right.city && !isSameEventCity(left.city, right.city)) return false;
  if (left.venueName && right.venueName) return left.venueName === right.venueName;
  return left.venueId !== '' && left.venueId === right.venueId;
}
