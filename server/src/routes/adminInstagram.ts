import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import EventModel from '../models/event';
import InstagramStoryModel from '../models/instagramStory';
import MonitoredInstagramProfileModel from '../models/monitoredInstagramProfile';
import VenueModel from '../models/venue';
import { toAdminPendingEventListItem, toAppEvent } from '../mappers';
import { AdminPendingEvent, MonitoredInstagramProfile } from '../types';
import { dayLabelForEvent, ensureEventScheduleFields, formatYmdInBahia } from '../utils/eventSchedule';
import { buildVenueDocFromBody } from './adminVenues';
import { writeInstagramError } from '../services/instagram/instagramApiErrors';
import { collectionResponseFromSummary } from '../services/instagram/collectionCycleTypes';
import { parsePaginationQuery } from '../utils/pagination';
import { MANUAL_EVENT_PUSH_BLOCKED_STATUSES } from '../constants/manualEventPush';
import { notifyOnPublishTransition } from '../services/eventPublish';
import { ensureMunicipalityOnRecord } from '../services/geo/municipalityResolver';
import { recordEventPushDispatch } from '../services/push/recordEventPushDispatch';
import { isWebPushConfigured, notifyNewPublishedEvent } from '../services/push/webPushService';

const router = Router();

function normalizeUsername(raw: string): string {
  return raw.trim().replace(/^@/, '').toLowerCase();
}

router.get('/events/pending', async (req, res) => {
  const { page, limit, skip } = parsePaginationQuery(req.query as Record<string, unknown>, {
    limit: 20,
    maxLimit: 100,
  });
  const filter = { status: 'pending' as const };
  const [rows, total] = await Promise.all([
    EventModel.find(filter).sort({ detectedAt: -1, createdAt: -1 }).skip(skip).limit(limit).lean(),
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
  const body = req.body as Partial<AdminPendingEvent>;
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
  ] as const;

  for (const key of editable) {
    if (body[key] !== undefined) patch[key] = body[key];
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

  patch.updatedAt = new Date().toISOString();
  await EventModel.findOneAndUpdate({ id: req.params.id }, patch, { upsert: true });
  const updated = await EventModel.findOne({ id: req.params.id }).lean();
  notifyOnPublishTransition(previousStatus, updated as Record<string, unknown>);
  const status = String((updated as Record<string, unknown>).status || '');
  if (status === 'pending') {
    res.json(toAdminPendingEventListItem(updated as Record<string, unknown>));
    return;
  }
  res.json(toAppEvent(updated as Record<string, unknown>));
});

router.delete('/events/:id', async (req, res) => {
  const result = await EventModel.deleteOne({ id: req.params.id });
  if (!result.deletedCount) {
    return res.status(404).json({ message: 'Evento não encontrado' });
  }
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
  const publishDoc: Record<string, unknown> = {
    ...row,
    status: 'published',
    updatedAt: new Date().toISOString(),
  };
  ensureMunicipalityOnRecord(publishDoc, venueDoc);
  await EventModel.findOneAndUpdate({ id: req.params.id }, publishDoc);
  const updated = await EventModel.findOne({ id: req.params.id }).lean();
  notifyOnPublishTransition(previousStatus, updated as Record<string, unknown>);
  const published = {
    ...toAppEvent((updated || publishDoc) as Record<string, unknown>),
    status: 'published' as const,
  };
  res.json(published);
});

router.post('/events/:id/reject', async (req, res) => {
  const raw = await EventModel.findOne({ id: req.params.id }).lean();
  if (!raw) return res.status(404).json({ message: 'Evento não encontrado' });

  const updatedAt = new Date().toISOString();
  await EventModel.findOneAndUpdate(
    { id: req.params.id },
    { ...raw, status: 'rejected', updatedAt }
  );
  res.json({ success: true, id: req.params.id, status: 'rejected' });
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

router.post('/instagram-profiles/register-single', async (req, res) => {
  try {
    const { registerSingleMonitoredInstagramProfile } = await import(
      '../services/instagram/registerSingleMonitoredInstagramProfile'
    );
    const username = normalizeUsername(String(req.body?.username || ''));
    if (!username) {
      return res.status(400).json({ message: 'username é obrigatório' });
    }
    const venueId = req.body?.venueId != null ? String(req.body.venueId).trim() : undefined;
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
    return res.status(400).json({ message, code: 'profile_register_failed' });
  }
});

router.post('/instagram-profiles', async (req, res) => {
  try {
    const username = normalizeUsername(String(req.body?.username || ''));
    const venueId = String(req.body?.venueId || '').trim();
    if (!username || !venueId) {
      return res.status(400).json({ message: 'username e venueId são obrigatórios' });
    }

    const venueExists = await VenueModel.findOne({ id: venueId }).lean();
    if (!venueExists) {
      const inlineVenue = buildVenueDocFromBody(
        (req.body?.venue || {}) as Parameters<typeof buildVenueDocFromBody>[0],
        venueId
      );
      if (!inlineVenue) {
        return res.status(400).json({
          message:
            'Estabelecimento não encontrado. Grave antes com POST /api/admin/venues ou envie venue { id, name, coordinates } no mesmo body.',
          venueId,
        });
      }
      await VenueModel.findOneAndUpdate({ id: venueId }, inlineVenue, { upsert: true, new: true });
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
  const { getInstagramCollectionJob } = await import(
    '../services/instagram/instagramCollectionJobRunner'
  );
  const job = await getInstagramCollectionJob(req.params.jobId);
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
  const usernameRaw = req.query.username ?? req.body?.username;
  const username = usernameRaw ? normalizeUsername(String(usernameRaw)) : undefined;
  const sync =
    String(req.query.sync ?? req.body?.sync ?? '')
      .trim()
      .toLowerCase() === 'true';
  // eslint-disable-next-line no-console
  console.log(
    `[Instagram] Coleta manual via POST /api/admin/instagram/collect-once${
      username ? ` @${username}` : ''
    }${sync ? ' (sync)' : ' (async job)'}`
  );

  if (sync) {
    const { InstagramCollectorService } = await import('../services/instagram/InstagramCollectorService');
    const collector = InstagramCollectorService.createDefault();
    const maxStories = Number(req.query.maxStories ?? req.body?.maxStories ?? 1);
    try {
      const summary = await collector.runCollectionCycle({
        username,
        maxStoriesPerRun: Number.isFinite(maxStories) ? Math.max(1, maxStories) : 1,
      });
      const payload = collectionResponseFromSummary(summary);
      if (payload.code === 'collection_profile_not_found') {
        return res.status(404).json(payload);
      }
      res.json(payload);
    } catch (err: unknown) {
      // eslint-disable-next-line no-console
      console.error('[Instagram] Coleta manual falhou:', err);
      writeInstagramError(res, err);
    }
    return;
  }

  try {
    const {
      createInstagramCollectionJob,
      runInstagramCollectionJobInBackground,
    } = await import('../services/instagram/instagramCollectionJobRunner');
    const jobId = await createInstagramCollectionJob(username);
    runInstagramCollectionJobInBackground(jobId, username);
    res.status(202).json({
      accepted: true,
      jobId,
      status: 'queued',
      message:
        'Coleta em segundo plano (1 story por vez no banco). Consulte GET /api/admin/instagram/collect-jobs/:jobId',
      pollPath: `/api/admin/instagram/collect-jobs/${jobId}`,
    });
  } catch (err: unknown) {
    // eslint-disable-next-line no-console
    console.error('[Instagram] Falha ao enfileirar coleta:', err);
    writeInstagramError(res, err);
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
