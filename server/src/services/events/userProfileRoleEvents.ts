import EventModel from '../../models/event';
import EventParticipationModel from '../../models/eventParticipation';
import { toAppEvent } from '../../mappers';
import type { AppEvent } from '../../types';
import { sanitizeEventAttendeesForApi } from '../../utils/ephemeralEvents';
import {
  applyUserFlagsToEvent,
  getUserEngagementFlagsForEvents,
} from '../eventEngagement';
import { PUBLIC_EVENTS_LIST_SELECT } from './publicEventsListFields';
import { slimAppEventForPublicList } from './publicEventsListPayload';

const PROFILE_ROLE_PARTICIPATION_KINDS = ['going', 'interested'] as const;

/** Mantém eventos em que o usuário ainda tem “Tô dentro” ou “Tenho interesse”. */
export function filterEventsForUserProfileRoles(events: AppEvent[]): AppEvent[] {
  return events.filter(
    (event) => Boolean(event.hasUserRsvpGoing) || Boolean(event.hasUserRsvpInterested)
  );
}

async function mapUserProfileRoleEventRows(
  rows: Record<string, unknown>[],
  userId: string
): Promise<AppEvent[]> {
  const events = rows.map((row) => toAppEvent(row));
  const flagsByEventId = await getUserEngagementFlagsForEvents(
    events.map((event) => event.id),
    userId
  );

  const withFlags = events.map((event) =>
    applyUserFlagsToEvent(event, flagsByEventId.get(event.id) ?? {})
  );

  return filterEventsForUserProfileRoles(withFlags)
    .map(slimAppEventForPublicList)
    .map(sanitizeEventAttendeesForApi);
}

/** Eventos com RSVP do usuário em qualquer cidade — sem filtro de município. */
export async function listUserProfileRoleEvents(userId: string): Promise<AppEvent[]> {
  const participations = await EventParticipationModel.find({
    userId,
    kind: { $in: PROFILE_ROLE_PARTICIPATION_KINDS },
  })
    .select('eventId')
    .lean();

  const eventIds = [
    ...new Set(participations.map((row) => String(row.eventId)).filter(Boolean)),
  ];
  if (eventIds.length === 0) return [];

  const rows = await EventModel.find({ id: { $in: eventIds } })
    .select(PUBLIC_EVENTS_LIST_SELECT)
    .sort({ date: 1, startTime: 1, startDate: 1, id: 1 })
    .lean();

  return mapUserProfileRoleEventRows(rows as Record<string, unknown>[], userId);
}