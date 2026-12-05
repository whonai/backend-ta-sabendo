import type { NormalizedSymplaEvent } from './types.js';
import { isSymplaApiEventDetailComplete } from './symplaApiEventParser.js';
import {
  rejectSymplaEventForAppCuration,
  type SymplaCurationRejectReason,
  withAppCategoryFromSympla,
} from './symplaAppCuration.js';

export type SymplaListingIngestResult =
  | { action: 'reject'; reason: SymplaCurationRejectReason }
  | { action: 'keep'; event: NormalizedSymplaEvent };

/** Curadoria (categoria + blacklist + online) antes de abrir página de evento. */
export function classifySymplaListingEvent(event: NormalizedSymplaEvent): SymplaListingIngestResult {
  const curated = withAppCategoryFromSympla(event);
  const reason = rejectSymplaEventForAppCuration(curated);
  if (reason) return { action: 'reject', reason };
  return { action: 'keep', event: curated };
}

export function mergeSymplaListingEventIntoCatalog(
  raw: NormalizedSymplaEvent,
  apiEventsById: Map<string, NormalizedSymplaEvent>,
  listingRejectedIds: Set<string>
): SymplaListingIngestResult {
  const verdict = classifySymplaListingEvent(raw);
  if (verdict.action === 'reject') {
    listingRejectedIds.add(raw.external_id);
    return verdict;
  }
  const prev = apiEventsById.get(verdict.event.external_id);
  if (!prev || isSymplaApiEventDetailComplete(verdict.event)) {
    apiEventsById.set(verdict.event.external_id, verdict.event);
  }
  return verdict;
}