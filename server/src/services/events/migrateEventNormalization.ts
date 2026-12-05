import EventModel from '../../models/event';
import { normalizeEventPayload } from './normalizeEventPayload';

export type MigrateEventNormalizationResult = {
  scanned: number;
  updated: number;
  publishedFromPendingLocation: number;
};

const SKIP_STATUSES = new Set(['rejected', 'filtered_out']);

export async function migrateEventNormalization(limit = 20_000): Promise<MigrateEventNormalizationResult> {
  const cap = Math.min(Math.max(1, limit), 100_000);
  const rows = await EventModel.find({}).limit(cap).lean();
  let updated = 0;
  let publishedFromPendingLocation = 0;

  for (const row of rows) {
    const before = row as Record<string, unknown>;
    const prevStatus = String(before.status || '');
    if (SKIP_STATUSES.has(prevStatus)) continue;

    const normalized = normalizeEventPayload(before, { preserveCuratorialStatus: true });
    const changed = JSON.stringify(normalized) !== JSON.stringify(before);
    if (!changed && prevStatus !== 'pending_location') continue;

    if (prevStatus === 'pending_location' && normalized.status === 'published') {
      publishedFromPendingLocation += 1;
    }

    await EventModel.updateOne({ id: before.id }, normalized);
    updated += 1;
  }

  return {
    scanned: rows.length,
    updated,
    publishedFromPendingLocation,
  };
}