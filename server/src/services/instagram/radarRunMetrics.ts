import type { FlyerPersistItemLog } from '../events/flyerPersistStructuredLog';
import type { InstagramRadarBatchSummary } from './instagramRadarCollectRunner';
import type { InstagramRadarOverrideUrlsBatchResult } from './instagramRadarOverrideUrlsRunner';
import type { InstagramUrlQueueCronBatchResult } from './instagramUrlQueueService';
import { aggregateRadarBatchRunMetrics, type RadarBatchRunMetrics } from './aggregateRadarBatchRunMetrics';

export function uniqueNonEmptyEventIds(ids: Iterable<string>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of ids) {
    const id = String(raw ?? '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

function pendingEventIdsFromPersistLogs(logs: FlyerPersistItemLog[]): string[] {
  const ids: string[] = [];
  for (const log of logs) {
    if (log.action !== 'PENDENTE') continue;
    const id = String(log.eventId ?? '').trim();
    if (id) ids.push(id);
  }
  return ids;
}

export function collectPendingEventIdsFromRadarBatch(batch: InstagramRadarBatchSummary): string[] {
  const ids: string[] = [];
  for (const result of batch.results) {
    ids.push(...(result.summary.createdPendingEventIds ?? []));
  }
  return uniqueNonEmptyEventIds(ids);
}

export function collectPendingEventIdsFromOverrideBatch(
  override: InstagramRadarOverrideUrlsBatchResult | null
): string[] {
  if (!override) return [];
  return uniqueNonEmptyEventIds(pendingEventIdsFromPersistLogs(override.itemLogs));
}

export function collectPendingEventIdsFromUrlQueue(urlQueue: InstagramUrlQueueCronBatchResult): string[] {
  const ids: string[] = [];
  for (const item of urlQueue.processed) {
    if (item.status !== 'done' || !item.resultSummary) continue;
    const summary = item.resultSummary;
    if (summary.pendingEventIds?.length) {
      ids.push(...summary.pendingEventIds);
      continue;
    }
    if (Number(summary.pendingCreated ?? 0) <= 0) continue;
    ids.push(...(summary.createdEventIds ?? []));
  }
  return uniqueNonEmptyEventIds(ids);
}

/** Métricas persistidas no radar_run_logs — pendentes = IDs únicos realmente criados na rodada. */
export function buildRadarPipelineRunMetrics(input: {
  batch: InstagramRadarBatchSummary;
  override: InstagramRadarOverrideUrlsBatchResult | null;
  urlQueue: InstagramUrlQueueCronBatchResult;
}): RadarBatchRunMetrics & { createdPendingEventIds: string[] } {
  const profileMetrics = aggregateRadarBatchRunMetrics(input.batch);

  let alreadyInDb = profileMetrics.alreadyInDb;
  let mediaItemsCollected = profileMetrics.totalCollected;

  if (input.override) {
    alreadyInDb += input.override.skippedDuplicates;
    mediaItemsCollected += input.override.urlsProcessed;
  }

  for (const item of input.urlQueue.processed) {
    if (item.status !== 'done' || !item.resultSummary) continue;
    const summary = item.resultSummary;
    alreadyInDb +=
      (summary.skippedAlreadyRegistered ?? 0) + (summary.updatedPendingDuplicates ?? 0);
    mediaItemsCollected += 1;
  }

  const createdPendingEventIds = uniqueNonEmptyEventIds([
    ...collectPendingEventIdsFromRadarBatch(input.batch),
    ...collectPendingEventIdsFromOverrideBatch(input.override),
    ...collectPendingEventIdsFromUrlQueue(input.urlQueue),
  ]);

  let pendingCreated = createdPendingEventIds.length;
  if (pendingCreated === 0) {
    let fallback = profileMetrics.pendingCreated;
    if (input.override) fallback += input.override.pendingCreated;
    for (const item of input.urlQueue.processed) {
      if (item.status !== 'done' || !item.resultSummary) continue;
      fallback += item.resultSummary.pendingCreated ?? 0;
    }
    pendingCreated = fallback;
  }

  return {
    totalCollected: mediaItemsCollected,
    alreadyInDb,
    pendingCreated,
    createdPendingEventIds,
  };
}