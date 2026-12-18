import pLimit from 'p-limit';
import { detectSescIsFree } from '../motor-sesc/sescIsFree';
import { resolveTicketmakerCityFromLocationText } from './ticketmakerCityFilter';
import { parseTicketmakerListingScheduleLine } from './ticketmakerDateParse';
import { parseTicketmakerEventDetailPage } from './parseTicketmakerEventDetail';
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
};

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
            if (!detail) {
              errors += 1;
              logTicketmakerIngestError({
                stage: 'detail_parse',
                errorCode: 'parse_incomplete',
                externalId: stub.externalId,
                sourceUrl: stub.canonicalUrl,
                message: 'campos mínimos ausentes no HTML',
              });
              return;
            }

            const citySlug = resolveTicketmakerCityFromLocationText(detail.locationText || stub.locationText);
            if (!citySlug) return;

            const listingSchedule = parseTicketmakerListingScheduleLine(stub.scheduleLine);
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
            const venueParts = (detail.locationText || stub.locationText).split(/\s*-\s*/);
            const venueName =
              venueParts.length >= 2 ? venueParts.slice(0, -1).join(' - ').trim() : detail.locationText;

            events.push({
              externalId: stub.externalId,
              title: detail.title || stub.title,
              description: detail.description || detail.title,
              date: startDate,
              endDate: detail.endDate,
              timeTbd: detail.timeTbd ?? listingSchedule?.timeTbd ?? true,
              imageUrl: detail.imageUrl || stub.imageUrl,
              sourceUrl: detail.sourceUrl,
              locationText: detail.locationText || stub.locationText,
              citySlug,
              venueName: venueName || stub.locationText,
              address: detail.locationText || stub.locationText,
              lat: detail.lat,
              lng: detail.lng,
              isFree,
              priceText: resolvePriceText(isFree, detail.minPriceBrl),
              contentHash: stub.contentHash,
              listing: {
                title: stub.title,
                locationText: stub.locationText,
                scheduleLine: stub.scheduleLine,
                imageUrl: stub.imageUrl,
                contentHash: stub.contentHash,
              },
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

  return { events, fetched, errors, nextIndex, partial };
}