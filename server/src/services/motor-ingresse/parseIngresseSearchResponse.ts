import { stripHtmlToText } from '../motor-sesc/sescDateParse';
import { pickIngresseScheduleFromSessions } from './ingresseDateParse';
import { ingresseLocationFromPlace, type IngressePlacePayload } from './ingresseLocation';
import { ingresseEventPublicUrl, ingresseExternalIdFromEventId } from './ingresseUrl';
import type { IngresseListingCard, IngresseNormalizedEvent } from './types';

export type IngresseSearchHitSource = {
  id?: number | string;
  slug?: string;
  title?: string;
  description?: string;
  place?: IngressePlacePayload;
  poster?: {
    large?: string;
    medium?: string;
    small?: string;
    xLarge?: string;
  };
  sessions?: Array<{ dateTime?: string; id?: number; status?: string }>;
  status?: { id?: number; name?: string };
  categories?: Array<{ name?: string; slug?: string } | string>;
};

export type IngresseSearchApiResponse = {
  data?: {
    hits?: Array<{ _source?: IngresseSearchHitSource }>;
    total?: number;
  };
};

const FREE_HINT = /\b(gratuit|free|entrada\s+franca)\b/i;

export function parseIngresseListingCardFromHit(
  source: IngresseSearchHitSource
): IngresseListingCard | null {
  const externalId = ingresseExternalIdFromEventId(source.id ?? '');
  const slug = String(source.slug || '').trim().toLowerCase();
  const title = String(source.title || '').replace(/\s+/g, ' ').trim();
  if (!externalId || !slug || !title) return null;

  return {
    externalId,
    slug,
    title,
    sourceUrl: ingresseEventPublicUrl(externalId, slug),
  };
}

function categoryNamesFromSource(source: IngresseSearchHitSource): string[] {
  const raw = source.categories;
  if (!Array.isArray(raw)) return [];
  return raw
    .map((entry) => {
      if (typeof entry === 'string') return entry.trim();
      return String(entry?.name || entry?.slug || '').trim();
    })
    .filter(Boolean);
}

function posterUrlFromSource(source: IngresseSearchHitSource): string | undefined {
  const poster = source.poster;
  if (!poster) return undefined;
  return (
    poster.large?.trim() ||
    poster.xLarge?.trim() ||
    poster.medium?.trim() ||
    poster.small?.trim() ||
    undefined
  );
}

function ingresseDescriptionFromSource(source: IngresseSearchHitSource): string {
  const raw = String(source.description || '');
  const plain = stripHtmlToText(raw).replace(/\s+/g, ' ').trim();
  return plain;
}

export function isIngresseHitPublished(source: IngresseSearchHitSource): boolean {
  const name = String(source.status?.name || '').trim().toLowerCase();
  if (!name) return true;
  return name === 'published';
}

export function normalizeIngresseEventFromHit(
  source: IngresseSearchHitSource,
  window: { fromYmd: string; toYmd: string },
  detailDescription?: string
): IngresseNormalizedEvent | null {
  const card = parseIngresseListingCardFromHit(source);
  if (!card || !isIngresseHitPublished(source)) return null;

  const schedule = pickIngresseScheduleFromSessions(source.sessions, window);
  if (!schedule) return null;

  const location = ingresseLocationFromPlace(source.place);
  const description = (detailDescription || ingresseDescriptionFromSource(source)).trim();
  const categoryNames = categoryNamesFromSource(source);
  const title = card.title;

  const isFree = FREE_HINT.test(`${title} ${description}`);

  return {
    externalId: card.externalId,
    slug: card.slug,
    title,
    description,
    date: schedule.start,
    endDate: schedule.end,
    timeTbd: schedule.timeTbd,
    cityLine: location.cityLine,
    municipalityName: location.municipalityName,
    stateUf: location.stateUf,
    citySlug: location.citySlug,
    venueName: location.venueName,
    address: location.address,
    lat: location.lat,
    lng: location.lng,
    imageUrl: posterUrlFromSource(source),
    sourceUrl: card.sourceUrl,
    categoryNames,
    isFree,
    priceText: isFree ? 'Gratuito' : 'Ingressos',
  };
}

export function parseIngresseSearchListingCards(payload: IngresseSearchApiResponse): IngresseListingCard[] {
  const hits = payload.data?.hits ?? [];
  const cards: IngresseListingCard[] = [];
  for (const hit of hits) {
    const card = hit._source ? parseIngresseListingCardFromHit(hit._source) : null;
    if (card) cards.push(card);
  }
  return cards;
}