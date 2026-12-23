import { enrichScraperRunForApi } from './scraperRunAdminMeta';
import {
  INSTAGRAM_RADAR_RUN_LOG_SOURCE,
  mapRadarRunLogToAdminItem,
  type RadarRunLogLike,
} from './mapRadarRunLogToAdminItem';

function finishedAtMs(row: Record<string, unknown>): number {
  const finishedAt = row.finishedAt;
  const ms =
    typeof finishedAt === 'string' ? Date.parse(finishedAt) : finishedAt instanceof Date ? finishedAt.getTime() : NaN;
  return Number.isFinite(ms) ? ms : 0;
}

export function mergeAdminScraperRunItems(
  scraperRunRows: Record<string, unknown>[],
  radarLogs: RadarRunLogLike[],
  limit: number
): ReturnType<typeof enrichScraperRunForApi>[] {
  const fromScraper = scraperRunRows.map((row) =>
    enrichScraperRunForApi(row as Parameters<typeof enrichScraperRunForApi>[0])
  );
  const fromRadar = radarLogs.map((log) => mapRadarRunLogToAdminItem(log));

  return [...fromScraper, ...fromRadar]
    .sort((a, b) => finishedAtMs(b) - finishedAtMs(a))
    .slice(0, Math.max(1, limit));
}

export { INSTAGRAM_RADAR_RUN_LOG_SOURCE };