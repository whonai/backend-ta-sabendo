import {
  bahiaYmdHmToStartDate,
  computeExpiresAtFromStart,
  extractCitySlugFromAddressOrText,
  legacyUnsetPayload,
  municipalityToCitySlug,
} from '../../utils/eventsIngestSchedule';
import { isValidYmd, normalizeHm } from '../../utils/eventSchedule';
import type { GeoPrecision } from '../geo/ingestGeoValidation';
import { normalizeEventArtistsFromValues } from '../../utils/normalizeEventArtists';

export type BuildInstagramIngestDocInput = {
  id: string;
  externalId: string;
  title: string;
  description?: string;
  artists?: string[];
  dateYmd: string;
  startTimeHm: string;
  endTimeHm?: string;
  venueName: string;
  address: string;
  neighborhood: string;
  lat: number;
  lng: number;
  geoPrecision?: GeoPrecision;
  priceStr: string;
  imageUrl: string;
  externalLink: string;
  status?: string;
  citySlugHint?: string | null;
  municipalityName?: string | null;
  municipalityUf?: string | null;
  nowIso?: string;
};

export function resolveInstagramCitySlug(input: BuildInstagramIngestDocInput): string {
  const hint = (input.citySlugHint || '').trim();
  if (hint) return hint;
  const fromAddress = extractCitySlugFromAddressOrText(input.address);
  if (fromAddress) return fromAddress;
  const name = (input.municipalityName || '').trim();
  const uf = (input.municipalityUf || '').trim();
  if (name && uf) return municipalityToCitySlug(name, uf);
  return 'feira-de-santana-ba';
}

export function buildInstagramEventsCollectionDoc(
  input: BuildInstagramIngestDocInput
): Record<string, unknown> {
  const dateYmd = isValidYmd(input.dateYmd) ? input.dateYmd : '';
  const startTime = input.startTimeHm ? normalizeHm(input.startTimeHm) : '20:00';
  const startDate =
    dateYmd.length > 0
      ? bahiaYmdHmToStartDate(dateYmd, startTime)
      : new Date(input.nowIso || new Date().toISOString());

  let expiresAt = computeExpiresAtFromStart(startDate);
  if (input.endTimeHm && dateYmd) {
    const end = bahiaYmdHmToStartDate(dateYmd, normalizeHm(input.endTimeHm));
    if (end.getTime() > startDate.getTime()) {
      expiresAt = end;
    }
  }

  const isFree = /^gr[aá]tis$/i.test(input.priceStr.trim()) || input.priceStr.trim() === '';

  const lat = input.lat;
  const lng = input.lng;
  const hasGeo = Number.isFinite(lat) && Number.isFinite(lng);

  const nowIso = input.nowIso || new Date().toISOString();
  const artists = normalizeEventArtistsFromValues(input.artists);

  return {
    id: input.id,
    externalId: input.externalId,
    source: 'instagram',
    title: input.title,
    ...(input.description?.trim() ? { description: input.description.trim().slice(0, 4000) } : {}),
    ...(artists ? { artists } : {}),
    category: 'shows',
    startDate,
    expiresAt,
    venueName: input.venueName,
    neighborhood: input.neighborhood,
    address: input.address,
    citySlug: resolveInstagramCitySlug(input),
    ...(hasGeo
      ? {
          location: { type: 'Point', coordinates: [lng, lat] },
          coordinates: { lat, lng },
        }
      : {}),
    ...(hasGeo && input.geoPrecision ? { geoPrecision: input.geoPrecision } : {}),
    price: input.priceStr || (isFree ? 'Gratuito' : undefined),
    isFree,
    imageUrl: input.imageUrl,
    externalLink: input.externalLink,
    status: input.status || 'pending',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export function instagramIngestMongoUpdate(
  doc: Record<string, unknown>
): { $set: Record<string, unknown>; $unset: Record<string, ''> } {
  const unset = legacyUnsetPayload();
  for (const key of Object.keys(doc)) {
    if (key in unset) {
      delete unset[key];
    }
  }
  return {
    $set: doc,
    $unset: unset,
  };
}

/** Prioriza texto do flyer/OCR; legenda só se OCR estiver vazio ou muito curto. */
export function flyerPrimaryExtractionText(ocrText: string, captionHint?: string): string {
  const ocr = (ocrText || '').trim();
  const caption = (captionHint || '').trim();
  if (ocr.length >= 12) return ocr;
  if (!caption) return ocr;
  if (!ocr) return caption;
  return ocr;
}

export function storeOcrTextForReview(ocrText: string, captionHint?: string): string {
  const ocr = (ocrText || '').trim();
  const caption = (captionHint || '').trim();
  if (!caption) return ocr;
  if (!ocr) return caption;
  if (ocr.includes(caption) || caption.includes(ocr)) return ocr;
  return `${ocr}\n\n--- legenda ---\n\n${caption}`;
}

export function instagramExternalIdFromMediaId(mediaId: string): string {
  const base = mediaId.includes('__') ? mediaId.split('__')[0]! : mediaId;
  return base.trim();
}