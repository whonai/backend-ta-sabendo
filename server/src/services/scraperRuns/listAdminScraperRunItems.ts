import { MongoClient } from 'mongodb';
import RadarRunLogModel from '../../models/radarRunLog';
import { evaluateArenaFontenovaCronScheduleStatus } from '../motor-arena-fontenova/arenaFontenovaScraperRunReport';
import { evaluateClickFeiraCronScheduleStatus } from '../motor-clickfeira/clickfeiraScraperRunReport';
import { evaluateFootballCronScheduleStatus } from '../motor-football/footballScraperRunReport';
import { evaluateInstagramRadarCronScheduleStatus } from '../instagram/instagramRadarScraperRunReport';
import { evaluatePidaCronScheduleStatus } from '../motor-pida/pidaScraperRunReport';
import { evaluateSescCronScheduleStatus } from '../motor-sesc/sescScraperRunReport';
import { evaluateSymplaCronScheduleStatus } from '../motor/symplaScraperRunReport';
import { evaluateTicketmakerCronScheduleStatus } from '../motor-ticketmaker/ticketmakerScraperRunReport';
import { SHOTGUN_CRON_SCHEDULE_PAUSED } from '../motor-shotgun/shotgunScraperRunReport';
import { ALL_SCRAPER_RUN_SOURCES } from './scraperRunAdminMeta';
import { mergeAdminScraperRunItems } from './mergeAdminScraperRunItems';
import type { RadarRunLogLike } from './mapRadarRunLogToAdminItem';

const SCRAPER_RUN_SOURCES = ALL_SCRAPER_RUN_SOURCES;

function dbNameFromUri(uri: string): string {
  const fromEnv = process.env.MONGODB_DB?.trim();
  if (fromEnv) return fromEnv;
  try {
    const path = new URL(uri.replace('mongodb+srv://', 'https://').replace('mongodb://', 'https://'))
      .pathname;
    return path.replace(/^\//, '').split('?')[0] || 'ta_rolando';
  } catch {
    return 'ta_rolando';
  }
}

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

export type AdminScraperRunsPayload = {
  items: ReturnType<typeof mergeAdminScraperRunItems>;
  count: number;
  cronSchedule: ReturnType<typeof evaluateSymplaCronScheduleStatus>;
  footballCronSchedule: ReturnType<typeof evaluateFootballCronScheduleStatus>;
  sescCronSchedule: ReturnType<typeof evaluateSescCronScheduleStatus>;
  ticketmakerCronSchedule: ReturnType<typeof evaluateTicketmakerCronScheduleStatus>;
  arenaFontenovaCronSchedule: ReturnType<typeof evaluateArenaFontenovaCronScheduleStatus>;
  pidaCronSchedule: ReturnType<typeof evaluatePidaCronScheduleStatus>;
  instagramRadarCronSchedule: ReturnType<typeof evaluateInstagramRadarCronScheduleStatus>;
  clickfeiraCronSchedule: ReturnType<typeof evaluateClickFeiraCronScheduleStatus>;
  shotgunCronSchedule: typeof SHOTGUN_CRON_SCHEDULE_PAUSED;
};

export function emptyAdminScraperRunsPayload(): AdminScraperRunsPayload {
  return {
    items: [],
    count: 0,
    cronSchedule: evaluateSymplaCronScheduleStatus(null),
    footballCronSchedule: evaluateFootballCronScheduleStatus(null),
    sescCronSchedule: evaluateSescCronScheduleStatus(null),
    ticketmakerCronSchedule: evaluateTicketmakerCronScheduleStatus(null),
    arenaFontenovaCronSchedule: evaluateArenaFontenovaCronScheduleStatus(null),
    pidaCronSchedule: evaluatePidaCronScheduleStatus(null),
    instagramRadarCronSchedule: evaluateInstagramRadarCronScheduleStatus(null),
    clickfeiraCronSchedule: evaluateClickFeiraCronScheduleStatus(null),
    shotgunCronSchedule: SHOTGUN_CRON_SCHEDULE_PAUSED,
  };
}

async function loadRadarRunLogs(fetchLimit: number): Promise<RadarRunLogLike[]> {
  const rows = await RadarRunLogModel.find()
    .sort({ executedAt: -1 })
    .limit(fetchLimit)
    .lean();
  return rows as RadarRunLogLike[];
}

export async function buildAdminScraperRunsPayload(limit: number): Promise<AdminScraperRunsPayload> {
  const uri = (process.env.MONGODB_URI ?? '').trim();
  if (!uri) return emptyAdminScraperRunsPayload();

  const fetchCap = Math.min(100, Math.max(limit, limit * 2));
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 20_000 });

  try {
    await client.connect();
    const col = client.db(dbNameFromUri(uri)).collection('scraper_runs');
    const lastCronProjection = {
      sort: { finishedAt: -1 as const },
      projection: { finishedAt: 1 },
    };

    const [
      rows,
      radarLogs,
      lastSymplaCron,
      lastFootballCron,
      lastSescCron,
      lastTicketmakerCron,
      lastArenaFontenovaCron,
      lastPidaCron,
      lastInstagramRadarCron,
      lastClickFeiraCron,
    ] = await Promise.all([
      col
        .find({ source: { $in: [...SCRAPER_RUN_SOURCES] } })
        .sort({ finishedAt: -1 })
        .limit(fetchCap)
        .toArray(),
      loadRadarRunLogs(fetchCap),
      col.findOne({ source: 'sympla', trigger: 'cron' }, lastCronProjection),
      col.findOne({ source: 'api_football', trigger: 'cron' }, lastCronProjection),
      col.findOne({ source: 'sesc', trigger: 'cron' }, lastCronProjection),
      col.findOne({ source: 'ticketmaker', trigger: 'cron' }, lastCronProjection),
      col.findOne({ source: 'arena_fontenova', trigger: 'cron' }, lastCronProjection),
      col.findOne({ source: 'pida', trigger: 'cron' }, lastCronProjection),
      col.findOne({ source: 'instagram_radar', trigger: 'cron' }, lastCronProjection),
      col.findOne({ source: 'clickfeira', trigger: 'cron' }, lastCronProjection),
    ]);

    const items = mergeAdminScraperRunItems(
      rows as Record<string, unknown>[],
      radarLogs,
      limit
    );

    return {
      items,
      count: items.length,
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
      clickfeiraCronSchedule: evaluateClickFeiraCronScheduleStatus(
        finishedAtIso(lastClickFeiraCron)
      ),
      shotgunCronSchedule: SHOTGUN_CRON_SCHEDULE_PAUSED,
    };
  } finally {
    await client.close().catch(() => undefined);
  }
}