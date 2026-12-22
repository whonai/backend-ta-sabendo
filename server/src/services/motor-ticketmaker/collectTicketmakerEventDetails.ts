import pLimit from 'p-limit';
import { detectSescIsFree } from '../motor-sesc/sescIsFree';
import {
  resolveTicketmakerCityFromLocationText,
  type TicketmakerTargetCitySlug,
} from './ticketmakerCityFilter';
import { parseTicketmakerListingScheduleLine } from './ticketmakerDateParse';
import {
  isTicketmakerPrivateGuestPage,
  parseTicketmakerEventDetailPage,
} from './parseTicketmakerEventDetail';
import {
  emptyTicketmakerDiscardCounts,
  type TicketmakerCollectDiscardCounts,
} from './ticketmakerCollectDiscard';
import type { TicketmakerListingStub } from './parseTicketmakerListingFragment';
import { TicketmakerHttpError, ticketmakerFetchText } from './ticketmakerHttp';
import { logTicketmakerIngestError } from './ticketmakerIngestLog';
import type { TicketmakerNormalizedEvent } from './types';

export type CollectTicketmakerDetailsOptions = {
  concurrency?: number;
  deadlineMs?: number;
  startIndex?: number;
  onProgress?: (index: number) => void;
};

export type CollectTicketmakerDetailsResult = {
  events: TicketmakerNormalizedEvent[];
  fetched: number;
  errors: number;
  nextIndex: number;
  partial: boolean;
  discard: TicketmakerCollectDiscardCounts;
};

function pushNormalizedTicketmakerEvent(
  events: TicketmakerNormalizedEvent[],
  stub: TicketmakerListingStub,
  input: {
    title: string;
    description: string;
    startDate: Date;
    endDate?: Date;
    timeTbd: boolean;
    locationText: string;
    citySlug: string;
    sourceUrl: string;
    imageUrl?: string;
    isFree: boolean;
    minPriceBrl?: number;
    lat?: number;
    lng?: number;
    detail?: TicketmakerNormalizedEvent['detail'];
  }
): void {
  const venueParts = input.locationText.split(/\s*-\s*/);
  const venueName =
    venueParts.length >= 2 ? venueParts.slice(0, -1).join(' - ').trim() : input.locationText;

  events.push({
    externalId: stub.externalId,
    title: input.title,
    description: input.description,
    date: input.startDate,
    endDate: input.endDate,
    timeTbd: input.timeTbd,
    imageUrl: input.imageUrl || stub.imageUrl,
    sourceUrl: input.sourceUrl,
    locationText: input.locationText,
    citySlug: input.citySlug,
    venueName: venueName || stub.locationText,
    address: input.locationText,
    lat: input.lat,
    lng: input.lng,
    isFree: input.isFree,
    priceText: resolvePriceText(input.isFree, input.minPriceBrl),
    contentHash: stub.contentHash,
    listing: {
      title: stub.title,
      locationText: stub.locationText,
      scheduleLine: stub.scheduleLine,
      imageUrl: stub.imageUrl,
      contentHash: stub.contentHash,
    },
    detail: input.detail,
  });
}

function resolveDetailLocationForStub(
  stub: TicketmakerListingStub,
  detailLocationText: string,
  discard: TicketmakerCollectDiscardCounts
): { locationText: string; citySlug: TicketmakerTargetCitySlug } | null {
  const fromDetail = detailLocationText.trim();
  const fromListing = stub.locationText.trim();
  const cityFromDetail = fromDetail ? resolveTicketmakerCityFromLocationText(fromDetail) : null;
  if (cityFromDetail) {
    return { locationText: fromDetail, citySlug: cityFromDetail };
  }
  const cityFromListing = fromListing ? resolveTicketmakerCityFromLocationText(fromListing) : null;
  if (cityFromListing) {
    if (fromDetail && fromDetail !== fromListing) {
      discard.locationFallbackFromListing += 1;
    }
    return { locationText: fromListing, citySlug: cityFromListing };
  }
  return null;
}

function resolvePriceText(isFree: boolean, minPrice?: number): string {
  if (isFree) return 'Gratuito';
  if (minPrice != null && minPrice > 0) return `A partir de R$ ${minPrice.toFixed(2).replace('.', ',')}`;
  return 'Ingressos';
}

export async function collectTicketmakerEventDetails(
  stubs: TicketmakerListingStub[],
  options?: CollectTicketmakerDetailsOptions
): Promise<CollectTicketmakerDetailsResult> {
  const concurrency = Math.min(6, Math.max(1, options?.concurrency ?? 4));
  const limit = pLimit(concurrency);
  const started = Date.now();
  const deadlineMs = options?.deadlineMs;
  const startIndex = Math.max(0, options?.startIndex ?? 0);

  const events: TicketmakerNormalizedEvent[] = [];
  const discard = emptyTicketmakerDiscardCounts();
  let fetched = 0;
  let errors = 0;
  let partial = false;
  let nextIndex = startIndex;

  const work = stubs.slice(startIndex);
  for (let offset = 0; offset < work.length; offset += concurrency) {
    if (deadlineMs != null && Date.now() - started >= deadlineMs) {
      partial = true;
      nextIndex = startIndex + offset;
      break;
    }

    const slice = work.slice(offset, offset + concurrency);
    await Promise.all(
      slice.map((stub, sliceOffset) =>
        limit(async () => {
          const absoluteIndex = startIndex + offset + sliceOffset;
          try {
            const html = await ticketmakerFetchText(stub.canonicalUrl);
            fetched += 1;
            const detail = parseTicketmakerEventDetailPage(html, stub.canonicalUrl);
            const listingSchedule = parseTicketmakerListingScheduleLine(stub.scheduleLine);

            if (!detail) {
              if (isTicketmakerPrivateGuestPage(html)) {
                const locationText = stub.locationText;
                const citySlug = resolveTicketmakerCityFromLocationText(locationText);
                if (!citySlug) {
                  discard.filteredCity += 1;
                  return;
                }
                const startDate = listingSchedule?.date;
                if (!startDate || Number.isNaN(startDate.getTime())) {
                  errors += 1;
                  logTicketmakerIngestError({
                    stage: 'detail_parse',
                    errorCode: 'restricted_missing_date',
                    externalId: stub.externalId,
                    sourceUrl: stub.canonicalUrl,
                    message: 'link privado sem data na listagem',
                  });
                  return;
                }
                const title = stub.title.trim();
                if (!title) {
                  errors += 1;
                  logTicketmakerIngestError({
                    stage: 'detail_parse',
                    errorCode: 'restricted_missing_title',
                    externalId: stub.externalId,
                    sourceUrl: stub.canonicalUrl,
                    message: 'link privado sem título na listagem',
                  });
                  return;
                }
                discard.restrictedFromListing += 1;
                const isFree = detectSescIsFree(title, stub.canonicalUrl);
                pushNormalizedTicketmakerEvent(events, stub, {
                  title,
                  description: title,
                  startDate,
                  timeTbd: listingSchedule?.timeTbd ?? true,
                  locationText,
                  citySlug,
                  sourceUrl: stub.canonicalUrl,
                  isFree,
                });
                return;
              }

              errors += 1;
              logTicketmakerIngestError({
                stage: 'detail_parse',
                errorCode: 'parse_incomplete',
                externalId: stub.externalId,
                sourceUrl: stub.canonicalUrl,
                message: 'campos mínimos ausentes no HTML (título, data ou canonical)',
              });
              return;
            }

            const resolvedLocation = resolveDetailLocationForStub(
              stub,
              detail.locationText,
              discard
            );
            if (!resolvedLocation) {
              discard.filteredCity += 1;
              return;
            }
            const { locationText, citySlug } = resolvedLocation;

            const startDate = detail.startDate ?? listingSchedule?.date;
            if (!startDate || Number.isNaN(startDate.getTime())) {
              errors += 1;
              logTicketmakerIngestError({
                stage: 'detail_parse',
                errorCode: 'missing_start_date',
                externalId: stub.externalId,
                sourceUrl: stub.canonicalUrl,
                message: 'data de início não resolvida',
              });
              return;
            }

            const isFree = detectSescIsFree(`${detail.description} ${detail.title}`, detail.sourceUrl);
            pushNormalizedTicketmakerEvent(events, stub, {
              title: detail.title || stub.title,
              description: detail.description || detail.title,
              startDate,
              endDate: detail.endDate,
              timeTbd: detail.timeTbd ?? listingSchedule?.timeTbd ?? true,
              locationText,
              citySlug,
              sourceUrl: detail.sourceUrl,
              imageUrl: detail.imageUrl || stub.imageUrl,
              isFree,
              minPriceBrl: detail.minPriceBrl,
              lat: detail.lat,
              lng: detail.lng,
              detail,
            });
          } catch (err: unknown) {
            errors += 1;
            const message = err instanceof Error ? err.message : String(err);
            const errorCode =
              err instanceof TicketmakerHttpError && err.status === 404
                ? 'http_404'
                : err instanceof TicketmakerHttpError && err.status != null
                  ? `http_${err.status}`
                  : 'detail_fetch_failed';
            logTicketmakerIngestError({
              stage: 'detail_fetch',
              errorCode,
              externalId: stub.externalId,
              sourceUrl: stub.canonicalUrl,
              message,
            });
          } finally {
            options?.onProgress?.(absoluteIndex + 1);
          }
        })
      )
    );

    if (partial) break;
    nextIndex = startIndex + offset + slice.length;
  }

  if (!partial) {
    nextIndex = stubs.length;
  }

  return { events, fetched, errors, nextIndex, partial, discard };
}