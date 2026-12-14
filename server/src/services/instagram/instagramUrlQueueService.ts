import { v4 as uuidv4 } from 'uuid';
import InstagramUrlQueueModel, {
  type InstagramUrlQueueResultSummary,
  type InstagramUrlQueueStatus,
} from '../../models/instagramUrlQueue';
import { validateInstagramRadarMediaUrl } from './instagramRadarUrlCollectPresentation';
import {
  runInstagramUrlFlyerIngest,
  type InstagramUrlFlyerIngestResponse,
} from './instagramUrlFlyerIngestService';
import { splitInstagramUrlQueueInput } from './instagramUrlQueueInput';

const DEFAULT_DONE_RECENT_DAYS = 7;
const DEFAULT_CRON_BATCH_LIMIT = 15;
const DEFAULT_STALE_PROCESSING_MS = 2 * 60 * 60 * 1000;

function doneRecentDays(): number {
  const raw = Number(process.env.INSTAGRAM_URL_QUEUE_DONE_RECENT_DAYS ?? String(DEFAULT_DONE_RECENT_DAYS));
  return Number.isFinite(raw) && raw >= 0 ? Math.floor(raw) : DEFAULT_DONE_RECENT_DAYS;
}

function cronBatchLimit(): number {
  const raw = Number(process.env.INSTAGRAM_URL_QUEUE_CRON_BATCH_LIMIT ?? String(DEFAULT_CRON_BATCH_LIMIT));
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : DEFAULT_CRON_BATCH_LIMIT;
}

function staleProcessingMs(): number {
  const raw = Number(process.env.INSTAGRAM_URL_QUEUE_STALE_PROCESSING_MS ?? String(DEFAULT_STALE_PROCESSING_MS));
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : DEFAULT_STALE_PROCESSING_MS;
}

export type InstagramUrlQueueEnqueueSkipReason =
  | 'invalid_url'
  | 'duplicate_queued'
  | 'duplicate_processing'
  | 'recently_done';

export type InstagramUrlQueueListItem = {
  id: string;
  url: string;
  canonicalUrl: string;
  shortcode: string;
  status: InstagramUrlQueueStatus;
  createdAt: string;
  updatedAt: string;
  processedAt: string | null;
  resultSummary: InstagramUrlQueueResultSummary | null;
  error: string | null;
};

function toListItem(row: Record<string, unknown>): InstagramUrlQueueListItem {
  const createdAt = row.createdAt;
  const updatedAt = row.updatedAt;
  const processedAt = row.processedAt;
  return {
    id: String(row.id),
    url: String(row.url),
    canonicalUrl: String(row.canonicalUrl),
    shortcode: String(row.shortcode),
    status: String(row.status) as InstagramUrlQueueStatus,
    createdAt:
      createdAt instanceof Date ? createdAt.toISOString() : String(createdAt ?? new Date().toISOString()),
    updatedAt:
      updatedAt instanceof Date ? updatedAt.toISOString() : String(updatedAt ?? new Date().toISOString()),
    processedAt:
      processedAt instanceof Date
        ? processedAt.toISOString()
        : processedAt
          ? String(processedAt)
          : null,
    resultSummary: (row.resultSummary as InstagramUrlQueueResultSummary | null) ?? null,
    error: row.error != null ? String(row.error) : null,
  };
}

function pendingEventIdsFromIngest(res: InstagramUrlFlyerIngestResponse): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const log of res.itemLogs) {
    if (log.action !== 'PENDENTE') continue;
    const id = String(log.eventId ?? '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

function resultSummaryFromIngest(res: InstagramUrlFlyerIngestResponse): InstagramUrlQueueResultSummary {
  const pendingEventIds = pendingEventIdsFromIngest(res);
  return {
    mediaKind: res.mediaKind,
    shortcode: res.shortcode,
    username: res.username,
    imagesProcessed: res.imagesProcessed,
    framesSampled: res.framesSampled,
    framesAfterDedupe: res.framesAfterDedupe,
    pendingCreated: res.pendingCreated,
    pendingEventIds,
    skippedAlreadyRegistered: res.skippedAlreadyRegistered,
    updatedPendingDuplicates: res.updatedPendingDuplicates,
    createdEventIds: res.createdEventIds,
    imageErrorCount: res.imageErrors.length,
    ingestCode: res.code,
    ingestMessage: res.message,
  };
}

type InstagramUrlQueueEnqueueBlockReason = Exclude<
  InstagramUrlQueueEnqueueSkipReason,
  'invalid_url'
>;

async function findBlockingQueueRow(
  canonicalUrl: string,
  forceReprocess: boolean
): Promise<{ reason: InstagramUrlQueueEnqueueBlockReason } | null> {
  const active = await InstagramUrlQueueModel.findOne({
    canonicalUrl,
    status: { $in: ['queued', 'processing'] },
  })
    .sort({ createdAt: -1 })
    .lean();

  if (active) {
    const status = String((active as Record<string, unknown>).status);
    return {
      reason: status === 'processing' ? 'duplicate_processing' : 'duplicate_queued',
    };
  }

  if (forceReprocess) return null;

  const recentDays = doneRecentDays();
  if (recentDays <= 0) return null;

  const cutoff = new Date(Date.now() - recentDays * 24 * 60 * 60 * 1000);
  const recentDone = await InstagramUrlQueueModel.findOne({
    canonicalUrl,
    status: 'done',
    processedAt: { $gte: cutoff },
  }).lean();

  if (recentDone) {
    return { reason: 'recently_done' };
  }

  return null;
}

export async function enqueueInstagramUrlQueueItems(
  rawInput: string,
  options?: { forceReprocess?: boolean }
): Promise<{
  added: InstagramUrlQueueListItem[];
  skipped: { input: string; reason: InstagramUrlQueueEnqueueSkipReason; message: string }[];
}> {
  const forceReprocess = options?.forceReprocess === true;
  const lines = splitInstagramUrlQueueInput(rawInput);
  const added: InstagramUrlQueueListItem[] = [];
  const skipped: { input: string; reason: InstagramUrlQueueEnqueueSkipReason; message: string }[] = [];

  for (const line of lines) {
    const validation = validateInstagramRadarMediaUrl(line);
    if (!validation.ok) {
      skipped.push({
        input: line,
        reason: 'invalid_url',
        message: validation.message,
      });
      continue;
    }

    const { canonicalUrl, shortcode } = validation.parsed;
    const block = await findBlockingQueueRow(canonicalUrl, forceReprocess);
    if (block) {
      const blockMessages: Record<InstagramUrlQueueEnqueueBlockReason, string> = {
        duplicate_queued: 'URL já está na fila da cron (aguardando processamento).',
        duplicate_processing: 'URL já está sendo processada pela cron.',
        recently_done: `URL processada nos últimos ${doneRecentDays()} dia(s). Use reprocessar para enfileirar de novo.`,
      };
      skipped.push({
        input: line,
        reason: block.reason,
        message: blockMessages[block.reason],
      });
      continue;
    }

    const now = new Date();
    const doc = {
      id: uuidv4(),
      url: line.trim(),
      canonicalUrl,
      shortcode,
      status: 'queued' as const,
      createdAt: now,
      updatedAt: now,
      processedAt: null,
      resultSummary: null,
      error: null,
    };
    await InstagramUrlQueueModel.create(doc);
    added.push(toListItem(doc as unknown as Record<string, unknown>));
  }

  return { added, skipped };
}

export async function listInstagramUrlQueueItems(limit = 40): Promise<InstagramUrlQueueListItem[]> {
  const cap = Math.min(Math.max(1, Math.floor(limit)), 100);
  const rows = await InstagramUrlQueueModel.find().sort({ createdAt: -1 }).limit(cap).lean();
  return rows.map((r) => toListItem(r as Record<string, unknown>));
}

async function releaseStaleProcessingJobs(): Promise<number> {
  const cutoff = new Date(Date.now() - staleProcessingMs());
  const result = await InstagramUrlQueueModel.updateMany(
    { status: 'processing', updatedAt: { $lt: cutoff } },
    { $set: { status: 'queued', updatedAt: new Date(), error: null } }
  );
  return result.modifiedCount ?? 0;
}

async function claimNextQueuedItem(): Promise<InstagramUrlQueueListItem | null> {
  const now = new Date();
  const row = await InstagramUrlQueueModel.findOneAndUpdate(
    { status: 'queued' },
    { $set: { status: 'processing', updatedAt: now, error: null } },
    { sort: { createdAt: 1 }, new: true }
  ).lean();

  if (!row) return null;
  return toListItem(row as Record<string, unknown>);
}

export type InstagramUrlQueueCronItemResult = {
  id: string;
  canonicalUrl: string;
  status: 'done' | 'failed';
  error?: string;
  resultSummary?: InstagramUrlQueueResultSummary;
};

export type InstagramUrlQueueCronBatchResult = {
  staleReleased: number;
  processed: InstagramUrlQueueCronItemResult[];
  remainingQueued: number;
};

export function emptyInstagramUrlQueueCronBatchResult(): InstagramUrlQueueCronBatchResult {
  return { staleReleased: 0, processed: [], remainingQueued: 0 };
}

export async function processInstagramUrlQueueForRadarCron(): Promise<InstagramUrlQueueCronBatchResult> {
  const staleReleased = await releaseStaleProcessingJobs();
  const processed: InstagramUrlQueueCronItemResult[] = [];
  const limit = cronBatchLimit();

  for (let i = 0; i < limit; i += 1) {
    const item = await claimNextQueuedItem();
    if (!item) break;

    const finishedAt = new Date();
    try {
      const payload = await runInstagramUrlFlyerIngest(item.url);
      const resultSummary = resultSummaryFromIngest(payload);
      await InstagramUrlQueueModel.updateOne(
        { id: item.id },
        {
          status: 'done',
          processedAt: finishedAt,
          updatedAt: finishedAt,
          resultSummary,
          error: null,
        }
      );
      processed.push({
        id: item.id,
        canonicalUrl: item.canonicalUrl,
        status: 'done',
        resultSummary,
      });
      // eslint-disable-next-line no-console
      console.log(
        `[Instagram][UrlQueue] OK ${item.canonicalUrl} — pending=${resultSummary.pendingCreated} imagens=${resultSummary.imagesProcessed}`
      );
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      await InstagramUrlQueueModel.updateOne(
        { id: item.id },
        {
          status: 'failed',
          processedAt: finishedAt,
          updatedAt: finishedAt,
          error: message,
        }
      );
      processed.push({
        id: item.id,
        canonicalUrl: item.canonicalUrl,
        status: 'failed',
        error: message,
      });
      // eslint-disable-next-line no-console
      console.error(`[Instagram][UrlQueue] FALHA ${item.canonicalUrl}: ${message}`);
    }
  }

  const remainingQueued = await InstagramUrlQueueModel.countDocuments({ status: 'queued' });

  return { staleReleased, processed, remainingQueued };
}