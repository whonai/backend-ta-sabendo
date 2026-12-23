import type { NormalizedSymplaEvent } from './types.js';

export type SymplaListingWorkSelection = {
  apiEventsToAccept: NormalizedSymplaEvent[];
  urlsToEnqueue: string[];
  skippedFreshMongo: number;
};

/**
 * Percorre a vitrine na ordem do DOM, pula IDs frescos no Mongo e aloca até
 * `maxEventPages` trabalhos (página individual ou detalhe já completo na API).
 */
export function selectSymplaListingWorkItems(input: {
  listingUrlsInOrder: readonly string[];
  maxEventPages: number;
  freshMongoIds: ReadonlySet<string>;
  listingRejectedIds: ReadonlySet<string>;
  collectedIds: ReadonlySet<string>;
  apiEventsById: ReadonlyMap<string, NormalizedSymplaEvent>;
  citySlug: string;
  isApiDetailComplete: (event: NormalizedSymplaEvent, citySlug: string) => boolean;
  externalIdFromUrl: (url: string) => string | null;
}): SymplaListingWorkSelection {
  const apiEventsToAccept: NormalizedSymplaEvent[] = [];
  const urlsToEnqueue: string[] = [];
  let skippedFreshMongo = 0;
  let allocated = 0;

  for (const url of input.listingUrlsInOrder) {
    if (allocated >= input.maxEventPages) break;

    const id = input.externalIdFromUrl(url);
    if (!id || input.collectedIds.has(id) || input.listingRejectedIds.has(id)) {
      continue;
    }

    if (input.freshMongoIds.has(id)) {
      skippedFreshMongo += 1;
      continue;
    }

    const fromApi = input.apiEventsById.get(id);
    if (fromApi && input.isApiDetailComplete(fromApi, input.citySlug)) {
      apiEventsToAccept.push(fromApi);
      allocated += 1;
    } else {
      urlsToEnqueue.push(url);
      allocated += 1;
    }
  }

  return { apiEventsToAccept, urlsToEnqueue, skippedFreshMongo };
}