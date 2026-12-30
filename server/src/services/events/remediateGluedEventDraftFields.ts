import { detachGluedMetadataFromRawTitle } from '../../utils/detachGluedEventTitleMetadata';
import type { EventNormalizationCorrection } from '../../utils/eventNormalizationAudit';
import { normalizeEventPriceLabel } from './eventPriceLabel';

const GENERIC_PRICE_LABELS = new Set(
  ['', 'ingressos', 'ingresso', 'a confirmar', '—', '-'].map((s) => s.toLowerCase())
);

const PAID_EVIDENCE_REGEX =
  /\b(ingressos?|lotes?|sympla|ingresse|bilheteria\s*digital|shotgun|ticketmaker|meia[-\s]?entrada|inteira|garanta\s+seu|compre\s+agora)\b|r\$\s*\d+/i;

const FREE_PRICE_REGEX = /^(gratuito|gr[aá]tis|0800|free|entrada\s+franca)$/i;

function isGenericStoredPrice(price: string): boolean {
  const key = price.trim().toLowerCase();
  return GENERIC_PRICE_LABELS.has(key);
}

/** Limpa artefatos de OCR (prefixos grudados como IXCentro, Reveillon sem acento, Cidade/UF). */
export function cleanEventOcrText(text: string): string {
  return text
    .replace(/\b(IX|IV|VI|II|III)([A-ZÁÉÍÓÚÂÊÔÃÕÇ][a-záéíóúâêôãõç]{2,})/g, '$2')
    .replace(/\b([Rr])eveillon\b/g, '$1éveillon')
    .replace(/\b([A-Za-zÀ-ÿ\s]{3,35})\/([A-Z]{2})\b/g, '$1 - $2')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** Aplica metadados desgrudados do título e saneamento de OCR/preço no draft. */
export function remediateGluedEventDraftFields(
  doc: Record<string, unknown>,
  corrections: EventNormalizationCorrection[]
): void {
  const rawTitle = String(doc.title || '').trim();
  if (!rawTitle) return;

  const detached = detachGluedMetadataFromRawTitle(rawTitle);
  const baseTitle = detached.headline || rawTitle;
  const cleanedTitle = cleanEventOcrText(baseTitle);

  if (cleanedTitle && cleanedTitle !== rawTitle) {
    doc.title = cleanedTitle;
    corrections.push({ field: 'title', action: 'fixed', detail: 'detached_and_ocr_cleaned' });
  }

  const venue = String(doc.venueName || '').trim();
  if (!venue && detached.venueHint) {
    doc.venueName = cleanEventOcrText(detached.venueHint);
    corrections.push({ field: 'venueName', action: 'fixed', detail: 'from_title' });
  } else if (venue) {
    const cleanedVenue = cleanEventOcrText(venue);
    if (cleanedVenue !== venue) {
      doc.venueName = cleanedVenue;
      corrections.push({ field: 'venueName', action: 'fixed', detail: 'ocr_cleaned' });
    }
  }

  const address = String(doc.address || '').trim();
  if (address) {
    const cleanedAddress = cleanEventOcrText(address);
    if (cleanedAddress !== address) {
      doc.address = cleanedAddress;
      corrections.push({ field: 'address', action: 'fixed', detail: 'ocr_cleaned' });
    }
  }

  if (detached.priceLabel) {
    const price = String(doc.price || '').trim();
    if (!price || isGenericStoredPrice(price)) {
      doc.price = normalizeEventPriceLabel(detached.priceLabel);
      corrections.push({ field: 'price', action: 'fixed', detail: 'from_title' });
    }
  }

  // Evita marcar como gratuito automaticamente quando o texto indica venda de ingresso
  const currentPrice = String(doc.price || '').trim();
  const markedFree = doc.isFree === true || FREE_PRICE_REGEX.test(currentPrice);
  const fullContext = `${String(doc.title || '')} ${String(doc.description || '')}`;

  if (markedFree && PAID_EVIDENCE_REGEX.test(fullContext) && doc.manualOverride !== true) {
    doc.isFree = false;
    if (FREE_PRICE_REGEX.test(currentPrice)) {
      doc.price = 'A confirmar';
    }
    const reasons = Array.isArray(doc.pendingReasons) ? [...doc.pendingReasons] : [];
    if (!reasons.includes('price_conflict_paid_keywords')) {
      reasons.push('price_conflict_paid_keywords');
    }
    doc.pendingReasons = reasons;
    if (doc.status === 'published' && doc.autoPublished === true) {
      doc.status = 'pending';
    }
    corrections.push({
      field: 'price',
      action: 'fixed',
      detail: 'prevented_false_free_sent_to_review',
    });
  }

  if (detached.scheduleSnippet) {
    corrections.push({
      field: 'title_schedule',
      action: 'discarded',
      detail: detached.scheduleSnippet.slice(0, 80),
    });
  }

  for (const genre of detached.genreTags) {
    corrections.push({ field: 'title_genre', action: 'discarded', detail: genre.slice(0, 48) });
  }
}
