import { legacyUnsetPayload } from '../../utils/eventsIngestSchedule';

export function legacyUnsetForMeuBilhete(): Record<string, ''> {
  const unset = legacyUnsetPayload();
  delete unset.date;
  delete unset.startTime;
  return unset;
}