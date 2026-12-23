import fs from 'node:fs/promises';
import { MongoClient } from 'mongodb';
import { randomUUID } from 'node:crypto';
import { INGRESSE_SOURCE } from './ingresseConstants';
import type { IngresseCollectSummary } from './runIngresseCollect';
import { insertScraperRunRecord } from '../scraperRuns/insertScraperRunRecord';

export type IngresseScraperTrigger = 'manual' | 'cron' | 'local';

export type IngresseScraperRunRecord = {
  id: string;
  source: typeof INGRESSE_SOURCE;
  trigger: IngresseScraperTrigger;
  githubEventName?: string;
  workflowRunId?: string;
  startedAt: string;
  finishedAt: string;
  fromYmd: string;
  toYmd: string;
  ufs: string[];
  scopes: string[];
  totals: {
    listed: number;
    fetched: number;
    accepted: number;
    skipped: number;
    errors: number;
    savedPublished: number;
    upserted: number;
    modified: number;
  };
};

export function resolveIngresseScraperTrigger(
  env: NodeJS.ProcessEnv = process.env
): IngresseScraperTrigger {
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

export function buildIngresseScraperRunRecord(
  batch: IngresseCollectSummary,
  startedAt: string,
  finishedAt: string,
  env: NodeJS.ProcessEnv = process.env
): IngresseScraperRunRecord {
  return {
    id: randomUUID(),
    source: INGRESSE_SOURCE,
    trigger: resolveIngresseScraperTrigger(env),
    githubEventName: env.GITHUB_EVENT_NAME,
    workflowRunId: env.GITHUB_RUN_ID,
    startedAt,
    finishedAt,
    fromYmd: batch.fromYmd,
    toYmd: batch.toYmd,
    ufs: batch.ufs,
    scopes: batch.scopes,
    totals: {
      listed: batch.listed,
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

export function logIngresseScraperRunConsole(record: IngresseScraperRunRecord): void {
  console.log(
    `[collect:ingresse] trigger=${record.trigger} UFs=${record.ufs.join(',')} janela=${record.fromYmd}→${record.toYmd} fetched=${record.totals.fetched} accepted=${record.totals.accepted} skipped=${record.totals.skipped}`
  );
  console.log(
    `[collect:ingresse] published=${record.totals.savedPublished} upsert=${record.totals.upserted} modified=${record.totals.modified} errors=${record.totals.errors}`
  );
}

export async function persistIngresseScraperRun(
  record: IngresseScraperRunRecord,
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

export async function finalizeIngresseScraperRunReport(
  batch: IngresseCollectSummary,
  startedAt: string,
  env: NodeJS.ProcessEnv = process.env
): Promise<IngresseScraperRunRecord> {
  const finishedAt = new Date().toISOString();
  const record = buildIngresseScraperRunRecord(batch, startedAt, finishedAt, env);
  logIngresseScraperRunConsole(record);
  await appendGithubStepSummary(
    `## Coleta Ingresse\n\n- UFs: **${record.ufs.join(', ')}**\n- Aceitos: **${record.totals.accepted}**\n- Upsert: **${record.totals.upserted}**\n- Atualizados: **${record.totals.modified}**\n`
  );
  await persistIngresseScraperRun(record);
  return record;
}