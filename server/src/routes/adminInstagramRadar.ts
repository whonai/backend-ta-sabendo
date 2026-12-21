import { Router } from 'express';
import { MongoClient } from 'mongodb';
import { v4 as uuidv4 } from 'uuid';
import InstagramRadarProfileModel from '../models/instagramRadarProfile';
import { normalizeInstagramRadarHandle } from '../services/instagram/normalizeInstagramRadarHandle';
import { evaluateInstagramRadarCronScheduleStatus } from '../services/instagram/instagramRadarScraperRunReport';
import {
  runInstagramRadarCollectByUrl,
  validateInstagramRadarMediaUrl,
} from '../services/instagram/instagramRadarCollectByUrl';
import {
  createInstagramRadarUrlCollectJob,
  runInstagramRadarUrlCollectJobInBackground,
} from '../services/instagram/instagramRadarUrlCollectJobRunner';
import { assertApifyCollectAllowed, ApifyCollectBlockedError } from '../services/instagram/instagramStoredPostCollection';
import EventModel from '../models/event';
import { toAdminPendingEventListItem } from '../mappers';
import { findLatestRadarRunLog } from '../services/instagram/persistRadarRunLog';
import { dispatchInstagramRadarGithubWorkflow } from '../services/instagram/dispatchInstagramRadarGithubWorkflow';
import { runInstagramRadarCollectPipeline } from '../services/instagram/runInstagramRadarCollectPipeline';
import { splitInstagramUrlQueueInput } from '../services/instagram/instagramUrlQueueInput';
import { parseInstagramTestHandlesEnv } from '../services/instagram/normalizeInstagramRadarHandle';
import { buildAdminReviewQueueFilter } from '../services/events/adminReviewQueueFilter';

const router = Router();

export type InstagramRadarProfileDto = {
  id: string;
  handle: string;
  active: boolean;
  venueId: string | null;
  consecutiveEmptyRuns: number;
  lastScrapedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

function toDto(row: Record<string, unknown>): InstagramRadarProfileDto {
  const lastScrapedAt = row.lastScrapedAt;
  const createdAt = row.createdAt;
  const updatedAt = row.updatedAt;
  return {
    id: String(row.id),
    handle: String(row.handle),
    active: Boolean(row.active ?? true),
    venueId: row.venueId ? String(row.venueId) : null,
    consecutiveEmptyRuns: Number(row.consecutiveEmptyRuns ?? 0),
    lastScrapedAt:
      lastScrapedAt instanceof Date
        ? lastScrapedAt.toISOString()
        : lastScrapedAt
          ? String(lastScrapedAt)
          : null,
    createdAt:
      createdAt instanceof Date ? createdAt.toISOString() : String(createdAt ?? new Date().toISOString()),
    updatedAt:
      updatedAt instanceof Date ? updatedAt.toISOString() : String(updatedAt ?? new Date().toISOString()),
  };
}

function finishedAtFromDoc(doc: unknown): string | null {
  const finishedAt =
    doc && typeof doc === 'object' && 'finishedAt' in doc
      ? (doc as { finishedAt?: unknown }).finishedAt
      : undefined;
  if (!finishedAt) return null;
  if (typeof finishedAt === 'string') return finishedAt;
  if (finishedAt instanceof Date) return finishedAt.toISOString();
  return null;
}

router.get('/instagram-radar/post-run-summary', async (_req, res) => {
  const pendingFilter = buildAdminReviewQueueFilter();
  const [lastRun, pendingCount, pendingPreview] = await Promise.all([
    findLatestRadarRunLog(),
    EventModel.countDocuments(pendingFilter),
    EventModel.find(pendingFilter)
      .sort({ startDate: -1, createdAt: -1 })
      .limit(20)
      .lean(),
  ]);
  res.json({
    lastRun,
    /** @deprecated use GET /admin/events/pending — mantido para compat. com painéis antigos. */
    pendingEvents: [],
    pendingCount,
    pendingPreviewPage: {
      items: pendingPreview.map((r) =>
        toAdminPendingEventListItem(r as Record<string, unknown>)
      ),
      total: pendingCount,
    },
  });
});

router.get('/instagram-radar', async (_req, res) => {
  const rows = await InstagramRadarProfileModel.find().sort({ createdAt: -1 }).lean();

  let cronSchedule = evaluateInstagramRadarCronScheduleStatus(null);
  const uri = (process.env.MONGODB_URI ?? '').trim();
  if (uri) {
    const client = new MongoClient(uri, { serverSelectionTimeoutMS: 15_000 });
    try {
      await client.connect();
      const dbName = process.env.MONGODB_DB?.trim() || 'ta_rolando';
      const lastCron = await client
        .db(dbName)
        .collection('scraper_runs')
        .findOne(
          { source: 'instagram_radar', trigger: 'cron' },
          { sort: { finishedAt: -1 }, projection: { finishedAt: 1 } }
        );
      cronSchedule = evaluateInstagramRadarCronScheduleStatus(finishedAtFromDoc(lastCron));
    } catch {
      /* agenda indisponível — mantém stale */
    } finally {
      await client.close().catch(() => undefined);
    }
  }

  res.json({
    items: rows.map((r) => toDto(r as Record<string, unknown>)),
    cronSchedule,
  });
});

router.post('/instagram-radar', async (req, res) => {
  const inputRaw = String(req.body?.handle ?? req.body?.username ?? req.body?.profile ?? '').trim();
  const normalized = normalizeInstagramRadarHandle(inputRaw);
  if (!normalized.ok) {
    res.status(400).json({ message: normalized.message, code: normalized.code });
    return;
  }

  const existing = await InstagramRadarProfileModel.findOne({ handle: normalized.handle }).lean();
  if (existing) {
    res.status(409).json({
      message: `@${normalized.handle} já está cadastrado no Radar IG.`,
      code: 'duplicate_handle',
      profile: toDto(existing as Record<string, unknown>),
    });
    return;
  }

  const now = new Date();
  const doc = {
    id: uuidv4(),
    handle: normalized.handle,
    active: true,
    consecutiveEmptyRuns: 0,
    lastScrapedAt: null,
    createdAt: now,
    updatedAt: now,
  };

  await InstagramRadarProfileModel.create(doc);
  res.status(201).json({ profile: toDto(doc as unknown as Record<string, unknown>) });
});

router.patch('/instagram-radar/:id', async (req, res) => {
  const row = await InstagramRadarProfileModel.findOne({ id: req.params.id }).lean();
  if (!row) {
    res.status(404).json({ message: 'Perfil não encontrado.' });
    return;
  }

  const activeRaw = req.body?.active;
  const nextActive =
    typeof activeRaw === 'boolean' ? activeRaw : !(row as Record<string, unknown>).active;

  const now = new Date();
  const update: Record<string, unknown> = { active: nextActive, updatedAt: now };
  if (nextActive) {
    update.consecutiveEmptyRuns = 0;
  }

  await InstagramRadarProfileModel.updateOne({ id: req.params.id }, update);
  const updated = await InstagramRadarProfileModel.findOne({ id: req.params.id }).lean();
  res.json({ profile: toDto(updated as Record<string, unknown>) });
});

router.delete('/instagram-radar/:id', async (req, res) => {
  const deleted = await InstagramRadarProfileModel.findOneAndDelete({ id: req.params.id }).lean();
  if (!deleted) {
    res.status(404).json({ message: 'Perfil não encontrado.' });
    return;
  }
  res.json({ ok: true, profile: toDto(deleted as Record<string, unknown>) });
});

function parseTestHandlesInput(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim();
}

function parseInstagramUrlsInput(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim();
}

router.post('/instagram-radar/collect', async (req, res) => {
  try {
    const testHandlesRaw = parseTestHandlesInput(
      req.body?.testHandles ?? req.body?.instagramTestHandles ?? req.body?.overrideHandles
    );
    const instagramUrlsRaw = parseInstagramUrlsInput(
      req.body?.instagramUrls ?? req.body?.overrideUrls ?? req.body?.urls
    );

    const runInline =
      process.env.INSTAGRAM_RADAR_COLLECT_INLINE === '1' ||
      process.env.INSTAGRAM_RADAR_COLLECT_INLINE === 'true';

    if (!runInline) {
      const dispatched = await dispatchInstagramRadarGithubWorkflow({
        testHandles: testHandlesRaw,
        instagramUrls: instagramUrlsRaw,
      });
      const urlCount = splitInstagramUrlQueueInput(instagramUrlsRaw).length;
      const handleCount = parseInstagramTestHandlesEnv(testHandlesRaw).length;
      return res.json({
        ok: true,
        mode: dispatched.mode,
        testHandles: dispatched.testHandles,
        instagramUrls: dispatched.instagramUrls,
        handleCount,
        urlCount,
        actionsUrl: dispatched.actionsUrl,
        repository: dispatched.repository,
        message:
          'Coleta Radar IG enfileirada no GitHub Actions. Acompanhe na aba Actions do repositório.',
      });
    }

    const prevHandles = process.env.INSTAGRAM_TEST_HANDLES;
    const prevUrls = process.env.INSTAGRAM_RADAR_OVERRIDE_URLS;
    try {
      if (testHandlesRaw) process.env.INSTAGRAM_TEST_HANDLES = testHandlesRaw;
      else delete process.env.INSTAGRAM_TEST_HANDLES;
      if (instagramUrlsRaw) process.env.INSTAGRAM_RADAR_OVERRIDE_URLS = instagramUrlsRaw;
      else delete process.env.INSTAGRAM_RADAR_OVERRIDE_URLS;

      const result = await runInstagramRadarCollectPipeline();
      return res.json({
        ok: true,
        mode: 'inline',
        durationMs: result.durationMs,
        handleCount: result.batch.results.length,
        overrideUrls: result.overrideUrls,
        urlQueueProcessed: result.urlQueue.processed.length,
        urlQueueRemaining: result.urlQueue.remainingQueued,
        metrics: result.metrics,
        message: 'Coleta Radar IG inline concluída no servidor.',
      });
    } finally {
      if (prevHandles != null) process.env.INSTAGRAM_TEST_HANDLES = prevHandles;
      else delete process.env.INSTAGRAM_TEST_HANDLES;
      if (prevUrls != null) process.env.INSTAGRAM_RADAR_OVERRIDE_URLS = prevUrls;
      else delete process.env.INSTAGRAM_RADAR_OVERRIDE_URLS;
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Falha ao disparar coleta Radar IG';
    res.status(500).json({ ok: false, message });
  }
});

router.post('/instagram-radar/collect-by-url', async (req, res) => {
  const urlRaw = String(req.body?.url ?? req.body?.instagramUrl ?? req.body?.postUrl ?? '').trim();
  const forceReprocess =
    req.body?.force === true ||
    req.body?.forceReprocess === true ||
    String(req.body?.force ?? '').trim() === '1';
  const wantsSync =
    req.query.sync === 'true' ||
    req.body?.sync === true ||
    String(req.query.sync ?? req.body?.sync ?? '').trim() === '1';

  if (!wantsSync) {
    const validation = validateInstagramRadarMediaUrl(urlRaw);
    if (!validation.ok) {
      res.status(400).json({
        success: false,
        code: validation.code,
        message: validation.message,
        resultStatus: 'error',
        events: [],
      });
      return;
    }
    const usernameHint = validation.parsed.usernameHint?.replace(/^@/, '').toLowerCase();
    try {
      await assertApifyCollectAllowed(usernameHint, { postUrl: validation.parsed.canonicalUrl });
    } catch (gateErr: unknown) {
      if (gateErr instanceof ApifyCollectBlockedError) {
        res.status(409).json({
          success: false,
          code: gateErr.code,
          message: gateErr.message,
          resultStatus: 'error',
          events: [],
          apifyCollectGate: gateErr.gate,
        });
        return;
      }
      throw gateErr;
    }

    const jobId = await createInstagramRadarUrlCollectJob();
    runInstagramRadarUrlCollectJobInBackground(jobId, urlRaw, { forceReprocess });
    // eslint-disable-next-line no-console
    console.log(`[Instagram][RadarUrl] 202 async job=${jobId} sync=false`);
    res.status(202).json({
      async: true,
      jobId,
      status: 'queued',
      jobKind: 'instagram_radar_url',
      message:
        'Coleta Radar IG iniciada (Apify + Gemini). Pode levar alguns minutos — acompanhe pelo jobId.',
      pollPath: `/api/admin/instagram/collect-jobs/${jobId}`,
    });
    return;
  }

  try {
    const payload = await runInstagramRadarCollectByUrl(urlRaw, { forceReprocess });
    res.json(payload);
  } catch (err: unknown) {
    const code =
      err && typeof err === 'object' && 'code' in err ? String((err as { code: unknown }).code) : 'radar_url_collect_failed';
    const message = err instanceof Error ? err.message : String(err);
    const httpStatus =
      err && typeof err === 'object' && 'httpStatus' in err
        ? Number((err as { httpStatus: unknown }).httpStatus)
        : code === 'url_required' || code === 'invalid_instagram_url'
          ? 400
          : 502;
    const gate =
      err && typeof err === 'object' && 'gate' in err ? (err as { gate: unknown }).gate : undefined;
    res.status(Number.isFinite(httpStatus) ? httpStatus : 502).json({
      success: false,
      code,
      message,
      resultStatus: 'error',
      events: [],
      ...(gate != null ? { apifyCollectGate: gate } : {}),
    });
  }
});

export default router;