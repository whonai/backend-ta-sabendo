import { connectDb } from '../../db';
import { runInstagramRadarCollectBatch } from './instagramRadarCollectRunner';
import { aggregateRadarBatchRunMetrics, type RadarBatchRunMetrics } from './aggregateRadarBatchRunMetrics';
import { finalizeInstagramRadarScraperRunReport } from './instagramRadarScraperRunReport';
import { persistRadarRunLog } from './persistRadarRunLog';
import {
  emptyInstagramUrlQueueCronBatchResult,
  processInstagramUrlQueueForRadarCron,
} from './instagramUrlQueueService';
import { isInstagramRadarCronOverrideUrlsMode } from './instagramUrlQueueInput';
import {
  processInstagramRadarOverrideUrlsFromEnv,
  type InstagramRadarOverrideUrlsBatchResult,
} from './instagramRadarOverrideUrlsRunner';
import type { InstagramUrlQueueCronBatchResult } from './instagramUrlQueueService';
import type { InstagramRadarBatchSummary } from './instagramRadarCollectRunner';
import { logInstagramRadarCollectFinalSummary } from './instagramRadarCollectRunSummary';

export type InstagramRadarCollectPipelineResult = {
  batch: InstagramRadarBatchSummary;
  overrideUrls: InstagramRadarOverrideUrlsBatchResult | null;
  urlQueue: InstagramUrlQueueCronBatchResult;
  metrics: RadarBatchRunMetrics;
  startedAt: string;
  finishedAt: Date;
  durationMs: number;
};

function mergeMetrics(
  profileMetrics: RadarBatchRunMetrics,
  override: InstagramRadarOverrideUrlsBatchResult | null,
  urlQueue: InstagramUrlQueueCronBatchResult
): RadarBatchRunMetrics {
  let { totalCollected, alreadyInDb, pendingCreated } = profileMetrics;

  if (override) {
    pendingCreated += override.pendingCreated;
    alreadyInDb += override.skippedDuplicates;
    totalCollected += override.urlsProcessed;
  }

  for (const item of urlQueue.processed) {
    if (item.status !== 'done' || !item.resultSummary) continue;
    pendingCreated += item.resultSummary.pendingCreated ?? 0;
    alreadyInDb +=
      (item.resultSummary.skippedAlreadyRegistered ?? 0) +
      (item.resultSummary.updatedPendingDuplicates ?? 0);
    totalCollected += 1;
  }

  return { totalCollected, alreadyInDb, pendingCreated };
}

export async function runInstagramRadarCollectPipeline(): Promise<InstagramRadarCollectPipelineResult> {
  await connectDb();
  const startedAtMs = Date.now();
  const startedAt = new Date(startedAtMs).toISOString();

  const urlsOnlyCron = isInstagramRadarCronOverrideUrlsMode(process.env);

  const batch = await runInstagramRadarCollectBatch();
  const overrideUrls = await processInstagramRadarOverrideUrlsFromEnv();
  const urlQueue = urlsOnlyCron
    ? emptyInstagramUrlQueueCronBatchResult()
    : await processInstagramUrlQueueForRadarCron();

  if (urlsOnlyCron) {
    // eslint-disable-next-line no-console
    console.log(
      '[Instagram][Radar] Modo URLs exclusivas — fila instagram-url-queue omitida.'
    );
  }

  const finishedAt = new Date();
  const durationMs = finishedAt.getTime() - startedAtMs;

  const profileMetrics = aggregateRadarBatchRunMetrics(batch);
  const metrics = mergeMetrics(profileMetrics, overrideUrls, urlQueue);

  await finalizeInstagramRadarScraperRunReport(batch, startedAt, process.env, {
    overrideUrls,
    urlQueue,
  });
  await persistRadarRunLog({
    executedAt: finishedAt,
    durationMs,
    handleCount: batch.results.length,
    ...metrics,
  });

  const pipelineResult: InstagramRadarCollectPipelineResult = {
    batch,
    overrideUrls,
    urlQueue,
    metrics,
    startedAt,
    finishedAt,
    durationMs,
  };

  logInstagramRadarCollectFinalSummary(pipelineResult);
  return pipelineResult;
}