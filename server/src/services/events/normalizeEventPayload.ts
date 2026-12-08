import {
  normalizeEventIngestPayload,
  type NormalizeEventIngestOptions,
} from '@ta-rolando/motor-sympla';
import { ensureMunicipalityOnRecord } from '../geo/municipalityResolver';

export type { NormalizeEventIngestOptions };

export function normalizeEventPayload(
  input: Record<string, unknown>,
  options?: NormalizeEventIngestOptions
): Record<string, unknown> {
  const doc = normalizeEventIngestPayload(input, options);
  ensureMunicipalityOnRecord(doc);
  return doc;
}