import { v4 as uuidv4 } from 'uuid';
import InstagramCollectionJobModel from '../../models/instagramCollectionJob';
import { InstagramCollectorService } from './InstagramCollectorService';
import { collectionResponseFromSummary } from './collectionCycleTypes';
import { emptyMutableSummary, mergeCollectionSummaries } from './collectionSummaryMerge';

const MAX_STORIES_PER_RUN = Math.max(
  1,
  Number(process.env.INSTAGRAM_COLLECT_STORIES_PER_TICK || '1')
);
const MAX_LOOPS = Math.max(1, Number(process.env.INSTAGRAM_COLLECT_MAX_LOOPS || '40'));

export async function createInstagramCollectionJob(targetUsername?: string): Promise<string> {
  const now = new Date().toISOString();
  const id = uuidv4();
  await InstagramCollectionJobModel.create({
    id,
    status: 'queued',
    targetUsername: targetUsername || undefined,
    summary: emptyMutableSummary(),
    runs: 0,
    createdAt: now,
    updatedAt: now,
  });
  return id;
}

async function patchJob(
  id: string,
  patch: Record<string, unknown>
): Promise<void> {
  await InstagramCollectionJobModel.findOneAndUpdate(
    { id },
    { ...patch, updatedAt: new Date().toISOString() }
  );
}

export function runInstagramCollectionJobInBackground(
  jobId: string,
  targetUsername?: string
): void {
  void (async () => {
    await patchJob(jobId, { status: 'running' });
    const collector = InstagramCollectorService.createDefault();
    const merged = emptyMutableSummary();

    try {
      for (let loop = 0; loop < MAX_LOOPS; loop += 1) {
        const part = await collector.runCollectionCycle({
          username: targetUsername,
          maxStoriesPerRun: MAX_STORIES_PER_RUN,
        });
        if (loop === 0 && targetUsername && part.profilesActive === 0) {
          const payload = collectionResponseFromSummary(part);
          await patchJob(jobId, {
            status: 'failed',
            error: payload.message,
            summary: part,
            result: payload,
            completedAt: new Date().toISOString(),
          });
          return;
        }
        mergeCollectionSummaries(merged, part);
        const payload = collectionResponseFromSummary(merged);
        await patchJob(jobId, {
          status: 'running',
          summary: merged,
          runs: loop + 1,
          result: payload,
        });
        if (part.storiesProcessed === 0) {
          break;
        }
      }

      const finalPayload = collectionResponseFromSummary(merged);
      await patchJob(jobId, {
        status: 'completed',
        summary: merged,
        result: finalPayload,
        completedAt: new Date().toISOString(),
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      // eslint-disable-next-line no-console
      console.error(`[Instagram] Job ${jobId} falhou:`, message);
      await patchJob(jobId, {
        status: 'failed',
        error: message,
        summary: merged,
        completedAt: new Date().toISOString(),
      });
    }
  })();
}

export async function getInstagramCollectionJob(jobId: string) {
  return InstagramCollectionJobModel.findOne({ id: jobId }).lean();
}

/** Evita poll eterno se o processo morreu sem atualizar o job. */
const STALE_RUNNING_MS = 12 * 60 * 1000;

export async function getInstagramCollectionJobForPoll(jobId: string) {
  const job = await getInstagramCollectionJob(jobId);
  if (!job) return null;
  const row = job as { status?: string; updatedAt?: string; createdAt?: string };
  if (row.status !== 'running' && row.status !== 'queued') {
    return job;
  }
  const anchor = row.updatedAt || row.createdAt;
  if (!anchor) return job;
  if (Date.now() - new Date(anchor).getTime() < STALE_RUNNING_MS) {
    return job;
  }
  const { ORPHAN_JOB_MESSAGE } = await import('./orphanInstagramCollectionJobs');
  const now = new Date().toISOString();
  await patchJob(jobId, {
    status: 'failed',
    error: ORPHAN_JOB_MESSAGE,
    completedAt: now,
  });
  return getInstagramCollectionJob(jobId);
}