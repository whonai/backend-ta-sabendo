import { formatEventTitle } from '../motor-sesc/formatEventTitle';
import { collectIgnoreCacheFromEnv } from '../../utils/collectIgnoreCache';
import { isEventScheduleInIngestCollectHorizon, ingestCollectWindow } from '../events/ingestCollectHorizon';
import { fetchMeuBilheteSiteConfig, meuBilheteApiRequest, sleepMeuBilheteRateLimit } from './meuBilheteHttp';
import { meuBilheteBrowserFetchPublicEvents } from './meuBilheteBrowser';
import {
  findMeuBilheteMongoDetailCacheForListing,
  resolveMeuBilheteListingDetailCacheHit,
} from './meuBilheteMongoDetailCache';
import { matchMeuBilheteLocationFilter } from './meuBilheteLocation';
import {
  formatMeuBilhetePriceLabel,
  minTicketPriceFromMeuBilheteSectors,
  type MeuBilheteTicketSectorPayload,
} from './parseMeuBilheteTicketPrices';
import {
  normalizeMeuBilheteEventFromRaw,
  parseMeuBilhetePublicListingPayload,
  type MeuBilhetePublicEventRaw,
} from './parseMeuBilhetePublicApi';
import { resolveMeuBilheteCollectLocationFilter } from './resolveMeuBilheteCollectFilters';
import type { MeuBilheteNormalizedEvent } from './types';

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

async function fetchPublicEventRows(
  options: MeuBilheteCollectOptions
): Promise<{ rows: MeuBilhetePublicEventRaw[]; usedPlaywrightFallback: boolean }> {
  const creds = await fetchMeuBilheteSiteConfig();
  try {
    await sleepMeuBilheteRateLimit();
    const result = await meuBilheteApiRequest<MeuBilhetePublicEventRaw[]>(creds, '/event/public');
    return { rows: Array.isArray(result) ? result : [], usedPlaywrightFallback: false };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn(`[collect:meubilhete] API listagem falhou (${message}) — tentando Playwright`);
    const rows = await meuBilheteBrowserFetchPublicEvents(creds);
    return { rows, usedPlaywrightFallback: true };
  }
}

async function fetchTicketPricing(
  creds: Awaited<ReturnType<typeof fetchMeuBilheteSiteConfig>>,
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

export async function collectMeuBilheteEvents(
  options: MeuBilheteCollectOptions = {}
): Promise<MeuBilheteCollectResult> {
  const env = options.env ?? process.env;
  const window = ingestCollectWindow();
  const locationFilter = resolveMeuBilheteCollectLocationFilter(env);
  const ignoreDetailCache =
    options.ignoreDetailCache === true ||
    collectIgnoreCacheFromEnv(env, ['MEUBILHETE_IGNORE_CACHE']);

  if (ignoreDetailCache) {
    console.log(
      '[collect:meubilhete] MEUBILHETE_IGNORE_CACHE ativo — reprocessando eventos (sem pular cache <24h).'
    );
  }

  const creds = await fetchMeuBilheteSiteConfig();
  const { rows, usedPlaywrightFallback } = await fetchPublicEventRows(options);
  const cards = parseMeuBilhetePublicListingPayload(rows, creds.site);
  const rawByExternalId = new Map<string, MeuBilhetePublicEventRaw>();
  for (const raw of rows) {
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

  for (const card of cards) {
    listed += 1;
    const raw =
      rawByExternalId.get(card.externalId.toLowerCase()) ??
      rawByExternalId.get(card.eventId.toLowerCase());
    if (!raw) continue;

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
    try {
      pricing = await fetchTicketPricing(creds, card.eventId);
    } catch (err: unknown) {
      priceErrors += 1;
      const message = err instanceof Error ? err.message : String(err);
      console.warn(
        `[collect:meubilhete] preços eventId=${card.eventId} (${formatEventTitle(card.title)}): ${message}`
      );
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
}