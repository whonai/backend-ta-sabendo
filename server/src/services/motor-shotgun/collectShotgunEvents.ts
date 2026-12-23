import { formatEventTitle } from '../motor-sesc/formatEventTitle';
import {
  shotgunCityEventsApiUrl,
  shotgunCityListingPageUrl,
} from './shotgunConstants';
import {
  parseShotgunCityListingFromHtml,
  parseShotgunCityListingFromPayload,
} from './parseShotgunCityListing';
import { parseShotgunEventDetailPage } from './parseShotgunEventDetailPage';
import {
  closeShotgunBrowser,
  shotgunBrowserFetchCityListing,
  shotgunBrowserFetchText,
} from './shotgunBrowser';
import {
  findShotgunMongoDetailCacheForListing,
  resolveShotgunListingDetailCacheHit,
} from './shotgunMongoDetailCache';
import { buildShotgunAddress, normalizeShotgunMunicipality } from './shotgunLocation';
import { parseShotgunIsoDateTime, shotgunTimeLikelyTbd } from './shotgunDateParse';
import {
  shotgunFetchJson,
  shotgunFetchText,
  ShotgunHttpChallengeError,
  sleepShotgunCitySwitch,
  sleepShotgunRateLimit,
} from './shotgunHttp';
import type { ShotgunListingCard, ShotgunNormalizedEvent } from './types';
import { collectIgnoreCacheFromEnv } from '../../utils/collectIgnoreCache';

export type ShotgunCollectOptions = {
  dryRun?: boolean;
  mongoUri?: string;
  env?: NodeJS.ProcessEnv;
  ignoreDetailCache?: boolean;
};

export type ShotgunCollectResult = {
  events: ShotgunNormalizedEvent[];
  listed: number;
  detailErrors: number;
  detailSkippedComplete: number;
  touchedCompleteExternalIds: string[];
  challengeErrors: number;
};

async function shotgunFetchTextWithBrowserFallback(
  url: string,
  mode: 'listing' | 'detail'
): Promise<string> {
  try {
    return await shotgunFetchText(url);
  } catch (err: unknown) {
    if (!(err instanceof ShotgunHttpChallengeError)) throw err;
    console.warn(`[collect:shotgun] HTTP bloqueado — Playwright detalhe/listagem: ${url}`);
    return shotgunBrowserFetchText(url, mode);
  }
}

async function fetchCityListingCardsWithBrowser(citySlug: string): Promise<ShotgunListingCard[]> {
  console.warn(`[collect:shotgun] listagem cidade=${citySlug} — fallback Playwright`);
  const { apiPayload, html } = await shotgunBrowserFetchCityListing(citySlug);
  if (apiPayload != null) {
    const fromApi = parseShotgunCityListingFromPayload(apiPayload, citySlug);
    if (fromApi.length > 0) return fromApi;
  }
  return parseShotgunCityListingFromHtml(html, citySlug);
}

async function fetchCityListingCards(citySlug: string): Promise<ShotgunListingCard[]> {
  const apiUrl = shotgunCityEventsApiUrl(citySlug);
  try {
    await sleepShotgunRateLimit();
    const payload = await shotgunFetchJson(apiUrl, { refererCitySlug: citySlug });
    const fromApi = parseShotgunCityListingFromPayload(payload, citySlug);
    if (fromApi.length > 0) return fromApi;
  } catch (err: unknown) {
    if (!(err instanceof ShotgunHttpChallengeError)) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`[collect:shotgun] API cidade=${citySlug} falhou: ${message} — tentando HTML`);
    } else {
      console.warn(`[collect:shotgun] API cidade=${citySlug} bloqueada (challenge) — tentando HTML`);
    }
  }

  const pageUrl = shotgunCityListingPageUrl(citySlug);
  try {
    await sleepShotgunRateLimit();
    const html = await shotgunFetchText(pageUrl);
    const fromHtml = parseShotgunCityListingFromHtml(html, citySlug);
    if (fromHtml.length > 0) return fromHtml;
  } catch (err: unknown) {
    if (err instanceof ShotgunHttpChallengeError) {
      await sleepShotgunRateLimit();
      return fetchCityListingCardsWithBrowser(citySlug);
    }
    throw err;
  }

  await sleepShotgunRateLimit();
  return fetchCityListingCardsWithBrowser(citySlug);
}

export async function collectShotgunEventsForCity(
  citySlug: string,
  options: ShotgunCollectOptions = {}
): Promise<ShotgunCollectResult> {
  let challengeErrors = 0;
  let cards: ShotgunListingCard[] = [];

  try {
    cards = await fetchCityListingCards(citySlug);
  } catch (err: unknown) {
    if (err instanceof ShotgunHttpChallengeError) {
      challengeErrors += 1;
      console.warn(`[collect:shotgun] listagem cidade=${citySlug} bloqueada: ${err.message}`);
      return {
        events: [],
        listed: 0,
        detailErrors: 0,
        detailSkippedComplete: 0,
        touchedCompleteExternalIds: [],
        challengeErrors,
      };
    }
    throw err;
  }

  const events: ShotgunNormalizedEvent[] = [];
  let detailErrors = 0;
  let detailSkippedComplete = 0;
  const touchedCompleteExternalIds: string[] = [];

  const env = options.env ?? process.env;
  const ignoreDetailCache =
    options.ignoreDetailCache === true ||
    collectIgnoreCacheFromEnv(env, ['SHOTGUN_IGNORE_CACHE']);

  const detailCache =
    options.dryRun || ignoreDetailCache
      ? new Map()
      : await findShotgunMongoDetailCacheForListing(cards, {
          mongoUri: options.mongoUri,
          onWarning: (message) => console.warn(message),
        });

  for (const card of cards) {
    if (!ignoreDetailCache) {
      const cacheHit = resolveShotgunListingDetailCacheHit(card, detailCache);
      if (cacheHit?.complete) {
        detailSkippedComplete += 1;
        touchedCompleteExternalIds.push(cacheHit.externalId);
        continue;
      }
    }

    try {
      await sleepShotgunRateLimit();
      const detailHtml = await shotgunFetchTextWithBrowserFallback(card.sourceUrl, 'detail');
      const detail = parseShotgunEventDetailPage(detailHtml, {
        listingCitySlug: citySlug,
        fallback: {
          externalId: card.externalId,
          eventSlug: card.eventSlug,
          title: card.title,
          startDateIso: card.startDateIso,
          endDateIso: card.endDateIso,
          venueName: card.venueName,
          municipalityName: card.cityName,
          stateUf: card.stateUf,
          citySlug: card.citySlug,
          imageUrl: card.imageUrl,
          sourceUrl: card.sourceUrl,
          priceText: card.priceText,
          isFree: card.isFree,
        },
      });

      const listingStart = parseShotgunIsoDateTime(card.startDateIso);
      const schedule = detail?.schedule;
      const start = schedule?.date ?? listingStart;
      if (!start || Number.isNaN(start.getTime())) {
        console.warn(`[collect:shotgun] skip ${card.sourceUrl}: data inválida`);
        continue;
      }

      const geo = normalizeShotgunMunicipality({
        municipalityName: detail?.municipalityName ?? card.cityName,
        stateUf: detail?.stateUf ?? card.stateUf,
        listingCitySlug: citySlug,
      });

      const title = formatEventTitle(detail?.raw.title ?? card.title);
      const description = (detail?.raw.description ?? '').trim();
      const venueName = detail?.raw.venueName ?? card.venueName ?? 'Local a confirmar';
      const address =
        detail?.address ??
        buildShotgunAddress({
          venueName,
          municipalityName: geo.municipalityName,
          stateUf: geo.stateUf,
        });

      events.push({
        externalId: detail?.raw.externalId ?? card.externalId,
        eventSlug: detail?.raw.eventSlug ?? card.eventSlug,
        title,
        description,
        date: start,
        endDate: schedule?.endDate,
        timeTbd: schedule?.timeTbd ?? shotgunTimeLikelyTbd(card.startDateIso, start),
        municipalityName: geo.municipalityName,
        stateUf: geo.stateUf,
        citySlug: detail?.citySlug ?? card.citySlug?.trim().toLowerCase() ?? geo.citySlug,
        venueName,
        address,
        lat: detail?.raw.lat,
        lng: detail?.raw.lng,
        imageUrl: detail?.raw.imageUrl ?? card.imageUrl,
        sourceUrl: detail?.raw.sourceUrl ?? card.sourceUrl,
        priceText: detail?.raw.priceText ?? card.priceText,
        isFree: Boolean(detail?.raw.isFree ?? card.isFree),
        lineupArtistNames: detail?.lineupArtistNames ?? [],
      });
    } catch (err: unknown) {
      detailErrors += 1;
      if (err instanceof ShotgunHttpChallengeError) challengeErrors += 1;
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`[collect:shotgun] detalhe falhou ${card.sourceUrl}: ${message}`);
    }
  }

  return {
    events,
    listed: cards.length,
    detailErrors,
    detailSkippedComplete,
    touchedCompleteExternalIds,
    challengeErrors,
  };
}

export async function collectShotgunEvents(
  citySlugs: string[],
  options: ShotgunCollectOptions = {}
): Promise<ShotgunCollectResult> {
  const env = options.env ?? process.env;
  const ignoreDetailCache =
    options.ignoreDetailCache === true ||
    collectIgnoreCacheFromEnv(env, ['SHOTGUN_IGNORE_CACHE']);
  if (ignoreDetailCache) {
    console.log('[collect:shotgun] SHOTGUN_IGNORE_CACHE ativo — reprocessando detalhes (sem pular cache completo).');
  }

  const allEvents: ShotgunNormalizedEvent[] = [];
  let listed = 0;
  let detailErrors = 0;
  let detailSkippedComplete = 0;
  let challengeErrors = 0;
  const touchedCompleteExternalIds: string[] = [];

  try {
    for (const citySlug of citySlugs) {
      try {
        const result = await collectShotgunEventsForCity(citySlug, {
          ...options,
          ignoreDetailCache,
        });
        listed += result.listed;
        detailErrors += result.detailErrors;
        detailSkippedComplete += result.detailSkippedComplete;
        challengeErrors += result.challengeErrors;
        touchedCompleteExternalIds.push(...result.touchedCompleteExternalIds);
        allEvents.push(...result.events);
        console.log(
          `[collect:shotgun] cidade=${citySlug} listados=${result.listed} normalizados=${result.events.length} skipDetalheCompleto=${result.detailSkippedComplete} errosDetalhe=${result.detailErrors}`
        );
      } catch (err: unknown) {
        detailErrors += 1;
        const message = err instanceof Error ? err.message : String(err);
        console.warn(`[collect:shotgun] listagem cidade=${citySlug} falhou: ${message}`);
      }
      await sleepShotgunCitySwitch();
    }
  } finally {
    await closeShotgunBrowser().catch(() => undefined);
  }

  if (challengeErrors > 0) {
    console.warn(
      `[collect:shotgun] ${challengeErrors} bloqueio(s) Vercel/challenge após HTTP + Playwright`
    );
  }

  return {
    events: allEvents,
    listed,
    detailErrors,
    detailSkippedComplete,
    touchedCompleteExternalIds,
    challengeErrors,
  };
}