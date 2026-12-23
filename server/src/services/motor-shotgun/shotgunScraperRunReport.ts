import fs from 'node:fs/promises';
import { MongoClient } from 'mongodb';
import { randomUUID } from 'node:crypto';
import { SHOTGUN_SOURCE } from './shotgunConstants';
import type { ShotgunCollectSummary } from './runShotgunCollect';
import { insertScraperRunRecord } from '../scraperRuns/insertScraperRunRecord';

export type ShotgunScraperTrigger = 'manual' | 'cron' | 'local';

export type ShotgunCronScheduleStatus = {
  stale: boolean;
  lastCronFinishedAt: string | null;
  alertMessage?: string;
  paused?: boolean;
  pausedReason?: string;
};

/** Agendamento desligado no painel — workflow pode existir, mas não alertamos atraso. */
export const SHOTGUN_CRON_SCHEDULE_PAUSED: ShotgunCronScheduleStatus = {
  stale: false,
  lastCronFinishedAt: null,
  paused: true,
  pausedReason:
    'Coleta pausada — agendamento marcado como desativado no painel (sem alerta de atraso).',
};

export type ShotgunScraperRunRecord = {
  id: string;
  source: typeof SHOTGUN_SOURCE;
  trigger: ShotgunScraperTrigger;
  githubEventName?: string;
  workflowRunId?: string;
  startedAt: string;
  finishedAt: string;
  fromYmd: string;
  toYmd: string;
  cities: string[];
  totals: {
    listed: number;
    fetched: number;
    accepted: number;
    skipped: number;
    errors: number;
    challengeErrors: number;
    savedPublished: number;
    upserted: number;
    modified: number;
  };
};

export function resolveShotgunScraperTrigger(
  env: NodeJS.ProcessEnv = process.env
): ShotgunScraperTrigger {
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

export function buildShotgunScraperRunRecord(
  batch: ShotgunCollectSummary,
  startedAt: string,
  finishedAt: string,
  env: NodeJS.ProcessEnv = process.env
): ShotgunScraperRunRecord {
  return {
    id: randomUUID(),
    source: SHOTGUN_SOURCE,
    trigger: resolveShotgunScraperTrigger(env),
    githubEventName: env.GITHUB_EVENT_NAME,
    workflowRunId: env.GITHUB_RUN_ID,
    startedAt,
    finishedAt,
    fromYmd: batch.fromYmd,
    toYmd: batch.toYmd,
    cities: batch.cities,
    totals: {
      listed: batch.listed,
      fetched: batch.fetched,
      accepted: batch.accepted,
      skipped: batch.skipped,
      errors: batch.errors,
      challengeErrors: batch.challengeErrors,
      savedPublished: batch.mongo.savedPublished,
      upserted: batch.mongo.upserted,
      modified: batch.mongo.modified,
    },
  };
}

export function logShotgunScraperRunConsole(record: ShotgunScraperRunRecord): void {
  console.log(
    `[collect:shotgun] trigger=${record.trigger} cidades=${record.cities.join(',')} janela=${record.fromYmd}→${record.toYmd} fetched=${record.totals.fetched} accepted=${record.totals.accepted} skipped=${record.totals.skipped}`
  );
  console.log(
    `[collect:shotgun] published=${record.totals.savedPublished} upsert=${record.totals.upserted} modified=${record.totals.modified} errors=${record.totals.errors} challenge=${record.totals.challengeErrors}`
  );
}

export async function persistShotgunScraperRun(
  record: ShotgunScraperRunRecord,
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

export async function finalizeShotgunScraperRunReport(
  batch: ShotgunCollectSummary,
  startedAt: string,
  env: NodeJS.ProcessEnv = process.env
): Promise<ShotgunScraperRunRecord> {
  const finishedAt = new Date().toISOString();
  const record = buildShotgunScraperRunRecord(batch, startedAt, finishedAt, env);
  logShotgunScraperRunConsole(record);
  await appendGithubStepSummary(
    `## Coleta Shotgun\n\n- Cidades: **${record.cities.join(', ')}**\n- Aceitos: **${record.totals.accepted}**\n- Upsert: **${record.totals.upserted}**\n- Atualizados: **${record.totals.modified}**\n- Challenge/bloqueios: **${record.totals.challengeErrors}**\n`
  );
  await persistShotgunScraperRun(record);
  return record;
}