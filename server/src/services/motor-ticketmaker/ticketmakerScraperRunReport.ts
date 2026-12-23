import { MongoClient } from 'mongodb';
import { randomUUID } from 'node:crypto';
import { TICKETMAKER_SOURCE } from './ticketmakerConstants';
import type { TicketmakerCollectSummary } from './runTicketmakerCollect';
import { insertScraperRunRecord } from '../scraperRuns/insertScraperRunRecord';

export type TicketmakerScraperTrigger = 'manual' | 'cron' | 'local';

/** Cron `scrape-ticketmaker.yml` — ter/qui/dom 11h30 e 18h30 BRT; maior folga qui.→dom. (~65h). */
export const TICKETMAKER_CRON_SCHEDULE_STALE_MS = 96 * 60 * 60 * 1000;

export const TICKETMAKER_CRON_SCHEDULE_STALE_ALERT =
  '⚠️ A cron de coleta TicketMaker não rodou no prazo esperado (ter/qui/dom 11h30 e 18h30 BRT)';

export type TicketmakerCronScheduleStatus = {
  stale: boolean;
  lastCronFinishedAt: string | null;
  alertMessage?: string;
};

export function evaluateTicketmakerCronScheduleStatus(
  lastCronFinishedAt: string | null,
  nowMs: number = Date.now()
): TicketmakerCronScheduleStatus {
  if (!lastCronFinishedAt) {
    return {
      stale: true,
      lastCronFinishedAt: null,
      alertMessage: TICKETMAKER_CRON_SCHEDULE_STALE_ALERT,
    };
  }
  const finishedMs = Date.parse(lastCronFinishedAt);
  if (!Number.isFinite(finishedMs)) {
    return {
      stale: true,
      lastCronFinishedAt,
      alertMessage: TICKETMAKER_CRON_SCHEDULE_STALE_ALERT,
    };
  }
  const stale = nowMs - finishedMs > TICKETMAKER_CRON_SCHEDULE_STALE_MS;
  return {
    stale,
    lastCronFinishedAt,
    alertMessage: stale ? TICKETMAKER_CRON_SCHEDULE_STALE_ALERT : undefined,
  };
}

export function resolveTicketmakerScraperTrigger(
  env: NodeJS.ProcessEnv = process.env
): TicketmakerScraperTrigger {
  const ghEvent = env.GITHUB_EVENT_NAME?.trim();
  if (ghEvent === 'workflow_dispatch') return 'manual';
  if (ghEvent === 'schedule') return 'cron';
  if (ghEvent) return 'cron';
  return 'local';
}

function dbNameFromUri(uri: string): string {
  const fromEnv = process.env.MONGODB_DB?.trim();
  if (fromEnv) return fromEnv;
  try {
    const path = new URL(uri.replace('mongodb+srv://', 'https://').replace('mongodb://', 'https://'))
      .pathname;
    const name = path.replace(/^\//, '').split('?')[0];
    if (name) return name;
  } catch {
    /* ignore */
  }
  return 'ta_rolando';
}

export async function finalizeTicketmakerScraperRunReport(
  summary: TicketmakerCollectSummary,
  startedAt: string,
  env: NodeJS.ProcessEnv = process.env
): Promise<void> {
  const uri = env.MONGODB_URI?.trim();
  if (!uri) return;

  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 20_000 });
  try {
    await client.connect();
    const dbName = dbNameFromUri(uri);
    const col = client.db(dbName).collection('scraper_runs');
    const finishedAt = new Date().toISOString();
    await insertScraperRunRecord(col, {
      id: randomUUID(),
      source: TICKETMAKER_SOURCE,
      trigger: resolveTicketmakerScraperTrigger(env),
      githubEventName: env.GITHUB_EVENT_NAME,
      workflowRunId: env.GITHUB_RUN_ID,
      startedAt,
      finishedAt,
      status: summary.status,
      partial: summary.partial,
      durationMs: summary.durationMs,
      fromYmd: summary.fromYmd,
      toYmd: summary.toYmd,
      totals: {
        discovered: summary.discovered,
        skippedUnchanged: summary.skippedUnchanged,
        fetched: summary.fetched,
        accepted: summary.accepted,
        skipped: summary.skipped,
        errors: summary.errors,
        discard: summary.discard,
        savedPublished: summary.mongo.savedPublished,
        savedPendingLocation: summary.mongo.savedPendingLocation,
        upserted: summary.mongo.upserted,
        modified: summary.mongo.modified,
      },
      createdAt: new Date(finishedAt),
    });
  } finally {
    await client.close().catch(() => undefined);
  }
}