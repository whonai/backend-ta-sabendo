import { Router } from 'express';
import { dispatchSymplaGithubWorkflow } from '../services/motor/dispatchSymplaGithubWorkflow';
import { runSymplaMotorCollect } from '../services/motor/runSymplaMotorCollect';
import { evaluateFootballCronScheduleStatus } from '../services/motor-football/footballScraperRunReport';
import { evaluateSymplaCronScheduleStatus } from '../services/motor/symplaScraperRunReport';

const DEFAULT_CITY_SLUG = 'feira-de-santana-ba';

const router = Router();

const CITY_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function parseCitySlug(raw: unknown): string {
  if (typeof raw === 'string' && raw.trim()) {
    const slug = raw.trim().toLowerCase();
    if (!CITY_SLUG_PATTERN.test(slug)) {
      throw new Error('citySlug inválido — use o formato sympla, ex.: feira-de-santana-ba');
    }
    return slug;
  }
  const fromEnv = process.env.SYMPLA_CITY?.trim() || process.env.SYMPPLA_CITY_SLUG?.trim();
  return fromEnv || DEFAULT_CITY_SLUG;
}

function parseMaxEvents(raw: unknown): number | undefined {
  const fromEnv = process.env.SYMPPLA_MAX_EVENTS?.trim();
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : fromEnv ? Number(fromEnv) : NaN;
  if (Number.isFinite(n) && n > 0) return Math.min(500, Math.floor(n));
  return undefined;
}

router.post('/motor/sympla/collect', async (req, res) => {
  try {
    const citySlug = parseCitySlug(req.body?.citySlug);
    const maxEventPages = parseMaxEvents(req.body?.maxEvents);

    const runInline =
      process.env.SYMPPLA_COLLECT_INLINE === '1' ||
      process.env.SYMPPLA_COLLECT_INLINE === 'true';

    if (!runInline) {
      const dispatched = await dispatchSymplaGithubWorkflow({
        citySlug,
        maxEvents: maxEventPages,
      });
      return res.json({
        ok: true,
        mode: dispatched.mode,
        citySlug: dispatched.citySlug,
        maxEvents: dispatched.maxEvents,
        actionsUrl: dispatched.actionsUrl,
        repository: dispatched.repository,
        message:
          'Coleta enfileirada no GitHub Actions. Acompanhe o progresso na aba Actions do repositório.',
      });
    }

    const result = await runSymplaMotorCollect({ citySlug, maxEventPages });
    return res.json({
      ok: true,
      mode: 'inline',
      ...result,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Falha na coleta Sympla';
    res.status(500).json({ ok: false, message });
  }
});

router.get('/motor/sympla/scraper-runs', async (req, res) => {
  const limitRaw = Number(req.query.limit);
  const limit = Number.isFinite(limitRaw) ? Math.min(100, Math.max(1, Math.floor(limitRaw))) : 30;
  const { MongoClient } = await import('mongodb');

  const uri = (process.env.MONGODB_URI ?? '').trim();
  if (!uri) {
    return res.json({
      items: [],
      count: 0,
      cronSchedule: { stale: false, lastCronFinishedAt: null },
      footballCronSchedule: { stale: false, lastCronFinishedAt: null },
    });
  }

  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 20_000 });
  try {
    await client.connect();
    const dbName =
      process.env.MONGODB_DB?.trim() ||
      (() => {
        try {
          const path = new URL(uri.replace('mongodb+srv://', 'https://').replace('mongodb://', 'https://'))
            .pathname;
          return path.replace(/^\//, '').split('?')[0] || 'ta_rolando';
        } catch {
          return 'ta_rolando';
        }
      })();
    const col = client.db(dbName).collection('scraper_runs');
    function finishedAtIso(doc: unknown): string | null {
      const finishedAt =
        doc && typeof doc === 'object' && 'finishedAt' in doc
          ? (doc as { finishedAt?: unknown }).finishedAt
          : undefined;
      if (!finishedAt) return null;
      if (typeof finishedAt === 'string') return finishedAt;
      if (finishedAt instanceof Date) return finishedAt.toISOString();
      return null;
    }

    const [rows, lastSymplaCron, lastFootballCron] = await Promise.all([
      col
        .find({ source: { $in: ['sympla', 'api_football'] } })
        .sort({ finishedAt: -1 })
        .limit(limit)
        .toArray(),
      col.findOne(
        { source: 'sympla', trigger: 'cron' },
        { sort: { finishedAt: -1 }, projection: { finishedAt: 1 } }
      ),
      col.findOne(
        { source: 'api_football', trigger: 'cron' },
        { sort: { finishedAt: -1 }, projection: { finishedAt: 1 } }
      ),
    ]);

    res.json({
      items: rows,
      count: rows.length,
      cronSchedule: evaluateSymplaCronScheduleStatus(finishedAtIso(lastSymplaCron)),
      footballCronSchedule: evaluateFootballCronScheduleStatus(finishedAtIso(lastFootballCron)),
    });
  } finally {
    await client.close().catch(() => undefined);
  }
});

router.get('/motor/sympla/recent', async (req, res) => {
  const limitRaw = Number(req.query.limit);
  const limit = Number.isFinite(limitRaw) ? Math.min(100, Math.max(1, Math.floor(limitRaw))) : 20;
  const MotorSymplaEventModel = (await import('../models/motorSymplaEvent')).default;
  const rows = await MotorSymplaEventModel.find({ source: 'sympla' })
    .sort({ scraped_at: -1 })
    .limit(limit)
    .lean();
  res.json({ items: rows, count: rows.length });
});

export default router;