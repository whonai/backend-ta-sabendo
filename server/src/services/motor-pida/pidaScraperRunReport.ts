import fs from 'node:fs/promises';
import { MongoClient } from 'mongodb';
import { randomUUID } from 'node:crypto';
import { PIDA_SOURCE } from './pidaConstants';
import type { PidaCollectSummary } from './runPidaCollect';
import { insertScraperRunRecord } from '../scraperRuns/insertScraperRunRecord';

export type PidaScraperTrigger = 'manual' | 'cron' | 'local';

/** Cron `scrape-pida.yml` — qua/sex 12h e 19h BRT (mesmo calendário do Sesc). */
export const PIDA_CRON_SCHEDULE_STALE_MS = 132 * 60 * 60 * 1000;

export const PIDA_CRON_SCHEDULE_STALE_ALERT =
  '⚠️ A cron de coleta Pida não rodou no prazo esperado (qua/sex 12h e 19h BRT)';

export type PidaCronScheduleStatus = {
  stale: boolean;
  lastCronFinishedAt: string | null;
  alertMessage?: string;
};

export function evaluatePidaCronScheduleStatus(
  lastCronFinishedAt: string | null,
  nowMs = Date.now()
): PidaCronScheduleStatus {
  if (!lastCronFinishedAt) {
    return {
      stale: true,
      lastCronFinishedAt: null,
      alertMessage: PIDA_CRON_SCHEDULE_STALE_ALERT,
    };
  }
  const finishedMs = Date.parse(lastCronFinishedAt);
  if (!Number.isFinite(finishedMs)) {
    return {
      stale: true,
      lastCronFinishedAt,
      alertMessage: PIDA_CRON_SCHEDULE_STALE_ALERT,
    };
  }
  const stale = nowMs - finishedMs > PIDA_CRON_SCHEDULE_STALE_MS;
  return {
    stale,
    lastCronFinishedAt,
    alertMessage: stale ? PIDA_CRON_SCHEDULE_STALE_ALERT : undefined,
  };
}

export type PidaScraperRunRecord = {
  id: string;
  source: typeof PIDA_SOURCE;
  trigger: PidaScraperTrigger;
  githubEventName?: string;
  workflowRunId?: string;
  startedAt: string;
  finishedAt: string;
  fromYmd: string;
  toYmd: string;
  totals: {
    fetched: number;
    accepted: number;
    skipped: number;
    errors: number;
    savedPublished: number;
    upserted: number;
    modified: number;
  };
};

export function resolvePidaScraperTrigger(
  env: NodeJS.ProcessEnv = process.env
): PidaScraperTrigger {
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

export function buildPidaScraperRunRecord(
  batch: PidaCollectSummary,
  startedAt: string,
  finishedAt: string,
  env: NodeJS.ProcessEnv = process.env
): PidaScraperRunRecord {
  return {
    id: randomUUID(),
    source: PIDA_SOURCE,
    trigger: resolvePidaScraperTrigger(env),
    githubEventName: env.GITHUB_EVENT_NAME,
    workflowRunId: env.GITHUB_RUN_ID,
    startedAt,
    finishedAt,
    fromYmd: batch.fromYmd,
    toYmd: batch.toYmd,
    totals: {
      fetched: batch.fetched,
      accepted: batch.accepted,
      skipped: batch.skipped,
      errors: batch.errors,
      savedPublished: batch.mongo.savedPublished,
      upserted: batch.mongo.upserted,
      modified: batch.mongo.modified,
    },
  };
}

export function logPidaScraperRunConsole(record: PidaScraperRunRecord): void {
  console.log(
    `[collect:pida] trigger=${record.trigger} janela=${record.fromYmd}→${record.toYmd} fetched=${record.totals.fetched} accepted=${record.totals.accepted} skipped=${record.totals.skipped}`
  );
  console.log(
    `[collect:pida] published=${record.totals.savedPublished} upsert=${record.totals.upserted} modified=${record.totals.modified} errors=${record.totals.errors}`
  );
}

export async function persistPidaScraperRun(
  record: PidaScraperRunRecord,
  mongoUri?: string
): Promise<void> {
  const uri = (mongoUri ?? process.env.MONGODB_URI ?? '').trim();
  if (!uri) return;

  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 20_000 });
  try {
    await client.connect();
    const dbName = dbNameFromUri(uri);
    const col = client.db(dbName).collection('scraper_runs');
    try {
      await col.createIndex(
        { createdAt: 1 },
        { name: 'scraper_runs_created_at_ttl', expireAfterSeconds: 30 * 86_400 }
      );
    } catch {
      /* índice existente */
    }
    await insertScraperRunRecord(col, {
      ...record,
      createdAt: new Date(record.finishedAt),
    });
  } finally {
    await client.close().catch(() => undefined);
  }
}

async function appendGithubStepSummary(markdown: string): Promise<void> {
  const path = process.env.GITHUB_STEP_SUMMARY?.trim();
  if (!path) return;
  await fs.appendFile(path, `${markdown}\n`, 'utf8');
}

export async function finalizePidaScraperRunReport(
  batch: PidaCollectSummary,
  startedAt: string,
  env: NodeJS.ProcessEnv = process.env
): Promise<PidaScraperRunRecord> {
  const finishedAt = new Date().toISOString();
  const record = buildPidaScraperRunRecord(batch, startedAt, finishedAt, env);
  logPidaScraperRunConsole(record);
  await appendGithubStepSummary(
    `## Coleta Pida\n\n- Aceitos: **${record.totals.accepted}**\n- Upsert: **${record.totals.upserted}**\n- Atualizados: **${record.totals.modified}**\n`
  );
  await persistPidaScraperRun(record);
  return record;
}