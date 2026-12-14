import { randomUUID } from 'node:crypto';
import EventModel from '../../models/event';
import RadarRunLogModel from '../../models/radarRunLog';
import type { RadarBatchRunMetrics } from './aggregateRadarBatchRunMetrics';
import { resolveInstagramRadarScraperTrigger } from './instagramRadarScraperRunReport';

export type PersistRadarRunLogInput = RadarBatchRunMetrics & {
  executedAt: Date;
  durationMs: number;
  handleCount?: number;
  createdPendingEventIds?: string[];
};

export async function persistRadarRunLog(input: PersistRadarRunLogInput): Promise<void> {
  const now = new Date();
  await RadarRunLogModel.create({
    id: randomUUID(),
    executedAt: input.executedAt,
    durationMs: input.durationMs,
    totalCollected: input.totalCollected,
    alreadyInDb: input.alreadyInDb,
    pendingCreated: input.pendingCreated,
    createdPendingEventIds: input.createdPendingEventIds ?? [],
    trigger: resolveInstagramRadarScraperTrigger(),
    handleCount: input.handleCount ?? 0,
    createdAt: now,
  });
}

export async function findLatestRadarRunLog(): Promise<{
  executedAt: string;
  durationMs: number;
  totalCollected: number;
  alreadyInDb: number;
  pendingCreated: number;
  pendingStillInQueue?: number;
  trigger?: string;
  handleCount?: number;
} | null> {
  const row = await RadarRunLogModel.findOne().sort({ executedAt: -1 }).lean();
  if (!row) return null;
  const doc = row as Record<string, unknown>;
  const executedAt = doc.executedAt;
  const createdPendingEventIds = Array.isArray(doc.createdPendingEventIds)
    ? doc.createdPendingEventIds.map((id) => String(id).trim()).filter(Boolean)
    : [];

  let pendingStillInQueue: number | undefined;
  if (createdPendingEventIds.length > 0) {
    pendingStillInQueue = await EventModel.countDocuments({
      id: { $in: createdPendingEventIds },
      status: 'pending',
    });
  }

  return {
    executedAt:
      executedAt instanceof Date
        ? executedAt.toISOString()
        : String(executedAt ?? new Date().toISOString()),
    durationMs: Number(doc.durationMs ?? 0),
    totalCollected: Number(doc.totalCollected ?? 0),
    alreadyInDb: Number(doc.alreadyInDb ?? 0),
    pendingCreated: Number(doc.pendingCreated ?? 0),
    ...(pendingStillInQueue != null ? { pendingStillInQueue } : {}),
    trigger: doc.trigger ? String(doc.trigger) : undefined,
    handleCount: doc.handleCount != null ? Number(doc.handleCount) : undefined,
  };
}