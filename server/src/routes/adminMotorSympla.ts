import { Router } from 'express';
import { dispatchSymplaGithubWorkflow } from '../services/motor/dispatchSymplaGithubWorkflow';
import { runSymplaMotorCollect } from '../services/motor/runSymplaMotorCollect';
import { evaluateArenaFontenovaCronScheduleStatus } from '../services/motor-arena-fontenova/arenaFontenovaScraperRunReport';
import { evaluateFootballCronScheduleStatus } from '../services/motor-football/footballScraperRunReport';
import { evaluateInstagramRadarCronScheduleStatus } from '../services/instagram/instagramRadarScraperRunReport';
import { evaluateSescCronScheduleStatus } from '../services/motor-sesc/sescScraperRunReport';
import { evaluateSymplaCronScheduleStatus } from '../services/motor/symplaScraperRunReport';
import { evaluateTicketmakerCronScheduleStatus } from '../services/motor-ticketmaker/ticketmakerScraperRunReport';
import { evaluatePidaCronScheduleStatus } from '../services/motor-pida/pidaScraperRunReport';

const DEFAULT_CITY_SLUG = 'feira-de-santana-ba';

const SCRAPER_RUN_SOURCES = [
  'sympla',
  'api_football',
  'sesc',
  'ticketmaker',
  'arena_fontenova',
  'pida',
  'instagram_radar',
] as const;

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
  const fromEnv = process.env.SYMPLA_MAX_EVENTS?.trim() || process.env.SYMPPLA_MAX_EVENTS?.trim();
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
      cronSchedule: evaluateSymplaCronScheduleStatus(null),
      footballCronSchedule: evaluateFootballCronScheduleStatus(null),
      sescCronSchedule: evaluateSescCronScheduleStatus(null),
      ticketmakerCronSchedule: evaluateTicketmakerCronScheduleStatus(null),
      arenaFontenovaCronSchedule: evaluateArenaFontenovaCronScheduleStatus(null),
      pidaCronSchedule: evaluatePidaCronScheduleStatus(null),
      instagramRadarCronSchedule: evaluateInstagramRadarCronScheduleStatus(null),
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

    const lastCronProjection = {
      sort: { finishedAt: -1 as const },
      projection: { finishedAt: 1 },
    };

    const [
      rows,
      lastSymplaCron,
      lastFootballCron,
      lastSescCron,
      lastTicketmakerCron,
      lastArenaFontenovaCron,
      lastPidaCron,
      lastInstagramRadarCron,
    ] = await Promise.all([
      col
        .find({ source: { $in: [...SCRAPER_RUN_SOURCES] } })
        .sort({ finishedAt: -1 })
        .limit(limit)
        .toArray(),
      col.findOne({ source: 'sympla', trigger: 'cron' }, lastCronProjection),
      col.findOne({ source: 'api_football', trigger: 'cron' }, lastCronProjection),
      col.findOne({ source: 'sesc', trigger: 'cron' }, lastCronProjection),
      col.findOne({ source: 'ticketmaker', trigger: 'cron' }, lastCronProjection),
      col.findOne({ source: 'arena_fontenova', trigger: 'cron' }, lastCronProjection),
      col.findOne({ source: 'pida', trigger: 'cron' }, lastCronProjection),
      col.findOne({ source: 'instagram_radar', trigger: 'cron' }, lastCronProjection),
    ]);

    res.json({
      items: rows,
      count: rows.length,
      cronSchedule: evaluateSymplaCronScheduleStatus(finishedAtIso(lastSymplaCron)),
      footballCronSchedule: evaluateFootballCronScheduleStatus(finishedAtIso(lastFootballCron)),
      sescCronSchedule: evaluateSescCronScheduleStatus(finishedAtIso(lastSescCron)),
      ticketmakerCronSchedule: evaluateTicketmakerCronScheduleStatus(
        finishedAtIso(lastTicketmakerCron)
      ),
      arenaFontenovaCronSchedule: evaluateArenaFontenovaCronScheduleStatus(
        finishedAtIso(lastArenaFontenovaCron)
      ),
      pidaCronSchedule: evaluatePidaCronScheduleStatus(finishedAtIso(lastPidaCron)),
      instagramRadarCronSchedule: evaluateInstagramRadarCronScheduleStatus(
        finishedAtIso(lastInstagramRadarCron)
      ),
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