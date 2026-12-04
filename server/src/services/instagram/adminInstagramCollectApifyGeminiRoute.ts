import type { Request, Response } from 'express';
import {
  InstagramCollectorService,
  type InstagramCollectionMediaKind,
} from './InstagramCollectorService';
import { apifyGeminiCollectionResponseFromSummary } from './collectionCycleTypes';
import { writeInstagramError } from './instagramApiErrors';
import {
  createApifyGeminiPostsJob,
  runApifyGeminiPostsJobInBackground,
} from './apifyGeminiCollectionJobRunner';

function normalizeCollectUsername(raw: unknown): string | undefined {
  if (raw == null || raw === '') return undefined;
  return String(raw).trim().replace(/^@/, '').toLowerCase() || undefined;
}

function parseMaxItems(req: Request, fallback: number): number {
  const raw =
    req.query.maxStories ??
    req.body?.maxStories ??
    req.query.maxPosts ??
    req.body?.maxPosts ??
    req.query.resultsLimit ??
    req.body?.resultsLimit ??
    fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.max(1, Math.min(50, n)) : fallback;
}

function wantsSync(req: Request): boolean {
  return req.query.sync === 'true' || req.body?.sync === true;
}

async function runSyncCollect(
  username: string,
  mediaKind: InstagramCollectionMediaKind,
  maxItems: number
) {
  const collector = InstagramCollectorService.createForApifyGemini(mediaKind);
  return collector.runCollectionCycle({
    username,
    maxStoriesPerRun: maxItems,
    apifyResultsLimit: maxItems,
  });
}

export async function handleAdminInstagramCollectApifyGemini(
  req: Request,
  res: Response,
  mediaKind: InstagramCollectionMediaKind
): Promise<void> {
  const username = normalizeCollectUsername(req.query.username ?? req.body?.username);
  const routeLabel =
    mediaKind === 'posts'
      ? '/api/admin/instagram/collect-apify-gemini-posts'
      : '/api/admin/instagram/collect-apify-gemini-stories';

  const sync = wantsSync(req);
  const useAsyncJob = mediaKind === 'posts' && !sync;

  // eslint-disable-next-line no-console
  console.log(
    `[Instagram] Coleta Apify+Gemini via POST ${routeLabel}${
      username ? ` @${username}` : ''
    } (${useAsyncJob ? 'async job' : 'sync'})`
  );

  if (!username) {
    res.status(400).json({
      message: 'username é obrigatório para coleta Apify+Gemini',
      code: 'username_required',
      mediaKind,
    });
    return;
  }

  const defaultLimit = mediaKind === 'posts' ? 5 : 10;
  const maxItems = parseMaxItems(req, defaultLimit);

  try {
    const { assertApifyCollectAllowed, ApifyCollectBlockedError } = await import(
      './instagramStoredPostCollection'
    );
    if (mediaKind === 'posts') {
      try {
        await assertApifyCollectAllowed(username);
      } catch (err: unknown) {
        if (err instanceof ApifyCollectBlockedError) {
          res.status(409).json({
            success: false,
            message: err.message,
            code: err.code,
            apifyCollectGate: err.gate,
            mediaKind,
          });
          return;
        }
        throw err;
      }
    }

    if (useAsyncJob) {
      const jobId = await createApifyGeminiPostsJob(username, maxItems);
      runApifyGeminiPostsJobInBackground(jobId, username, maxItems);
      res.status(202).json({
        ok: true,
        async: true,
        jobId,
        status: 'queued',
        jobKind: 'apify_gemini_posts',
        targetUsername: username,
        message:
          'Coleta iniciada no servidor (Apify + Gemini). Pode levar vários minutos — acompanhe pelo jobId.',
        pollPath: `/api/admin/instagram/collect-jobs/${jobId}`,
        provider: 'apify',
        vision: 'gemini',
        mediaKind: 'posts',
      });
      return;
    }

    const summary = await runSyncCollect(username, mediaKind, maxItems);
    const payload = apifyGeminiCollectionResponseFromSummary(summary, mediaKind);
    if (payload.code === 'collection_profile_not_found') {
      res.status(404).json({
        ...payload,
        provider: 'apify',
        vision: 'gemini',
        mediaKind,
      });
      return;
    }
    res.json({
      ...payload,
      provider: 'apify',
      vision: 'gemini',
      mediaKind,
    });
  } catch (err: unknown) {
    // eslint-disable-next-line no-console
    console.error(`[Instagram] Coleta Apify+Gemini (${mediaKind}) falhou:`, err);
    writeInstagramError(res, err);
  }
}