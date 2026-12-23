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

export type { NormalizeEventIngestOptions };

export function normalizeEventPayload(
  input: Record<string, unknown>,
  options?: NormalizeEventIngestOptions
): Record<string, unknown> {
  const doc = normalizeEventIngestPayload(input, options);
  ensureMunicipalityOnRecord(doc);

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

  try {
    const artists = normalizeEventArtistsFromValues(doc.artists, doc.artist, {
      venueName: typeof doc.venueName === 'string' ? doc.venueName : undefined,
      neighborhood: typeof doc.neighborhood === 'string' ? doc.neighborhood : undefined,
    });
    if (artists?.length) {
      doc.artists = artists;
    } else if ('artists' in doc) {
      delete doc.artists;
    }
  } catch {
    if ('artists' in doc) delete doc.artists;
  }

  return doc;
}