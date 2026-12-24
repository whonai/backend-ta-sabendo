import { formatEventTitle } from '../motor-sesc/formatEventTitle';
import { collectIgnoreCacheFromEnv } from '../../utils/collectIgnoreCache';
import { isEventScheduleInIngestCollectHorizon, ingestCollectWindow } from '../events/ingestCollectHorizon';
import {
  meuBilheteApiRequest,
  meuBilhetePreferBrowserSession,
  meuBilheteSiteConfigHasApiCredentials,
  sleepMeuBilheteRateLimit,
  type MeuBilheteSiteConfig,
} from './meuBilheteHttp';
import { withMeuBilheteBrowserSession } from './meuBilheteBrowser';
import {
  findMeuBilheteMongoDetailCacheForListing,
  resolveMeuBilheteListingDetailCacheHit,
} from './meuBilheteMongoDetailCache';
import { matchMeuBilheteLocationFilter } from './meuBilheteLocation';
import {
  meuBilheteListingCardFromDomLink,
} from './meuBilheteListingDom';
import {
  formatMeuBilhetePriceLabel,
  minTicketPriceFromMeuBilheteSectors,
  type MeuBilheteTicketSectorPayload,
} from './parseMeuBilheteTicketPrices';
import {
  normalizeMeuBilheteEventFromRaw,
  parseMeuBilheteListingCardFromRaw,
  parseMeuBilhetePublicListingPayload,
  type MeuBilhetePublicEventRaw,
} from './parseMeuBilhetePublicApi';
import { resolveMeuBilheteCollectLocationFilter } from './resolveMeuBilheteCollectFilters';
import type { MeuBilheteListingCard, MeuBilheteNormalizedEvent } from './types';

export type MeuBilheteCollectOptions = {
  dryRun?: boolean;
  mongoUri?: string;
  env?: NodeJS.ProcessEnv;
  ignoreDetailCache?: boolean;
};

export type MeuBilheteCollectResult = {
  events: MeuBilheteNormalizedEvent[];
  listed: number;
  priceErrors: number;
  detailSkippedFresh: number;
  touchedCompleteExternalIds: string[];
  usedPlaywrightFallback: boolean;
};

async function fetchTicketPricing(
  creds: MeuBilheteSiteConfig,
  eventId: string
): Promise<{ priceMin?: number; priceText: string; isFree: boolean }> {
  await sleepMeuBilheteRateLimit();
  const sectors = await meuBilheteApiRequest<MeuBilheteTicketSectorPayload[]>(
    creds,
    `/event-ticket-public/${encodeURIComponent(eventId)}`
  );
  const { priceMin, isFree } = minTicketPriceFromMeuBilheteSectors(sectors);
  const priceText = formatMeuBilhetePriceLabel({ priceMin, isFree });
  return { priceMin, priceText, isFree };
}

function mergeListingCards(
  fromApi: MeuBilheteListingCard[],
  fromDom: MeuBilheteListingCard[]
): MeuBilheteListingCard[] {
  const byId = new Map<string, MeuBilheteListingCard>();
  for (const card of [...fromApi, ...fromDom]) {
    const key = card.externalId.toLowerCase();
    if (!key) continue;
    if (!byId.has(key)) byId.set(key, card);
  }
  return [...byId.values()];
}

export async function collectMeuBilheteEvents(
  options: MeuBilheteCollectOptions = {}
): Promise<MeuBilheteCollectResult> {
  const env = options.env ?? process.env;
  const window = ingestCollectWindow();
  const locationFilter = resolveMeuBilheteCollectLocationFilter(env);
  const ignoreDetailCache =
    options.ignoreDetailCache === true ||
    collectIgnoreCacheFromEnv(env, ['MEUBILHETE_IGNORE_CACHE']);
  const usedPlaywrightFallback = meuBilhetePreferBrowserSession(env);

  if (ignoreDetailCache) {
    console.log(
      '[collect:meubilhete] MEUBILHETE_IGNORE_CACHE ativo — reprocessando eventos (sem pular cache <24h).'
    );
  }
  if (usedPlaywrightFallback) {
    console.log(
      '[collect:meubilhete] coleta via Crawlee/Playwright (DOM + interceptação passiva — padrão motor-shotgun)'
    );
  }

  return withMeuBilheteBrowserSession(async (session) => {
    const bootstrap = await session.bootstrapListing();
    const creds = await session.ensureSiteConfig();

    console.log(
      `[collect:meubilhete] home HTTP=${bootstrap.homeHttpStatus ?? 'n/d'} ` +
        `links_dom=${bootstrap.domEventLinks.length} ` +
        `eventos_rede=${bootstrap.publicEvents.length} ` +
        `api_config=${bootstrap.hasApiConfig ? 'sim' : 'não'}`
    );

    const cardsFromApi = parseMeuBilhetePublicListingPayload(bootstrap.publicEvents, creds.site);
    const cardsFromDom = bootstrap.domEventLinks.map((link) =>
      meuBilheteListingCardFromDomLink(link, creds.site)
    );
    const cards = mergeListingCards(cardsFromApi, cardsFromDom);

    if (cards.length === 0) {
      console.warn('[collect:meubilhete] vitrine sem cards (DOM nem JSON de rede) — coleta vazia');
      return {
        events: [],
        listed: 0,
        priceErrors: 0,
        detailSkippedFresh: 0,
        touchedCompleteExternalIds: [],
        usedPlaywrightFallback,
      };
    }

    console.log(
      `[collect:meubilhete] abrindo ${cards.length} página(s) de evento após diagnóstico da home`
    );

    const rawByExternalId = new Map<string, MeuBilhetePublicEventRaw>();
    for (const raw of bootstrap.publicEvents) {
      const slug = raw.slugs?.[0]?.trim().toLowerCase();
      const key = slug || String(raw.id ?? '').trim();
      if (key) rawByExternalId.set(key.toLowerCase(), raw);
    }

    const detailCache =
      options.dryRun || ignoreDetailCache
        ? new Map()
        : await findMeuBilheteMongoDetailCacheForListing(cards, {
            mongoUri: options.mongoUri,
            onWarning: (message) => console.warn(message),
          });

    const events: MeuBilheteNormalizedEvent[] = [];
    let listed = 0;
    let priceErrors = 0;
    let detailSkippedFresh = 0;
    const touchedCompleteExternalIds: string[] = [];
    const canFetchTicketApi = meuBilheteSiteConfigHasApiCredentials(creds);

    for (const card of cards) {
      listed += 1;
      let raw =
        rawByExternalId.get(card.externalId.toLowerCase()) ??
        rawByExternalId.get(card.eventId.toLowerCase());

      if (!raw) {
        await sleepMeuBilheteRateLimit();
        raw =
          (await session.fetchEventRawFromPage(card.sourceUrl, card.externalId)) ?? undefined;
        if (raw) {
          const slug = raw.slugs?.[0]?.trim().toLowerCase() || card.externalId.toLowerCase();
          rawByExternalId.set(slug, raw);
          const enriched = parseMeuBilheteListingCardFromRaw(raw, creds.site);
          if (enriched) {
            card.eventId = enriched.eventId;
            card.title = enriched.title;
          }
        }
      }

      if (!raw) {
        console.warn(
          `[collect:meubilhete] sem payload para ${card.sourceUrl} (${formatEventTitle(card.title)})`
        );
        continue;
      }

      const preview = normalizeMeuBilheteEventFromRaw(raw, creds.site);
      if (!preview) continue;

      if (!matchMeuBilheteLocationFilter(preview, locationFilter)) continue;

      if (
        !isEventScheduleInIngestCollectHorizon(preview.date, preview.endDate, {
          fromYmd: window.fromYmd,
          toYmd: window.toYmd,
        })
      ) {
        continue;
      }

      if (!ignoreDetailCache) {
        const cacheHit = resolveMeuBilheteListingDetailCacheHit(card, detailCache);
        if (cacheHit?.complete) {
          detailSkippedFresh += 1;
          touchedCompleteExternalIds.push(cacheHit.externalId);
          continue;
        }
      }

      let pricing: { priceMin?: number; priceText: string; isFree: boolean } = {
        priceMin: preview.priceMin,
        priceText: 'Ingressos',
        isFree: false,
      };
      if (canFetchTicketApi) {
        try {
          pricing = await fetchTicketPricing(creds, card.eventId);
        } catch (err: unknown) {
          priceErrors += 1;
          const message = err instanceof Error ? err.message : String(err);
          console.warn(
            `[collect:meubilhete] preços eventId=${card.eventId} (${formatEventTitle(card.title)}): ${message}`
          );
        }
      }

      const normalized = normalizeMeuBilheteEventFromRaw(raw, creds.site, {
        priceMin: pricing.priceMin,
        priceText: pricing.priceText,
        isFree: pricing.isFree,
      });
      if (normalized) events.push(normalized);
    }

    return {
      events,
      listed,
      priceErrors,
      detailSkippedFresh,
      touchedCompleteExternalIds,
      usedPlaywrightFallback,
    };
  }, env);
}