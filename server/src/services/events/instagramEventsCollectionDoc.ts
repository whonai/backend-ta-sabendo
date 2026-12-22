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

/** Separa a legenda anexada ao OCR salvo para revisão, sem misturar no texto do cartaz. */
export const OCR_REVIEW_CAPTION_MARKER = '--- legenda ---';

/**
 * Mantém o OCR como corpo principal e anexa a legenda quando ela traz texto
 * que ainda não está no cartaz (data, horário, local, endereço, preço).
 */
export function flyerPrimaryExtractionText(ocrText: string, captionHint?: string): string {
  const ocr = (ocrText || '').trim();
  const caption = (captionHint || '').trim();
  if (!caption) return ocr;
  if (!ocr) return caption;
  if (ocr.includes(OCR_REVIEW_CAPTION_MARKER)) return ocr;
  if (ocr.includes(caption) || caption.includes(ocr)) return ocr;
  return `${ocr}\n\n${OCR_REVIEW_CAPTION_MARKER}\n\n${caption}`;
}

export function storeOcrTextForReview(ocrText: string, captionHint?: string): string {
  const ocr = (ocrText || '').trim();
  const caption = (captionHint || '').trim();
  if (!caption) return ocr;
  if (!ocr) return caption;
  if (ocr.includes(OCR_REVIEW_CAPTION_MARKER)) return ocr;
  if (ocr.includes(caption) || caption.includes(ocr)) return ocr;
  return `${ocr}\n\n${OCR_REVIEW_CAPTION_MARKER}\n\n${caption}`;
}

/** Sufixos Apify de carrossel/sidecar — chave de idempotência deve incluir o slide. */
export function isInstagramCarouselSlideMediaId(mediaId: string): boolean {
  const id = mediaId.trim();
  return (
    id.includes('__slide_') || id.includes('__img_') || id.includes('__row_')
  );
}

/**
 * Id externo estável para eventos IG (shortcode/parent ou slide completo).
 * Carrossel: preserva `parent__slide_*` para slides 2…N não colidirem com o slide 1.
 */
export function instagramExternalIdFromMediaId(mediaId: string): string {
  const trimmed = mediaId.trim();
  if (!trimmed) return '';
  if (isInstagramCarouselSlideMediaId(trimmed)) {
    return trimmed;
  }
  const base = trimmed.includes('__') ? trimmed.split('__')[0]! : trimmed;
  return base.trim();
}

/** Vários eventos no mesmo slide/imagem: sufixo `__0`, `__1`, … após a chave do slide. */
export function instagramIngestExternalId(
  mediaId: string,
  rowIndex?: number,
  totalRows?: number
): string {
  const base = instagramExternalIdFromMediaId(mediaId);
  if (totalRows != null && totalRows > 1 && rowIndex != null) {
    return `${base}__${rowIndex}`;
  }
  return base;
}