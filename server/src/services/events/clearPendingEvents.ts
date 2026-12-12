import EventModel from '../../models/event';
import { purgeEventById } from '../ephemeralEventPurge';

const PURGE_CONCURRENCY = 12;

export type ClearPendingEventsOptions = {
  /** Mesmo filtro opcional de GET /admin/events/pending */
  source?: string;
};

export type ClearPendingEventsResult = {
  deletedCount: number;
  deletedIds: string[];
};

export async function clearAllPendingEvents(
  options: ClearPendingEventsOptions = {}
): Promise<ClearPendingEventsResult> {
  const filter: Record<string, unknown> = { status: 'pending' };
  const source = options.source?.trim();
  if (source) {
    filter.source = source;
  }

  const rows = await EventModel.find(filter).select('id').lean();
  const deletedIds = rows.map((row) => String(row.id)).filter(Boolean);

  for (let offset = 0; offset < deletedIds.length; offset += PURGE_CONCURRENCY) {
    const chunk = deletedIds.slice(offset, offset + PURGE_CONCURRENCY);
    await Promise.all(chunk.map((id) => purgeEventById(id)));
  }

  return { deletedCount: deletedIds.length, deletedIds };
}