import { formatEventTitle } from '../motor-sesc/formatEventTitle';
import {
  bilheteriaDigitalStateListingUrl,
  type BilheteriaDigitalUf,
} from './bilheteriaDigitalConstants';
import { parseBilheteriaDigitalListingDateText } from './bilheteriaDigitalDateParse';
import {
  bilheteriaDigitalFetchText,
  sleepBilheteriaDigitalRateLimit,
} from './bilheteriaDigitalHttp';
import { parseBilheteriaDigitalCityLine } from './bilheteriaDigitalLocation';
import { parseBilheteriaDigitalEventDetailPage } from './parseBilheteriaDigitalEventDetailPage';
import { parseBilheteriaDigitalListingPage } from './parseBilheteriaDigitalListingPage';
import {
  findBilheteriaDigitalMongoDetailCacheForListing,
  resolveBilheteriaDigitalListingDetailCacheHit,
} from './bilheteriaDigitalMongoDetailCache';
import type { BilheteriaDigitalListingCard, BilheteriaDigitalNormalizedEvent } from './types';
import { collectIgnoreCacheFromEnv } from '../../utils/collectIgnoreCache';

export type BilheteriaDigitalCollectOptions = {
  dryRun?: boolean;
  mongoUri?: string;
  env?: NodeJS.ProcessEnv;
  ignoreDetailCache?: boolean;
};

export type BilheteriaDigitalCollectResult = {
  events: BilheteriaDigitalNormalizedEvent[];
  listed: number;
  detailErrors: number;
  detailSkippedComplete: number;
  touchedCompleteExternalIds: string[];
};

async function fetchStateListing(uf: BilheteriaDigitalUf | string): Promise<BilheteriaDigitalListingCard[]> {
  const url = bilheteriaDigitalStateListingUrl(uf);
  await sleepBilheteriaDigitalRateLimit();
  const html = await bilheteriaDigitalFetchText(url);
  return parseBilheteriaDigitalListingPage(html, uf);
}

export async function collectBilheteriaDigitalEventsForUf(
  uf: BilheteriaDigitalUf | string,
  options: BilheteriaDigitalCollectOptions = {}
): Promise<BilheteriaDigitalCollectResult> {
  const cards = await fetchStateListing(uf);
  const events: BilheteriaDigitalNormalizedEvent[] = [];
  let detailErrors = 0;
  let detailSkippedComplete = 0;
  const touchedCompleteExternalIds: string[] = [];
  const now = new Date();

  const env = options.env ?? process.env;
  const ignoreDetailCache =
    options.ignoreDetailCache === true ||
    collectIgnoreCacheFromEnv(env, ['BILHETERIA_DIGITAL_IGNORE_CACHE']);

  const detailCache =
    options.dryRun || ignoreDetailCache
      ? new Map()
      : await findBilheteriaDigitalMongoDetailCacheForListing(cards, {
          mongoUri: options.mongoUri,
          onWarning: (message) => console.warn(message),
        });

  for (const card of cards) {
    if (!ignoreDetailCache) {
      const cacheHit = resolveBilheteriaDigitalListingDetailCacheHit(card, detailCache);
      if (cacheHit?.complete) {
        detailSkippedComplete += 1;
        touchedCompleteExternalIds.push(cacheHit.externalId);
        continue;
      }
    }

    try {
      await sleepBilheteriaDigitalRateLimit();
      const detailHtml = await bilheteriaDigitalFetchText(card.sourceUrl);
      const detail = parseBilheteriaDigitalEventDetailPage(detailHtml, {
        dateText: card.dateText,
        cityLine: card.cityLine,
        venuePreview: card.venuePreview,
        title: card.title,
      });

      const listingSchedule = card.dateText
        ? parseBilheteriaDigitalListingDateText(card.dateText, now)
        : null;
      const schedule = detail.schedule
        ? {
            start: detail.schedule.date,
            end: detail.schedule.endDate,
            timeTbd: detail.schedule.timeTbd,
          }
        : listingSchedule;

      if (!schedule || Number.isNaN(schedule.start.getTime())) {
        console.warn(
          `[collect:bilheteria_digital] skip ${card.sourceUrl}: data inválida (${card.dateText})`
        );
        continue;
      }

      const externalId = detail.eventoId?.trim() || card.slugExternalId;
      const cityFromListing = parseBilheteriaDigitalCityLine(card.cityLine);
      const title = formatEventTitle(card.title);

      events.push({
        externalId,
        eventoId: detail.eventoId,
        title,
        description: detail.description?.trim() || '',
        date: schedule.start,
        endDate: schedule.end,
        timeTbd: schedule.timeTbd,
        cityLine: detail.cityLine || card.cityLine,
        municipalityName: detail.municipalityName || cityFromListing.municipalityName,
        stateUf: detail.stateUf || cityFromListing.stateUf || String(uf).toUpperCase(),
        citySlug: detail.citySlug || cityFromListing.citySlug,
        venueName: detail.venueName || card.venuePreview || 'Local a confirmar',
        address: detail.address,
        lat: detail.lat,
        lng: detail.lng,
        imageUrl: detail.imageUrl || card.imageUrl,
        sourceUrl: card.sourceUrl,
        priceText: detail.priceText,
        isFree: detail.isFree,
      });
    } catch (err: unknown) {
      detailErrors += 1;
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`[collect:bilheteria_digital] detalhe falhou ${card.sourceUrl}: ${message}`);
    }
  }

  return {
    events,
    listed: cards.length,
    detailErrors,
    detailSkippedComplete,
    touchedCompleteExternalIds,
  };
}

export async function collectBilheteriaDigitalEvents(
  ufs: BilheteriaDigitalUf[] | string[],
  options: BilheteriaDigitalCollectOptions = {}
): Promise<BilheteriaDigitalCollectResult> {
  const env = options.env ?? process.env;
  const ignoreDetailCache =
    options.ignoreDetailCache === true ||
    collectIgnoreCacheFromEnv(env, ['BILHETERIA_DIGITAL_IGNORE_CACHE']);
  if (ignoreDetailCache) {
    console.log(
      '[collect:bilheteria_digital] BILHETERIA_DIGITAL_IGNORE_CACHE ativo — reprocessando detalhes (sem pular cache completo).'
    );
  }

  const allEvents: BilheteriaDigitalNormalizedEvent[] = [];
  let listed = 0;
  let detailErrors = 0;
  let detailSkippedComplete = 0;
  const touchedCompleteExternalIds: string[] = [];

  for (const uf of ufs) {
    try {
      const result = await collectBilheteriaDigitalEventsForUf(uf, {
        ...options,
        ignoreDetailCache,
      });
      listed += result.listed;
      detailErrors += result.detailErrors;
      detailSkippedComplete += result.detailSkippedComplete;
      touchedCompleteExternalIds.push(...result.touchedCompleteExternalIds);
      allEvents.push(...result.events);
      console.log(
        `[collect:bilheteria_digital] UF=${uf} listados=${result.listed} normalizados=${result.events.length} skipDetalheCompleto=${result.detailSkippedComplete} errosDetalhe=${result.detailErrors}`
      );
    } catch (err: unknown) {
      detailErrors += 1;
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`[collect:bilheteria_digital] listagem UF=${uf} falhou: ${message}`);
    }
    await sleepBilheteriaDigitalRateLimit();
  }

  return {
    events: allEvents,
    listed,
    detailErrors,
    detailSkippedComplete,
    touchedCompleteExternalIds,
  };
}