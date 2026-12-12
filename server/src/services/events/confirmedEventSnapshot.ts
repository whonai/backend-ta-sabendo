import type { AppEvent, EventCategory } from '../../types';
import { normalizeAppEventCategory } from '../../utils/eventAppCategory';
import { ensureEventScheduleFields } from '../../utils/eventSchedule';

/** Texto mínimo gravado no vínculo “Tô dentro” — sem mídia. */
export type ConfirmedEventSnapshot = {
  title: string;
  date: string;
  startTime?: string;
  endTime?: string;
  timeTbd?: boolean;
  venueName?: string;
  municipalityName?: string;
  municipalityUf?: string;
  category?: EventCategory;
};

const SNAPSHOT_EVENT_SELECT =
  'title date startTime endTime timeTbd venueName municipalityName municipalityUf category dayLabel';

export function buildConfirmedEventSnapshotFromAppEvent(event: AppEvent): ConfirmedEventSnapshot {
  const schedule = ensureEventScheduleFields(event);
  let category: EventCategory | undefined;
  if (event.category) {
    const normalized = normalizeAppEventCategory(String(event.category));
    category = normalized as EventCategory;
  }
  return {
    title: String(event.title || 'Evento').trim() || 'Evento',
    date: schedule.date,
    startTime: schedule.startTime || undefined,
    endTime: schedule.endTime || undefined,
    timeTbd: event.timeTbd === true ? true : undefined,
    venueName: String(event.venueName || '').trim() || undefined,
    municipalityName: event.municipalityName?.trim() || undefined,
    municipalityUf: event.municipalityUf?.trim() || undefined,
    category,
  };
}

export function buildConfirmedEventSnapshotFromRaw(
  raw: Record<string, unknown>
): ConfirmedEventSnapshot {
  const schedule = ensureEventScheduleFields({
    date: String(raw.date || ''),
    dayLabel: raw.dayLabel as string | undefined,
    startTime: String(raw.startTime || ''),
    endTime: raw.endTime as string | undefined,
  });
  let category: EventCategory | undefined;
  if (raw.category) {
    const normalized = normalizeAppEventCategory(String(raw.category));
    category = normalized as EventCategory;
  }
  return {
    title: String(raw.title || 'Evento').trim() || 'Evento',
    date: schedule.date,
    startTime: schedule.startTime || undefined,
    endTime: schedule.endTime || undefined,
    timeTbd: raw.timeTbd === true ? true : undefined,
    venueName: String(raw.venueName || '').trim() || undefined,
    municipalityName: raw.municipalityName ? String(raw.municipalityName).trim() : undefined,
    municipalityUf: raw.municipalityUf ? String(raw.municipalityUf).trim() : undefined,
    category,
  };
}

export { SNAPSHOT_EVENT_SELECT };

/** Reconstrói um AppEvent mínimo para a aba Confirmados (evento já removido da base ativa). */
export function appEventFromConfirmedSnapshot(
  eventId: string,
  snapshot: ConfirmedEventSnapshot,
  participationCreatedAt: string
): AppEvent {
  const category = (snapshot.category ?? 'espontaneo') as EventCategory;
  const iso = participationCreatedAt || new Date().toISOString();
  return {
    id: eventId,
    title: snapshot.title,
    description: '',
    category,
    venueName: snapshot.venueName ?? '',
    address: '',
    neighborhood: '',
    coordinates: { lat: Number.NaN, lng: Number.NaN },
    date: snapshot.date,
    startTime: snapshot.startTime ?? '',
    timeTbd: snapshot.timeTbd,
    endTime: snapshot.endTime,
    price: '',
    imageUrl: '',
    interestedCount: 0,
    goingCount: 0,
    status: 'closed',
    origin: 'user',
    confirmationsCount: 0,
    disputesCount: 0,
    evidenceCount: 0,
    reliabilityScore: 0,
    hasUserRsvpGoing: true,
    isArchivedConfirmedOnly: true,
    createdBy: {
      id: 'history',
      name: '',
      reputationLevel: 'Novo',
      trustworthinessScore: 0,
    },
    createdAt: iso,
    updatedAt: iso,
    municipalityName: snapshot.municipalityName,
    municipalityUf: snapshot.municipalityUf,
  };
}