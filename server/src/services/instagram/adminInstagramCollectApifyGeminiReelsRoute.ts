import type { Request, Response } from 'express';
import { apifyGeminiReelsCollectionResponseFromSummary } from './collectionCycleTypes';
import { writeInstagramError } from './instagramApiErrors';
import { InstagramReelsApifyGeminiCollectService } from './instagramReelsApifyGeminiCollectService';

const ROUTE_LABEL = '/api/admin/instagram/collect-apify-gemini-reels';

function normalizeCollectUsername(raw: unknown): string | undefined {
  if (raw == null || raw === '') return undefined;
  return String(raw).trim().replace(/^@/, '').toLowerCase() || undefined;
}

function parseMaxReels(req: Request, fallback: number): number {
  const raw =
    req.query.maxReels ??
    req.body?.maxReels ??
    req.query.resultsLimit ??
    req.body?.resultsLimit ??
    req.query.maxStories ??
    req.body?.maxStories ??
    fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.max(1, Math.min(20, n)) : fallback;
}

export async function handleAdminInstagramCollectApifyGeminiReels(
  req: Request,
  res: Response
): Promise<void> {
  const username = normalizeCollectUsername(req.query.username ?? req.body?.username);
  const reelUrlRaw =
    req.query.reelUrl ??
    req.body?.reelUrl ??
    req.query.postUrl ??
    req.body?.postUrl ??
    req.body?.instagramReelUrl;
  const instagramReelUrl =
    reelUrlRaw != null && String(reelUrlRaw).trim() !== '' ? String(reelUrlRaw).trim() : undefined;
  const maxReels = parseMaxReels(req, 5);

  // eslint-disable-next-line no-console
  console.log(
    `[Instagram] Coleta Apify+Gemini via POST ${ROUTE_LABEL}${
      instagramReelUrl ? ` url=${instagramReelUrl.slice(0, 60)}` : username ? ` @${username}` : ''
    } (sync)`
  );

  if (!username && !instagramReelUrl) {
    res.status(400).json({
      message:
        'Informe @username (reels do feed) ou a URL do reel para coleta (Apify + frame + Gemini)',
      code: 'username_or_reel_url_required',
      mediaKind: 'reels',
    });
    return;
  }

  try {
    const collector = InstagramReelsApifyGeminiCollectService.create();
    const summary = await collector.run({
      username: username ?? '',
      instagramReelUrl,
      maxReelsPerRun: maxReels,
      apifyResultsLimit: maxReels,
    });
    const payload = apifyGeminiReelsCollectionResponseFromSummary(summary);
    res.json({
      ...payload,
      provider: 'apify',
      vision: 'gemini',
      mediaKind: 'reels',
    });
  } catch (err: unknown) {
    // eslint-disable-next-line no-console
    console.error('[Instagram] Coleta Apify+Gemini (reels) falhou:', err);
    writeInstagramError(res, err);
  }
}