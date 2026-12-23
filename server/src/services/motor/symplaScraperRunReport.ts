import fs from 'node:fs/promises';
import { MongoClient } from 'mongodb';
import { randomUUID } from 'node:crypto';
import type { RunSymplaMotorCollectBatchSummary, RunSymplaMotorCollectResult } from './runSymplaMotorCollect';
import { insertScraperRunRecord } from '../scraperRuns/insertScraperRunRecord';

export type SymplaScraperTrigger = 'manual' | 'cron' | 'local';

/** Cron `scrape-sympla.yml` — seg/qua/sex 12h e 19h BRT; maior folga sex. 19h → seg. 12h (~64h). */
export const SYMPLA_CRON_SCHEDULE_STALE_MS = 72 * 60 * 60 * 1000;

export const SYMPLA_CRON_SCHEDULE_STALE_ALERT =
  '⚠️ O agendamento Sympla não rodou no prazo esperado (seg/qua/sex 12h e 19h BRT)';

export type SymplaCronScheduleStatus = {
  stale: boolean;
  lastCronFinishedAt: string | null;
  alertMessage?: string;
};

export function evaluateSymplaCronScheduleStatus(
  lastCronFinishedAt: string | null,
  nowMs: number = Date.now()
): SymplaCronScheduleStatus {
  if (!lastCronFinishedAt) {
    return {
      stale: true,
      lastCronFinishedAt: null,
      alertMessage: SYMPLA_CRON_SCHEDULE_STALE_ALERT,
    };
  }
  const finishedMs = Date.parse(lastCronFinishedAt);
  if (!Number.isFinite(finishedMs)) {
    return {
      stale: true,
      lastCronFinishedAt,
      alertMessage: SYMPLA_CRON_SCHEDULE_STALE_ALERT,
    };
  }
  const stale = nowMs - finishedMs > SYMPLA_CRON_SCHEDULE_STALE_MS;
  return {
    stale,
    lastCronFinishedAt,
    alertMessage: stale ? SYMPLA_CRON_SCHEDULE_STALE_ALERT : undefined,
  };
}

export type SymplaCityScraperRunStats = {
  citySlug: string;
  listingTotal: number;
  discardedFilter: number;
  skippedFreshMongo: number;
  savedPublished: number;
  savedPendingLocation: number;
  savedFilteredOut: number;
  quarantineTitles: string[];
  eventsScraped: number;
  circuitBreakerTripped?: boolean;
};

export type SymplaScraperRunRecord = {
  id: string;
  source: 'sympla';
  trigger: SymplaScraperTrigger;
  githubEventName?: string;
  workflowRunId?: string;
  citySlugs: string[];
  startedAt: string;
  finishedAt: string;
  citiesSucceeded: number;
  citiesFailed: number;
  circuitBreakerStopped: boolean;
  cities: SymplaCityScraperRunStats[];
  totals: {
    listingTotal: number;
    discardedFilter: number;
    skippedFreshMongo: number;
    savedPublished: number;
    savedPendingLocation: number;
    savedFilteredOut: number;
    eventsScraped: number;
  };
};

/** Painel admin / scraper_runs — `schedule` no GH Actions vira `cron`. */
export function resolveSymplaScraperTrigger(
  env: NodeJS.ProcessEnv = process.env
): SymplaScraperTrigger {
  const ghEvent = env.GITHUB_EVENT_NAME?.trim();
  if (ghEvent === 'workflow_dispatch') return 'manual';
  if (ghEvent === 'schedule') return 'cron';
  if (ghEvent) return 'cron';
  return 'local';
}

function cityStatsFromResult(result: RunSymplaMotorCollectResult): SymplaCityScraperRunStats {
  return {
    citySlug: result.citySlug,
    listingTotal: result.eventLinksFound,
    discardedFilter: result.eventsSkippedFilter ?? 0,
    skippedFreshMongo: result.eventPagesSkippedFreshMongo ?? 0,
    savedPublished: result.mongo.savedPublished ?? 0,
    savedPendingLocation: result.mongo.savedPendingLocation ?? 0,
    savedFilteredOut: result.mongo.savedFilteredOut ?? 0,
    quarantineTitles: result.quarantineTitles ?? [],
    eventsScraped: result.eventsScraped,
    circuitBreakerTripped: result.circuitBreakerTripped,
  };
}

export function buildSymplaScraperRunRecord(
  batch: RunSymplaMotorCollectBatchSummary,
  startedAt: string,
  finishedAt: string,
  env: NodeJS.ProcessEnv = process.env
): SymplaScraperRunRecord {
  const cities = batch.results.map(cityStatsFromResult);
  const totals = cities.reduce(
    (acc, row) => {
      acc.listingTotal += row.listingTotal;
      acc.discardedFilter += row.discardedFilter;
      acc.skippedFreshMongo += row.skippedFreshMongo;
      acc.savedPublished += row.savedPublished;
      acc.savedPendingLocation += row.savedPendingLocation;
      acc.savedFilteredOut += row.savedFilteredOut;
      acc.eventsScraped += row.eventsScraped;
      return acc;
    },
    {
      listingTotal: 0,
      discardedFilter: 0,
      skippedFreshMongo: 0,
      savedPublished: 0,
      savedPendingLocation: 0,
      savedFilteredOut: 0,
      eventsScraped: 0,
    }
  );

  return {
    id: randomUUID(),
    source: 'sympla',
    trigger: resolveSymplaScraperTrigger(env),
    githubEventName: env.GITHUB_EVENT_NAME?.trim() || undefined,
    workflowRunId: env.GITHUB_RUN_ID?.trim() || undefined,
    citySlugs: batch.citySlugs,
    startedAt,
    finishedAt,
    citiesSucceeded: batch.citiesSucceeded,
    citiesFailed: batch.citiesFailed,
    circuitBreakerStopped: batch.circuitBreakerStopped,
    cities,
    totals,
  };
}

export function formatSymplaScraperRunMarkdown(record: SymplaScraperRunRecord): string {
  const lines: string[] = [
    '## Coleta Sympla',
    '',
    `| Campo | Valor |`,
    `| --- | --- |`,
    `| Modo | **${record.trigger}** |`,
    `| Cidades planejadas | ${record.citySlugs.length} |`,
    `| Cidades OK / falha | ${record.citiesSucceeded} / ${record.citiesFailed} |`,
    `| Circuit breaker | ${record.circuitBreakerStopped ? 'sim' : 'não'} |`,
    '',
    '### Totais',
    '',
    `- Listagem Sympla (links): **${record.totals.listingTotal}**`,
    `- Fora da janela de datas (não persistidos): **${record.totals.discardedFilter}**`,
    `- Pulados (Mongo &lt;24h): **${record.totals.skippedFreshMongo}**`,
    `- Publicados (\`published\`): **${record.totals.savedPublished}**`,
    `- Em quarentena (\`filtered_out\`): **${record.totals.savedFilteredOut}**`,
    `- \`pending_location\` (sem coordenada): **${record.totals.savedPendingLocation}**`,
    '',
  ];

  if (record.cities.length > 0) {
    lines.push('### Por cidade', '');
    for (const c of record.cities) {
      lines.push(
        `- **${c.citySlug}**: listagem ${c.listingTotal}, fora_janela ${c.discardedFilter}, pulados_24h ${c.skippedFreshMongo}, no_app ${c.savedPublished}, quarentena ${c.savedFilteredOut}, sem_endereco ${c.savedPendingLocation}`
      );
    }
    const allQuarantineTitles = record.cities.flatMap((c) => c.quarantineTitles);
    if (allQuarantineTitles.length > 0) {
      lines.push('', '### Títulos em quarentena', '');
      for (const title of allQuarantineTitles) {
        lines.push(`- ${title}`);
      }
    }
  }

  return lines.join('\n');
}

export function logSymplaScraperRunConsole(record: SymplaScraperRunRecord): void {
  console.log(`[collect:sympla] modo=${record.trigger} cidades=${record.citySlugs.join(', ')}`);
  console.log(
    `[collect:sympla] Publicados (published): ${record.totals.savedPublished} | Em quarentena (filtered_out): ${record.totals.savedFilteredOut} | vitrine=${record.totals.listingTotal} descartados_janela=${record.totals.discardedFilter} pulados_mongo=${record.totals.skippedFreshMongo} pending_location=${record.totals.savedPendingLocation}`
  );
  for (const c of record.cities) {
    console.log(
      `[collect:sympla] · ${c.citySlug} links=${c.listingTotal} salvos=${c.eventsScraped} published=${c.savedPublished} filtered_out=${c.savedFilteredOut} pending_location=${c.savedPendingLocation}`
    );
    for (const title of c.quarantineTitles) {
      console.log(`[collect:sympla]   · quarentena: ${title}`);
    }
  }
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

export async function persistSymplaScraperRun(
  record: SymplaScraperRunRecord,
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

export async function appendGithubStepSummary(markdown: string): Promise<void> {
  const path = process.env.GITHUB_STEP_SUMMARY?.trim();
  if (!path) return;
  await fs.appendFile(path, `${markdown}\n`, 'utf8');
}

export async function finalizeSymplaScraperRunReport(
  batch: RunSymplaMotorCollectBatchSummary,
  startedAt: string,
  env: NodeJS.ProcessEnv = process.env
): Promise<SymplaScraperRunRecord> {
  const finishedAt = new Date().toISOString();
  const record = buildSymplaScraperRunRecord(batch, startedAt, finishedAt, env);
  logSymplaScraperRunConsole(record);
  const markdown = formatSymplaScraperRunMarkdown(record);
  await appendGithubStepSummary(markdown);
  await persistSymplaScraperRun(record);
  return record;
}