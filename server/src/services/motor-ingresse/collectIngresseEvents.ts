import { ingestCollectWindow } from '../events/ingestCollectHorizon';
import { formatEventTitle } from '../motor-sesc/formatEventTitle';
import { fetchIngresseEventSearchPage } from './ingresseEventSearch';
import { INGRESSE_SEARCH_PAGE_SIZE } from './ingresseConstants';
import { ingresseFetchText, sleepIngresseRateLimit } from './ingresseHttp';
import {
  findIngresseMongoDetailCacheForListing,
  resolveIngresseListingDetailCacheHit,
  type IngresseMongoDetailCacheHit,
} from './ingresseMongoDetailCache';
import { parseIngresseEventDetailPage } from './parseIngresseEventDetailPage';
import {
  normalizeIngresseEventFromHit,
  parseIngresseListingCardFromHit,
  type IngresseSearchHitSource,
} from './parseIngresseSearchResponse';
import { resolveIngresseCollectScopes } from './resolveIngresseCollectScopes';
import type { IngresseListingCard, IngresseNormalizedEvent, IngresseSearchScope } from './types';
import { collectIgnoreCacheFromEnv } from '../../utils/collectIgnoreCache';

export type IngresseCollectOptions = {
  dryRun?: boolean;
  mongoUri?: string;
  env?: NodeJS.ProcessEnv;
  /** Quando true, não pula eventos com documento completo no Mongo (re-fetch e upsert). */
  ignoreDetailCache?: boolean;
};

export type IngresseCollectResult = {
  events: IngresseNormalizedEvent[];
  listed: number;
  detailErrors: number;
  detailSkippedComplete: number;
  touchedCompleteExternalIds: string[];
  scopes: string[];
};

async function maybeEnrichFromEventPage(
  event: IngresseNormalizedEvent
): Promise<IngresseNormalizedEvent> {
  const needsDescription = !event.description.trim();
  const needsImage = !event.imageUrl?.trim();
  const needsCoords = event.lat == null || event.lng == null;
  if (!needsDescription && !needsImage && !needsCoords) return event;

  try {
    await sleepIngresseRateLimit();
    const html = await ingresseFetchText(event.sourceUrl);
    const detail = parseIngresseEventDetailPage(html);
    return {
      ...event,
      description: needsDescription && detail.description ? detail.description : event.description,
      imageUrl: needsImage && detail.imageUrl ? detail.imageUrl : event.imageUrl,
      lat: needsCoords && detail.lat != null ? detail.lat : event.lat,
      lng: needsCoords && detail.lng != null ? detail.lng : event.lng,
    };
  } catch {
    return event;
  }
}

async function collectIngresseEventsForScope(
  scope: IngresseSearchScope,
  options: IngresseCollectOptions,
  window: { fromYmd: string; toYmd: string },
  seenExternalIds: Set<string>,
  detailCache: Map<string, IngresseMongoDetailCacheHit>,
  aggregate: IngresseCollectResult,
  ignoreDetailCache: boolean
): Promise<void> {
  let offset = 0;
  let total = Number.POSITIVE_INFINITY;

  while (offset < total) {
    const payload = await fetchIngresseEventSearchPage(scope, {
      offset,
      size: INGRESSE_SEARCH_PAGE_SIZE,
    });
    const hits = payload.data?.hits ?? [];
    total = typeof payload.data?.total === 'number' ? payload.data.total : hits.length;

    const pageCards: IngresseListingCard[] = [];
    const hitByCardKey = new Map<string, IngresseSearchHitSource>();

    for (const hit of hits) {
      const source = hit._source;
      if (!source) continue;
      const card = parseIngresseListingCardFromHit(source);
      if (!card) continue;
      if (seenExternalIds.has(card.externalId)) continue;

      pageCards.push(card);
      hitByCardKey.set(card.externalId, source);
    }

    aggregate.listed += pageCards.length;

    if (!options.dryRun && !ignoreDetailCache && pageCards.length > 0) {
      const batchCache = await findIngresseMongoDetailCacheForListing(pageCards, {
        mongoUri: options.mongoUri,
        onWarning: (message) => console.warn(message),
      });
      for (const [key, value] of batchCache) {
        detailCache.set(key, value);
      }
    }

    const scopeCards: IngresseListingCard[] = [];
    for (const card of pageCards) {
      if (!ignoreDetailCache) {
        const cacheHit = resolveIngresseListingDetailCacheHit(card, detailCache);
        if (cacheHit?.complete) {
          aggregate.detailSkippedComplete += 1;
          aggregate.touchedCompleteExternalIds.push(cacheHit.externalId);
          seenExternalIds.add(card.externalId);
          continue;
        }
      }
      scopeCards.push(card);
    }

    for (const card of scopeCards) {
      const source = hitByCardKey.get(card.externalId);
      if (!source) continue;

      try {
        let normalized = normalizeIngresseEventFromHit(source, window);
        if (!normalized) continue;

        normalized = {
          ...normalized,
          title: formatEventTitle(normalized.title),
        };

        if (!options.dryRun) {
          normalized = await maybeEnrichFromEventPage(normalized);
        }

        aggregate.events.push(normalized);
        seenExternalIds.add(card.externalId);
      } catch (err: unknown) {
        aggregate.detailErrors += 1;
        const message = err instanceof Error ? err.message : String(err);
        console.warn(`[collect:ingresse] normalização falhou ${card.sourceUrl}: ${message}`);
      }
    }

    if (hits.length === 0) break;
    offset += INGRESSE_SEARCH_PAGE_SIZE;
    if (offset >= total) break;
  }
}

export async function collectIngresseEvents(
  options: IngresseCollectOptions = {}
): Promise<IngresseCollectResult> {
  const env = options.env ?? process.env;
  const ignoreDetailCache =
    options.ignoreDetailCache === true ||
    collectIgnoreCacheFromEnv(env, ['INGRESSE_IGNORE_CACHE']);
  const scopes = resolveIngresseCollectScopes(env);
  const window = ingestCollectWindow();
  const seenExternalIds = new Set<string>();

  if (ignoreDetailCache) {
    console.log('[collect:ingresse] INGRESSE_IGNORE_CACHE ativo — reprocessando detalhes (sem pular cache completo).');
  }

  const aggregate: IngresseCollectResult = {
    events: [],
    listed: 0,
    detailErrors: 0,
    detailSkippedComplete: 0,
    touchedCompleteExternalIds: [],
    scopes: scopes.map((s) => s.label),
  };

  const detailCache = new Map<string, IngresseMongoDetailCacheHit>();

  for (const scope of scopes) {
    try {
      await collectIngresseEventsForScope(
        scope,
        options,
        window,
        seenExternalIds,
        detailCache,
        aggregate,
        ignoreDetailCache
      );
      console.log(
        `[collect:ingresse] escopo=${scope.label} acumulado=${aggregate.events.length} skipDetalheCompleto=${aggregate.detailSkippedComplete}`
      );
    } catch (err: unknown) {
      aggregate.detailErrors += 1;
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`[collect:ingresse] listagem escopo=${scope.label} falhou: ${message}`);
    }
  }

  return aggregate;
}