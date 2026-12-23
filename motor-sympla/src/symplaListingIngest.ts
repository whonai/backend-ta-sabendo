import type { NormalizedSymplaEvent } from './types.js';
import { isSymplaApiEventDetailComplete } from './symplaApiEventParser.js';
import {
  eventStartWithinListingWeekWindow,
  type SymplaCollectDateWindow,
} from './symplaCollectFilter.js';
import {
  symplaBlacklistFilterReason,
  withAppCategoryFromSympla,
} from './symplaAppCuration.js';
import type { SymplaQuarantineMap } from './symplaQuarantine.js';
import { rememberSymplaQuarantine } from './symplaQuarantine.js';
import { symplaEventTargetCityStatus } from './symplaEventCityMatch.js';

export type SymplaListingRejectReason =
  | 'out_of_date_window'
  | 'missing_start_date'
  | 'wrong_city';

export type SymplaListingIngestResult =
  | { action: 'reject'; reason: SymplaListingRejectReason }
  | { action: 'quarantine'; event: NormalizedSymplaEvent; filterReason: string }
  | { action: 'keep'; event: NormalizedSymplaEvent };

export type SymplaListingIngestOptions = {
  dateWindow: SymplaCollectDateWindow;
  targetCitySlug: string;
};

/** Curadoria + janela de listagem (`SYMPLA_LISTING_WINDOW_DAYS`, CI 31d). Blacklist → quarentena; fora da janela → descarta. */
export function classifySymplaListingEvent(
  event: NormalizedSymplaEvent,
  options: SymplaListingIngestOptions
): SymplaListingIngestResult {
  const startIso = event.start_date?.trim();
  if (!startIso) return { action: 'reject', reason: 'missing_start_date' };
  if (!eventStartWithinListingWeekWindow(startIso, options.dateWindow)) {
    return { action: 'reject', reason: 'out_of_date_window' };
  }

  const cityStatus = symplaEventTargetCityStatus(event, options.targetCitySlug);
  if (cityStatus === 'mismatch') {
    return { action: 'reject', reason: 'wrong_city' };
  }

  const curated = withAppCategoryFromSympla(event);
  const filterReason = symplaBlacklistFilterReason(curated);
  if (filterReason) {
    return { action: 'quarantine', event: curated, filterReason };
  }
  return { action: 'keep', event: curated };
}

export function mergeSymplaListingEventIntoCatalog(
  raw: NormalizedSymplaEvent,
  apiEventsById: Map<string, NormalizedSymplaEvent>,
  listingRejectedIds: Set<string>,
  options: SymplaListingIngestOptions,
  quarantineById?: SymplaQuarantineMap
): SymplaListingIngestResult {
  const verdict = classifySymplaListingEvent(raw, options);
  if (verdict.action === 'reject') {
    if (verdict.reason === 'wrong_city' || verdict.reason === 'out_of_date_window') {
      listingRejectedIds.add(raw.external_id);
    }
    return verdict;
  }
  if (verdict.action === 'quarantine') {
    listingRejectedIds.add(raw.external_id);
    quarantineById?.set(verdict.event.external_id, {
      event: verdict.event,
      filterReason: verdict.filterReason,
    });
    return verdict;
  }
  const prev = apiEventsById.get(verdict.event.external_id);
  if (
    !prev ||
    isSymplaApiEventDetailComplete(verdict.event, options.targetCitySlug)
  ) {
    apiEventsById.set(verdict.event.external_id, verdict.event);
  }
  return verdict;
}