import pLimit from 'p-limit';

const DEFAULT_RADAR_PIPELINE_CONCURRENCY = 4;

export function instagramRadarPipelineConcurrency(): number {
  const raw = Number(process.env.INSTAGRAM_RADAR_PIPELINE_CONCURRENCY ?? DEFAULT_RADAR_PIPELINE_CONCURRENCY);
  if (!Number.isFinite(raw)) return DEFAULT_RADAR_PIPELINE_CONCURRENCY;
  return Math.min(5, Math.max(1, Math.floor(raw)));
}

let sharedRadarPipelineLimiter: ReturnType<typeof pLimit> | null = null;

/** Limite compartilhado — downloads/ffmpeg/pipeline no Radar IG. */
export function getInstagramRadarPipelineLimiter(): ReturnType<typeof pLimit> {
  if (!sharedRadarPipelineLimiter) {
    sharedRadarPipelineLimiter = pLimit(instagramRadarPipelineConcurrency());
  }
  return sharedRadarPipelineLimiter;
}

/** Apenas para testes. */
export function resetInstagramRadarPipelineLimiterForTests(): void {
  sharedRadarPipelineLimiter = null;
}