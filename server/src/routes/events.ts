import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import EventModel from '../models/event';
import EventSubmissionModel from '../models/eventSubmission';
import { AppEvent, ReputationLevel } from '../types';
import { toAppEvent } from '../mappers';
import { resolveEventStartAndExpiresAt } from '../utils/eventsIngestSchedule';
import { dayLabelForEvent, ensureEventScheduleFields, formatYmdInBahia } from '../utils/eventSchedule';
import { getRequestUserId, requireAuth } from '../middleware/requireAuth';
import {
  addParticipationOnce,
  applyUserFlagsToEvent,
  getUserEngagementFlags,
  toggleGoingParticipation,
  toggleParticipation,
} from '../services/eventEngagement';
import { mapPublicEventsList } from '../services/events/mapPublicEventsList';
import { isPublicEventStatus } from '../utils/publicEvents';
import { sanitizeEventAttendeesForApi, shouldHideEphemeralFromPublicLists } from '../utils/ephemeralEvents';
import { findExactContentDuplicate } from '../utils/eventContentDuplicate';
import VenueModel from '../models/venue';
import { ensureMunicipalityOnRecord } from '../services/geo/municipalityResolver';
import { normalizeEventPayload } from '../services/events/normalizeEventPayload';
import { upsertEventWithEnrichment } from '../services/events/eventIngestionService';
import {
  buildPublicEventsListCacheKey,
  getPublicEventsListCache,
  invalidatePublicEventsListCache,
  setPublicEventsListCache,
} from '../services/events/publicEventsListCache';
import { PUBLIC_EVENTS_LIST_SELECT } from '../services/events/publicEventsListFields';
import { parsePublicEventsListRequest } from '../services/events/publicEventsListFilter';
import {
  listLiveConfirmationCandidates,
  parseLiveConfirmationCandidatesQuery,
} from '../services/events/liveConfirmationCandidates';
import { listUserConfirmedHistoryEvents } from '../services/events/userConfirmedHistory';
import { listUserProfileRoleEvents } from '../services/events/userProfileRoleEvents';
import { syncUserRoleBadges } from '../services/roleBadges/syncUserRoleBadges';
import { buildFlyerIaEventsCollectionDoc, flyerIaMongoUpsert } from '../services/events/flyerIaEventsCollectionDoc';
import { resolveFlyerIaGeo } from '../services/geo/flyerIaGeocode';
import { classifyAndNormalizeEventCategory } from '@ta-rolando/motor-sympla';
import { isValidYmd, normalizeHm } from '../utils/eventSchedule';
import { isAcceptableEventImageUrl } from '../utils/eventImageUrl';

const router = Router();

const DEFAULT_CREATOR = {
  id: 'usr_community',
  name: 'Comunidade Tá Rolando',
  reputationLevel: 'Colaborador' as ReputationLevel,
  trustworthinessScore: 85,
};

async function findEventMapped(id: string, userId: string | null): Promise<AppEvent | null> {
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
  if (!persisted.source) persisted.source = 'user';
  const saved = await upsertEventWithEnrichment(persisted);
  invalidatePublicEventsListCache();
  const stored = await EventModel.findOne({ id: saved.eventId }).lean();
  return toAppEvent((stored || persisted) as Record<string, unknown>) as AppEvent;
}

router.get('/my-confirmed-history', requireAuth, async (req, res) => {
  const userId = getRequestUserId(req)!;
  const events = await listUserConfirmedHistoryEvents(userId);
  res.json({ events });
});

router.get('/my-profile-roles', requireAuth, async (req, res) => {
  const userId = getRequestUserId(req)!;
  const [events, unlockedBadges] = await Promise.all([
    listUserProfileRoleEvents(userId),
    syncUserRoleBadges(userId),
  ]);
  res.json({ events, unlockedBadges });
});

router.get('/live-confirmation-candidates', requireAuth, async (req, res) => {
  const userId = getRequestUserId(req);
  const pagination = parseLiveConfirmationCandidatesQuery(
    req.query as Record<string, string | undefined>
  );
  const payload = await listLiveConfirmationCandidates(userId, pagination);
  res.json(payload);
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

  const { filter: mongoFilter, scope, pagination } = parsePublicEventsListRequest(query);
  const { page, limit, skip } = pagination;

  const [total, rows] = await Promise.all([
    EventModel.countDocuments(mongoFilter),
    EventModel.find(mongoFilter)
      .select(PUBLIC_EVENTS_LIST_SELECT)
      .sort({ date: 1, startTime: 1, startDate: 1, id: 1 })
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

/** Divulgação gratuita por organizadores — entra na fila admin (pending), nunca no mapa direto. */
router.post('/submit-for-review', async (req, res) => {
  try {
    const body = req.body as {
      title?: string;
      description?: string;
      date?: string;
      startTime?: string;
      venueName?: string;
      address?: string;
      neighborhood?: string;
      city?: string;
      state?: string;
      category?: string;
      imageUrl?: string;
      organizerContact?: string;
      price?: string;
      isFree?: boolean;
    };

    const title = (body.title || '').trim();
    if (title.length < 2) {
      return res.status(400).json({ message: 'Informe o título do evento' });
    }
    const date = (body.date || '').trim();
    if (!isValidYmd(date)) {
      return res.status(400).json({ message: 'Informe a data no formato AAAA-MM-DD' });
    }
    const startTimeRaw = (body.startTime || '').trim();
    if (!startTimeRaw) {
      return res.status(400).json({ message: 'Informe o horário do evento' });
    }
    const startTime = normalizeHm(startTimeRaw);
    const venueName = (body.venueName || '').trim();
    if (venueName.length < 2) {
      return res.status(400).json({ message: 'Informe o nome do local' });
    }
    const addressInput = (body.address || '').trim();
    if (addressInput.length < 4) {
      return res.status(400).json({ message: 'Informe o endereço do evento' });
    }
    const userDescription = (body.description || '').trim();
    if (userDescription.length < 2) {
      return res.status(400).json({ message: 'Informe uma descrição curta do evento' });
    }
    const categoryInput = (body.category || '').trim();
    if (categoryInput.length < 1) {
      return res.status(400).json({ message: 'Selecione uma categoria' });
    }
    const imageUrl = (body.imageUrl || '').trim();
    if (!isAcceptableEventImageUrl(imageUrl, { source: 'organizer' })) {
      return res.status(400).json({ message: 'Envie uma imagem do banner do evento' });
    }
    const organizerContact = (body.organizerContact || '').trim();
    if (organizerContact.length < 3) {
      return res.status(400).json({ message: 'Informe Instagram ou contato do organizador' });
    }

    const categoryDraft: Record<string, unknown> = {
      category: categoryInput,
      title,
    };
    classifyAndNormalizeEventCategory(categoryDraft);
    const category = String(categoryDraft.category || 'shows');

    const city = (body.city || 'Feira de Santana').trim();
    const state = (body.state || 'BA').trim().toUpperCase().slice(0, 2);
    let address = addressInput;
    let lat: number | null = null;
    let lng: number | null = null;
    let geoPrecision: 'exact' | 'approximate' | 'neighborhood' | 'city_center' | 'pending' | undefined;

    const geo = await resolveFlyerIaGeo({
      suggestedAddress: address,
      venueName,
      neighborhood: body.neighborhood,
      city,
      state,
    });
    lat = geo.lat;
    lng = geo.lng;
    geoPrecision = geo.geoPrecision;
    if (!address) address = geo.resolvedAddress;

    const incompleteFields: string[] = [];
    if (!body.neighborhood?.trim()) incompleteFields.push('neighborhood');

    const descriptionParts = [userDescription];
    descriptionParts.push(`Contato organizador: ${organizerContact}`);
    const description = descriptionParts.filter(Boolean).join('\n\n');

    const externalId = uuidv4();
    const doc = buildFlyerIaEventsCollectionDoc(
      {
        title,
        description,
        category,
        date,
        startTime,
        venueName,
        neighborhood: body.neighborhood,
        city,
        state,
        address,
        price: body.price || (body.isFree ? 'Gratuito' : ''),
        isFree: body.isFree ?? /^gr[aá]tis$/i.test(body.price || ''),
        lat,
        lng,
        geoPrecision,
        imageUrl,
        externalLink: organizerContact.startsWith('http') ? organizerContact : undefined,
        status: 'pending',
        source: 'organizer',
        organizerContact,
        incompleteFields,
      },
      externalId
    );
    doc.origin = 'user';
    const submittedByUserId = getRequestUserId(req);
    if (submittedByUserId) {
      doc.submittedByUserId = submittedByUserId;
    }

    const dup = await findExactContentDuplicate({ candidate: doc });
    if (dup.isDuplicate) {
      return res.status(409).json({
        code: 'duplicate_event_submit',
        message: 'Já existe um evento parecido na fila ou no mapa.',
        existingEventId: dup.existingEventId,
      });
    }

    ensureMunicipalityOnRecord(doc);
    const normalized = normalizeEventPayload(doc, { preserveCuratorialStatus: false });
    normalized.status = 'pending';
    const upsert = flyerIaMongoUpsert(normalized);
    const saved = await upsertEventWithEnrichment(normalized, { unset: upsert.$unset });
    const savedId = saved.eventId;
    invalidatePublicEventsListCache();

    res.status(201).json({
      success: true,
      id: savedId,
      status: 'pending',
      message: 'Recebemos seu evento! Nossa equipe revisa antes de publicar no mapa.',
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Erro ao enviar evento';
    res.status(500).json({ message });
  }
});

/** @deprecated Prefer GET /api/event-submissions/status — mantido para ids antigos na fila de eventos. */
router.get('/organizer-submissions/status', async (req, res) => {
  const rawIds = typeof req.query.ids === 'string' ? req.query.ids : '';
  const ids = rawIds
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean)
    .slice(0, 30);
  if (ids.length === 0) {
    res.json({ items: [] });
    return;
  }
  const [submissionRows, eventRows] = await Promise.all([
    EventSubmissionModel.find({ id: { $in: ids } })
      .select({ id: 1, postUrl: 1, status: 1, createdAt: 1 })
      .lean(),
    EventModel.find({
      id: { $in: ids },
      source: 'organizer',
    })
      .select({ id: 1, title: 1, date: 1, startTime: 1, status: 1 })
      .lean(),
  ]);
  const byId = new Map<string, Record<string, unknown>>();
  for (const row of eventRows) {
    byId.set(String((row as Record<string, unknown>).id || ''), row as Record<string, unknown>);
  }
  for (const row of submissionRows) {
    const r = row as Record<string, unknown>;
    const id = String(r.id || '');
    const postUrl = String(r.postUrl || '');
    byId.set(id, {
      id,
      title: postUrl || 'Link enviado',
      postUrl,
      status: mapLegacyOrganizerStatus(String(r.status || 'pending')),
      createdAt: r.createdAt,
    });
  }
  const items = ids
    .map((id) => byId.get(id))
    .filter((row): row is Record<string, unknown> => row != null)
    .map((r) => ({
      id: String(r.id || ''),
      title: String(r.title || r.postUrl || ''),
      postUrl: r.postUrl ? String(r.postUrl) : undefined,
      date: r.date ? String(r.date) : undefined,
      startTime: r.startTime ? String(r.startTime) : undefined,
      status: String(r.status || 'pending'),
      createdAt: r.createdAt ? String(r.createdAt) : undefined,
    }));
  res.json({ items });
});

function mapLegacyOrganizerStatus(status: string): string {
  const key = status.trim().toLowerCase();
  if (key === 'published') return 'published';
  if (key === 'rejected') return 'rejected';
  if (key === 'confirmed') return 'published';
  if (key === 'closed') return 'rejected';
  return key || 'pending';
}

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

router.post('/', requireAuth, async (req, res) => {
  const userId = getRequestUserId(req)!;
  const body = req.body as Partial<AppEvent>;
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  if (title.length < 2) {
    return res.status(400).json({ message: 'Informe o título do evento' });
  }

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
    title,
    description: typeof body.description === 'string' ? body.description.trim() : '',
    category: body.category || 'espontaneo',
    venueName: typeof body.venueName === 'string' ? body.venueName.trim() : '',
    address: typeof body.address === 'string' ? body.address.trim() : '',
    neighborhood: typeof body.neighborhood === 'string' ? body.neighborhood.trim() : 'Centro',
    coordinates: body.coordinates || { lat: -12.2575, lng: -38.9668 },
    date: schedule.date,
    dayLabel: schedule.dayLabel,
    startTime: schedule.startTime,
    endTime: schedule.endTime,
    price: typeof body.price === 'string' && body.price.trim() ? body.price.trim() : '0800',
    imageUrl:
      typeof body.imageUrl === 'string' && body.imageUrl.trim()
        ? body.imageUrl.trim()
        : undefined,
    externalLink: typeof body.externalLink === 'string' ? body.externalLink.trim() : undefined,
    interestedCount: 0,
    goingCount: 0,
    currentAttendees: 0,
    status: 'pending',
    origin: 'user',
    venueId: typeof body.venueId === 'string' ? body.venueId : undefined,
    confirmationsCount: 0,
    disputesCount: 0,
    evidenceCount: 0,
    reliabilityScore: 50,
    createdBy: {
      ...DEFAULT_CREATOR,
      id: userId,
    },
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
    const { startDate, expiresAt } = resolveEventStartAndExpiresAt(
      schedule.date,
      schedule.startTime,
      schedule.endTime
    );
    const persisted = await saveEvent({
      ...newEvent,
      status: 'pending',
      startDate,
      expiresAt,
    } as AppEvent);
    res.status(201).json(persisted);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Erro desconhecido';
    res.status(500).json({ message: 'Erro criando evento', error: message });
  }
});

router.post('/:id/rsvp', requireAuth, async (req, res) => {
  const userId = getRequestUserId(req)!;
  const type = req.body?.type === 'interested' ? 'interested' : 'going';
  const exists = await EventModel.findOne({ id: req.params.id }).select('id').lean();
  if (!exists) return res.status(404).json({ message: 'Evento não encontrado' });

  const toggle =
    type === 'going'
      ? await toggleGoingParticipation(req.params.id, userId)
      : await toggleParticipation(req.params.id, userId, type);
  const ev = await findEventMapped(req.params.id, userId);
  if (!ev) return res.status(404).json({ message: 'Evento não encontrado' });
  const unlockedBadges = await syncUserRoleBadges(userId);
  res.json({
    success: true,
    active: toggle.active,
    goingCount: toggle.counts.goingCount,
    interestedCount: toggle.counts.interestedCount,
    event: ev,
    unlockedBadges,
  });
});

router.put('/:id/going', requireAuth, async (req, res) => {
  const userId = getRequestUserId(req)!;
  const exists = await EventModel.findOne({ id: req.params.id }).select('id').lean();
  if (!exists) return res.status(404).json({ message: 'Evento não encontrado' });

  const toggle = await toggleGoingParticipation(req.params.id, userId);
  const ev = await findEventMapped(req.params.id, userId);
  if (!ev) return res.status(404).json({ message: 'Evento não encontrado' });
  res.json({
    success: true,
    active: toggle.active,
    goingCount: toggle.counts.goingCount,
    hasUserRsvpGoing: toggle.active,
    event: ev,
  });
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
