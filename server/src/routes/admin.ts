import { Router } from 'express';
import EventModel from '../models/event';
import ModerationFlagModel from '../models/moderationFlag';
import { toAppEvent } from '../mappers';
import { AppEvent, ModerationFlag } from '../types';
import adminInstagramRouter from './adminInstagram';
import adminInstagramRadarRouter from './adminInstagramRadar';
import adminMotorSymplaRouter from './adminMotorSympla';
import adminFlyerIaRouter from './adminFlyerIa';
import adminEventsMotorRouter from './adminEventsMotor';
import adminUsersStatsRouter from './adminUsersStats';
import adminPublishMapEventRouter from './adminPublishMapEvent';
import adminPublishTextEventsRouter from './adminPublishTextEvents';
import adminVenuesRouter from './adminVenues';
import adminEventParticipantsRouter from './adminEventParticipants';
import adminEventEngagementRouter from './adminEventEngagement';
import adminEventDiagnosticsRouter from './adminEventDiagnostics';
import { requireAdmin } from '../middleware/requireAdmin';
import { bearerUserId } from '../auth/bearer';
import {
  clearActiveCityBroadcastBanner,
  publishCityBroadcastBanner,
  validateCityBroadcastMessage,
} from '../services/cityBroadcastService';
import { invalidatePublicEventsListCache } from '../services/events/publicEventsListCache';
import { upsertEventWithEnrichment } from '../services/events/eventIngestionService';
import { rememberDeletedEvent } from '../services/events/deletedEvents';

const router = Router();

router.use(requireAdmin);

router.use(adminVenuesRouter);
/** Rotas literais (/events/stats, /events/engagement, …) antes de /events/:id */
router.use(adminEventEngagementRouter);
router.use(adminEventDiagnosticsRouter);
router.use(adminEventParticipantsRouter);
router.use(adminEventsMotorRouter);
router.use(adminUsersStatsRouter);
router.use(adminPublishMapEventRouter);
router.use(adminPublishTextEventsRouter);
router.use(adminFlyerIaRouter);
router.use(adminMotorSymplaRouter);
router.use(adminInstagramRouter);
router.use(adminInstagramRadarRouter);

router.get('/pending-events', async (_req, res) => {
  const rows = await EventModel.find({ status: 'unconfirmed' }).lean();
  res.json(rows.map(r => toAppEvent(r as Record<string, unknown>)));
});

router.patch('/events/:id/approve', async (req, res) => {
  const raw = await EventModel.findOne({ id: req.params.id }).lean();
  if (!raw) return res.status(404).json({ message: 'Evento não encontrado' });

  const ev = toAppEvent(raw as Record<string, unknown>);
  ev.status = 'confirmed';
  ev.updatedAt = new Date().toISOString();
  await upsertEventWithEnrichment(
    {
      ...(raw as Record<string, unknown>),
      status: 'confirmed',
      updatedAt: ev.updatedAt,
      manuallyEdited: true,
    },
    { bindToId: true, authoritative: true, manuallyEdited: true }
  );
  invalidatePublicEventsListCache();
  res.json(ev);
});

router.patch('/events/:id/reject', async (req, res) => {
  const found = await rememberDeletedEvent(req.params.id);
  const result = found ? await EventModel.deleteOne({ id: req.params.id }) : null;
  if (!result?.deletedCount) {
    return res.status(404).json({ message: 'Evento não encontrado' });
  }
  invalidatePublicEventsListCache();
  res.json({ success: true });
});

router.get('/flags', async (_req, res) => {
  const flags = await ModerationFlagModel.find().lean();
  res.json(flags as unknown as ModerationFlag[]);
});

router.patch('/flags/:id/resolve', async (req, res) => {
  const flag = await ModerationFlagModel.findOne({ id: req.params.id });
  if (!flag) return res.status(404).json({ message: 'Flag não encontrada' });

  flag.set({ status: 'resolved', updatedAt: new Date().toISOString() });
  await flag.save();
  res.json({ success: true });
});

router.post('/broadcast', async (req, res) => {
  try {
    const normalized = validateCityBroadcastMessage(req.body?.message);
    const publishedByUserId = bearerUserId(req) || undefined;
    const banner = await publishCityBroadcastBanner(normalized, publishedByUserId);
    res.json({ success: true, banner });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'message inválido';
    res.status(400).json({ message });
  }
});

router.delete('/broadcast', async (_req, res) => {
  const cleared = await clearActiveCityBroadcastBanner();
  res.json({ success: true, cleared });
});

export default router;
