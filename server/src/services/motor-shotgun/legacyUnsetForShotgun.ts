import { legacyUnsetPayload } from '../../utils/eventsIngestSchedule';

/** Mesmo unset da ingestão Sympla/IG, exceto `date`/`startTime` (listagem pública). */
export function legacyUnsetForShotgun(): Record<string, ''> {
  const unset = legacyUnsetPayload();
  delete unset.date;
  delete unset.startTime;
  return unset;
}