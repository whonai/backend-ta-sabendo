import fs from 'node:fs/promises';
import { MongoClient } from 'mongodb';
import { randomUUID } from 'node:crypto';
import { MEUBILHETE_SOURCE } from './meuBilheteConstants';
import type { MeuBilheteCollectSummary } from './runMeuBilheteCollect';
import { insertScraperRunRecord } from '../scraperRuns/insertScraperRunRecord';

export type MeuBilheteScraperTrigger = 'manual' | 'cron' | 'local';

export type MeuBilheteScraperRunRecord = {
  id: string;
  source: typeof MEUBILHETE_SOURCE;
  trigger: MeuBilheteScraperTrigger;
  githubEventName?: string;
  workflowRunId?: string;
  startedAt: string;
  finishedAt: string;
  fromYmd: string;
  toYmd: string;
  ufs: string[];
  cities: string[];
  totals: {
    listed: number;
    fetched: number;
    accepted: number;
    skipped: number;
    errors: number;
    savedPublished: number;
    upserted: number;
    modified: number;
    usedPlaywrightFallback: boolean;
  };
};

export function resolveMeuBilheteScraperTrigger(
  env: NodeJS.ProcessEnv = process.env
): MeuBilheteScraperTrigger {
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

export function buildMeuBilheteScraperRunRecord(
  batch: MeuBilheteCollectSummary,
  startedAt: string,
  finishedAt: string,
  env: NodeJS.ProcessEnv = process.env
): MeuBilheteScraperRunRecord {
  return {
    id: randomUUID(),
    source: MEUBILHETE_SOURCE,
    trigger: resolveMeuBilheteScraperTrigger(env),
    githubEventName: env.GITHUB_EVENT_NAME,
    workflowRunId: env.GITHUB_RUN_ID,
    startedAt,
    finishedAt,
    fromYmd: batch.fromYmd,
    toYmd: batch.toYmd,
    ufs: batch.ufs,
    cities: batch.cities,
    totals: {
      listed: batch.listed,
      fetched: batch.fetched,
      accepted: batch.accepted,
      skipped: batch.skipped,
      errors: batch.errors,
      savedPublished: batch.mongo.savedPublished,
      upserted: batch.mongo.upserted,
      modified: batch.mongo.modified,
      usedPlaywrightFallback: batch.usedPlaywrightFallback,
    },
  };
}

export function logMeuBilheteScraperRunConsole(record: MeuBilheteScraperRunRecord): void {
  console.log(
    `[collect:meubilhete] trigger=${record.trigger} UFs=${record.ufs.join(',') || '(todas)'} cidades=${record.cities.join(',') || '(todas)'} janela=${record.fromYmd}→${record.toYmd} fetched=${record.totals.fetched} accepted=${record.totals.accepted}`
  );
  console.log(
    `[collect:meubilhete] published=${record.totals.savedPublished} upsert=${record.totals.upserted} modified=${record.totals.modified} errors=${record.totals.errors} playwright=${record.totals.usedPlaywrightFallback}`
  );
}

export async function persistMeuBilheteScraperRun(
  record: MeuBilheteScraperRunRecord,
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

export async function finalizeMeuBilheteScraperRunReport(
  batch: MeuBilheteCollectSummary,
  startedAt: string,
  env: NodeJS.ProcessEnv = process.env
): Promise<MeuBilheteScraperRunRecord> {
  const finishedAt = new Date().toISOString();
  const record = buildMeuBilheteScraperRunRecord(batch, startedAt, finishedAt, env);
  logMeuBilheteScraperRunConsole(record);
  await appendGithubStepSummary(
    `## Coleta Meu Bilhete\n\n- UFs: **${record.ufs.join(', ') || 'todas'}**\n- Cidades: **${record.cities.join(', ') || 'todas'}**\n- Aceitos: **${record.totals.accepted}**\n- Upsert: **${record.totals.upserted}**\n- Atualizados: **${record.totals.modified}**\n`
  );
  await persistMeuBilheteScraperRun(record);
  return record;
}