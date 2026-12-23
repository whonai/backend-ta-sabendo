import fs from 'node:fs/promises';
import { MongoClient } from 'mongodb';
import { randomUUID } from 'node:crypto';
import type { ApiFootballCollectBatchSummary } from './runApiFootballCollect';
import { insertScraperRunRecord } from '../scraperRuns/insertScraperRunRecord';

export type ApiFootballScraperTrigger = 'manual' | 'cron' | 'local';

/** Cron `scrape-football.yml` — terça e sexta (12h/19h BRT); maior folga sex.→ter. (~4d). */
export const FOOTBALL_CRON_SCHEDULE_STALE_MS = 120 * 60 * 60 * 1000;

export const FOOTBALL_CRON_SCHEDULE_STALE_ALERT =
  '⚠️ A cron de coleta de jogos (futebol) não rodou no prazo esperado (ter/sex 12h e 19h BRT)';

export type FootballCronScheduleStatus = {
  stale: boolean;
  lastCronFinishedAt: string | null;
  alertMessage?: string;
};

export function evaluateFootballCronScheduleStatus(
  lastCronFinishedAt: string | null,
  nowMs: number = Date.now()
): FootballCronScheduleStatus {
  if (!lastCronFinishedAt) {
    return {
      stale: true,
      lastCronFinishedAt: null,
      alertMessage: FOOTBALL_CRON_SCHEDULE_STALE_ALERT,
    };
  }
  const finishedMs = Date.parse(lastCronFinishedAt);
  if (!Number.isFinite(finishedMs)) {
    return {
      stale: true,
      lastCronFinishedAt,
      alertMessage: FOOTBALL_CRON_SCHEDULE_STALE_ALERT,
    };
  }
  const stale = nowMs - finishedMs > FOOTBALL_CRON_SCHEDULE_STALE_MS;
  return {
    stale,
    lastCronFinishedAt,
    alertMessage: stale ? FOOTBALL_CRON_SCHEDULE_STALE_ALERT : undefined,
  };
}

export type ApiFootballLeagueRunStats = {
  leagueId: number;
  leagueLabel: string;
  fixturesFetched: number;
  mapped: number;
  skipped: number;
  apiRequests: number;
};

export type ApiFootballScraperRunRecord = {
  id: string;
  source: 'api_football';
  trigger: ApiFootballScraperTrigger;
  githubEventName?: string;
  workflowRunId?: string;
  startedAt: string;
  finishedAt: string;
  fromYmd: string;
  toYmd: string;
  season: number;
  leagues: ApiFootballLeagueRunStats[];
  totals: {
    fixturesFetched: number;
    mapped: number;
    skipped: number;
    savedPublished: number;
    savedPendingLocation: number;
    upserted: number;
    modified: number;
    apiRequests: number;
  };
};

export function resolveApiFootballScraperTrigger(
  env: NodeJS.ProcessEnv = process.env
): ApiFootballScraperTrigger {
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

export function buildApiFootballScraperRunRecord(
  batch: ApiFootballCollectBatchSummary,
  startedAt: string,
  finishedAt: string,
  env: NodeJS.ProcessEnv = process.env
): ApiFootballScraperRunRecord {
  const leagues = batch.leagues.map((row) => ({
    leagueId: row.leagueId,
    leagueLabel: row.leagueLabel,
    fixturesFetched: row.fixturesFetched,
    mapped: row.mapped,
    skipped: row.skipped,
    apiRequests: row.apiRequests,
  }));

  const totals = leagues.reduce(
    (acc, row) => {
      acc.fixturesFetched += row.fixturesFetched;
      acc.mapped += row.mapped;
      acc.skipped += row.skipped;
      acc.apiRequests += row.apiRequests;
      return acc;
    },
    {
      fixturesFetched: 0,
      mapped: 0,
      skipped: 0,
      savedPublished: batch.mongo.savedPublished,
      savedPendingLocation: batch.mongo.savedPendingLocation,
      upserted: batch.mongo.upserted,
      modified: batch.mongo.modified,
      apiRequests: 0,
    }
  );

  return {
    id: randomUUID(),
    source: 'api_football',
    trigger: resolveApiFootballScraperTrigger(env),
    githubEventName: env.GITHUB_EVENT_NAME,
    workflowRunId: env.GITHUB_RUN_ID,
    startedAt,
    finishedAt,
    fromYmd: batch.fromYmd,
    toYmd: batch.toYmd,
    season: batch.season,
    leagues,
    totals,
  };
}

export function logApiFootballScraperRunConsole(record: ApiFootballScraperRunRecord): void {
  console.log(
    `[collect:football] trigger=${record.trigger} janela=${record.fromYmd}→${record.toYmd} season=${record.season} reqs=${record.totals.apiRequests}`
  );
  console.log(
    `[collect:football] fixtures=${record.totals.fixturesFetched} mapeados=${record.totals.mapped} skipped=${record.totals.skipped} published=${record.totals.savedPublished} pending_location=${record.totals.savedPendingLocation} upsert=${record.totals.upserted} modified=${record.totals.modified}`
  );
  for (const league of record.leagues) {
    console.log(
      `[collect:football] · liga ${league.leagueId} (${league.leagueLabel}) fixtures=${league.fixturesFetched}`
    );
  }
}

export async function persistApiFootballScraperRun(
  record: ApiFootballScraperRunRecord,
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

export async function finalizeApiFootballScraperRunReport(
  batch: ApiFootballCollectBatchSummary,
  startedAt: string,
  env: NodeJS.ProcessEnv = process.env
): Promise<ApiFootballScraperRunRecord> {
  const finishedAt = new Date().toISOString();
  const record = buildApiFootballScraperRunRecord(batch, startedAt, finishedAt, env);
  logApiFootballScraperRunConsole(record);
  await appendGithubStepSummary(
    `## Coleta futebol (API Ninjas / ESPN / FBF)\n\n- Requisições: **${record.totals.apiRequests}**\n- Publicados: **${record.totals.savedPublished}**\n- \`pending_location\`: **${record.totals.savedPendingLocation}**\n`
  );
  await persistApiFootballScraperRun(record);
  return record;
}