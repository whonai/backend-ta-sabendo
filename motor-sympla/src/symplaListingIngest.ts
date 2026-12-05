import type { NormalizedSymplaEvent } from './types.js';
import { isSymplaApiEventDetailComplete } from './symplaApiEventParser.js';
import {
  eventStartWithinListingWeekWindow,
  type SymplaCollectDateWindow,
} from './symplaCollectFilter.js';
import {
  rejectSymplaEventForAppCuration,
  type SymplaCurationRejectReason,
  withAppCategoryFromSympla,
} from './symplaAppCuration.js';

export type SymplaListingRejectReason =
  | SymplaCurationRejectReason
  | 'out_of_date_window'
  | 'missing_start_date';

export type SymplaListingIngestResult =
  | { action: 'reject'; reason: SymplaListingRejectReason }
  | { action: 'keep'; event: NormalizedSymplaEvent };

export type SymplaListingIngestOptions = {
  dateWindow: SymplaCollectDateWindow;
};

/** Curadoria + janela de semana na listagem/API, antes de abrir página do evento. */
export function classifySymplaListingEvent(
  event: NormalizedSymplaEvent,
  options: SymplaListingIngestOptions
): SymplaListingIngestResult {
  const startIso = event.start_date?.trim();
  if (!startIso) return { action: 'reject', reason: 'missing_start_date' };
  if (!eventStartWithinListingWeekWindow(startIso, options.dateWindow)) {
    return { action: 'reject', reason: 'out_of_date_window' };
  }

  const curated = withAppCategoryFromSympla(event);
  const reason = rejectSymplaEventForAppCuration(curated);
  if (reason) return { action: 'reject', reason };
  return { action: 'keep', event: curated };
}

export function mergeSymplaListingEventIntoCatalog(
  raw: NormalizedSymplaEvent,
  apiEventsById: Map<string, NormalizedSymplaEvent>,
  listingRejectedIds: Set<string>,
  options: SymplaListingIngestOptions
): SymplaListingIngestResult {
  const verdict = classifySymplaListingEvent(raw, options);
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