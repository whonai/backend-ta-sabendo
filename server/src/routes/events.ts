import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import EventModel from '../models/event';
import { AppEvent, ReputationLevel } from '../types';
import { toAppEvent } from '../mappers';
import { dayLabelForEvent, ensureEventScheduleFields, formatYmdInBahia } from '../utils/eventSchedule';
import { getRequestUserId, requireAuth } from '../middleware/requireAuth';
import {
  addParticipationOnce,
  applyUserFlagsToEvent,
  getUserEngagementFlags,
  syncEventEngagementToDocument,
  toggleParticipation,
} from '../services/eventEngagement';
import { isPublicEventStatus, PUBLIC_EVENT_STATUS_FILTER } from '../utils/publicEvents';
import {
  filterEventsForPublicListing,
  isEphemeralEvent,
  sanitizeEventAttendeesForApi,
  shouldHideEphemeralFromPublicLists,
} from '../utils/ephemeralEvents';
import { isInLiveConfirmationWindow } from '../utils/eventSchedule';
import { findExactContentDuplicate } from '../utils/eventContentDuplicate';
import VenueModel from '../models/venue';
import { ensureMunicipalityOnRecord } from '../services/geo/municipalityResolver';
import { normalizeEventPayload } from '../services/events/normalizeEventPayload';
import { parseEventsListQuery } from '../services/events/eventsListQuery';
import { mapPublicEventsList } from '../services/events/mapPublicEventsList';
import {
  buildPublicEventsListCacheKey,
  getPublicEventsListCache,
  invalidatePublicEventsListCache,
  setPublicEventsListCache,
} from '../services/events/publicEventsListCache';
import { PUBLIC_EVENTS_LIST_SELECT } from '../services/events/publicEventsListFields';
import {
  applyPublicEventsDateHorizon,
  parsePublicEventsPagination,
} from '../services/events/publicEventsListPagination';

const router = Router();

const DEFAULT_CREATOR = {
  id: 'usr_community',
  name: 'Comunidade Tá Rolando',
  reputationLevel: 'Colaborador' as ReputationLevel,
  trustworthinessScore: 85,
};

async function findEventMapped(id: string, userId: string | null): Promise<AppEvent | null> {
  await syncEventEngagementToDocument(id);
  const raw = await EventModel.findOne({ id }).lean();
  if (!raw) return null;
  const event = toAppEvent(raw as Record<string, unknown>);
  const flags = await getUserEngagementFlags(id, userId);
  return applyUserFlagsToEvent(event, flags);
}

async function saveEvent(event: AppEvent): Promise<AppEvent> {
  const schedule = ensureEventScheduleFields(event);
  const normalized: AppEvent = { ...event, ...schedule };
  const doc = { ...(normalized as unknown as Record<string, unknown>) };
  if (normalized.venueId) {
    const venue = await VenueModel.findOne({ id: normalized.venueId }).lean();
    ensureMunicipalityOnRecord(doc, venue as Record<string, unknown> | null);
  } else {
    ensureMunicipalityOnRecord(doc);
  }
  Object.assign(normalized, doc);
  const persisted = normalizeEventPayload(normalized as unknown as Record<string, unknown>);
  await EventModel.findOneAndUpdate({ id: normalized.id }, persisted, { upsert: true, new: true });
  invalidatePublicEventsListCache();
  return toAppEvent(persisted) as AppEvent;
}

async function mapEventList(rows: Record<string, unknown>[], userId: string | null): Promise<AppEvent[]> {
  const ids = rows.map(r => String(r.id));
  await Promise.all(ids.map(id => syncEventEngagementToDocument(id)));
  const refreshed = await EventModel.find({ id: { $in: ids } }).lean();
  const events = refreshed.map(r => toAppEvent(r as Record<string, unknown>));
  const mapped = !userId
    ? events
    : await Promise.all(
        events.map(async ev => {
          const flags = await getUserEngagementFlags(ev.id, userId);
          return applyUserFlagsToEvent(ev, flags);
        })
      );
  return filterEventsForPublicListing(mapped);
}

router.get('/live-confirmation-candidates', requireAuth, async (req, res) => {
  const now = new Date();
  const rows = await EventModel.find(PUBLIC_EVENT_STATUS_FILTER).lean();
  const userId = getRequestUserId(req);
  const events = await mapEventList(rows as Record<string, unknown>[], userId);
  const candidates = events.filter(
    e => isEphemeralEvent(e) && isInLiveConfirmationWindow(e, now)
  );
  res.json(candidates.map(sanitizeEventAttendeesForApi));
});

router.get('/', async (req, res) => {
  const query = req.query as Record<string, string | undefined>;
  const userId = getRequestUserId(req);
  const cacheKey = buildPublicEventsListCacheKey(query, userId);
  const cached = getPublicEventsListCache(cacheKey);
  if (cached) {
    res.json(cached);
    return;
  }

  const { filter, scope } = parseEventsListQuery(query);
  applyPublicEventsDateHorizon(filter, query);
  const { page, limit, skip } = parsePublicEventsPagination(query);

  const mongoFilter = { ...filter, ...PUBLIC_EVENT_STATUS_FILTER };

  const [total, rows] = await Promise.all([
    EventModel.countDocuments(mongoFilter),
    EventModel.find(mongoFilter)
      .select(PUBLIC_EVENTS_LIST_SELECT)
      .sort({ date: 1, startTime: 1 })
      .skip(skip)
      .limit(limit)
      .lean(),
  ]);

  const events = await mapPublicEventsList(rows as Record<string, unknown>[], userId);
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const payload = { events, scope, page, limit, total, totalPages };
  setPublicEventsListCache(cacheKey, payload);
  res.json(payload);
});

router.get('/:id', async (req, res) => {
  const userId = getRequestUserId(req);
  const raw = await EventModel.findOne({ id: req.params.id }).lean();
  const row = raw as Record<string, unknown> | null;
  if (!row || !isPublicEventStatus(String(row.status || ''))) {
    return res.status(404).json({ message: 'Evento não encontrado' });
  }
  const ev = await findEventMapped(req.params.id, userId);
  if (!ev) return res.status(404).json({ message: 'Evento não encontrado' });
  if (shouldHideEphemeralFromPublicLists(ev)) {
    return res.status(404).json({ message: 'Evento não encontrado' });
  }
  res.json(sanitizeEventAttendeesForApi(ev));
});

router.post('/', async (req, res) => {
  const body = req.body as Partial<AppEvent>;
  const id = uuidv4();
  const now = new Date();
  const nowIso = now.toISOString();
  const schedule = ensureEventScheduleFields(
    {
      date: body.date || formatYmdInBahia(now),
      dayLabel: body.dayLabel,
      startTime: body.startTime || '20:00',
      endTime: body.endTime,
    },
    now
  );
  if (!body.dayLabel) {
    schedule.dayLabel = dayLabelForEvent(schedule.date, now);
  }

  const newEvent: AppEvent = {
    id,
    title: body.title || 'Sem título',
    description: body.description || '',
    category: body.category || 'espontaneo',
    venueName: body.venueName || '',
    address: body.address || '',
    neighborhood: body.neighborhood || 'Centro',
    coordinates: body.coordinates || { lat: -12.2575, lng: -38.9668 },
    date: schedule.date,
    dayLabel: schedule.dayLabel,
    startTime: schedule.startTime,
    endTime: schedule.endTime,
    price: body.price || 'Gratuito',
    imageUrl:
      body.imageUrl ||
      'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?auto=format&fit=crop&w=800&q=80',
    externalLink: body.externalLink,
    interestedCount: 0,
    goingCount: 0,
    currentAttendees: 0,
    status: 'unconfirmed',
    origin: body.origin || 'user',
    venueId: body.venueId,
    confirmationsCount: 0,
    disputesCount: 0,
    evidenceCount: 0,
    reliabilityScore: 50,
    createdBy: body.createdBy || DEFAULT_CREATOR,
    createdAt: nowIso,
    updatedAt: nowIso,
    municipalityIbgeId: body.municipalityIbgeId,
    municipalityName: body.municipalityName,
    municipalityUf: body.municipalityUf,
  };

  try {
    const dup = await findExactContentDuplicate({ candidate: newEvent });
    if (dup.isDuplicate) {
      return res.status(409).json({
        code: 'duplicate_event',
        message: 'Já existe um evento com os mesmos dados.',
        existingEventId: dup.existingEventId,
      });
    }
    await saveEvent(newEvent);
    res.status(201).json(newEvent);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Erro desconhecido';
    res.status(500).json({ message: 'Erro criando evento', error: message });
  }
});

router.post('/:id/rsvp', requireAuth, async (req, res) => {
  const userId = getRequestUserId(req)!;
  const type = req.body?.type === 'interested' ? 'interested' : 'going';
  const exists = await EventModel.findOne({ id: req.params.id }).lean();
  if (!exists) return res.status(404).json({ message: 'Evento não encontrado' });

  await toggleParticipation(req.params.id, userId, type);
  const ev = await findEventMapped(req.params.id, userId);
  if (!ev) return res.status(404).json({ message: 'Evento não encontrado' });
  res.json({ success: true, event: ev });
});

router.post('/:id/check-in', requireAuth, async (req, res) => {
  const userId = getRequestUserId(req)!;
  const exists = await EventModel.findOne({ id: req.params.id }).lean();
  if (!exists) return res.status(404).json({ message: 'Evento não encontrado' });

  await addParticipationOnce(req.params.id, userId, 'check_in');
  res.json({ success: true });
});

router.post('/:id/confirm', requireAuth, async (req, res) => {
  const userId = getRequestUserId(req)!;
  const exists = await EventModel.findOne({ id: req.params.id }).lean();
  if (!exists) return res.status(404).json({ message: 'Evento não encontrado' });

  await addParticipationOnce(req.params.id, userId, 'confirm');
  const ev = await findEventMapped(req.params.id, userId);
  if (!ev) return res.status(404).json({ message: 'Evento não encontrado' });
  res.json(ev);
});

router.post('/:id/dispute', requireAuth, async (req, res) => {
  const userId = getRequestUserId(req)!;
  const exists = await EventModel.findOne({ id: req.params.id }).lean();
  if (!exists) return res.status(404).json({ message: 'Evento não encontrado' });

  await addParticipationOnce(req.params.id, userId, 'dispute');
  const ev = await findEventMapped(req.params.id, userId);
  if (!ev) return res.status(404).json({ message: 'Evento não encontrado' });
  res.json(ev);
});

export default router;
