import { detachGluedMetadataFromRawTitle } from '../../utils/detachGluedEventTitleMetadata';
import type { EventNormalizationCorrection } from '../../utils/eventNormalizationAudit';
import { normalizeEventPriceLabel } from './eventPriceLabel';

const GENERIC_PRICE_LABELS = new Set(
  ['', 'ingressos', 'ingresso', 'a confirmar', '—', '-'].map((s) => s.toLowerCase())
);

function isGenericStoredPrice(price: string): boolean {
  const key = price.trim().toLowerCase();
  return GENERIC_PRICE_LABELS.has(key);
}

/** Aplica metadados desgrudados do título no draft (Shotgun e similares). */
export function remediateGluedEventDraftFields(
  doc: Record<string, unknown>,
  corrections: EventNormalizationCorrection[]
): void {
  const rawTitle = String(doc.title || '').trim();
  if (!rawTitle) return;

  const detached = detachGluedMetadataFromRawTitle(rawTitle);
  if (detached.headline && detached.headline !== rawTitle) {
    doc.title = detached.headline;
    corrections.push({ field: 'title', action: 'fixed', detail: 'detached_glued_segments' });
  }

  const venue = String(doc.venueName || '').trim();
  if (!venue && detached.venueHint) {
    doc.venueName = detached.venueHint;
    corrections.push({ field: 'venueName', action: 'fixed', detail: 'from_title' });
  }

  if (detached.priceLabel) {
    const price = String(doc.price || '').trim();
    if (!price || isGenericStoredPrice(price)) {
      doc.price = normalizeEventPriceLabel(detached.priceLabel);
      corrections.push({ field: 'price', action: 'fixed', detail: 'from_title' });
    }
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