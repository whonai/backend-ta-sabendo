import {
  normalizeEventIngestPayload,
  type NormalizeEventIngestOptions,
} from '@ta-rolando/motor-sympla';
import { ensureMunicipalityOnRecord } from '../geo/municipalityResolver';
import {
  sanitizeEventAddress,
  sanitizeEventDescription,
  sanitizeEventNeighborhood,
  sanitizeEventTitle,
  sanitizeEventVenueName,
} from '../../utils/sanitizePublicEventText';
import { normalizeEventArtistsFromValues } from '../../utils/normalizeEventArtists';
import type { EventNormalizationCorrection } from '../../utils/eventNormalizationAudit';
import { remediateGluedEventDraftFields } from './remediateGluedEventDraftFields';

export type { NormalizeEventIngestOptions };

export type NormalizeEventPayloadOptions = NormalizeEventIngestOptions & {
  corrections?: EventNormalizationCorrection[];
};

export function normalizeEventPayload(
  input: Record<string, unknown>,
  options?: NormalizeEventPayloadOptions
): Record<string, unknown> {
  const corrections = options?.corrections;
  const doc = normalizeEventIngestPayload(input, options);
  ensureMunicipalityOnRecord(doc);

  remediateGluedEventDraftFields(doc, corrections ?? []);

  if (typeof doc.municipalityName === 'string' && doc.municipalityName.trim()) {
    const before = doc.municipalityName;
    doc.municipalityName = sanitizeEventVenueName(doc.municipalityName);
    if (corrections && before !== doc.municipalityName) {
      corrections.push({ field: 'municipalityName', action: 'fixed', detail: 'capitalization' });
    }
  }
  if (typeof doc.municipalityUf === 'string' && doc.municipalityUf.trim()) {
    doc.municipalityUf = doc.municipalityUf.trim().toUpperCase().slice(0, 2);
  }

  if (typeof doc.title === 'string' && doc.title.trim()) {
    const title = sanitizeEventTitle(doc.title);
    doc.title = title;
    if (typeof doc.description === 'string') {
      doc.description = sanitizeEventDescription(doc.description, title);
    }
  }

  if (typeof doc.venueName === 'string' && doc.venueName.trim()) {
    doc.venueName = sanitizeEventVenueName(doc.venueName);
  }
  if (typeof doc.address === 'string' && doc.address.trim()) {
    doc.address = sanitizeEventAddress(doc.address);
  }
  if (typeof doc.neighborhood === 'string' && doc.neighborhood.trim()) {
    doc.neighborhood = sanitizeEventNeighborhood(doc.neighborhood);
  }

  const artistsBefore = Array.isArray(doc.artists) ? [...doc.artists] : undefined;
  try {
    const artists = normalizeEventArtistsFromValues(doc.artists, doc.artist, {
      venueName: typeof doc.venueName === 'string' ? doc.venueName : undefined,
      neighborhood: typeof doc.neighborhood === 'string' ? doc.neighborhood : undefined,
    });
    if (artists?.length) {
      doc.artists = artists;
    } else {
      if ('artists' in doc) delete doc.artists;
      if (corrections && artistsBefore?.length) {
        corrections.push({ field: 'artists', action: 'discarded', detail: 'failed_quality_filter' });
      }
    }
  } catch {
    if ('artists' in doc) delete doc.artists;
    corrections?.push({ field: 'artists', action: 'discarded', detail: 'normalize_error' });
  }

  if (typeof doc.imageUrl === 'string') {
    const img = doc.imageUrl.trim();
    const isHeavyBase64 = /^data:image\//i.test(img) && img.length > 180_000;
    const isInstaAvatarOrTempCdn =
      /t51\.2885-19/i.test(img) || /cdninstagram\.com|fbcdn\.net/i.test(img);

    if (!img || isHeavyBase64 || isInstaAvatarOrTempCdn) {
      delete doc.imageUrl;
      if (corrections) {
        corrections.push({
          field: 'imageUrl',
          action: 'discarded',
          detail: isHeavyBase64 ? 'heavy_base64_blocked' : 'instagram_cdn_blocked',
        });
      }
    }
  }


  if (
    typeof doc.municipalityName === 'string' &&
    doc.municipalityName.trim() &&
    typeof doc.municipalityUf === 'string' &&
    doc.municipalityUf.trim()
  ) {
    const slug = `${doc.municipalityName}-${doc.municipalityUf}`
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    if (slug) {
      doc.citySlug = slug;
    }
  }

  return doc;
}
