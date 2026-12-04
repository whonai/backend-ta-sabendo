import type { Request, Response } from 'express';
import {
  InstagramCollectorService,
  type InstagramCollectionMediaKind,
} from './InstagramCollectorService';
import { apifyGeminiCollectionResponseFromSummary } from './collectionCycleTypes';
import { writeInstagramError } from './instagramApiErrors';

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

  // eslint-disable-next-line no-console
  console.log(
    `[Instagram] Coleta Apify+Gemini via POST ${routeLabel}${
      username ? ` @${username}` : ''
    } (sync)`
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
    const collector = InstagramCollectorService.createForApifyGemini(mediaKind);
    const summary = await collector.runCollectionCycle({
      username,
      maxStoriesPerRun: maxItems,
      apifyResultsLimit: maxItems,
    });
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