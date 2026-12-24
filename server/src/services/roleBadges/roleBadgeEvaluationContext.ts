import EventModel from '../../models/event';
import EventParticipationModel from '../../models/eventParticipation';
import UserModel from '../../models/user';
import type { ConfirmedEventSnapshot } from '../events/confirmedEventSnapshot';
import { normalizeNeighborhoodLabel } from './roleBadgeTextRules';

export type RoleBadgeEventRecord = {
  eventId: string;
  neighborhood: string;
  startTime: string;
  price: string;
  title: string;
  description: string;
};

export type RoleBadgeEvaluationContext = {
  userId: string;
  userNeighborhoodNormalized: string;
  goingEvents: RoleBadgeEventRecord[];
  interestedEvents: RoleBadgeEventRecord[];
};

const ROLE_BADGE_EVENT_DB_SELECT = [
  'id',
  'neighborhood',
  'startTime',
  'price',
  'title',
  'description',
].join(' ');

function eventRecordFromDbRow(
  eventId: string,
  row: Record<string, unknown> | null | undefined
): RoleBadgeEventRecord | null {
  if (!row) return null;
  return {
    eventId,
    neighborhood: String(row.neighborhood ?? ''),
    startTime: String(row.startTime ?? ''),
    price: String(row.price ?? ''),
    title: String(row.title ?? ''),
    description: String(row.description ?? ''),
  };
}

function eventRecordFromSnapshot(
  eventId: string,
  snapshot: ConfirmedEventSnapshot
): RoleBadgeEventRecord {
  return {
    eventId,
    neighborhood: '',
    startTime: String(snapshot.startTime ?? ''),
    price: '',
    title: String(snapshot.title ?? ''),
    description: '',
  };
}

export async function loadRoleBadgeEvaluationContext(
  userId: string
): Promise<RoleBadgeEvaluationContext> {
  const [userRow, participationRows] = await Promise.all([
    UserModel.findOne({ id: userId }).select('neighborhood').lean(),
    EventParticipationModel.find({
      userId,
      kind: { $in: ['going', 'interested'] },
    })
      .select('eventId kind confirmedSnapshot')
      .lean(),
  ]);

  const userNeighborhoodRaw = (userRow as { neighborhood?: string } | null)?.neighborhood;
  const userNeighborhoodNormalized = normalizeNeighborhoodLabel(userNeighborhoodRaw);

  const goingByEventId = new Map<string, RoleBadgeEventRecord>();
  const interestedByEventId = new Map<string, RoleBadgeEventRecord>();
  const eventIds = new Set<string>();

  for (const row of participationRows) {
    const eventId = String(row.eventId);
    if (!eventId) continue;
    eventIds.add(eventId);
    const kind = String(row.kind);
    const snapshot = row.confirmedSnapshot as ConfirmedEventSnapshot | undefined;
    const fallback =
      kind === 'going' && snapshot
        ? eventRecordFromSnapshot(eventId, snapshot)
        : null;

    if (kind === 'going') {
      goingByEventId.set(eventId, fallback ?? { eventId, neighborhood: '', startTime: '', price: '', title: '', description: '' });
    } else if (kind === 'interested') {
      interestedByEventId.set(eventId, fallback ?? { eventId, neighborhood: '', startTime: '', price: '', title: '', description: '' });
    }
  }

  if (eventIds.size > 0) {
    const dbRows = await EventModel.find({ id: { $in: [...eventIds] } })
      .select(ROLE_BADGE_EVENT_DB_SELECT)
      .lean();

    for (const raw of dbRows) {
      const eventId = String(raw.id);
      const record = eventRecordFromDbRow(eventId, raw as Record<string, unknown>);
      if (!record) continue;
      if (goingByEventId.has(eventId)) goingByEventId.set(eventId, record);
      if (interestedByEventId.has(eventId)) interestedByEventId.set(eventId, record);
    }
  }

  return {
    userId,
    userNeighborhoodNormalized,
    goingEvents: [...goingByEventId.values()],
    interestedEvents: [...interestedByEventId.values()],
  };
}