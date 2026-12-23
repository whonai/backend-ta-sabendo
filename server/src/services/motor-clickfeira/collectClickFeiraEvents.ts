import { formatEventTitle } from '../motor-sesc/formatEventTitle';
import { ingestCollectWindow } from '../events/ingestCollectHorizon';
import { collectIgnoreCacheFromEnv } from '../../utils/collectIgnoreCache';
import { sanitizeEventTitle } from '../../utils/sanitizePublicEventText';
import { clickFeiraListingUrlForPage } from './clickfeiraConstants';
import {
  clickFeiraEventYmd,
  parseClickFeiraListingDateText,
} from './clickfeiraDateParse';
import { clickFeiraFetchText, sleepClickFeiraRateLimit } from './clickfeiraHttp';
import {
  classifyClickFeiraListingCollectTarget,
  isClickFeiraBateVoltaListingCard,
  isClickFeiraFeiraLocalEvent,
  resolveClickFeiraBahiaCitySlugFromListing,
  resolveClickFeiraGeoFromLocation,
  type ClickFeiraListingCollectTarget,
} from './clickfeiraLocation';
import {
  findClickFeiraMongoDetailCacheForListing,
  resolveClickFeiraListingDetailCacheHit,
  type ClickFeiraMongoDetailCacheHit,
} from './clickfeiraMongoDetailCache';
import { findClickFeiraBahiaListingMongoDuplicates } from './clickfeiraMongoBahiaDedup';
import { parseClickFeiraEventDetailPage } from './parseClickFeiraEventDetailPage';
import { parseClickFeiraListingPage } from './parseClickFeiraListingPage';
import type { ClickFeiraListingCard, ClickFeiraNormalizedEvent } from './types';

export type ClickFeiraCollectOptions = {
  dryRun?: boolean;
  mongoUri?: string;
  env?: NodeJS.ProcessEnv;
  ignoreDetailCache?: boolean;
};

export type ClickFeiraCollectResult = {
  events: ClickFeiraNormalizedEvent[];
  listed: number;
  listedFeira: number;
  listedBahia: number;
  discardedBateVolta: number;
  discardedForaFeira: number;
  discardedDate: number;
  skipDuplicadoSalvador: number;
  detailErrors: number;
  detailSkippedComplete: number;
  touchedCompleteExternalIds: string[];
};

type ClickFeiraListingWorkItem = {
  card: ClickFeiraListingCard;
  target: ClickFeiraListingCollectTarget;
  bahiaCitySlug?: string;
};

function shouldStopPaginationForHorizon(
  cards: ClickFeiraListingCard[],
  toYmd: string,
  now: Date
): boolean {
  if (cards.length === 0) return true;
  const ymds = cards
    .map((card) => {
      const schedule = parseClickFeiraListingDateText(card.dateText, now);
      return schedule ? clickFeiraEventYmd(schedule.start) : '';
    })
    .filter(Boolean);
  if (ymds.length === 0) return false;
  const maxYmd = ymds.sort().at(-1)!;
  return maxYmd > toYmd;
}

function listingTitleForDedup(card: ClickFeiraListingCard): string {
  return sanitizeEventTitle(formatEventTitle(card.title));
}

export async function collectClickFeiraEvents(
  options: ClickFeiraCollectOptions = {}
): Promise<ClickFeiraCollectResult> {
  const env = options.env ?? process.env;
  const window = ingestCollectWindow();
  const now = new Date();
  const ignoreDetailCache =
    options.ignoreDetailCache === true ||
    collectIgnoreCacheFromEnv(env, ['CLICKFEIRA_IGNORE_CACHE']);

  if (ignoreDetailCache) {
    console.log(
      '[collect:clickfeira] CLICKFEIRA_IGNORE_CACHE ativo — reprocessando detalhes (sem pular cache completo).'
    );
  }

  const aggregate: ClickFeiraCollectResult = {
    events: [],
    listed: 0,
    listedFeira: 0,
    listedBahia: 0,
    discardedBateVolta: 0,
    discardedForaFeira: 0,
    discardedDate: 0,
    skipDuplicadoSalvador: 0,
    detailErrors: 0,
    detailSkippedComplete: 0,
    touchedCompleteExternalIds: [],
  };

  const seenSlugs = new Set<string>();
  const detailCache = new Map<string, ClickFeiraMongoDetailCacheHit>();
  let page = 1;
  let hasNextPage = true;

  while (hasNextPage) {
    const listingUrl = clickFeiraListingUrlForPage(page);
    await sleepClickFeiraRateLimit();
    const listingHtml = await clickFeiraFetchText(listingUrl);
    const { cards, hasNextPage: next } = parseClickFeiraListingPage(listingHtml);
    hasNextPage = next;
    aggregate.listed += cards.length;

    const horizonStop = shouldStopPaginationForHorizon(cards, window.toYmd, now);
    const workItems: ClickFeiraListingWorkItem[] = [];

    for (const card of cards) {
      if (seenSlugs.has(card.slugExternalId)) continue;

      const listingSchedule = parseClickFeiraListingDateText(card.dateText, now);
      if (!listingSchedule) {
        aggregate.discardedDate += 1;
        continue;
      }
      const ymd = clickFeiraEventYmd(listingSchedule.start);
      if (ymd > window.toYmd) {
        aggregate.discardedDate += 1;
        continue;
      }

      if (isClickFeiraBateVoltaListingCard({ isBateVolta: card.isBateVolta, title: card.title })) {
        aggregate.discardedBateVolta += 1;
        seenSlugs.add(card.slugExternalId);
        continue;
      }

      const target = classifyClickFeiraListingCollectTarget({
        title: card.title,
        locationText: card.locationText,
      });
      if (target === 'discard') {
        aggregate.discardedForaFeira += 1;
        seenSlugs.add(card.slugExternalId);
        continue;
      }

      if (target === 'feira') {
        aggregate.listedFeira += 1;
        workItems.push({ card, target });
        continue;
      }

      const bahiaCitySlug = resolveClickFeiraBahiaCitySlugFromListing({
        title: card.title,
        locationText: card.locationText,
      });
      if (!bahiaCitySlug) {
        aggregate.discardedForaFeira += 1;
        seenSlugs.add(card.slugExternalId);
        continue;
      }

      aggregate.listedBahia += 1;
      workItems.push({ card, target, bahiaCitySlug });
    }

    const cardsForDetailCache = workItems.map((row) => row.card);

    if (!options.dryRun && !ignoreDetailCache && cardsForDetailCache.length > 0) {
      const batchCache = await findClickFeiraMongoDetailCacheForListing(cardsForDetailCache, {
        mongoUri: options.mongoUri,
        onWarning: (message) => console.warn(message),
      });
      for (const [key, value] of batchCache) {
        detailCache.set(key, value);
      }
    }

    const bahiaDedupItems = workItems
      .filter((row) => row.target === 'bahia' && row.bahiaCitySlug)
      .map((row) => {
        const schedule = parseClickFeiraListingDateText(row.card.dateText, now)!;
        return {
          slugExternalId: row.card.slugExternalId,
          title: listingTitleForDedup(row.card),
          startDate: schedule.start,
          citySlug: row.bahiaCitySlug!,
        };
      });

    let bahiaDuplicateSlugs = new Set<string>();
    if (!options.dryRun && bahiaDedupItems.length > 0) {
      bahiaDuplicateSlugs = await findClickFeiraBahiaListingMongoDuplicates(bahiaDedupItems, {
        mongoUri: options.mongoUri,
        onWarning: (message) => console.warn(message),
      });
    }

    for (const work of workItems) {
      const card = work.card;

      if (work.target === 'bahia' && bahiaDuplicateSlugs.has(card.slugExternalId.trim())) {
        aggregate.skipDuplicadoSalvador += 1;
        seenSlugs.add(card.slugExternalId);
        continue;
      }

      if (!ignoreDetailCache) {
        const cacheHit = resolveClickFeiraListingDetailCacheHit(card, detailCache);
        if (cacheHit?.complete) {
          aggregate.detailSkippedComplete += 1;
          aggregate.touchedCompleteExternalIds.push(cacheHit.externalId);
          seenSlugs.add(card.slugExternalId);
          continue;
        }
      }

      try {
        await sleepClickFeiraRateLimit();
        const detailHtml = await clickFeiraFetchText(card.sourceUrl);
        const detail = parseClickFeiraEventDetailPage(detailHtml, {
          listingDateText: card.dateText,
          listingLocationText: card.locationText,
          title: card.title,
        });

        const listingSchedule = parseClickFeiraListingDateText(card.dateText, now);
        const schedule = detail.schedule ?? listingSchedule;
        const eventDate =
          schedule && 'date' in schedule
            ? schedule.date
            : schedule?.start;
        const timeTbd = schedule?.timeTbd ?? true;
        if (!eventDate || Number.isNaN(eventDate.getTime())) {
          aggregate.discardedDate += 1;
          continue;
        }

        const citySlugHint =
          work.target === 'bahia'
            ? work.bahiaCitySlug!
            : resolveClickFeiraGeoFromLocation(card.locationText).citySlug;

        const geoFromDetail =
          detail.geo ?? resolveClickFeiraGeoFromLocation(card.locationText, { citySlugHint });
        const geo = resolveClickFeiraGeoFromLocation(geoFromDetail.venueName, { citySlugHint });

        if (
          work.target === 'feira' &&
          !isClickFeiraFeiraLocalEvent({
            title: card.title,
            locationText: geo.venueName,
          })
        ) {
          aggregate.discardedForaFeira += 1;
          seenSlugs.add(card.slugExternalId);
          continue;
        }

        if (work.target === 'bahia' && !geo.citySlug.toLowerCase().endsWith('-ba')) {
          aggregate.discardedForaFeira += 1;
          seenSlugs.add(card.slugExternalId);
          continue;
        }

        const externalId = detail.wpPostId?.trim() || card.slugExternalId;
        const title = formatEventTitle(card.title);

        aggregate.events.push({
          externalId,
          slugExternalId: card.slugExternalId,
          title,
          description: detail.description?.trim() || title,
          date: eventDate,
          timeTbd,
          municipalityName: geo.municipalityName,
          stateUf: geo.stateUf,
          citySlug: geo.citySlug,
          venueName: geo.venueName,
          address: geo.address,
          structuredAttractionText: detail.structuredAttractionText,
          imageUrl: detail.imageUrl || card.imageUrl,
          sourceUrl: card.sourceUrl,
          ticketUrl: detail.ticketUrl,
          isFree: detail.isFree,
        });
        seenSlugs.add(card.slugExternalId);
      } catch (err: unknown) {
        aggregate.detailErrors += 1;
        const message = err instanceof Error ? err.message : String(err);
        console.warn(`[collect:clickfeira] detalhe falhou ${card.sourceUrl}: ${message}`);
      }
    }

    if (horizonStop) {
      console.log(
        `[collect:clickfeira] listagem página ${page}: datas além de ${window.toYmd} — parando paginação`
      );
      break;
    }

    if (!hasNextPage) break;
    page += 1;
  }

  return aggregate;
}