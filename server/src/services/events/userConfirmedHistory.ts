import EventModel from '../../models/event';
import EventParticipationModel from '../../models/eventParticipation';
import type { AppEvent } from '../../types';
import {
  appEventFromConfirmedSnapshot,
  type ConfirmedEventSnapshot,
} from './confirmedEventSnapshot';

export type UserConfirmedHistoryResponse = {
  events: AppEvent[];
};

export async function listUserConfirmedHistoryEvents(userId: string): Promise<AppEvent[]> {
  const rows = await EventParticipationModel.find({
    userId,
    kind: 'going',
    confirmedSnapshot: { $exists: true, $ne: null },
  })
    .select('eventId confirmedSnapshot createdAt')
    .lean();

  if (rows.length === 0) return [];

  const eventIds = [...new Set(rows.map((r) => String(r.eventId)))];
  const existingRows = await EventModel.find({ id: { $in: eventIds } })
    .select('id')
    .lean();
  const existingIds = new Set(existingRows.map((r) => String(r.id)));

  const history: AppEvent[] = [];
  for (const row of rows) {
    const eventId = String(row.eventId);
    if (existingIds.has(eventId)) continue;

    const snapshot = row.confirmedSnapshot as ConfirmedEventSnapshot | undefined;
    if (!snapshot?.date) continue;

    history.push(
      appEventFromConfirmedSnapshot(
        eventId,
        {
          ...snapshot,
          title: snapshot.title?.trim() || 'Evento',
        },
        String(row.createdAt || '')
      )
    );
  }

  history.sort((a, b) => {
    const byDate = b.date.localeCompare(a.date);
    if (byDate !== 0) return byDate;
    return (b.startTime ?? '').localeCompare(a.startTime ?? '');
  });

  return history;
}