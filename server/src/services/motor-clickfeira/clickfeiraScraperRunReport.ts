import fs from 'node:fs/promises';
import { MongoClient } from 'mongodb';
import { randomUUID } from 'node:crypto';
import { CLICKFEIRA_SOURCE } from './clickfeiraConstants';
import type { ClickFeiraCollectSummary } from './runClickFeiraCollect';
import { insertScraperRunRecord } from '../scraperRuns/insertScraperRunRecord';

export type ClickFeiraScraperTrigger = 'manual' | 'cron' | 'local';

/** Cron `scrape-clickfeira.yml` — seg/qua/sex 06h BRT (09h UTC). */
export const CLICKFEIRA_CRON_SCHEDULE_STALE_MS = 80 * 60 * 60 * 1000;

export const CLICKFEIRA_CRON_SCHEDULE_STALE_ALERT =
  '⚠️ A cron de coleta Click Feira não rodou no prazo esperado (seg/qua/sex 06h BRT)';

export type ClickFeiraCronScheduleStatus = {
  stale: boolean;
  lastCronFinishedAt: string | null;
  alertMessage?: string;
  paused?: boolean;
  pausedReason?: string;
};

export function evaluateClickFeiraCronScheduleStatus(
  lastCronFinishedAt: string | null,
  nowMs: number = Date.now()
): ClickFeiraCronScheduleStatus {
  if (!lastCronFinishedAt) {
    return {
      stale: true,
      lastCronFinishedAt: null,
      alertMessage: CLICKFEIRA_CRON_SCHEDULE_STALE_ALERT,
    };
  }
  const finishedMs = Date.parse(lastCronFinishedAt);
  if (!Number.isFinite(finishedMs)) {
    return {
      stale: true,
      lastCronFinishedAt,
      alertMessage: CLICKFEIRA_CRON_SCHEDULE_STALE_ALERT,
    };
  }
  const stale = nowMs - finishedMs > CLICKFEIRA_CRON_SCHEDULE_STALE_MS;
  return {
    stale,
    lastCronFinishedAt,
    alertMessage: stale ? CLICKFEIRA_CRON_SCHEDULE_STALE_ALERT : undefined,
  };
}

export type ClickFeiraScraperRunRecord = {
  id: string;
  source: typeof CLICKFEIRA_SOURCE;
  trigger: ClickFeiraScraperTrigger;
  githubEventName?: string;
  workflowRunId?: string;
  startedAt: string;
  finishedAt: string;
  fromYmd: string;
  toYmd: string;
  totals: {
    listed: number;
    listedFeira: number;
    fetched: number;
    accepted: number;
    skipped: number;
    errors: number;
    savedPublished: number;
    upserted: number;
    modified: number;
  };
};

export function resolveClickFeiraScraperTrigger(
  env: NodeJS.ProcessEnv = process.env
): ClickFeiraScraperTrigger {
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

export function buildClickFeiraScraperRunRecord(
  batch: ClickFeiraCollectSummary,
  startedAt: string,
  finishedAt: string,
  env: NodeJS.ProcessEnv = process.env
): ClickFeiraScraperRunRecord {
  return {
    id: randomUUID(),
    source: CLICKFEIRA_SOURCE,
    trigger: resolveClickFeiraScraperTrigger(env),
    githubEventName: env.GITHUB_EVENT_NAME,
    workflowRunId: env.GITHUB_RUN_ID,
    startedAt,
    finishedAt,
    fromYmd: batch.fromYmd,
    toYmd: batch.toYmd,
    totals: {
      listed: batch.listed,
      listedFeira: batch.listedFeira,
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

export function logClickFeiraScraperRunConsole(record: ClickFeiraScraperRunRecord): void {
  console.log(
    `[collect:clickfeira] trigger=${record.trigger} janela=${record.fromYmd}→${record.toYmd} feiraListagem=${record.totals.listedFeira} fetched=${record.totals.fetched} accepted=${record.totals.accepted} skipped=${record.totals.skipped}`
  );
  console.log(
    `[collect:clickfeira] published=${record.totals.savedPublished} upsert=${record.totals.upserted} modified=${record.totals.modified} errors=${record.totals.errors}`
  );
}

export async function persistClickFeiraScraperRun(
  record: ClickFeiraScraperRunRecord,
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

export async function finalizeClickFeiraScraperRunReport(
  batch: ClickFeiraCollectSummary,
  startedAt: string,
  env: NodeJS.ProcessEnv = process.env
): Promise<ClickFeiraScraperRunRecord> {
  const finishedAt = new Date().toISOString();
  const record = buildClickFeiraScraperRunRecord(batch, startedAt, finishedAt, env);
  logClickFeiraScraperRunConsole(record);
  await appendGithubStepSummary(
    `## Coleta Click Feira\n\n- Feira (listagem): **${record.totals.listedFeira}**\n- Aceitos: **${record.totals.accepted}**\n- Upsert: **${record.totals.upserted}**\n- Atualizados: **${record.totals.modified}**\n`
  );
  await persistClickFeiraScraperRun(record);
  return record;
}