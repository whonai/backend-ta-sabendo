import EventModel from '../models/event';
import { normalizeHm } from './eventSchedule';

/** Campos de conteúdo: id, status, contagens e timestamps não entram. */
export type EventContentFields = {
  title?: unknown;
  description?: unknown;
  category?: unknown;
  venueName?: unknown;
  address?: unknown;
  neighborhood?: unknown;
  coordinates?: { lat?: unknown; lng?: unknown } | null;
  date?: unknown;
  dayLabel?: unknown;
  startTime?: unknown;
  endTime?: unknown;
  price?: unknown;
  imageUrl?: unknown;
  externalLink?: unknown;
  venueId?: unknown;
};

const SEP = '\u0001';
const DEFAULT_EVENT_IMAGE =
  'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?auto=format&fit=crop&w=800&q=80';

function normStr(value: unknown): string {
  if (value == null) return '';
  return String(value).trim();
}

function normImage(value: unknown): string {
  const s = normStr(value);
  if (!s || s === DEFAULT_EVENT_IMAGE) return '';
  return s;
}

function normCoord(value: unknown): string {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return '';
  return n.toFixed(6);
}

function normTime(value: unknown): string {
  const raw = normStr(value);
  if (!raw) return '';
  return normalizeHm(raw, raw);
}

export function eventContentFingerprint(event: EventContentFields): string {
  const coords = event.coordinates;
  return [
    normStr(event.title),
    normStr(event.description),
    normStr(event.category),
    normStr(event.venueName),
    normStr(event.address),
    normStr(event.neighborhood),
    normCoord(coords?.lat),
    normCoord(coords?.lng),
    normStr(event.date),
    normStr(event.dayLabel),
    normTime(event.startTime),
    normTime(event.endTime),
    normStr(event.price),
    normImage(event.imageUrl),
    normStr(event.externalLink),
    normStr(event.venueId),
  ].join(SEP);
}

export function isExactContentDuplicate(a: EventContentFields, b: EventContentFields): boolean {
  return eventContentFingerprint(a) === eventContentFingerprint(b);
}

export type ExactDuplicateResult = {
  isDuplicate: boolean;
  existingEventId?: string;
};

/** Evita carregar `imageUrl` base64 na RAM durante deduplicação. */
const EVENT_DEDUP_QUERY_PROJECTION = { imageUrl: 0 } as const;

function buildDedupMongoFilter(candidate: EventContentFields): Record<string, unknown> {
  const date = normStr(candidate.date);
  const title = normStr(candidate.title);
  const filter: Record<string, unknown> = {
    status: { $nin: ['rejected'] },
  };
  if (date && title) {
    filter.date = date;
    filter.title = title;
  } else if (date) {
    filter.date = date;
  } else if (title) {
    filter.title = title;
  } else {
    const or: Record<string, unknown>[] = [];
    if (date) or.push({ date });
    if (title) or.push({ title });
    if (or.length) filter.$or = or;
  }
  return filter;
}

export async function findExactContentDuplicate(params: {
  candidate: EventContentFields;
  excludeEventId?: string;
}): Promise<ExactDuplicateResult> {
  const fingerprint = eventContentFingerprint(params.candidate);
  const filter = buildDedupMongoFilter(params.candidate);

  const rows = await EventModel.find(filter).select(EVENT_DEDUP_QUERY_PROJECTION).lean();
  for (const row of rows) {
    const doc = row as EventContentFields & { _id?: unknown; id?: unknown };
    const existingId = String(doc.id || '');
    if (params.excludeEventId && existingId === params.excludeEventId) continue;
    // Primeiro o resto do conteúdo; a imagem só é lida de quem já empatou.
    const imageUrl = params.candidate.imageUrl;
    if (eventContentFingerprint({ ...doc, imageUrl }) !== fingerprint) continue;
    const stored = (await EventModel.findOne({ _id: doc._id })
      .select({ imageUrl: 1 })
      .lean()) as EventContentFields | null;
    if (eventContentFingerprint({ ...doc, imageUrl: stored?.imageUrl }) === fingerprint) {
      return { isDuplicate: true, existingEventId: existingId || undefined };
    }
  }

  return { isDuplicate: false };
}
