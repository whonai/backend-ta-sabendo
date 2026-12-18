import { TICKETMAKER_SOURCE } from './ticketmakerConstants';
import type { TicketmakerIngestErrorRecord } from './types';

export function logTicketmakerIngestError(
  partial: Omit<TicketmakerIngestErrorRecord, 'source' | 'at'>
): void {
  const record: TicketmakerIngestErrorRecord = {
    source: TICKETMAKER_SOURCE,
    at: new Date().toISOString(),
    ...partial,
  };
  console.warn(`[collect:ticketmaker] quarantine ${JSON.stringify(record)}`);
}