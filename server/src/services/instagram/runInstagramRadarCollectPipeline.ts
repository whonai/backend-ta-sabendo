import { connectDb } from '../../db';
import { runInstagramRadarCollectBatch } from './instagramRadarCollectRunner';
import type { RadarBatchRunMetrics } from './aggregateRadarBatchRunMetrics';
import { buildRadarPipelineRunMetrics } from './radarRunMetrics';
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

  const metricsBundle = buildRadarPipelineRunMetrics({
    batch,
    override: overrideUrls,
    urlQueue,
  });
  const { createdPendingEventIds, ...metrics } = metricsBundle;

  await finalizeInstagramRadarScraperRunReport(batch, startedAt, process.env, {
    overrideUrls,
    urlQueue,
  });
  await persistRadarRunLog({
    executedAt: finishedAt,
    durationMs,
    handleCount: batch.results.length,
    createdPendingEventIds,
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