import * as cheerio from 'cheerio';
import {
  collectJsonLdEvents,
  collectShotgunEventLikeObjects,
  extractJsonLdBlocks,
  extractNextDataJson,
  unwrapListingPayload,
} from './shotgunStructuredExtract';
import { mapShotgunRawEventObject } from './shotgunRawEvent';
import {
  absolutizeShotgunUrl,
  isShotgunEventPath,
  shotgunEventSlugFromPath,
} from './shotgunUrl';
import type { ShotgunListingCard } from './types';

function rawToListingCard(
  raw: Record<string, unknown>,
  listingCitySlug: string
): ShotgunListingCard | null {
  const mapped = mapShotgunRawEventObject(raw, listingCitySlug);
  if (!mapped) return null;

  return {
    externalId: mapped.externalId,
    eventSlug: mapped.eventSlug,
    title: mapped.title,
    startDateIso: mapped.startDateIso,
    endDateIso: mapped.endDateIso,
    venueName: mapped.venueName,
    cityName: mapped.municipalityName,
    citySlug: mapped.citySlug,
    stateUf: mapped.stateUf,
    imageUrl: mapped.imageUrl,
    sourceUrl: mapped.sourceUrl,
    priceText: mapped.priceText,
    isFree: mapped.isFree,
    listingCitySlug,
  };
}

function listingCardsFromUnknownRoots(
  roots: unknown[],
  listingCitySlug: string
): ShotgunListingCard[] {
  const dedupe = new Map<string, ShotgunListingCard>();

  for (const root of roots) {
    const extraLd =
      typeof root === 'string' ? collectJsonLdEvents(extractJsonLdBlocks(root)) : [];
    const events = [
      ...unwrapListingPayload(root),
      ...collectShotgunEventLikeObjects(root),
      ...extraLd,
    ];

    for (const item of events) {
      if (typeof item !== 'object' || item === null) continue;
      const card = rawToListingCard(item as Record<string, unknown>, listingCitySlug);
      if (!card) continue;
      const key = card.externalId.trim().toLowerCase();
      if (!dedupe.has(key)) dedupe.set(key, card);
    }
  }

  return [...dedupe.values()];
}

function listingCardsFromHtmlLinks(html: string, listingCitySlug: string): ShotgunListingCard[] {
  const $ = cheerio.load(html);
  const dedupe = new Map<string, ShotgunListingCard>();

  $('a[href]').each((_, el) => {
    const href = $(el).attr('href')?.trim();
    if (!href || !isShotgunEventPath(href)) return;
    const slug = shotgunEventSlugFromPath(href);
    if (!slug) return;
    const sourceUrl = absolutizeShotgunUrl(href);
    if (!sourceUrl) return;

    const title = $(el).text().replace(/\s+/g, ' ').trim();
    if (!title || title.length < 3) return;

    const card: ShotgunListingCard = {
      externalId: slug,
      eventSlug: slug,
      title,
      sourceUrl,
      listingCitySlug,
    };
    dedupe.set(slug, card);
  });

  return [...dedupe.values()];
}

/** Parseia listagem de cidade (JSON de API, `__NEXT_DATA__` ou links HTML). */
export function parseShotgunCityListingFromPayload(
  payload: unknown,
  listingCitySlug: string
): ShotgunListingCard[] {
  return listingCardsFromUnknownRoots([payload], listingCitySlug);
}

export function parseShotgunCityListingFromHtml(
  html: string,
  listingCitySlug: string
): ShotgunListingCard[] {
  const roots: unknown[] = [html];
  const nextData = extractNextDataJson(html);
  if (nextData) roots.push(nextData);
  roots.push(...extractJsonLdBlocks(html));

  const structured = listingCardsFromUnknownRoots(roots, listingCitySlug);
  if (structured.length > 0) return structured;
  return listingCardsFromHtmlLinks(html, listingCitySlug);
}