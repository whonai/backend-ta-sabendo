import type { InstagramRadarBatchSummary } from './instagramRadarCollectRunner';

export type RadarBatchRunMetrics = {
  totalCollected: number;
  alreadyInDb: number;
  pendingCreated: number;
};

export function aggregateRadarBatchRunMetrics(
  batch: InstagramRadarBatchSummary
): RadarBatchRunMetrics {
  let totalCollected = 0;
  let alreadyInDb = 0;
  let pendingCreated = 0;

  const pendingIds: string[] = [];

  for (const result of batch.results) {
    const summary = result.summary;
    totalCollected += summary.storiesFromApi ?? 0;
    pendingIds.push(...(summary.createdPendingEventIds ?? []));
    alreadyInDb += summary.storiesSkippedDuplicate ?? 0;

    const reels = summary.reelsGemini;
    if (reels) {
      alreadyInDb +=
        (reels.reelsSkippedAlreadyKnown ?? 0) +
        (reels.reelsSkippedDedupeInBatch ?? 0) +
        (reels.reelsSkippedCrossType ?? 0);
    }

    const posts = summary.apifyGemini;
    if (posts) {
      alreadyInDb +=
        (posts.postsSkippedAlreadyKnown ?? 0) +
        (posts.postsSkippedDedupeInBatch ?? 0) +
        (posts.postsSkippedCrossType ?? 0);
    }
  }

  const uniquePendingIds = [
    ...new Set(pendingIds.map((id) => String(id).trim()).filter(Boolean)),
  ];
  if (uniquePendingIds.length > 0) {
    pendingCreated = uniquePendingIds.length;
  } else {
    for (const result of batch.results) {
      pendingCreated += result.summary.pendingEventsCreated ?? 0;
    }
  }

  return { totalCollected, alreadyInDb, pendingCreated };
}