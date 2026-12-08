import { legacyUnsetPayload } from '../../utils/eventsIngestSchedule';

/** Mesmo unset da ingestão Sympla/IG, exceto `date`/`startTime` (índices de listagem pública). */
export function legacyUnsetForApiFootball(): Record<string, ''> {
  const unset = legacyUnsetPayload();
  delete unset.date;
  delete unset.startTime;
  return unset;
}