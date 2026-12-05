import EventModel from '../../models/event';
import { instagramIngestMongoUpdate } from './instagramEventsCollectionDoc';
import { normalizeEventPayload } from './normalizeEventPayload';

export async function upsertNormalizedIngestEvent(
  doc: Record<string, unknown>,
  options?: Parameters<typeof normalizeEventPayload>[1]
): Promise<Record<string, unknown>> {
  const normalized = normalizeEventPayload(doc, options);
  const { $set, $unset } = instagramIngestMongoUpdate(normalized);
  await EventModel.findOneAndUpdate({ id: normalized.id }, { $set, $unset }, { upsert: true });
  return normalized;
}