import fs from 'node:fs/promises';
import { MongoClient } from 'mongodb';
import { randomUUID } from 'node:crypto';
import type { InstagramRadarBatchSummary } from './instagramRadarCollectRunner';
import type { InstagramRadarOverrideUrlsBatchResult } from './instagramRadarOverrideUrlsRunner';
import type { InstagramUrlQueueCronBatchResult } from './instagramUrlQueueService';
import { consolidateOverrideUrlBatch } from './instagramRadarCollectRunSummary';
import { insertScraperRunRecord } from '../scraperRuns/insertScraperRunRecord';

export type InstagramRadarScraperTrigger = 'manual' | 'cron' | 'local';

/** Cron diário 23:00 BRT — alerta se passar de ~26h sem execução. */
export const INSTAGRAM_RADAR_CRON_SCHEDULE_STALE_MS = 26 * 60 * 60 * 1000;

export const INSTAGRAM_RADAR_CRON_SCHEDULE_STALE_ALERT =
  '⚠️ O Instagram Radar não rodou nas últimas 24h — verifique scrape-instagram-radar.yml';

export type InstagramRadarCronScheduleStatus = {
  stale: boolean;
  lastCronFinishedAt: string | null;
  alertMessage?: string;
};

export function evaluateInstagramRadarCronScheduleStatus(
  lastCronFinishedAt: string | null,
  nowMs: number = Date.now()
): InstagramRadarCronScheduleStatus {
  if (!lastCronFinishedAt) {
    return {
      stale: true,
      lastCronFinishedAt: null,
      alertMessage: INSTAGRAM_RADAR_CRON_SCHEDULE_STALE_ALERT,
    };
  }
  const finishedMs = Date.parse(lastCronFinishedAt);
  if (!Number.isFinite(finishedMs)) {
    return {
      stale: true,
      lastCronFinishedAt,
      alertMessage: INSTAGRAM_RADAR_CRON_SCHEDULE_STALE_ALERT,
    };
  }
  const stale = nowMs - finishedMs > INSTAGRAM_RADAR_CRON_SCHEDULE_STALE_MS;
  return {
    stale,
    lastCronFinishedAt,
    alertMessage: stale ? INSTAGRAM_RADAR_CRON_SCHEDULE_STALE_ALERT : undefined,
  };
}

export type InstagramRadarScraperRunRecord = {
  id: string;
  source: 'instagram_radar';
  trigger: InstagramRadarScraperTrigger;
  githubEventName?: string;
  workflowRunId?: string;
  startedAt: string;
  finishedAt: string;
  handleCount: number;
  profilesAutoPaused: number;
  totals: {
    eventsCreated: number;
    emptyRuns: number;
    profilesFailed: number;
  };
};

export function resolveInstagramRadarScraperTrigger(
  env: NodeJS.ProcessEnv = process.env
): InstagramRadarScraperTrigger {
  const ghEvent = env.GITHUB_EVENT_NAME?.trim();
  if (ghEvent === 'workflow_dispatch') return 'manual';
  if (ghEvent === 'schedule') return 'cron';
  if (ghEvent) return 'cron';
  return 'local';
}

function dbNameFromUri(uri: string): string {
  try {
    const normalized = uri.replace('mongodb+srv://', 'https://').replace('mongodb://', 'https://');
    const path = new URL(normalized).pathname.replace(/^\//, '').split('?')[0];
    return path || 'ta_rolando';
  } catch {
    return 'ta_rolando';
  }
}

export function buildInstagramRadarScraperRunRecord(
  batch: InstagramRadarBatchSummary,
  startedAt: string,
  finishedAt: string,
  env: NodeJS.ProcessEnv = process.env
): InstagramRadarScraperRunRecord {
  let eventsCreated = 0;
  let emptyRuns = 0;
  let profilesFailed = 0;
  let profilesAutoPaused = 0;
  for (const r of batch.results) {
    eventsCreated += r.eventsCreated;
    if (r.emptyRun) emptyRuns += 1;
    if (r.summary.profilesFailed > 0) profilesFailed += 1;
    if (r.autoPaused) profilesAutoPaused += 1;
  }
  return {
    id: randomUUID(),
    source: 'instagram_radar',
    trigger: resolveInstagramRadarScraperTrigger(env),
    githubEventName: env.GITHUB_EVENT_NAME?.trim() || undefined,
    workflowRunId: env.GITHUB_RUN_ID?.trim() || undefined,
    startedAt,
    finishedAt,
    handleCount: batch.results.length,
    profilesAutoPaused,
    totals: {
      eventsCreated,
      emptyRuns,
      profilesFailed,
    },
  };
}

export async function persistInstagramRadarScraperRun(
  record: InstagramRadarScraperRunRecord,
  mongoUri?: string
): Promise<void> {
  const uri = (mongoUri ?? process.env.MONGODB_URI ?? '').trim();
  if (!uri) return;

  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 20_000 });
  try {
    await client.connect();
    const col = client.db(dbNameFromUri(uri)).collection('scraper_runs');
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

export async function appendGithubStepSummary(markdown: string): Promise<void> {
  const path = process.env.GITHUB_STEP_SUMMARY?.trim();
  if (!path) return;
  await fs.appendFile(path, `${markdown}\n`, 'utf8');
}

export type InstagramRadarScraperRunExtras = {
  overrideUrls?: InstagramRadarOverrideUrlsBatchResult | null;
  urlQueue?: InstagramUrlQueueCronBatchResult;
};

export async function finalizeInstagramRadarScraperRunReport(
  batch: InstagramRadarBatchSummary,
  startedAt: string,
  env: NodeJS.ProcessEnv = process.env,
  extras?: InstagramRadarScraperRunExtras
): Promise<InstagramRadarScraperRunRecord> {
  const finishedAt = new Date().toISOString();
  const record = buildInstagramRadarScraperRunRecord(batch, startedAt, finishedAt, env);
  const overrideUrls = extras?.overrideUrls ?? null;
  const urlQueue = extras?.urlQueue;
  const lines = [
    `## Instagram Radar`,
    `- Perfis: **${record.handleCount}**`,
    `- Eventos criados: **${record.totals.eventsCreated}**`,
    `- Rodadas vazias: **${record.totals.emptyRuns}**`,
    `- Falhas: **${record.totals.profilesFailed}**`,
    `- Auto-pausados: **${record.profilesAutoPaused}**`,
    `- Trigger: \`${record.trigger}\``,
  ];
  if (overrideUrls && overrideUrls.urlsRequested > 0) {
    const urlTotals = consolidateOverrideUrlBatch(overrideUrls);
    lines.push(
      `### URLs do dispatch (override)`,
      `- Processadas: **${urlTotals.urlsProcessadas}/${overrideUrls.urlsRequested}**`,
      `- Imagens/frames: **${urlTotals.imagensOuFramesProcessados}**`,
      `- Auto-publicados: **${urlTotals.autoPublicados}** · Pendentes: **${urlTotals.pendentes}** · Atualizados: **${urlTotals.atualizados}**`,
      `- Pulados (duplicado): **${urlTotals.puladosDuplicados}** · Descartados: **${urlTotals.descartados}**`,
      `- Erros: **${urlTotals.erros}** · Inválidas: **${overrideUrls.urlsInvalid}** · Falhas URL: **${overrideUrls.urlsFailed}**`
    );
  }
  if (urlQueue && (urlQueue.processed.length > 0 || urlQueue.remainingQueued > 0)) {
    const ok = urlQueue.processed.filter((p) => p.status === 'done').length;
    const fail = urlQueue.processed.filter((p) => p.status === 'failed').length;
    lines.push(
      `### Fila Mongo (instagram_url_queue)`,
      `- Nesta execução: **${urlQueue.processed.length}** (ok=${ok}, falha=${fail})`,
      `- Ainda na fila: **${urlQueue.remainingQueued}**`
    );
  }
  // eslint-disable-next-line no-console
  console.log(
    `[Instagram][Radar] Run report: eventos=${record.totals.eventsCreated} falhas=${record.totals.profilesFailed}` +
      (overrideUrls && overrideUrls.urlsRequested > 0
        ? ` | override_urls=${overrideUrls.urlsProcessed}/${overrideUrls.urlsRequested} pending=${overrideUrls.pendingCreated} dup=${overrideUrls.skippedDuplicates}`
        : '')
  );
  await appendGithubStepSummary(lines.join('\n'));
  await persistInstagramRadarScraperRun(record, env.MONGODB_URI);
  return record;
}