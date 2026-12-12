import { v4 as uuidv4 } from 'uuid';
import EventModel from '../models/event';
import EventParticipationModel, { ParticipationKind } from '../models/eventParticipation';
import { AppEvent, EventStatus } from '../types';
import {
  countFieldForParticipationKind,
  engagementCountsFromDoc,
} from './eventEngagementCounters';
import { invalidatePublicEventsListCache } from './events/publicEventsListCache';
import {
  buildConfirmedEventSnapshotFromRaw,
  SNAPSHOT_EVENT_SELECT,
} from './events/confirmedEventSnapshot';

export type EngagementCounts = {
  confirmationsCount: number;
  goingCount: number;
  interestedCount: number;
  currentAttendees: number;
  disputesCount: number;
};

export type UserEngagementFlags = {
  hasUserConfirmed?: boolean;
  hasUserRsvpGoing?: boolean;
  hasUserRsvpInterested?: boolean;
  hasUserCheckedIn?: boolean;
};

export type ParticipationToggleResult = {
  active: boolean;
  counts: EngagementCounts;
};

/** Curadoria e publicação — não derivar de contadores de participação. */
const ENGAGEMENT_IMMUNE_EVENT_STATUSES = new Set<EventStatus>([
  'pending',
  'rejected',
  'published',
]);

/** Motores / legado — permanecem fora da derivação por engajamento. */
const ENGAGEMENT_IMMUNE_RAW_STATUSES = new Set(['pending_location', 'filtered_out']);

/** Deriva status público por participação; imune para fila de curadoria e publicados. */
export function deriveEventStatusFromEngagement(
  event: AppEvent,
  counts: EngagementCounts
): EventStatus {
  const rawStatus = String(event.status || '').trim();
  if (ENGAGEMENT_IMMUNE_EVENT_STATUSES.has(event.status)) {
    return event.status;
  }
  if (ENGAGEMENT_IMMUNE_RAW_STATUSES.has(rawStatus)) {
    return event.status;
  }
  if (counts.disputesCount >= 3) return 'disputed';
  if (event.status === 'closed') return 'closed';
  if (counts.confirmationsCount >= 15) return 'high_confidence';
  if (counts.confirmationsCount >= 1) {
    return 'confirmed';
  }
  return 'unconfirmed';
}

function deriveReliabilityScore(counts: EngagementCounts, base = 50): number {
  const score =
    base +
    counts.confirmationsCount * 3 +
    counts.goingCount * 1 +
    counts.currentAttendees * 2 -
    counts.disputesCount * 10;
  return Math.max(0, Math.min(99, Math.round(score)));
}

export async function countEngagement(eventId: string): Promise<EngagementCounts> {
  const grouped = await EventParticipationModel.aggregate<{ _id: ParticipationKind; n: number }>([
    { $match: { eventId } },
    { $group: { _id: '$kind', n: { $sum: 1 } } },
  ]);

  const counts: EngagementCounts = {
    confirmationsCount: 0,
    goingCount: 0,
    interestedCount: 0,
    currentAttendees: 0,
    disputesCount: 0,
  };

  for (const row of grouped) {
    const kind = row._id;
    const n = row.n ?? 0;
    if (kind === 'confirm') counts.confirmationsCount = n;
    else if (kind === 'going') counts.goingCount = n;
    else if (kind === 'interested') counts.interestedCount = n;
    else if (kind === 'check_in') counts.currentAttendees = n;
    else if (kind === 'dispute') counts.disputesCount = n;
  }

  return counts;
}

function flagsFromParticipationKinds(kinds: Set<ParticipationKind>): UserEngagementFlags {
  return {
    hasUserConfirmed: kinds.has('confirm'),
    hasUserRsvpGoing: kinds.has('going'),
    hasUserRsvpInterested: kinds.has('interested'),
    hasUserCheckedIn: kinds.has('check_in'),
  };
}

export async function getUserEngagementFlags(
  eventId: string,
  userId: string | null
): Promise<UserEngagementFlags> {
  if (!userId) return {};
  const rows = await EventParticipationModel.find({ eventId, userId }).lean();
  const kinds = new Set(rows.map((r) => r.kind as ParticipationKind));
  return flagsFromParticipationKinds(kinds);
}

export async function getUserEngagementFlagsForEvents(
  eventIds: string[],
  userId: string | null
): Promise<Map<string, UserEngagementFlags>> {
  const flagsByEventId = new Map<string, UserEngagementFlags>();
  if (!userId || eventIds.length === 0) return flagsByEventId;

  const rows = await EventParticipationModel.find({
    eventId: { $in: eventIds },
    userId,
  })
    .select('eventId kind')
    .lean();

  const kindsByEventId = new Map<string, Set<ParticipationKind>>();
  for (const id of eventIds) {
    kindsByEventId.set(id, new Set());
  }
  for (const row of rows) {
    const eventId = String(row.eventId);
    const kinds = kindsByEventId.get(eventId) ?? new Set<ParticipationKind>();
    kinds.add(row.kind as ParticipationKind);
    kindsByEventId.set(eventId, kinds);
  }

  for (const [eventId, kinds] of kindsByEventId) {
    flagsByEventId.set(eventId, flagsFromParticipationKinds(kinds));
  }
  return flagsByEventId;
}

/** Recalcula contadores no documento do evento a partir de participações reais. */
export async function syncEventEngagementToDocument(eventId: string): Promise<AppEvent | null> {
  const raw = await EventModel.findOne({ id: eventId }).lean();
  if (!raw) return null;

  const counts = await countEngagement(eventId);
  const rawEvent = raw as unknown as AppEvent;
  const base = Number(rawEvent.reliabilityScore) || 50;
  const status = deriveEventStatusFromEngagement(rawEvent, counts);
  const reliabilityScore = deriveReliabilityScore(counts, Math.min(base, 55));

  await EventModel.updateOne(
    { id: eventId },
    {
      $set: {
        ...counts,
        status,
        reliabilityScore,
        updatedAt: new Date().toISOString(),
      },
    }
  );

  const updated = await EventModel.findOne({ id: eventId }).lean();
  return updated as AppEvent | null;
}

const TOGGLE_KINDS: ParticipationKind[] = ['going', 'interested'];

const ENGAGEMENT_COUNT_FIELDS =
  'confirmationsCount goingCount interestedCount currentAttendees disputesCount';

async function loadEngagementCounts(eventId: string): Promise<EngagementCounts> {
  const raw = await EventModel.findOne({ id: eventId })
    .select(ENGAGEMENT_COUNT_FIELDS)
    .lean();
  return engagementCountsFromDoc(raw as Record<string, unknown> | null);
}

async function applyAtomicEngagementDelta(
  eventId: string,
  kind: ParticipationKind,
  delta: 1 | -1
): Promise<void> {
  const field = countFieldForParticipationKind(kind);
  const now = new Date().toISOString();

  if (delta > 0) {
    await EventModel.updateOne({ id: eventId }, { $inc: { [field]: 1 }, $set: { updatedAt: now } });
  } else {
    await EventModel.updateOne({ id: eventId }, { $inc: { [field]: -1 }, $set: { updatedAt: now } });
    await EventModel.updateOne(
      { id: eventId, [field]: { $lt: 0 } },
      { $set: { [field]: 0, updatedAt: now } }
    );
  }

  if (kind === 'confirm' || kind === 'dispute') {
    await refreshEventStatusFromDenormalizedCounts(eventId);
  } else if (kind === 'going') {
    await EventModel.updateOne({ id: eventId }, { $inc: { reliabilityScore: delta } });
    await EventModel.updateOne(
      { id: eventId, reliabilityScore: { $lt: 0 } },
      { $set: { reliabilityScore: 0 } }
    );
    await EventModel.updateOne(
      { id: eventId, reliabilityScore: { $gt: 99 } },
      { $set: { reliabilityScore: 99 } }
    );
  }
}

async function refreshEventStatusFromDenormalizedCounts(eventId: string): Promise<void> {
  const raw = await EventModel.findOne({ id: eventId }).lean();
  if (!raw) return;

  const rawEvent = raw as unknown as AppEvent;
  const counts = engagementCountsFromDoc(raw as Record<string, unknown>);
  const base = Number(rawEvent.reliabilityScore) || 50;
  const status = deriveEventStatusFromEngagement(rawEvent, counts);
  const reliabilityScore = deriveReliabilityScore(counts, Math.min(base, 55));
  const now = new Date().toISOString();

  await EventModel.updateOne(
    { id: eventId },
    { $set: { status, reliabilityScore, updatedAt: now } }
  );
}

export async function setParticipation(
  eventId: string,
  userId: string,
  kind: ParticipationKind,
  active: boolean
): Promise<ParticipationToggleResult> {
  const filter = { eventId, userId, kind };
  let changed = false;

  if (active) {
    const existing = await EventParticipationModel.findOne(filter).select('_id').lean();
    if (!existing) {
      try {
        const participationDoc: Record<string, unknown> = {
          id: uuidv4(),
          eventId,
          userId,
          kind,
          createdAt: new Date().toISOString(),
        };
        if (kind === 'going') {
          const rawEvent = await EventModel.findOne({ id: eventId }).select(SNAPSHOT_EVENT_SELECT).lean();
          if (rawEvent) {
            participationDoc.confirmedSnapshot = buildConfirmedEventSnapshotFromRaw(
              rawEvent as Record<string, unknown>
            );
          }
        }
        await EventParticipationModel.create(participationDoc);
        changed = true;
      } catch (err: unknown) {
        const code = (err as { code?: number })?.code;
        if (code !== 11000) throw err;
      }
    }
  } else {
    const result = await EventParticipationModel.deleteOne(filter);
    changed = result.deletedCount > 0;
  }

  if (changed) {
    await applyAtomicEngagementDelta(eventId, kind, active ? 1 : -1);
    invalidatePublicEventsListCache();
  }

  return { active, counts: await loadEngagementCounts(eventId) };
}

/** Confirm / check-in / dispute: uma vez por usuário (não toggle). */
export async function addParticipationOnce(
  eventId: string,
  userId: string,
  kind: ParticipationKind
): Promise<{ added: boolean; counts: EngagementCounts }> {
  const before = await EventParticipationModel.findOne({ eventId, userId, kind })
    .select('_id')
    .lean();
  const { counts } = await setParticipation(eventId, userId, kind, true);
  return { added: !before, counts };
}

export async function toggleParticipation(
  eventId: string,
  userId: string,
  kind: 'going' | 'interested'
): Promise<ParticipationToggleResult> {
  if (!TOGGLE_KINDS.includes(kind)) {
    throw new Error('Tipo inválido para toggle');
  }
  const existing = await EventParticipationModel.findOne({ eventId, userId, kind })
    .select('_id')
    .lean();
  return setParticipation(eventId, userId, kind, !existing);
}

/** Toggle idempotente de presença “Tô dentro” (going). */
export async function toggleGoingParticipation(
  eventId: string,
  userId: string
): Promise<ParticipationToggleResult> {
  return toggleParticipation(eventId, userId, 'going');
}

export function applyUserFlagsToEvent(event: AppEvent, flags: UserEngagementFlags): AppEvent {
  return { ...event, ...flags };
}

/** Zera contadores fake e realinha todos os eventos com a coleção de participações. */
export async function realignAllEventEngagement(): Promise<void> {
  const ids = await EventModel.find({}, { id: 1 }).lean();
  for (const row of ids) {
    await syncEventEngagementToDocument(String(row.id));
  }
}
