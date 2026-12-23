import type { NormalizedSymplaEvent } from './types.js';
import { isSymplaApiEventDetailComplete } from './symplaApiEventParser.js';
import {
  eventWithinListingWeekWindow,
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
  | 'wrong_city'
  | 'event_page_extraction_failed';

export type SymplaListingDeferReason = 'missing_start_date' | 'incomplete_listing_card';

export type SymplaListingIngestResult =
  | { action: 'reject'; reason: SymplaListingRejectReason }
  | { action: 'defer'; reason: SymplaListingDeferReason }
  | { action: 'quarantine'; event: NormalizedSymplaEvent; filterReason: string }
  | { action: 'keep'; event: NormalizedSymplaEvent };

/** Rejeições que impedem fila de página individual; `missing_start_date` / card parcial → `defer`. */
export function symplaListingRejectBlocksEventUrl(reason: SymplaListingRejectReason): boolean {
  return (
    reason === 'out_of_date_window' ||
    reason === 'wrong_city' ||
    reason === 'event_page_extraction_failed'
  );
}

function symplaListingCardHasMinimalAddress(event: NormalizedSymplaEvent): boolean {
  return (
    (event.address ?? '').trim().length >= 8 || (event.venue_name ?? '').trim().length >= 2
  );
}

export type SymplaListingIngestOptions = {
  dateWindow: SymplaCollectDateWindow;
  targetCitySlug: string;
};

/** Curadoria + janela de listagem (`SYMPLA_LISTING_WINDOW_DAYS`, CI 45d). Blacklist → quarentena; fora da janela → descarta. */
export function classifySymplaListingEvent(
  event: NormalizedSymplaEvent,
  options: SymplaListingIngestOptions
): SymplaListingIngestResult {
  const startIso = event.start_date?.trim();
  if (!startIso) return { action: 'defer', reason: 'missing_start_date' };
  if (!eventWithinListingWeekWindow(startIso, event.end_date, options.dateWindow)) {
    return { action: 'reject', reason: 'out_of_date_window' };
  }

  const cityStatus = symplaEventTargetCityStatus(event, options.targetCitySlug, {
    fromCityListing: true,
  });
  if (cityStatus === 'mismatch') {
    return { action: 'reject', reason: 'wrong_city' };
  }

  if (cityStatus === 'unknown' && !symplaListingCardHasMinimalAddress(event)) {
    return { action: 'defer', reason: 'incomplete_listing_card' };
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
  if (verdict.action === 'defer') {
    return verdict;
  }
  if (verdict.action === 'reject') {
    if (symplaListingRejectBlocksEventUrl(verdict.reason)) {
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