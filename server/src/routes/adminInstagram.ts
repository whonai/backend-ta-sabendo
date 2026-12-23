import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import EventModel from '../models/event';
import InstagramStoryModel from '../models/instagramStory';
import MonitoredInstagramProfileModel from '../models/monitoredInstagramProfile';
import VenueModel from '../models/venue';
import { toAdminPendingEventListItem, toAppEvent } from '../mappers';
import { normalizeEventArtistsFromValues } from '../utils/normalizeEventArtists';
import { AdminEventPatchPayload, MonitoredInstagramProfile } from '../types';
import { bahiaYmdHmToStartDate } from '../utils/eventsIngestSchedule';
import {
  dayDiffYmd,
  dayLabelForEvent,
  ensureEventScheduleFields,
  formatYmdInBahia,
  isValidYmd,
} from '../utils/eventSchedule';
import { parsePaginationQuery } from '../utils/pagination';
import { MANUAL_EVENT_PUSH_BLOCKED_STATUSES } from '../constants/manualEventPush';
import { notifyOnPublishTransition } from '../services/eventPublish';
import { ensureMunicipalityOnRecord } from '../services/geo/municipalityResolver';
import { normalizeEventPayload } from '../services/events/normalizeEventPayload';
import {
  sanitizeEventAddress,
  sanitizeEventDescription,
  sanitizeEventNeighborhood,
  sanitizeEventTitle,
  sanitizeEventVenueName,
} from '../utils/sanitizePublicEventText';
import { recordEventPushDispatch } from '../services/push/recordEventPushDispatch';
import { isWebPushConfigured, notifyNewPublishedEvent } from '../services/push/webPushService';
import { getCollectOutcomeForEventIds } from '../services/instagram/collectOutcomeStatus';
import { canRevertEventToPending } from '../services/eventRevertToPending';
import { findExactContentDuplicate } from '../utils/eventContentDuplicate';
import { upsertValidatedVenueLocationFromPublishedEvent } from '../services/geo/flyerValidatedLocationService';
import { invalidatePublicEventsListCache } from '../services/events/publicEventsListCache';
import { upsertEventWithEnrichment } from '../services/events/eventIngestionService';
import { purgeEventById } from '../services/ephemeralEventPurge';
import { clearAllPendingEvents } from '../services/events/clearPendingEvents';
import { buildAdminReviewQueueFilter } from '../services/events/adminReviewQueueFilter';
import {
  clearCoordinatesForGeocodeRefresh,
  ensureEventGeoOnPublish,
  shouldRefreshGeocodeOnAdminPatch,
  syncEventLocationFromCoordinates,
} from '../services/geo/ensureEventGeoOnPublish';
import {
  formatMissingEventPublishMessage,
  listMissingEventPublishFields,
} from '../services/events/validateEventForPublish';
const router = Router();

function normalizeUsername(raw: string): string {
  return raw.trim().replace(/^@/, '').toLowerCase();
}

router.get('/events/pending', async (req, res) => {
  const { page, limit, skip } = parsePaginationQuery(req.query as Record<string, unknown>, {
    limit: 20,
    maxLimit: 100,
  });
  const source =
    typeof req.query.source === 'string' ? req.query.source.trim() : '';
  const filter = buildAdminReviewQueueFilter({ source });
  const [rows, total] = await Promise.all([
    EventModel.find(filter).sort({ startDate: -1, createdAt: -1 }).skip(skip).limit(limit).lean(),
    EventModel.countDocuments(filter),
  ]);
  res.json({
    items: rows.map(r => toAdminPendingEventListItem(r as Record<string, unknown>)),
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  });
});

/** Remove todos os eventos `pending` (ou só `source`, se informado). Irreversível. */
router.post('/events/pending/clear-all', async (req, res) => {
  const body = (req.body ?? {}) as { confirm?: boolean };
  if (body.confirm !== true) {
    return res.status(400).json({
      code: 'clear_pending_confirm_required',
      message: 'Envie { "confirm": true } para apagar a fila pending.',
    });
  }
  const source =
    typeof req.query.source === 'string' ? req.query.source.trim() : '';
  const result = await clearAllPendingEvents(source ? { source } : {});
  invalidatePublicEventsListCache();
  res.json({
    ok: true,
    deletedCount: result.deletedCount,
    deletedIds: result.deletedIds,
    message:
      result.deletedCount === 0
        ? 'Nenhum evento pendente para remover.'
        : `${result.deletedCount} evento(s) pendente(s) removido(s) da fila.`,
  });
});

router.get('/events/rejected', async (req, res) => {
  const { page, limit, skip } = parsePaginationQuery(req.query as Record<string, unknown>, {
    limit: 20,
    maxLimit: 100,
  });
  const filter = { status: 'rejected' as const };
  const [rows, total] = await Promise.all([
    EventModel.find(filter).sort({ updatedAt: -1, createdAt: -1 }).skip(skip).limit(limit).lean(),
    EventModel.countDocuments(filter),
  ]);
  res.json({
    items: rows.map((r) => toAdminPendingEventListItem(r as Record<string, unknown>)),
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  });
});

/** Status no Mongo dos eventos criados numa coleta Apify+Gemini (passos 4–6 do admin). */
router.post('/events/collect-outcome', async (req, res) => {
  const raw = req.body?.eventIds;
  const eventIds = Array.isArray(raw) ? raw.map((id: unknown) => String(id)) : [];
  const snapshot = await getCollectOutcomeForEventIds(eventIds);
  res.json(snapshot);
});

/** Reextrai eventos do OCR já salvo (sem nova coleta Apify). */
/** Recoloca publicados/recusados de hoje deste @ na fila pending (sem Apify/Gemini). */
/** Apaga coleta salva (stories + eventos do último post) para liberar novo Apify. */
router.post('/instagram/purge-stored-collection', async (req, res) => {
  const raw = req.body?.username ?? req.query?.username;
  if (raw == null || String(raw).trim() === '') {
    res.status(400).json({ message: 'username é obrigatório', code: 'username_required' });
    return;
  }
  const confirm = req.body?.confirm === true;
  if (!confirm) {
    res.status(400).json({
      message: 'Envie confirm: true para apagar a coleta salva (irreversível).',
      code: 'confirm_required',
    });
    return;
  }
  const username = normalizeUsername(String(raw));
  try {
    const { purgeStoredPostCollection } = await import(
      '../services/instagram/instagramStoredPostCollection'
    );
    const result = await purgeStoredPostCollection(username);
    res.json({
      ok: true,
      ...result,
      message:
        result.deletedStories > 0 || result.deletedEvents > 0
          ? `Coleta apagada: ${result.deletedStories} slide(s) e ${result.deletedEvents} evento(s). Agora pode usar 3. Coletar posts.`
          : 'Nenhuma coleta salva para apagar — já pode coletar.',
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(502).json({ message, code: 'purge_stored_collection_failed' });
  }
});

router.post('/instagram/reopen-source-events-review', async (req, res) => {
  const raw = req.body?.username ?? req.query?.username;
  if (raw == null || String(raw).trim() === '') {
    res.status(400).json({ message: 'username é obrigatório', code: 'username_required' });
    return;
  }
  const username = normalizeUsername(String(raw));
  try {
    const { revertInstagramSourceEventsToPendingForDay } = await import(
      '../services/instagram/instagramSourceEventsToday'
    );
    const { revertedIds } = await revertInstagramSourceEventsToPendingForDay(username);
    res.json({
      ok: true,
      username,
      revertedIds,
      message:
        revertedIds.length > 0
          ? `${revertedIds.length} evento(s) voltaram para pending — use 4. Revisar.`
          : 'Nenhum evento publicado/recusado de hoje para reabrir (pending já está na fila).',
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(502).json({ message, code: 'reopen_source_events_failed' });
  }
});

router.post('/instagram/reprocess-extraction', async (req, res) => {
  const raw = req.body?.username ?? req.query?.username;
  if (raw == null || String(raw).trim() === '') {
    res.status(400).json({ message: 'username é obrigatório', code: 'username_required' });
    return;
  }
  const username = normalizeUsername(String(raw));
  const rejectLinkedPending = req.body?.rejectLinkedPending !== false;
  try {
    const { reprocessLatestPostExtractionForUsername } = await import(
      '../services/instagram/reprocessStoryExtraction'
    );
    const result = await reprocessLatestPostExtractionForUsername(username, {
      rejectLinkedPending,
    });
    const outcome = result.outcome;
    const createdEventIds =
      outcome.status === 'pending_created'
        ? outcome.eventIds?.length
          ? outcome.eventIds
          : [outcome.eventId]
        : [];
    res.json({
      ok: true,
      username: result.username,
      slidesInGroup: result.slidesInGroup,
      rejectedPendingEventIds: result.rejectedPendingEventIds,
      outcomeStatus: outcome.status,
      createdEventIds,
      message:
        createdEventIds.length > 0
          ? `${createdEventIds.length} evento(s) pending criado(s) a partir do OCR salvo.`
          : 'Reprocessamento concluído sem novos pending (veja outcomeStatus).',
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    // eslint-disable-next-line no-console
    console.error('[admin] reprocess-extraction', message);
    res.status(502).json({ message, code: 'reprocess_extraction_failed' });
  }
});

router.get('/events/:id', async (req, res) => {
  const raw = await EventModel.findOne({ id: req.params.id }).lean();
  if (!raw) return res.status(404).json({ message: 'Evento não encontrado' });
  const row = raw as Record<string, unknown>;
  const status = String(row.status || '');
  if (status === 'pending') {
    const item = toAdminPendingEventListItem(row);
    let extractedText = row.extractedText as string | undefined;
    const mediaId = row.sourceMediaId as string | undefined;
    if (!extractedText && mediaId) {
      const story = await InstagramStoryModel.findOne({ instagramMediaId: mediaId }).lean();
      extractedText = story?.ocrText as string | undefined;
    }
    return res.json({
      ...item,
      sourceMediaId: mediaId,
      extractedText: extractedText ? extractedText.slice(0, 2000) : undefined,
    });
  }
  res.json(toAppEvent(row));
});

router.patch('/events/:id', async (req, res) => {
  const raw = await EventModel.findOne({ id: req.params.id }).lean();
  if (!raw) return res.status(404).json({ message: 'Evento não encontrado' });

  const previousStatus = String((raw as Record<string, unknown>).status || '');
  const body = req.body as Partial<AdminEventPatchPayload>;
  const patch: Record<string, unknown> = { ...raw };
  const editable = [
    'title',
    'description',
    'date',
    'dayLabel',
    'startTime',
    'endTime',
    'price',
    'category',
    'venueId',
    'venueName',
    'address',
    'neighborhood',
    'coordinates',
    'imageUrl',
    'externalLink',
    'status',
    'municipalityIbgeId',
    'municipalityName',
    'municipalityUf',
    'geoPrecision',
    'citySlug',
    'isOnline',
  ] as const;

  for (const key of editable) {
    if (body[key] !== undefined) patch[key] = body[key];
  }

  if (body.artists !== undefined) {
    const artists = normalizeEventArtistsFromValues(body.artists);
    if (artists?.length) {
      patch.artists = artists;
    } else {
      delete patch.artists;
      delete patch.artist;
    }
  }

  if (body.date || body.startTime || body.endTime) {
    const schedule = ensureEventScheduleFields({
      date: (patch.date as string) || formatYmdInBahia(new Date()),
      dayLabel: patch.dayLabel as string | undefined,
      startTime: (patch.startTime as string) || '',
      endTime: (patch.endTime as string) || undefined,
    });
    Object.assign(patch, schedule);
    if (body.date && !body.dayLabel) {
      patch.dayLabel = dayLabelForEvent(schedule.date, new Date());
    }
    if (isValidYmd(schedule.date)) {
      patch.startDate = bahiaYmdHmToStartDate(schedule.date, schedule.startTime || '20:00');
    }
  }

  if (body.venueId) {
    const venue = await VenueModel.findOne({ id: body.venueId }).lean();
    if (venue) {
      const v = venue as Record<string, unknown>;
      patch.venueName = v.name;
      patch.address = v.address;
      patch.neighborhood = v.neighborhood;
      patch.coordinates = v.coordinates;
      if (v.municipalityIbgeId) {
        patch.municipalityIbgeId = v.municipalityIbgeId;
        patch.municipalityName = v.municipalityName;
        patch.municipalityUf = v.municipalityUf;
      }
    }
  }

  const venueForMunicipality = patch.venueId
    ? await VenueModel.findOne({ id: String(patch.venueId) }).lean()
    : null;
  ensureMunicipalityOnRecord(patch, venueForMunicipality as Record<string, unknown> | null);

  if (body.coordinates !== undefined) {
    syncEventLocationFromCoordinates(patch);
    if (body.geoPrecision !== undefined) {
      patch.geoPrecision = body.geoPrecision;
    }
  } else if (body.geoPrecision !== undefined) {
    patch.geoPrecision = body.geoPrecision;
  }

  const nextStatus = body.status !== undefined ? String(body.status) : String(patch.status || '');
  const isPublishing = nextStatus === 'published';
  if (isPublishing) {
    const missing = listMissingEventPublishFields(patch);
    if (missing.length > 0) {
      return res.status(400).json({
        code: 'event_publish_validation_failed',
        message: formatMissingEventPublishMessage(missing),
        missingFields: missing,
      });
    }
  }

  const effectiveStatus = nextStatus || previousStatus;
  const locationFieldsTouched =
    body.address !== undefined ||
    body.venueName !== undefined ||
    body.neighborhood !== undefined;
  const coordinatesInBody = body.coordinates !== undefined;
  const needsGeo = shouldRefreshGeocodeOnAdminPatch(patch, {
    locationFieldsTouched,
    coordinatesInBody,
    effectiveStatus: String(effectiveStatus),
    isPublishing,
  });

  if (needsGeo) {
    if (
      locationFieldsTouched ||
      (coordinatesInBody === false &&
        (patch.coordinates == null || patch.location == null))
    ) {
      clearCoordinatesForGeocodeRefresh(patch);
    }
    try {
      const { doc: withGeo } = await ensureEventGeoOnPublish(patch);
      Object.assign(patch, withGeo);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      // eslint-disable-next-line no-console
      console.error('[admin] patch geocode', message);
      return res.status(502).json({
        code: 'patch_geocode_failed',
        message: `Não foi possível geocodificar antes de salvar: ${message}`,
      });
    }
  }

  if (typeof patch.title === 'string' && patch.title.trim()) {
    const title = sanitizeEventTitle(patch.title);
    patch.title = title;
    if (typeof patch.description === 'string') {
      patch.description = sanitizeEventDescription(patch.description, title);
    }
  }
  if (typeof patch.venueName === 'string' && patch.venueName.trim()) {
    patch.venueName = sanitizeEventVenueName(patch.venueName);
  }
  if (typeof patch.address === 'string' && patch.address.trim()) {
    patch.address = sanitizeEventAddress(patch.address);
  }
  if (typeof patch.neighborhood === 'string' && patch.neighborhood.trim()) {
    patch.neighborhood = sanitizeEventNeighborhood(patch.neighborhood);
  }

  patch.updatedAt = new Date().toISOString();
  patch.manualOverride = true;
  patch.manuallyEdited = true;
  await upsertEventWithEnrichment(patch, {
    bindToId: true,
    authoritative: true,
    manualOverride: true,
    manuallyEdited: true,
  });
  invalidatePublicEventsListCache();
  const updated = await EventModel.findOne({ id: req.params.id }).lean();
  notifyOnPublishTransition(previousStatus, updated as Record<string, unknown>);
  const status = String((updated as Record<string, unknown>).status || '');
  if (status === 'pending' || status === 'pending_location') {
    res.json(toAdminPendingEventListItem(updated as Record<string, unknown>));
    return;
  }
  res.json(toAppEvent(updated as Record<string, unknown>));
});

router.delete('/events/:id', async (req, res) => {
  const exists = await EventModel.findOne({ id: req.params.id }).select('id').lean();
  if (!exists) {
    return res.status(404).json({ message: 'Evento não encontrado' });
  }
  await purgeEventById(req.params.id);
  invalidatePublicEventsListCache();
  res.json({ success: true });
});

router.post('/events/:id/push-notify', async (req, res) => {
  if (!isWebPushConfigured()) {
    return res.status(503).json({
      message: 'Notificações push não configuradas no servidor (defina VAPID_PUBLIC_KEY e VAPID_PRIVATE_KEY).',
    });
  }

  const raw = await EventModel.findOne({ id: req.params.id }).lean();
  if (!raw) return res.status(404).json({ message: 'Evento não encontrado' });

  const status = String((raw as Record<string, unknown>).status || '');
  if (MANUAL_EVENT_PUSH_BLOCKED_STATUSES.has(status)) {
    return res.status(400).json({
      message:
        'Só é possível notificar eventos já no mapa e ainda no ar (não pendente, rejeitado ou encerrado).',
      status,
    });
  }

  const ev = toAppEvent(raw as Record<string, unknown>);
  const dispatch = await notifyNewPublishedEvent(ev);
  const pushMeta = await recordEventPushDispatch(ev.id, dispatch);

  if (dispatch.subscriptionCount === 0) {
    return res.json({
      success: true,
      eventId: ev.id,
      message:
        'Nenhum aparelho inscrito em “Avisar eventos”. Cadastre usuários de teste com o chip no mapa antes de enviar.',
      ...dispatch,
      ...pushMeta,
    });
  }

  res.json({
    success: true,
    eventId: ev.id,
    message: `Push enviado para ${dispatch.sent} de ${dispatch.subscriptionCount} inscrição(ões).`,
    ...dispatch,
    ...pushMeta,
  });
});

router.post('/events/:id/approve', async (req, res) => {
  const raw = await EventModel.findOne({ id: req.params.id }).lean();
  if (!raw) return res.status(404).json({ message: 'Evento não encontrado' });

  const previousStatus = String((raw as Record<string, unknown>).status || '');
  const row = raw as Record<string, unknown>;
  const venueId = String(row.venueId || '');
  const venueDoc = venueId
    ? ((await VenueModel.findOne({ id: venueId }).lean()) as Record<string, unknown> | null)
    : null;
  let publishDoc: Record<string, unknown> = {
    ...row,
    status: 'published',
    updatedAt: new Date().toISOString(),
  };
  ensureMunicipalityOnRecord(publishDoc, venueDoc);
  const eventYmd = String(publishDoc.date || '').trim();
  const todayYmd = formatYmdInBahia(new Date());
  if (isValidYmd(eventYmd) && dayDiffYmd(todayYmd, eventYmd) < 0) {
    return res.status(400).json({
      code: 'event_date_in_past',
      message: 'Data do evento já passou — ajuste a data antes de publicar no mapa.',
      missingFields: ['date'],
    });
  }
  const missingBeforePublish = listMissingEventPublishFields(publishDoc);
  if (missingBeforePublish.length > 0) {
    return res.status(400).json({
      code: 'event_publish_validation_failed',
      message: formatMissingEventPublishMessage(missingBeforePublish),
      missingFields: missingBeforePublish,
    });
  }
  try {
    const { doc: withGeo } = await ensureEventGeoOnPublish(publishDoc);
    publishDoc = withGeo;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    // eslint-disable-next-line no-console
    console.error('[admin] approve geocode', message);
    return res.status(502).json({
      code: 'approve_geocode_failed',
      message: `Não foi possível geocodificar para publicar: ${message}`,
    });
  }
  const normalizedPublish = normalizeEventPayload(publishDoc, { preserveCuratorialStatus: false });
  normalizedPublish.status = 'published';

  const dup = await findExactContentDuplicate({
    candidate: normalizedPublish,
    excludeEventId: req.params.id,
  });
  if (dup.isDuplicate) {
    return res.status(409).json({
      code: 'duplicate_event_publish',
      message:
        'Já existe um evento publicado (ou na fila) com o mesmo conteúdo. Ajuste o card ou recuse o duplicado.',
      existingEventId: dup.existingEventId,
    });
  }

  normalizedPublish.manuallyEdited = true;
  await upsertEventWithEnrichment(normalizedPublish, {
    bindToId: true,
    authoritative: true,
    manuallyEdited: true,
  });
  invalidatePublicEventsListCache();
  const updated = await EventModel.findOne({ id: req.params.id }).lean();
  if (updated) {
    await upsertValidatedVenueLocationFromPublishedEvent(updated as Record<string, unknown>);
  }
  notifyOnPublishTransition(previousStatus, updated as Record<string, unknown>);
  const published = {
    ...toAppEvent((updated || normalizedPublish) as Record<string, unknown>),
    status: 'published' as const,
  };
  res.json(published);
});

router.post('/events/:id/reject', async (req, res) => {
  const raw = await EventModel.findOne({ id: req.params.id }).lean();
  if (!raw) return res.status(404).json({ message: 'Evento não encontrado' });

  const updatedAt = new Date().toISOString();
  await upsertEventWithEnrichment(
    { ...(raw as Record<string, unknown>), status: 'rejected', updatedAt },
    { bindToId: true, authoritative: true }
  );
  invalidatePublicEventsListCache();
  res.json({ success: true, id: req.params.id, status: 'rejected' });
});

/** Volta para fila de revisão (ex.: recusou ou publicou por engano). */
/** Duplica evento existente para outras datas (recorrência semanal / cópia rápida). */
router.post('/events/:id/duplicate-dates', async (req, res) => {
  const raw = await EventModel.findOne({ id: req.params.id }).lean();
  if (!raw) return res.status(404).json({ message: 'Evento não encontrado' });

  const datesRaw = req.body?.dates;
  const dates = Array.isArray(datesRaw)
    ? datesRaw.map((d: unknown) => String(d).trim()).filter((d) => isValidYmd(d))
    : [];
  if (dates.length === 0) {
    return res.status(400).json({ message: 'Envie dates[] com datas YYYY-MM-DD' });
  }
  if (dates.length > 12) {
    return res.status(400).json({ message: 'Máximo de 12 datas por vez' });
  }

  const base = raw as Record<string, unknown>;
  const created: ReturnType<typeof toAdminPendingEventListItem>[] = [];
  const publishMode = req.body?.publishNow === true;

  for (const dateYmd of dates) {
    const schedule = ensureEventScheduleFields({
      date: dateYmd,
      dayLabel: dayLabelForEvent(dateYmd, new Date()),
      startTime: String(base.startTime || '20:00'),
      endTime: base.endTime as string | undefined,
    });

    const externalId = uuidv4();
    const source = String(base.source || 'platform');
    const idPrefix =
      source === 'organizer' ? 'organizer' : source === 'flyer_ia' ? 'flyer_ia' : 'evt_dup';
    const id = `${idPrefix}-${externalId}`;

    const clone: Record<string, unknown> = {
      ...base,
      id,
      externalId,
      date: schedule.date,
      dayLabel: schedule.dayLabel,
      startTime: schedule.startTime,
      endTime: schedule.endTime,
      startDate: bahiaYmdHmToStartDate(schedule.date, schedule.startTime || '20:00'),
      status: publishMode ? 'published' : 'pending',
      duplicatedFromEventId: req.params.id,
      updatedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      interestedCount: 0,
      goingCount: 0,
      currentAttendees: 0,
      confirmationsCount: 0,
      disputesCount: 0,
      evidenceCount: 0,
    };

    delete clone.eventPushNotifiedAt;
    delete clone.eventPushLastSent;
    delete clone.eventPushLastSubscriptionCount;

    const venueDoc = clone.venueId
      ? ((await VenueModel.findOne({ id: String(clone.venueId) }).lean()) as Record<
          string,
          unknown
        > | null)
      : null;
    ensureMunicipalityOnRecord(clone, venueDoc);

    if (publishMode) {
      const missing = listMissingEventPublishFields(clone);
      if (missing.length > 0) {
        return res.status(400).json({
          code: 'event_publish_validation_failed',
          message: formatMissingEventPublishMessage(missing),
          missingFields: missing,
        });
      }
      try {
        const { doc: withGeo } = await ensureEventGeoOnPublish(clone);
        Object.assign(clone, withGeo);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        return res.status(502).json({
          code: 'duplicate_geocode_failed',
          message: `Não foi possível geocodificar: ${message}`,
        });
      }
    }

    const normalized = normalizeEventPayload(clone, { preserveCuratorialStatus: false });
    const dup = await findExactContentDuplicate({ candidate: normalized });
    if (dup.isDuplicate) {
      continue;
    }

    const saved = await upsertEventWithEnrichment(normalized, {
      manualOverride: normalized.manualOverride === true,
    });
    const stored = await EventModel.findOne({ id: saved.eventId }).lean();
    if (publishMode) {
      notifyOnPublishTransition(String(base.status || ''), normalized);
    }
    created.push(toAdminPendingEventListItem((stored || normalized) as Record<string, unknown>));
  }

  invalidatePublicEventsListCache();
  res.status(201).json({
    created,
    count: created.length,
    publishNow: publishMode,
  });
});

router.post('/events/:id/revert-to-pending', async (req, res) => {
  const raw = await EventModel.findOne({ id: req.params.id }).lean();
  if (!raw) return res.status(404).json({ message: 'Evento não encontrado' });

  const previousStatus = String((raw as Record<string, unknown>).status || '');
  if (!canRevertEventToPending(previousStatus)) {
    return res.status(400).json({
      message: `Só é possível reabrir revisão a partir de recusado ou publicado (status atual: ${previousStatus || 'desconhecido'}).`,
      code: 'revert_not_allowed',
      status: previousStatus,
    });
  }

  const updatedAt = new Date().toISOString();
  await upsertEventWithEnrichment(
    { ...(raw as Record<string, unknown>), status: 'pending', updatedAt },
    { bindToId: true, authoritative: true }
  );
  invalidatePublicEventsListCache();
  const updated = await EventModel.findOne({ id: req.params.id }).lean();
  res.json({
    success: true,
    id: req.params.id,
    previousStatus,
    status: 'pending',
    item: toAdminPendingEventListItem((updated || raw) as Record<string, unknown>),
  });
});

router.get('/instagram-profiles', async (req, res) => {
  const { page, limit, skip } = parsePaginationQuery(req.query as Record<string, unknown>, {
    limit: 50,
    maxLimit: 200,
  });
  const [rows, total] = await Promise.all([
    MonitoredInstagramProfileModel.find().sort({ username: 1 }).skip(skip).limit(limit).lean(),
    MonitoredInstagramProfileModel.countDocuments(),
  ]);
  res.json({
    items: rows as unknown as MonitoredInstagramProfile[],
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  });
});

router.get('/instagram-profiles/lookup', async (req, res) => {
  try {
    const { lookupMonitoredInstagramProfile } = await import(
      '../services/instagram/lookupMonitoredInstagramProfile'
    );
    const postUrlRaw = req.query.postUrl ?? req.query.instagramPostUrl;
    const postUrl =
      postUrlRaw != null && String(postUrlRaw).trim() !== '' ? String(postUrlRaw).trim() : undefined;
    const { parseInstagramPostUrl } = await import('../services/instagram/parseInstagramPostUrl');
    const parsedPost = postUrl ? parseInstagramPostUrl(postUrl) : null;
    const username = normalizeUsername(
      String(req.query.username || parsedPost?.usernameHint || '')
    );
    if (!username && !parsedPost) {
      return res.status(400).json({
        message: 'Informe username ou URL do post/reel',
        code: 'username_or_post_url_required',
      });
    }
    const lookupUser = username || parsedPost?.usernameHint || '';
    const result = lookupUser ? await lookupMonitoredInstagramProfile(lookupUser) : null;
    const payload = result ?? {
      username: lookupUser,
      monitored: false,
      instagramRole: 'content_source_only' as const,
      canCollectApifyPostsWithoutCadastro: true,
    };
    if (parsedPost) {
      Object.assign(payload, {
        parsedInstagramPost: {
          canonicalUrl: parsedPost.canonicalUrl,
          shortcode: parsedPost.shortcode,
          usernameHint: parsedPost.usernameHint,
        },
      });
    }
    res.json(payload);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ message, code: 'profile_lookup_failed' });
  }
});

router.post('/instagram-profiles/register-single', async (req, res) => {
  try {
    const { registerSingleMonitoredInstagramProfile } = await import(
      '../services/instagram/registerSingleMonitoredInstagramProfile'
    );
    const username = normalizeUsername(String(req.body?.username || ''));
    if (!username) {
      return res.status(400).json({ message: 'username é obrigatório' });
    }
    const venueId = req.body?.venueId != null ? String(req.body.venueId).trim() : '';
    if (!venueId) {
      return res.status(400).json({
        message: 'venueId é obrigatório (cadastre o estabelecimento com CEP antes)',
        code: 'venue_id_required',
      });
    }
    const active = req.body?.active !== false;
    const result = await registerSingleMonitoredInstagramProfile({ username, venueId, active });
    if (result.status === 'already_monitored') {
      return res.status(409).json({
        message: `Perfil @${username} já está monitorado`,
        profile: result.profile,
        code: 'profile_already_monitored',
      });
    }
    res.status(201).json({
      message: `@${username} cadastrado para monitoramento (individual) → ${result.venueId}`,
      profile: result.profile,
      venueId: result.venueId,
      code: 'profile_registered',
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    const code =
      err && typeof err === 'object' && 'code' in err && err.code === 'venue_location_required'
        ? 'venue_location_required'
        : 'profile_register_failed';
    return res.status(400).json({ message, code });
  }
});

router.post('/instagram-profiles', async (req, res) => {
  try {
    const username = normalizeUsername(String(req.body?.username || ''));
    const venueId = String(req.body?.venueId || '').trim();
    if (!username || !venueId) {
      return res.status(400).json({ message: 'username e venueId são obrigatórios' });
    }

    const { assertVenueEligibleForInstagramMonitoring } = await import(
      '../services/geo/venueMapLocationPolicy'
    );
    const venueExists = await VenueModel.findOne({ id: venueId }).lean();
    try {
      assertVenueEligibleForInstagramMonitoring(
        venueExists as Record<string, unknown> | null,
        `@${username}`
      );
    } catch (venueErr: unknown) {
      const message = venueErr instanceof Error ? venueErr.message : String(venueErr);
      const code =
        venueErr &&
        typeof venueErr === 'object' &&
        'code' in venueErr &&
        venueErr.code === 'venue_location_required'
          ? 'venue_location_required'
          : 'venue_not_eligible';
      return res.status(400).json({ message, code, venueId });
    }

    const existing = await MonitoredInstagramProfileModel.findOne({ username }).lean();
    if (existing) {
      return res.status(409).json({ message: 'Perfil já monitorado', profile: existing });
    }

    const now = new Date().toISOString();
    const profile: MonitoredInstagramProfile = {
      id: uuidv4(),
      username,
      instagramUrl: req.body?.instagramUrl || `https://instagram.com/${username}`,
      venueId,
      active: req.body?.active !== false,
      createdAt: now,
      updatedAt: now,
    };

    await MonitoredInstagramProfileModel.create(profile);
    await VenueModel.findOneAndUpdate(
      { id: venueId },
      {
        instagramUsername: username,
        instagramSource: 'admin_profile_link',
        updatedAt: now,
      }
    );
    res.status(201).json(profile);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    const code = err && typeof err === 'object' && 'code' in err ? Number((err as { code: number }).code) : 0;
    if (code === 11000) {
      return res.status(409).json({ message: 'Perfil já monitorado (username duplicado)' });
    }
    // eslint-disable-next-line no-console
    console.error('[admin] POST /instagram-profiles', err);
    res.status(500).json({ message: 'Erro ao cadastrar perfil Instagram', error: message });
  }
});

router.get('/instagram/collect-jobs/:jobId', async (req, res) => {
  const { getInstagramCollectionJobForPoll } = await import(
    '../services/instagram/instagramCollectionJobRunner'
  );
  res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  const job = await getInstagramCollectionJobForPoll(req.params.jobId);
  if (!job) return res.status(404).json({ message: 'Job de coleta não encontrado' });
  const row = job as {
    id: string;
    status: string;
    targetUsername?: string;
    summary?: Record<string, unknown>;
    result?: Record<string, unknown>;
    error?: string;
    runs?: number;
    createdAt?: string;
    updatedAt?: string;
    completedAt?: string;
  };
  res.json({
    jobId: row.id,
    status: row.status,
    jobKind: (row as { jobKind?: string }).jobKind ?? 'instagrapi_batch',
    targetUsername: row.targetUsername,
    runs: row.runs ?? 0,
    summary: row.summary,
    result: row.result,
    error: row.error,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    completedAt: row.completedAt,
  });
});

router.post('/instagram/collect-once', async (req, res) => {
  const { handleAdminInstagramCollectOnce } = await import(
    '../services/instagram/adminInstagramCollectRoute'
  );
  await handleAdminInstagramCollectOnce(req, res, 'instagrapi');
});

router.post('/instagram/collect-once-apify', async (req, res) => {
  const { handleAdminInstagramCollectOnce } = await import(
    '../services/instagram/adminInstagramCollectRoute'
  );
  await handleAdminInstagramCollectOnce(req, res, 'apify');
});

router.post('/instagram/collect-apify-gemini-stories', async (req, res) => {
  const { handleAdminInstagramCollectApifyGemini } = await import(
    '../services/instagram/adminInstagramCollectApifyGeminiRoute'
  );
  await handleAdminInstagramCollectApifyGemini(req, res, 'stories');
});

router.post('/instagram/collect-apify-gemini-posts', async (req, res) => {
  const { handleAdminInstagramCollectApifyGemini } = await import(
    '../services/instagram/adminInstagramCollectApifyGeminiRoute'
  );
  await handleAdminInstagramCollectApifyGemini(req, res, 'posts');
});

router.post('/instagram/collect-apify-gemini-reels', async (req, res) => {
  const { handleAdminInstagramCollectApifyGeminiReels } = await import(
    '../services/instagram/adminInstagramCollectApifyGeminiReelsRoute'
  );
  await handleAdminInstagramCollectApifyGeminiReels(req, res);
});

router.post('/instagram/register-and-collect', async (req, res) => {
  try {
    const username = normalizeUsername(String(req.body?.username || ''));
    if (!username) {
      return res.status(400).json({ message: 'username é obrigatório' });
    }
    const providerRaw = String(req.body?.provider || 'instagrapi').trim().toLowerCase();
    const provider = providerRaw === 'apify' ? 'apify' : 'instagrapi';
    const maxStories = Number(req.body?.maxStories ?? 1);
    const { registerAndCollectInstagram } = await import(
      '../services/instagram/registerAndCollectInstagram'
    );
    const venueId =
      req.body?.venueId != null ? String(req.body.venueId).trim() : undefined;
    const result = await registerAndCollectInstagram({
      username,
      venueId,
      provider,
      maxStoriesPerRun: Number.isFinite(maxStories) ? Math.max(1, maxStories) : 1,
    });
    const { collection } = result;
    if (collection.code === 'collection_profile_not_found') {
      return res.status(404).json(result);
    }
    const httpStatus = collection.success ? 200 : 502;
    res.status(httpStatus).json(result);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    const code =
      err && typeof err === 'object' && 'code' in err && err.code === 'venue_location_required'
        ? 'venue_location_required'
        : 'register_and_collect_failed';
    return res.status(400).json({ message, code });
  }
});

router.patch('/instagram-profiles/:id', async (req, res) => {
  const profile = await MonitoredInstagramProfileModel.findOne({ id: req.params.id });
  if (!profile) return res.status(404).json({ message: 'Perfil não encontrado' });

  if (req.body?.venueId) {
    const venue = await VenueModel.findOne({ id: String(req.body.venueId) }).lean();
    if (!venue) return res.status(400).json({ message: 'venueId inválido' });
    profile.set('venueId', venue.id);
  }
  if (req.body?.username) profile.set('username', normalizeUsername(String(req.body.username)));
  if (req.body?.instagramUrl) profile.set('instagramUrl', String(req.body.instagramUrl));
  if (typeof req.body?.active === 'boolean') profile.set('active', req.body.active);
  profile.set('updatedAt', new Date().toISOString());
  await profile.save();
  res.json(profile.toObject());
});

export default router;
