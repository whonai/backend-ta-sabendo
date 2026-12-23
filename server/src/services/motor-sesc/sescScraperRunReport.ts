import fs from 'node:fs/promises';
import { MongoClient } from 'mongodb';
import { randomUUID } from 'node:crypto';
import type { SescCollectBatchSummary } from './runSescCollect';
import { insertScraperRunRecord } from '../scraperRuns/insertScraperRunRecord';

export type SescScraperTrigger = 'manual' | 'cron' | 'local';

/** Cron `scrape-sesc.yml` — quarta e sexta (12h/19h BRT); maior folga sex.→qua. (~5d). */
export const SESC_CRON_SCHEDULE_STALE_MS = 132 * 60 * 60 * 1000;

export const SESC_CRON_SCHEDULE_STALE_ALERT =
  '⚠️ A cron de coleta Sesc não rodou no prazo esperado (qua/sex 12h e 19h BRT)';

export type SescCronScheduleStatus = {
  stale: boolean;
  lastCronFinishedAt: string | null;
  alertMessage?: string;
};

export function evaluateSescCronScheduleStatus(
  lastCronFinishedAt: string | null,
  nowMs: number = Date.now()
): SescCronScheduleStatus {
  if (!lastCronFinishedAt) {
    return {
      stale: true,
      lastCronFinishedAt: null,
      alertMessage: SESC_CRON_SCHEDULE_STALE_ALERT,
    };
  }
  const finishedMs = Date.parse(lastCronFinishedAt);
  if (!Number.isFinite(finishedMs)) {
    return {
      stale: true,
      lastCronFinishedAt,
      alertMessage: SESC_CRON_SCHEDULE_STALE_ALERT,
    };
  }
  const stale = nowMs - finishedMs > SESC_CRON_SCHEDULE_STALE_MS;
  return {
    stale,
    lastCronFinishedAt,
    alertMessage: stale ? SESC_CRON_SCHEDULE_STALE_ALERT : undefined,
  };
}

export type SescScraperRunRecord = {
  id: string;
  source: 'sesc';
  trigger: SescScraperTrigger;
  githubEventName?: string;
  workflowRunId?: string;
  startedAt: string;
  finishedAt: string;
  fromYmd: string;
  toYmd: string;
  regionals: Array<{
    uf: string;
    label: string;
    fetched: number;
    accepted: number;
    skipped: number;
    errors: number;
  }>;
  totals: {
    fetched: number;
    accepted: number;
    skipped: number;
    savedPublished: number;
    savedPendingLocation: number;
    upserted: number;
    modified: number;
  };
};

export function resolveSescScraperTrigger(
  env: NodeJS.ProcessEnv = process.env
): SescScraperTrigger {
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

export function buildSescScraperRunRecord(
  batch: SescCollectBatchSummary,
  startedAt: string,
  finishedAt: string,
  env: NodeJS.ProcessEnv = process.env
): SescScraperRunRecord {
  const totals = batch.regionals.reduce(
    (acc, row) => {
      acc.fetched += row.fetched;
      acc.accepted += row.accepted;
      acc.skipped += row.skipped;
      return acc;
    },
    {
      fetched: 0,
      accepted: 0,
      skipped: 0,
      savedPublished: batch.mongo.savedPublished,
      savedPendingLocation: batch.mongo.savedPendingLocation,
      upserted: batch.mongo.upserted,
      modified: batch.mongo.modified,
    }
  );

  return {
    id: randomUUID(),
    source: 'sesc',
    trigger: resolveSescScraperTrigger(env),
    githubEventName: env.GITHUB_EVENT_NAME,
    workflowRunId: env.GITHUB_RUN_ID,
    startedAt,
    finishedAt,
    fromYmd: batch.fromYmd,
    toYmd: batch.toYmd,
    regionals: batch.regionals,
    totals,
  };
}

export function logSescScraperRunConsole(record: SescScraperRunRecord): void {
  console.log(
    `[collect:sesc] trigger=${record.trigger} janela=${record.fromYmd}→${record.toYmd} fetched=${record.totals.fetched} accepted=${record.totals.accepted} skipped=${record.totals.skipped}`
  );
  console.log(
    `[collect:sesc] published=${record.totals.savedPublished} pending_location=${record.totals.savedPendingLocation} upsert=${record.totals.upserted} modified=${record.totals.modified}`
  );
  for (const regional of record.regionals) {
    console.log(
      `[collect:sesc] · ${regional.uf} (${regional.label}) fetched=${regional.fetched} accepted=${regional.accepted} skipped=${regional.skipped} errors=${regional.errors}`
    );
  }
}

export async function persistSescScraperRun(
  record: SescScraperRunRecord,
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

export async function finalizeSescScraperRunReport(
  batch: SescCollectBatchSummary,
  startedAt: string,
  env: NodeJS.ProcessEnv = process.env
): Promise<SescScraperRunRecord> {
  const finishedAt = new Date().toISOString();
  const record = buildSescScraperRunRecord(batch, startedAt, finishedAt, env);
  logSescScraperRunConsole(record);
  await appendGithubStepSummary(
    `## Coleta Sesc\n\n- Aceitos: **${record.totals.accepted}**\n- Publicados: **${record.totals.savedPublished}**\n- \`pending_location\`: **${record.totals.savedPendingLocation}**\n`
  );
  await persistSescScraperRun(record);
  return record;
}