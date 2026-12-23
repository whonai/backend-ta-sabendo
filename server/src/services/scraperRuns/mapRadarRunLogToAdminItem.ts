import type { ScraperRunDocLike } from './scraperRunAdminMeta';
import { enrichScraperRunForApi } from './scraperRunAdminMeta';

/** Discriminador na listagem unificada (não altera `radar_run_logs`). */
export const INSTAGRAM_RADAR_RUN_LOG_SOURCE = 'instagram_radar_run_log' as const;

export type RadarRunLogLike = {
  id?: string;
  executedAt?: Date | string;
  durationMs?: number;
  totalCollected?: number;
  alreadyInDb?: number;
  pendingCreated?: number;
  trigger?: string;
  handleCount?: number;
};

function isoDate(value: Date | string | undefined): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string' && value.trim()) return value;
  return new Date().toISOString();
}

function normalizeTrigger(raw: string | undefined): 'manual' | 'cron' | 'local' {
  const t = raw?.trim().toLowerCase();
  if (t === 'manual' || t === 'workflow_dispatch') return 'manual';
  if (t === 'local') return 'local';
  return 'cron';
}

export function mapRadarRunLogToScraperRunDoc(log: RadarRunLogLike): ScraperRunDocLike & {
  id: string;
  source: typeof INSTAGRAM_RADAR_RUN_LOG_SOURCE;
  trigger: 'manual' | 'cron' | 'local';
  startedAt: string;
  finishedAt: string;
  handleCount: number;
  totals: {
    totalCollected: number;
    alreadyInDb: number;
    pendingCreated: number;
  };
  partial?: boolean;
} {
  const finishedAt = isoDate(log.executedAt);
  const durationMs = Math.max(0, Number(log.durationMs ?? 0));
  const startedAt = new Date(Date.parse(finishedAt) - durationMs).toISOString();
  const totalCollected = Number(log.totalCollected ?? 0);
  const alreadyInDb = Number(log.alreadyInDb ?? 0);
  const pendingCreated = Number(log.pendingCreated ?? 0);
  const handleCount = Number(log.handleCount ?? 0);
  const analyzed = totalCollected + alreadyInDb;

  const partial = analyzed > 0 && pendingCreated === 0 && alreadyInDb < analyzed;

  return {
    id: String(log.id ?? `radar-log-${finishedAt}`),
    source: INSTAGRAM_RADAR_RUN_LOG_SOURCE,
    trigger: normalizeTrigger(log.trigger),
    startedAt,
    finishedAt,
    handleCount,
    partial,
    totals: {
      totalCollected,
      alreadyInDb,
      pendingCreated,
    },
  };
}

export function mapRadarRunLogToAdminItem(log: RadarRunLogLike) {
  return enrichScraperRunForApi(mapRadarRunLogToScraperRunDoc(log));
}