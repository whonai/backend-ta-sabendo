import DeletedEventModel from '../../models/deletedEvent';
import EventModel from '../../models/event';
import { eventContentKey, sameEventContentKey } from './eventContentKey';
import { eventCityKey, eventDateKey, readLinkedSources } from './eventIngestionMerge';

export type DeletedEventRecord = {
  eventId: string;
  sources: { source: string; externalId: string }[];
  title: string;
  date: string;
  startTime: string;
  venueName: string;
  venueId: string;
  city: string;
  deletedAt: string;
};

function sourcePairs(doc: Record<string, unknown>): DeletedEventRecord['sources'] {
  const primary = {
    source: String(doc.source || '').trim(),
    externalId: String(doc.externalId || doc.external_id || '').trim(),
  };
  const pairs = new Map<string, DeletedEventRecord['sources'][number]>();
  for (const { source, externalId } of [primary, ...readLinkedSources(doc)]) {
    if (source && externalId) pairs.set(`${source}\n${externalId}`, { source, externalId });
  }
  return [...pairs.values()];
}

export function buildDeletedEventRecord(
  doc: Record<string, unknown>,
  now = new Date()
): DeletedEventRecord {
  return {
    eventId: String(doc.id || ''),
    sources: sourcePairs(doc),
    title: String(doc.title || ''),
    date: eventDateKey(doc),
    startTime: String(doc.startTime || ''),
    venueName: String(doc.venueName || ''),
    venueId: String(doc.venueId || ''),
    city: eventCityKey(doc),
    deletedAt: now.toISOString(),
  };
}

const RECORD_SOURCE_FIELDS =
  'id source externalId external_id linkedSources title date startDate startTime venueName venueId citySlug municipalityName municipalityUf';

/**
 * Deve ser chamado antes de apagar, nas exclusões feitas por um admin.
 * Devolve false quando o evento não existe.
 */
export async function rememberDeletedEvent(eventId: string): Promise<boolean> {
  const doc = await EventModel.findOne({ id: eventId }).select(RECORD_SOURCE_FIELDS).lean();
  if (!doc) return false;
  const record = buildDeletedEventRecord(doc as Record<string, unknown>);
  await DeletedEventModel.updateOne(
    { eventId: record.eventId, date: record.date },
    { $set: record },
    { upsert: true }
  );
  return true;
}

/** Registros que podem bloquear o payload: mesmo id ou mesma data. */
export function buildDeletedEventFilter(
  payload: Record<string, unknown>
): Record<string, unknown> | null {
  const or: Record<string, unknown>[] = [];
  const eventId = String(payload.id || '').trim();
  const date = eventDateKey(payload);
  if (eventId) or.push({ eventId });
  if (date) or.push({ date });
  return or.length ? { $or: or } : null;
}

/**
 * Mesmo id; ou mesma fonte + externalId na mesma data; ou título + data + horário + local.
 * Id derivado do externalId (ex.: `sympla-99`) vale como a fonte: em outra data é evento novo.
 */
export function isBlockedByDeletion(
  payload: Record<string, unknown>,
  records: Record<string, unknown>[]
): boolean {
  const id = String(payload.id || '').trim();
  const date = eventDateKey(payload);
  const pairs = sourcePairs(payload);
  const key = eventContentKey(payload);
  return records.some((record) => {
    const sameDate = date !== '' && record.date === date;
    const recorded = (record.sources ?? []) as DeletedEventRecord['sources'];
    if (id && record.eventId === id) {
      const derived = recorded.some((pair) => id.endsWith(pair.externalId));
      if (!derived || sameDate) return true;
    }
    if (!sameDate) return false;
    const sameSource = recorded.some((pair) =>
      pairs.some((p) => p.source === pair.source && p.externalId === pair.externalId)
    );
    return sameSource || sameEventContentKey(key, eventContentKey({ ...record, citySlug: record.city }));
  });
}
