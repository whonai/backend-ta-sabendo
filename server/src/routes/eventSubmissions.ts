import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import EventSubmissionModel, {
  EVENT_SUBMISSION_STATUSES,
  type EventSubmissionStatus,
} from '../models/eventSubmission';
import { getRequestUserId } from '../middleware/requireAuth';
import { requireAdmin } from '../middleware/requireAdmin';
import { simpleRateLimit } from '../middleware/simpleRateLimit';
import { isValidHttpUrl, normalizeHttpUrl } from '../utils/isValidHttpUrl';

const router = Router();

const submitRateLimit = simpleRateLimit({
  windowMs: 15 * 60 * 1000,
  max: 8,
  keyPrefix: 'event-submission:',
});

function isEventSubmissionStatus(value: string): value is EventSubmissionStatus {
  return (EVENT_SUBMISSION_STATUSES as readonly string[]).includes(value);
}

router.post('/', submitRateLimit, async (req, res) => {
  try {
    const body = req.body as { postUrl?: string; contact?: string; citySlug?: string };
    const postUrl = normalizeHttpUrl(body.postUrl || '');
    if (!isValidHttpUrl(postUrl)) {
      return res.status(400).json({ message: 'Informe um link válido (http ou https)' });
    }
    const contact = (body.contact || '').trim().slice(0, 120);
    const citySlug = (body.citySlug || '').trim().toLowerCase().slice(0, 80);
    const userId = getRequestUserId(req);
    const now = new Date().toISOString();
    const id = uuidv4();
    await EventSubmissionModel.create({
      id,
      postUrl,
      ...(contact ? { contact } : {}),
      ...(citySlug ? { citySlug } : {}),
      ...(userId ? { userId } : {}),
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    });
    res.status(201).json({
      success: true,
      id,
      status: 'pending',
      message:
        'Recebemos seu link! Nossa equipe vai conferir as informações e publicar seu evento na agenda em breve.',
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Erro ao enviar solicitação';
    res.status(500).json({ message });
  }
});

/** Status público das divulgações (ids salvos no dispositivo). */
router.get('/status', async (req, res) => {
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
  const rows = await EventSubmissionModel.find({ id: { $in: ids } })
    .select({ id: 1, postUrl: 1, status: 1, createdAt: 1 })
    .lean();
  const items = rows.map((row) => {
    const r = row as Record<string, unknown>;
    const postUrl = String(r.postUrl || '');
    return {
      id: String(r.id || ''),
      postUrl,
      title: postUrl,
      status: String(r.status || 'pending'),
      createdAt: r.createdAt ? String(r.createdAt) : undefined,
    };
  });
  res.json({ items });
});

router.get('/', requireAdmin, async (req, res) => {
  const statusRaw = typeof req.query.status === 'string' ? req.query.status : 'pending';
  const status = isEventSubmissionStatus(statusRaw) ? statusRaw : 'pending';
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 30));
  const skip = (page - 1) * limit;

  const filter = { status };
  const [total, rows] = await Promise.all([
    EventSubmissionModel.countDocuments(filter),
    EventSubmissionModel.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
  ]);

  const items = rows.map((row) => {
    const r = row as Record<string, unknown>;
    return {
      id: String(r.id || ''),
      postUrl: String(r.postUrl || ''),
      contact: r.contact ? String(r.contact) : undefined,
      citySlug: r.citySlug ? String(r.citySlug) : undefined,
      userId: r.userId ? String(r.userId) : undefined,
      status: String(r.status || 'pending'),
      createdAt: String(r.createdAt || ''),
      updatedAt: String(r.updatedAt || ''),
    };
  });

  const totalPages = Math.max(1, Math.ceil(total / limit));
  res.json({ items, page, limit, total, totalPages, status });
});

router.patch('/:id', requireAdmin, async (req, res) => {
  const id = req.params.id.trim();
  const body = req.body as { status?: string };
  const nextStatus = (body.status || '').trim().toLowerCase();
  if (!isEventSubmissionStatus(nextStatus) || nextStatus === 'pending') {
    return res.status(400).json({ message: 'Status inválido. Use published ou rejected.' });
  }
  const updatedAt = new Date().toISOString();
  const row = await EventSubmissionModel.findOneAndUpdate(
    { id },
    { $set: { status: nextStatus, updatedAt } },
    { new: true }
  ).lean();
  if (!row) {
    return res.status(404).json({ message: 'Solicitação não encontrada' });
  }
  const r = row as Record<string, unknown>;
  res.json({
    id: String(r.id || ''),
    status: String(r.status || ''),
    updatedAt,
  });
});

export default router;