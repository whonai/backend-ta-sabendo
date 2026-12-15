import {
  normalizeEventIngestPayload,
  type NormalizeEventIngestOptions,
} from '@ta-rolando/motor-sympla';
import { ensureMunicipalityOnRecord } from '../geo/municipalityResolver';
import {
  sanitizeEventDescription,
  sanitizeEventTitle,
} from '../../utils/sanitizePublicEventText';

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

  return doc;
}