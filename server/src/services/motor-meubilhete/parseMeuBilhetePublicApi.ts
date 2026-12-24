import { stripHtmlToText } from '../motor-sesc/sescDateParse';
import { formatEventTitle } from '../motor-sesc/formatEventTitle';
import { resolveMeuBilheteCitySlug } from './meuBilheteLocation';
import {
  meuBilheteEventPublicUrl,
  meuBilheteExternalIdFromEvent,
} from './meuBilheteUrl';
import type { MeuBilheteListingCard, MeuBilheteNormalizedEvent } from './types';

export type MeuBilhetePublicEventRaw = {
  id?: string | number;
  name?: string;
  subname?: string;
  description?: string;
  imageWeb?: string;
  imagePDV?: string;
  uf?: string;
  state?: string;
  city?: string;
  address?: string;
  startDate?: string;
  endDate?: string;
  slugs?: string[];
  visibility?: string | number;
  status?: string | number;
  eventCategory?: {
    category?: { name?: string; id?: string | number } | string | null;
    subcategory?: { name?: string } | string | null;
  } | null;
  tags?: Array<{ tag?: string; logo?: string } | string>;
};

const SKIP_STATUS = new Set(['finished', 'canceled', 'cancelled', 'pending']);

function parseIsoDate(value: unknown): Date | null {
  if (!value) return null;
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) return null;
  return date;
}

function isPublicVisibility(raw: MeuBilhetePublicEventRaw): boolean {
  const visibility = raw.visibility;
  if (visibility == null) return true;
  const text = String(visibility).trim().toLowerCase();
  if (!text) return true;
  return text === 'public' || text === '0';
}

export function isMeuBilhetePublicListingEvent(raw: MeuBilhetePublicEventRaw): boolean {
  if (!isPublicVisibility(raw)) return false;
  const status = String(raw.status ?? '').trim().toLowerCase();
  if (status && SKIP_STATUS.has(status)) return false;
  return Boolean(raw.name?.trim() && raw.id != null);
}

function categoryNamesFromRaw(raw: MeuBilhetePublicEventRaw): string[] {
  const out: string[] = [];
  const cat = raw.eventCategory?.category;
  if (typeof cat === 'string' && cat.trim()) out.push(cat.trim());
  else if (cat && typeof cat === 'object' && 'name' in cat && cat.name) {
    out.push(String(cat.name).trim());
  }
  const sub = raw.eventCategory?.subcategory;
  if (typeof sub === 'string' && sub.trim()) out.push(sub.trim());
  else if (sub && typeof sub === 'object' && 'name' in sub && sub.name) {
    out.push(String(sub.name).trim());
  }
  return [...new Set(out.filter(Boolean))];
}

export function artistHintsFromMeuBilheteRaw(raw: MeuBilhetePublicEventRaw): string[] {
  const hints: string[] = [];
  for (const entry of raw.tags ?? []) {
    if (typeof entry === 'string') {
      if (entry.trim()) hints.push(entry.trim());
      continue;
    }
    const tag = typeof entry === 'object' && entry ? entry.tag?.trim() : '';
    if (tag) hints.push(tag);
  }
  const sub = raw.subname?.trim();
  if (sub) hints.push(sub);
  return hints;
}

function imageUrlFromRaw(raw: MeuBilhetePublicEventRaw): string | undefined {
  return (
    raw.imageWeb?.trim() ||
    raw.imagePDV?.trim() ||
    undefined
  );
}

function venueNameFromRaw(raw: MeuBilhetePublicEventRaw): string {
  const sub = raw.subname?.trim();
  if (sub) return sub;
  const address = raw.address?.trim();
  if (address) return address.split(',')[0]?.trim() || address;
  const city = raw.city?.trim();
  if (city) return city;
  return 'Local a confirmar';
}

export function parseMeuBilheteListingCardFromRaw(
  raw: MeuBilhetePublicEventRaw,
  siteOrigin: string
): MeuBilheteListingCard | null {
  if (!isMeuBilhetePublicListingEvent(raw)) return null;
  const slug = raw.slugs?.[0]?.trim().toLowerCase();
  const externalId = meuBilheteExternalIdFromEvent({ slug, id: raw.id });
  const title = formatEventTitle(String(raw.name || '').replace(/\s+/g, ' ').trim());
  if (!externalId || !title) return null;
  const sourceUrl = meuBilheteEventPublicUrl(siteOrigin, { slug, id: raw.id! });
  return {
    externalId,
    eventId: String(raw.id),
    slug,
    title,
    sourceUrl,
  };
}

export function normalizeMeuBilheteEventFromRaw(
  raw: MeuBilhetePublicEventRaw,
  siteOrigin: string,
  extras?: { priceMin?: number; priceText?: string; isFree?: boolean }
): MeuBilheteNormalizedEvent | null {
  const card = parseMeuBilheteListingCardFromRaw(raw, siteOrigin);
  if (!card) return null;

  const start = parseIsoDate(raw.startDate);
  if (!start) return null;
  const end = parseIsoDate(raw.endDate ?? undefined) ?? undefined;

  const stateUf = String(raw.uf || '').trim().toUpperCase();
  const cityName = String(raw.city || raw.state || '').trim();
  const geo = resolveMeuBilheteCitySlug({
    city: cityName || 'Desconhecido',
    stateUf,
  });

  const description = stripHtmlToText(String(raw.description || ''))
    .replace(/\s+/g, ' ')
    .trim();
  const ticketUrl = card.sourceUrl;
  const priceMin = extras?.priceMin;
  const priceText = extras?.priceText;
  const isFree = extras?.isFree === true;

  return {
    externalId: card.externalId,
    eventId: card.eventId,
    slug: card.slug,
    title: card.title,
    description,
    date: start,
    endDate: end,
    timeTbd: start.getHours() === 0 && start.getMinutes() === 0,
    municipalityName: geo.municipalityName,
    stateUf: geo.stateUf || stateUf,
    citySlug: geo.citySlug,
    venueName: venueNameFromRaw(raw),
    address: String(raw.address || '').trim() || geo.municipalityName,
    imageUrl: imageUrlFromRaw(raw),
    sourceUrl: card.sourceUrl,
    ticketUrl,
    priceMin,
    priceText,
    isFree,
    categoryNames: categoryNamesFromRaw(raw),
    artistHints: artistHintsFromMeuBilheteRaw(raw),
  };
}

export function parseMeuBilhetePublicListingPayload(
  payload: unknown,
  siteOrigin: string
): MeuBilheteListingCard[] {
  const list = Array.isArray(payload) ? payload : [];
  const cards: MeuBilheteListingCard[] = [];
  for (const row of list) {
    const card = parseMeuBilheteListingCardFromRaw(row as MeuBilhetePublicEventRaw, siteOrigin);
    if (card) cards.push(card);
  }
  return cards;
}