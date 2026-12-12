import EventModel from '../models/event';
import EventParticipationModel from '../models/eventParticipation';
import {
  buildConfirmedEventSnapshotFromAppEvent,
  type ConfirmedEventSnapshot,
} from './events/confirmedEventSnapshot';
import ModerationFlagModel from '../models/moderationFlag';
import InstagramStoryModel from '../models/instagramStory';
import { CURATED_EVENT_IDS } from '../seedData';
import { toAppEvent } from '../mappers';
import { AppEvent } from '../types';
import {
  formatYmdInBahia,
  isPastLiveConfirmationWindow,
  LIVE_CONFIRMATION_WINDOW_MS,
} from '../utils/eventSchedule';
import { isEphemeralEvent } from '../utils/ephemeralEvents';

const ORPHAN_PARTICIPATION_BATCH = 500;

/** Garante snapshot em todas as confirmações “going” antes de apagar o evento. */
export async function ensureGoingParticipationsSnapshot(
  eventId: string,
  event: AppEvent
): Promise<void> {
  const snapshot: ConfirmedEventSnapshot = buildConfirmedEventSnapshotFromAppEvent(event);
  await EventParticipationModel.updateMany(
    { eventId, kind: 'going', confirmedSnapshot: { $exists: false } },
    { $set: { confirmedSnapshot: snapshot } }
  );
}

export async function purgeEventById(eventId: string, eventForSnapshot?: AppEvent): Promise<void> {
  const nowIso = new Date().toISOString();

  let event = eventForSnapshot;
  if (!event) {
    const raw = await EventModel.findOne({ id: eventId }).lean();
    if (raw) {
      event = toAppEvent(raw as Record<string, unknown>);
    }
  }
  if (event) {
    await ensureGoingParticipationsSnapshot(eventId, event);
  }

  await Promise.all([
    EventParticipationModel.deleteMany({ eventId, kind: { $ne: 'going' } }),
    ModerationFlagModel.deleteMany({ targetType: 'event', targetId: eventId }),
    InstagramStoryModel.updateMany(
      { linkedEventId: eventId },
      {
        $unset: { linkedEventId: 1 },
        $set: { updatedAt: nowIso },
      }
    ),
    EventModel.deleteOne({ id: eventId }),
  ]);
}

export function isEphemeralEventExpired(event: AppEvent, now = new Date()): boolean {
  if (!isEphemeralEvent(event)) return false;
  return isPastLiveConfirmationWindow(event, now);
}

/** Pré-filtro indexável — confirmação fina com `isEphemeralEventExpired` em memória. */
export function buildExpiredEphemeralCandidateFilter(now = new Date()): Record<string, unknown> {
  const cutoff = new Date(now.getTime() - LIVE_CONFIRMATION_WINDOW_MS);
  const todayYmd = formatYmdInBahia(now);
  return {
    id: { $nin: CURATED_EVENT_IDS },
    curated: { $ne: true },
    $or: [
      { startDate: { $lte: cutoff } },
      { date: { $type: 'string', $lte: todayYmd } },
    ],
  };
}

/** Eventos efêmeros com início + 3h < now (exclui catálogo curado). */
export async function findExpiredEphemeralEvents(now = new Date()): Promise<AppEvent[]> {
  const rows = await EventModel.find(buildExpiredEphemeralCandidateFilter(now))
    .select('id startDate date startTime endTime status')
    .lean();

  const expired: AppEvent[] = [];
  for (const raw of rows) {
    const event = toAppEvent(raw as Record<string, unknown>);
    if (isEphemeralEventExpired(event, now)) {
      expired.push(event);
    }
  }
  return expired;
}

export async function purgeExpiredEphemeralEvents(now = new Date()): Promise<string[]> {
  const expired = await findExpiredEphemeralEvents(now);
  const purged: string[] = [];
  for (const event of expired) {
    await purgeEventById(event.id, event);
    purged.push(event.id);
  }
  if (purged.length > 0) {
    // eslint-disable-next-line no-console
    console.log(`[ephemeral] Purged ${purged.length} event(s): ${purged.join(', ')}`);
  }
  return purged;
}

/**
 * Remove participações cujo evento foi apagado (ex.: TTL Mongo em `events`).
 * Usa `distinct` + lookup em lote — evita `$nin` enorme sobre todos os ids.
 */
export async function purgeOrphanEventParticipations(
  batchSize = ORPHAN_PARTICIPATION_BATCH
): Promise<number> {
  const participationEventIds = await EventParticipationModel.distinct('eventId');
  if (participationEventIds.length === 0) return 0;

  const existingRows = await EventModel.find({ id: { $in: participationEventIds } })
    .select('id')
    .lean();
  const existingIds = new Set(existingRows.map((row) => String(row.id)));
  const orphanEventIds = participationEventIds.filter((id) => !existingIds.has(String(id)));
  if (orphanEventIds.length === 0) return 0;

  let deleted = 0;
  for (let offset = 0; offset < orphanEventIds.length; offset += batchSize) {
    const chunk = orphanEventIds.slice(offset, offset + batchSize);
    const result = await EventParticipationModel.deleteMany({
      eventId: { $in: chunk },
      $or: [{ kind: { $ne: 'going' } }, { confirmedSnapshot: { $exists: false } }],
    });
    deleted += result.deletedCount ?? 0;
  }

  if (deleted > 0) {
    // eslint-disable-next-line no-console
    console.log(`[ephemeral] Removed ${deleted} orphan participation(s) for ${orphanEventIds.length} event id(s)`);
  }
  return deleted;
}