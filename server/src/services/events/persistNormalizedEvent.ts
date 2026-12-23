import { instagramIngestMongoUpdate } from './instagramEventsCollectionDoc';
import { upsertEventWithEnrichment } from './eventIngestionService';
import { normalizeEventPayload } from './normalizeEventPayload';

export async function upsertNormalizedIngestEvent(
  doc: Record<string, unknown>,
  options?: Parameters<typeof normalizeEventPayload>[1]
): Promise<Record<string, unknown>> {
  const normalized = normalizeEventPayload(doc, options);
  const { $unset } = instagramIngestMongoUpdate(normalized);
  const saved = await upsertEventWithEnrichment(normalized, { unset: $unset });
  if (saved.action === 'skip') return normalized;
  return { ...normalized, id: saved.eventId, sources: saved.sources };
}