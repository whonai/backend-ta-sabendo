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

  for (const result of batch.results) {
    const summary = result.summary;
    totalCollected += summary.storiesFromApi ?? 0;
    pendingCreated += summary.pendingEventsCreated ?? 0;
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

  return { totalCollected, alreadyInDb, pendingCreated };
}