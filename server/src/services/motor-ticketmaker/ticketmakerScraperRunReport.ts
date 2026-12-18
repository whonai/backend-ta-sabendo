import { MongoClient } from 'mongodb';
import { randomUUID } from 'node:crypto';
import { TICKETMAKER_SOURCE } from './ticketmakerConstants';
import type { TicketmakerCollectSummary } from './runTicketmakerCollect';

export type TicketmakerScraperTrigger = 'manual' | 'cron' | 'local';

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
    await col.insertOne({
      id: randomUUID(),
      source: TICKETMAKER_SOURCE,
      trigger: resolveTicketmakerScraperTrigger(env),
      githubEventName: env.GITHUB_EVENT_NAME,
      workflowRunId: env.GITHUB_RUN_ID,
      startedAt,
      finishedAt: new Date().toISOString(),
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
        savedPublished: summary.mongo.savedPublished,
        savedPendingLocation: summary.mongo.savedPendingLocation,
        upserted: summary.mongo.upserted,
        modified: summary.mongo.modified,
      },
    });
  } finally {
    await client.close().catch(() => undefined);
  }
}