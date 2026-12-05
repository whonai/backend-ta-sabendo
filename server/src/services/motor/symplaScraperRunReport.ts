import fs from 'node:fs/promises';
import { MongoClient } from 'mongodb';
import { randomUUID } from 'node:crypto';
import type { RunSymplaMotorCollectBatchSummary, RunSymplaMotorCollectResult } from './runSymplaMotorCollect';

export type SymplaScraperTrigger = 'manual' | 'cron' | 'local';

export type SymplaCityScraperRunStats = {
  citySlug: string;
  listingTotal: number;
  discardedFilter: number;
  skippedFreshMongo: number;
  savedPublished: number;
  savedPendingLocation: number;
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
    eventsScraped: number;
  };
};

function resolveTrigger(env: NodeJS.ProcessEnv): SymplaScraperTrigger {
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
      acc.eventsScraped += row.eventsScraped;
      return acc;
    },
    {
      listingTotal: 0,
      discardedFilter: 0,
      skippedFreshMongo: 0,
      savedPublished: 0,
      savedPendingLocation: 0,
      eventsScraped: 0,
    }
  );

  return {
    id: randomUUID(),
    source: 'sympla',
    trigger: resolveTrigger(env),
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
    `- Vitrine (links): **${record.totals.listingTotal}**`,
    `- Descartados (data/categoria): **${record.totals.discardedFilter}**`,
    `- Pulados (Mongo &lt;24h): **${record.totals.skippedFreshMongo}**`,
    `- Salvos \`published\` (com mapa): **${record.totals.savedPublished}**`,
    `- Salvos \`pending_location\` (sem coordenada): **${record.totals.savedPendingLocation}**`,
    '',
  ];

  if (record.cities.length > 0) {
    lines.push('### Por cidade', '');
    for (const c of record.cities) {
      lines.push(
        `- **${c.citySlug}**: vitrine ${c.listingTotal}, descartados ${c.discardedFilter}, pulados ${c.skippedFreshMongo}, published ${c.savedPublished}, pending_location ${c.savedPendingLocation}`
      );
    }
  }

  return lines.join('\n');
}

export function logSymplaScraperRunConsole(record: SymplaScraperRunRecord): void {
  console.log(`[collect:sympla] modo=${record.trigger} cidades=${record.citySlugs.join(', ')}`);
  console.log(
    `[collect:sympla] vitrine=${record.totals.listingTotal} descartados=${record.totals.discardedFilter} pulados_mongo=${record.totals.skippedFreshMongo} published=${record.totals.savedPublished} pending_location=${record.totals.savedPendingLocation}`
  );
  for (const c of record.cities) {
    console.log(
      `[collect:sympla] · ${c.citySlug} links=${c.listingTotal} salvos=${c.eventsScraped} published=${c.savedPublished} pending_location=${c.savedPendingLocation}`
    );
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
    await col.insertOne({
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