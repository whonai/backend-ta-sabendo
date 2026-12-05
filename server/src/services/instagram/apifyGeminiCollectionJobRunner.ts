import { v4 as uuidv4 } from 'uuid';
import InstagramCollectionJobModel from '../../models/instagramCollectionJob';
import { InstagramCollectorService } from './InstagramCollectorService';
import {
  apifyGeminiCollectionResponseFromSummary,
  apifyGeminiReelsCollectionResponseFromSummary,
  emptyCollectionSummary,
} from './collectionCycleTypes';
import { InstagramReelsApifyGeminiCollectService } from './instagramReelsApifyGeminiCollectService';

async function patchJob(id: string, patch: Record<string, unknown>): Promise<void> {
  await InstagramCollectionJobModel.findOneAndUpdate(
    { id },
    { ...patch, updatedAt: new Date().toISOString() }
  );
}

export async function createApifyGeminiPostsJob(
  targetUsername: string,
  maxPosts: number,
  targetInstagramPostUrl?: string
): Promise<string> {
  const now = new Date().toISOString();
  const id = uuidv4();
  await InstagramCollectionJobModel.create({
    id,
    status: 'queued',
    jobKind: 'apify_gemini_posts',
    targetUsername,
    maxPosts,
    targetInstagramPostUrl,
    summary: emptyCollectionSummary(),
    runs: 0,
    createdAt: now,
    updatedAt: now,
  });
  return id;
}

export function runApifyGeminiPostsJobInBackground(
  jobId: string,
  username: string,
  maxPosts: number,
  instagramPostUrl?: string
): void {
  void (async () => {
    await patchJob(jobId, { status: 'running' });
    try {
      const { assertApifyCollectAllowed, ApifyCollectBlockedError } = await import(
        './instagramStoredPostCollection'
      );
      try {
        await assertApifyCollectAllowed(username, { postUrl: instagramPostUrl });
      } catch (blockErr: unknown) {
        if (blockErr instanceof ApifyCollectBlockedError) {
          await patchJob(jobId, {
            status: 'failed',
            error: blockErr.message,
            result: {
              success: false,
              code: blockErr.code,
              message: blockErr.message,
              apifyCollectGate: blockErr.gate,
            },
          });
          return;
        }
        throw blockErr;
      }
      const collector = InstagramCollectorService.createForApifyGemini('posts');
      const summary = await collector.runCollectionCycle({
        username: username || undefined,
        maxStoriesPerRun: maxPosts,
        apifyResultsLimit: maxPosts,
        instagramPostUrl,
      });
      const payload = apifyGeminiCollectionResponseFromSummary(summary, 'posts');
      const hardFail =
        payload.code === 'collection_fetch_failed' ||
        (payload.code === 'collection_profile_not_found' && !payload.success);

      await patchJob(jobId, {
        status: hardFail ? 'failed' : 'completed',
        summary,
        result: {
          ...payload,
          provider: 'apify',
          vision: 'gemini',
          mediaKind: 'posts',
        },
        error: hardFail ? payload.message : undefined,
        runs: 1,
        completedAt: new Date().toISOString(),
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      // eslint-disable-next-line no-console
      console.error(`[Instagram] Job Apify+Gemini posts ${jobId} falhou:`, message);
      await patchJob(jobId, {
        status: 'failed',
        error: message,
        completedAt: new Date().toISOString(),
      });
    }
  })();
}

export async function createApifyGeminiReelsJob(
  targetUsername: string,
  maxReels: number,
  targetInstagramReelUrl?: string
): Promise<string> {
  const now = new Date().toISOString();
  const id = uuidv4();
  await InstagramCollectionJobModel.create({
    id,
    status: 'queued',
    jobKind: 'apify_gemini_reels',
    targetUsername,
    maxPosts: maxReels,
    targetInstagramPostUrl: targetInstagramReelUrl,
    summary: emptyCollectionSummary(),
    runs: 0,
    createdAt: now,
    updatedAt: now,
  });
  return id;
}

export function runApifyGeminiReelsJobInBackground(
  jobId: string,
  username: string,
  maxReels: number,
  instagramReelUrl?: string
): void {
  void (async () => {
    await patchJob(jobId, { status: 'running' });
    try {
      const { assertApifyCollectAllowed, ApifyCollectBlockedError } = await import(
        './instagramStoredPostCollection'
      );
      try {
        await assertApifyCollectAllowed(username, { postUrl: instagramReelUrl });
      } catch (blockErr: unknown) {
        if (blockErr instanceof ApifyCollectBlockedError) {
          await patchJob(jobId, {
            status: 'failed',
            error: blockErr.message,
            result: {
              success: false,
              code: blockErr.code,
              message: blockErr.message,
              apifyCollectGate: blockErr.gate,
              mediaKind: 'reels',
            },
          });
          return;
        }
        throw blockErr;
      }
      const collector = InstagramReelsApifyGeminiCollectService.create();
      const summary = await collector.run({
        username: username || '',
        instagramReelUrl,
        maxReelsPerRun: maxReels,
        apifyResultsLimit: maxReels,
      });
      const payload = apifyGeminiReelsCollectionResponseFromSummary(summary);
      const hardFail =
        payload.code === 'collection_fetch_failed' ||
        (payload.code === 'collection_profile_not_found' && !payload.success);

      await patchJob(jobId, {
        status: hardFail ? 'failed' : 'completed',
        summary,
        result: {
          ...payload,
          provider: 'apify',
          vision: 'gemini',
          mediaKind: 'reels',
        },
        error: hardFail ? payload.message : undefined,
        runs: 1,
        completedAt: new Date().toISOString(),
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      // eslint-disable-next-line no-console
      console.error(`[Instagram] Job Apify+Gemini reels ${jobId} falhou:`, message);
      await patchJob(jobId, {
        status: 'failed',
        error: message,
        completedAt: new Date().toISOString(),
      });
    }
  })();
}