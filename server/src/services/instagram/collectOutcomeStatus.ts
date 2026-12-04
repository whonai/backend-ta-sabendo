import EventModel from '../../models/event';

export type CollectOutcomeEventRow = {
  id: string;
  status: string;
  title: string;
  /** `published` = visível no fluxo público após aprovação. */
  onPublicMap: boolean;
};

export type CollectOutcomeSnapshot = {
  events: CollectOutcomeEventRow[];
  counts: {
    pending: number;
    published: number;
    rejected: number;
    missing: number;
  };
};

export async function getCollectOutcomeForEventIds(
  rawIds: string[]
): Promise<CollectOutcomeSnapshot> {
  const ids = [...new Set(rawIds.map((id) => String(id).trim()).filter(Boolean))].slice(0, 50);
  if (ids.length === 0) {
    return {
      events: [],
      counts: { pending: 0, published: 0, rejected: 0, missing: 0 },
    };
  }

  const rows = await EventModel.find({ id: { $in: ids } }).lean();
  const byId = new Map(rows.map((r) => [String((r as { id?: string }).id), r as Record<string, unknown>]));

  const events: CollectOutcomeEventRow[] = [];
  let pending = 0;
  let published = 0;
  let rejected = 0;
  let missing = 0;

  for (const id of ids) {
    const row = byId.get(id);
    if (!row) {
      missing += 1;
      events.push({ id, status: 'missing', title: '', onPublicMap: false });
      continue;
    }
    const status = String(row.status || 'unknown');
    const title = String(row.title || '');
    const onPublicMap = status === 'published';
    if (status === 'pending') pending += 1;
    else if (status === 'published') published += 1;
    else if (status === 'rejected') rejected += 1;
    events.push({ id, status, title, onPublicMap });
  }

  return {
    events,
    counts: { pending, published, rejected, missing },
  };
}