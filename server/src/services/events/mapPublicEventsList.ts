import { toAppEvent } from '../../mappers';
import { AppEvent } from '../../types';
import { filterEventsForPublicListing } from '../../utils/ephemeralEvents';
import {
  applyUserFlagsToEvent,
  getUserEngagementFlagsForEvents,
} from '../eventEngagement';

export async function mapPublicEventsList(
  rows: Record<string, unknown>[],
  userId: string | null
): Promise<AppEvent[]> {
  const events = rows.map((row) => toAppEvent(row));
  if (!userId) {
    return filterEventsForPublicListing(events);
  }

  const flagsByEventId = await getUserEngagementFlagsForEvents(
    events.map((event) => event.id),
    userId
  );

  const withFlags = events.map((event) =>
    applyUserFlagsToEvent(event, flagsByEventId.get(event.id) ?? {})
  );
  return filterEventsForPublicListing(withFlags);
}