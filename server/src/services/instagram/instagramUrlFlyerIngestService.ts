import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import { ApifyInstagramAdapter } from '../../instagram/adapters/ApifyInstagramAdapter';
import { assertApifyReadyForCollect } from '../../instagram/apifyRuntimeStatus';
import type { InstagramPostItem, InstagramReelItem } from '../../instagram/types';
import { downloadToFile, ensureDir, hashFile } from '../../utils/mediaDownload';
import { validateInstagramRadarMediaUrl } from './instagramRadarUrlCollectPresentation';
import { ensureContentSourceFlyerVenue } from './ensureContentSourceFlyerVenue';
import { extractAgendaFrameFromReelVideo } from './reelAgendaFrameExtractor';
import {
  ingestInstagramFlyerFromBuffer,
  type InstagramFlyerProvenance,
} from './instagramFlyerIngestService';
import { mimeTypeFromImagePath } from '../events/flyerImageDataUrl';
import { assertGeminiReadyForVision } from '../vision/geminiRuntimeStatus';
import { getInstagramRadarPipelineLimiter } from '../../utils/controlledConcurrency';
import type { FlyerPersistItemLog } from '../events/flyerPersistStructuredLog';

const INGEST_ORIGIN = 'motor_flyer_instagram_url';
const MAX_POST_SLIDES = 12;

export type InstagramUrlFlyerIngestResponse = {
  success: boolean;
  code: string;
  message: string;
  mediaKind: 'reel' | 'post';
  canonicalUrl: string;
  shortcode: string;
  username?: string;
  imagesProcessed: number;
  framesSampled?: number;
  framesAfterDedupe?: number;
  pendingCreated: number;
  skippedAlreadyRegistered: number;
  updatedPendingDuplicates: number;
  createdEventIds: string[];
  imageErrors: { index: number; mediaId: string; message: string }[];
  discarded: number;
  persistErrors: number;
  itemLogs: FlyerPersistItemLog[];
};

function imageDownloadUrlFromPost(item: InstagramPostItem): string | undefined {
  if (item.mediaType === 'image' && item.mediaUrl?.trim()) {
    return item.mediaUrl.trim();
  }
  const thumb = item.thumbnailUrl?.trim();
  if (thumb) return thumb;
  return item.mediaUrl?.trim() || undefined;
}

async function dedupePathsByContentHash(paths: string[]): Promise<string[]> {
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const p of paths) {
    try {
      const hash = await hashFile(p);
      if (seen.has(hash)) continue;
      seen.add(hash);
      unique.push(p);
    } catch {
      /* ignore unreadable */
    }
  }
  return unique;
}

async function downloadImageBuffer(url: string, destPath: string): Promise<Buffer> {
  await ensureDir(path.dirname(destPath));
  await downloadToFile(url, destPath);
  return fs.readFile(destPath);
}

type ImageWorkItem = {
  index: number;
  mediaId: string;
  localPath?: string;
  buffer?: Buffer;
  mimeType?: string;
};

async function processImageWorkItem(
  work: ImageWorkItem,
  baseProvenance: Omit<InstagramFlyerProvenance, 'instagramMediaId'>,
  aggregate: Pick<
    InstagramUrlFlyerIngestResponse,
    | 'pendingCreated'
    | 'skippedAlreadyRegistered'
    | 'updatedPendingDuplicates'
    | 'createdEventIds'
    | 'imageErrors'
    | 'discarded'
    | 'persistErrors'
    | 'itemLogs'
  >
): Promise<void> {
  try {
    let buffer = work.buffer;
    let mimeType = work.mimeType;
    if (!buffer && work.localPath) {
      buffer = await fs.readFile(work.localPath);
      mimeType = mimeType || mimeTypeFromImagePath(work.localPath);
    }
    if (!buffer) {
      throw new Error('Sem bytes de imagem');
    }

    const provenance: InstagramFlyerProvenance = {
      ...baseProvenance,
      instagramMediaId: work.mediaId,
    };

    const result = await ingestInstagramFlyerFromBuffer(
      buffer,
      mimeType,
      provenance,
      '[Instagram][UrlFlyer]'
    );

    const newlyCreated = Math.max(
      0,
      result.createdIds.length - result.updatedPendingDuplicates
    );
    aggregate.pendingCreated += newlyCreated;
    aggregate.skippedAlreadyRegistered += result.skippedAlreadyRegistered;
    aggregate.updatedPendingDuplicates += result.updatedPendingDuplicates;
    aggregate.createdEventIds.push(...result.createdIds);
    aggregate.discarded += result.discarded;
    aggregate.persistErrors += result.persistErrors;
    aggregate.itemLogs.push(...result.itemLogs);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    aggregate.imageErrors.push({ index: work.index, mediaId: work.mediaId, message });
    // eslint-disable-next-line no-console
    console.warn(
      `[Instagram][UrlFlyer] Falha imagem ${work.mediaId} (idx=${work.index}): ${message}`
    );
  }
}

function buildSummaryMessage(res: InstagramUrlFlyerIngestResponse): string {
  const parts = [
    `${res.imagesProcessed} imagem(ns) processada(s)`,
    `${res.pendingCreated} novo(s) em pending`,
  ];
  if (res.skippedAlreadyRegistered > 0) {
    parts.push(`${res.skippedAlreadyRegistered} já cadastrado(s) (pulados)`);
  }
  if (res.updatedPendingDuplicates > 0) {
    parts.push(`${res.updatedPendingDuplicates} pending atualizado(s)`);
  }
  if (res.imageErrors.length > 0) {
    parts.push(`${res.imageErrors.length} imagem(ns) com erro`);
  }
  return parts.join(' · ');
}

export async function runInstagramUrlFlyerIngest(rawUrl: string): Promise<InstagramUrlFlyerIngestResponse> {
  assertApifyReadyForCollect();
  assertGeminiReadyForVision();

  const validation = validateInstagramRadarMediaUrl(rawUrl);
  if (!validation.ok) {
    const err = new Error(validation.message) as Error & { code?: string };
    err.code = validation.code;
    throw err;
  }

  const { parsed, mediaKind } = validation;
  const adapter = new ApifyInstagramAdapter();
  const workRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ig-url-flyer-'));

  const aggregate: InstagramUrlFlyerIngestResponse = {
    success: false,
    code: 'instagram_url_ingest_failed',
    message: '',
    mediaKind,
    canonicalUrl: parsed.canonicalUrl,
    shortcode: parsed.shortcode,
    imagesProcessed: 0,
    pendingCreated: 0,
    skippedAlreadyRegistered: 0,
    updatedPendingDuplicates: 0,
    createdEventIds: [],
    imageErrors: [],
    discarded: 0,
    persistErrors: 0,
    itemLogs: [],
  };

  try {
    let username =
      parsed.usernameHint?.replace(/^@/, '').toLowerCase() || 'unknown';
    let captionHint: string | undefined;
    const permalink = parsed.canonicalUrl;

    const workItems: ImageWorkItem[] = [];

    if (mediaKind === 'reel') {
      const bundle = await adapter.fetchReelsBundleFromPostUrl(parsed.canonicalUrl);
      const reel: InstagramReelItem | undefined = bundle.reels[0];
      if (!reel?.videoUrl?.trim()) {
        throw new Error('Não foi possível obter o vídeo do reel (Apify).');
      }
      username = bundle.username.replace(/^@/, '').toLowerCase() || username;
      captionHint = reel.caption;

      const reelWorkDir = path.join(workRoot, reel.mediaId, 'frames');
      const frameResult = await extractAgendaFrameFromReelVideo(reel.videoUrl, reelWorkDir);
      aggregate.framesSampled = frameResult.sampledFrameCount;
      const uniqueFrames = await dedupePathsByContentHash(frameResult.framePaths);
      aggregate.framesAfterDedupe = uniqueFrames.length;

      uniqueFrames.forEach((framePath, index) => {
        workItems.push({
          index,
          mediaId: `${reel.mediaId}__frame_${index}`,
          localPath: framePath,
        });
      });
    } else {
      const bundle = await adapter.fetchPostsBundleFromPostUrl(parsed.canonicalUrl);
      username = bundle.username.replace(/^@/, '').toLowerCase() || username;
      const slides = bundle.posts.slice(0, MAX_POST_SLIDES);
      if (slides.length === 0) {
        throw new Error('Post sem mídia retornada pelo Apify.');
      }
      captionHint = slides[0]?.caption;

      for (let slideIndex = 0; slideIndex < slides.length; slideIndex += 1) {
        const slide = slides[slideIndex]!;
        const imageUrl = imageDownloadUrlFromPost(slide);
        if (!imageUrl) {
          aggregate.imageErrors.push({
            index: slideIndex,
            mediaId: slide.mediaId,
            message: 'Slide sem URL de imagem',
          });
          continue;
        }
        const dest = path.join(workRoot, slide.mediaId, 'slide.jpg');
        try {
          const buffer = await downloadImageBuffer(imageUrl, dest);
          workItems.push({
            index: slideIndex,
            mediaId: slide.mediaId,
            buffer,
            mimeType: mimeTypeFromImagePath(dest),
          });
        } catch (err: unknown) {
          const message = err instanceof Error ? err.message : String(err);
          aggregate.imageErrors.push({
            index: slideIndex,
            mediaId: slide.mediaId,
            message: `Download: ${message}`,
          });
        }
      }
    }

    const venueId = await ensureContentSourceFlyerVenue(username);
    aggregate.username = username;

    const baseProvenance: Omit<InstagramFlyerProvenance, 'instagramMediaId'> = {
      username,
      permalink,
      venueId,
      ingestOrigin: INGEST_ORIGIN,
      captionHint,
    };

    aggregate.imagesProcessed = workItems.length;
    const pipelineLimiter = getInstagramRadarPipelineLimiter();
    await Promise.all(
      workItems.map((item) =>
        pipelineLimiter(() => processImageWorkItem(item, baseProvenance, aggregate))
      )
    );

    aggregate.success = aggregate.pendingCreated > 0 || aggregate.imagesProcessed > 0;
    aggregate.code =
      aggregate.pendingCreated > 0
        ? 'instagram_url_pending_created'
        : aggregate.skippedAlreadyRegistered > 0
          ? 'instagram_url_all_duplicates'
          : aggregate.imageErrors.length === workItems.length && workItems.length > 0
            ? 'instagram_url_extract_failed'
            : 'instagram_url_no_new_events';
    aggregate.message = buildSummaryMessage(aggregate);

    // eslint-disable-next-line no-console
    console.log(
      `[Instagram][UrlFlyer] resumo ${aggregate.canonicalUrl}: imagens=${aggregate.imagesProcessed}` +
        ` novo_pending=${aggregate.pendingCreated} atualizado=${aggregate.updatedPendingDuplicates}` +
        ` pulado=${aggregate.skippedAlreadyRegistered} descartado=${aggregate.discarded}` +
        ` erro=${aggregate.persistErrors + aggregate.imageErrors.length}`
    );

    return aggregate;
  } finally {
    try {
      await fs.rm(workRoot, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
}
