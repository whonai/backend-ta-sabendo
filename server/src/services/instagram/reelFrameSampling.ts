/** Timestamps (s) espaçados no vídeo para achar o slide de agenda no meio do reel. */
export function buildReelFrameTimestamps(durationSec: number, sampleCount: number): number[] {
  const count = Math.max(1, sampleCount);
  if (durationSec <= 0.5 || count === 1) return [Math.max(0, durationSec * 0.5)];
  const margin = Math.min(0.35, durationSec * 0.08);
  const start = margin;
  const end = Math.max(start + 0.1, durationSec - margin);
  const span = end - start;
  const step = span / (count - 1);
  return Array.from({ length: count }, (_, i) => Number((start + step * i).toFixed(3)));
}