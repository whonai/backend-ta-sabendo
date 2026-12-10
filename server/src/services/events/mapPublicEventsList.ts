import { toAppEvent } from '../../mappers';
import { AppEvent } from '../../types';
import { filterEventsForPublicListing } from '../../utils/ephemeralEvents';
import {
  applyUserFlagsToEvent,
  getUserEngagementFlagsForEvents,
} from '../eventEngagement';
import { slimAppEventForPublicList } from './publicEventsListPayload';

export async function mapPublicEventsList(
  rows: Record<string, unknown>[],
  userId: string | null
): Promise<AppEvent[]> {
  const events = rows.map((row) => toAppEvent(row));
  let listed: AppEvent[];
  if (!userId) {
    listed = filterEventsForPublicListing(events);
  } else {
    const flagsByEventId = await getUserEngagementFlagsForEvents(
      events.map((event) => event.id),
      userId
    );

    const withFlags = events.map((event) =>
      applyUserFlagsToEvent(event, flagsByEventId.get(event.id) ?? {})
    );
    listed = filterEventsForPublicListing(withFlags);
  }
  return listed.map(slimAppEventForPublicList);
}