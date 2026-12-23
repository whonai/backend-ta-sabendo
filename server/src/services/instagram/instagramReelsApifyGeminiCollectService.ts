import path from 'path';
import fs from 'fs/promises';
import { ApifyInstagramAdapter } from '../../instagram/adapters/ApifyInstagramAdapter';
import { assertApifyReadyForCollect } from '../../instagram/apifyRuntimeStatus';
import { reelItemToStoryItem } from '../../instagram/apifyMediaMapping';
import type { InstagramReelItem } from '../../instagram/types';
import { hashString } from '../../utils/mediaDownload';
import { createEventExtractorService } from '../eventExtractor/EventExtractorService';
import { createGeminiVisionOcrService } from '../vision/GeminiVisionOcrService';
import { assertGeminiReadyForVision } from '../vision/geminiRuntimeStatus';
import {
  type CollectionCycleSummary,
  emptyCollectionSummary,
  emptyApifyGeminiReelsCollectMeta,
} from './collectionCycleTypes';
import { resolveInstagramRadarCollectVenueId } from './resolveInstagramRadarCollectVenueId';
import { extractAgendaFrameFromReelVideo } from './reelAgendaFrameExtractor';
import { reelStoryNeedsGeminiReprocess } from './reelStoryReprocessPolicy';
import { StoriesService } from './StoriesService';
import { StoryProcessingPipeline, type StoryPipelineInput } from './storyProcessingPipeline';
import {
  dedupeRadarMediaBatch,
  filterRadarMediaByReservedKeys,
  registerRadarMediaKeys,
} from './instagramRadarMediaSieve';
import {
  existingInstagramEventIdForMediaId,
  findExistingInstagramEventIdsByMediaIds,
} from './eventDuplicateDetection';
import { getInstagramRadarPipelineLimiter } from '../../utils/controlledConcurrency';
import { instagramRadarIgnoreCache } from './instagramRadarIgnoreCache';

export type RunInstagramReelsApifyGeminiCollectOptions = {
  username?: string;
  /** Link /reel/… — Apify nesse reel + frame + Gemini (não o feed inteiro). */
  instagramReelUrl?: string;
  maxReelsPerRun?: number;
  apifyResultsLimit?: number;
  /** Apify `onlyPostsNewerThan` (ex. `4 days`) — cron Radar IG. */
  apifyOnlyPostsNewerThan?: string;
  /** Reforço: descarta reels fora da janela após mapear timestamp. */
  apifyLookbackDays?: number;
  /** Chaves já reservadas na mesma rodada Radar (ex. antes de posts). */
  sharedDedupeKeys?: Set<string>;
  /** Gravado em `events.origin` (ex. cron Radar IG). */
  ingestOrigin?: string;
};

export class InstagramReelsApifyGeminiCollectService {
  constructor(
    private readonly adapter: ApifyInstagramAdapter,
    private readonly storiesService: StoriesService,
    private readonly pipeline: StoryProcessingPipeline
  ) {}

  static create(): InstagramReelsApifyGeminiCollectService {
    assertApifyReadyForCollect();
    assertGeminiReadyForVision();
    const storiesService = new StoriesService();
    const pipeline = new StoryProcessingPipeline(
      createGeminiVisionOcrService(),
      createEventExtractorService(),
      storiesService
    );
    return new InstagramReelsApifyGeminiCollectService(
      new ApifyInstagramAdapter(),
      storiesService,
      pipeline
    );
  }

  private mediaDir(): string {
    return process.env.INSTAGRAM_MEDIA_DIR || path.join(process.cwd(), 'data', 'instagram-media');
  }

  private async cleanupReelWorkDir(workDir: string): Promise<void> {
    const deleteMedia =
      (process.env.INSTAGRAM_DELETE_MEDIA_AFTER_OCR ?? 'true').trim().toLowerCase() !== 'false';
    if (!deleteMedia) return;
    try {
      await fs.rm(workDir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }

  async run(options: RunInstagramReelsApifyGeminiCollectOptions): Promise<CollectionCycleSummary> {
    const reelUrl = options.instagramReelUrl?.trim();
    const collectFromReelUrl = Boolean(reelUrl);
    let username = options.username
      ? String(options.username).replace(/^@/, '').trim().toLowerCase()
      : '';

    const summary = emptyCollectionSummary();
    summary.profilesActive = 1;
    const forceReprocess = instagramRadarIgnoreCache();
    if (forceReprocess) {
      // eslint-disable-next-line no-console
      console.log(
        '[Instagram][Reels] INSTAGRAM_RADAR_IGNORE_CACHE ativo — reprocessando mídia e upsert em eventos existentes.'
      );
    }

    const apifyLimit = options.apifyResultsLimit ?? options.maxReelsPerRun ?? 5;
    const maxProcess = collectFromReelUrl ? 1 : (options.maxReelsPerRun ?? apifyLimit);

    let reels: InstagramReelItem[];
    try {
      if (collectFromReelUrl) {
        const { parseInstagramPostUrl, isInstagramReelUrl } = await import('./parseInstagramPostUrl');
        if (!parseInstagramPostUrl(reelUrl!) || !isInstagramReelUrl(reelUrl!)) {
          throw new Error('Informe uma URL de reel do Instagram (/reel/…).');
        }
        const bundle = await this.adapter.fetchReelsBundleFromPostUrl(reelUrl!);
        reels = bundle.reels;
        if (!username || username === 'unknown') {
          username = bundle.username.replace(/^@/, '').toLowerCase();
        }
        // eslint-disable-next-line no-console
        console.log(
          `[Instagram][Reels] Coleta por URL ${reelUrl} (@${username}) → frame + Gemini`
        );
      } else {
        if (!username) {
          throw new Error('Informe @username ou a URL do reel.');
        }
        // eslint-disable-next-line no-console
        console.log(
          `[Instagram][Reels] Coleta @${username} (Apify reels + frame + Gemini), limit=${apifyLimit}`
        );
        reels = await this.adapter.getReels(username, apifyLimit, {
          onlyPostsNewerThan: options.apifyOnlyPostsNewerThan,
          lookbackDaysForClientFilter: options.apifyLookbackDays,
        });
      }
    } catch (err: unknown) {
      summary.profilesFailed = 1;
      summary.lastProfileError = err instanceof Error ? err.message : String(err);
      throw err;
    }

    if (!username) {
      username = reels[0]?.username?.replace(/^@/, '').toLowerCase() ?? 'unknown';
    }
    summary.targetUsername = username;
    summary.reelsGemini = emptyApifyGeminiReelsCollectMeta(username);

    const afterCross = filterRadarMediaByReservedKeys(reels, options.sharedDedupeKeys);
    if (afterCross.skippedCrossType > 0) {
      summary.reelsGemini!.reelsSkippedCrossType += afterCross.skippedCrossType;
      // eslint-disable-next-line no-console
      console.log(
        `[Instagram][Reels] Peneira cross-tipo: ${afterCross.skippedCrossType} reel(s) já vistos na rodada`
      );
    }

    const batchDedupe = dedupeRadarMediaBatch(afterCross.items);
    if (batchDedupe.skippedInBatch > 0) {
      summary.reelsGemini!.reelsSkippedDedupeInBatch += batchDedupe.skippedInBatch;
      // eslint-disable-next-line no-console
      console.log(
        `[Instagram][Reels] Peneira lote: ${batchDedupe.skippedInBatch} duplicata(s) shortcode/URL`
      );
    }
    reels = batchDedupe.items;
    if (options.sharedDedupeKeys) {
      registerRadarMediaKeys(reels, options.sharedDedupeKeys);
    }

    summary.storiesFromApi = reels.length;
    summary.reelsGemini!.reelsFromApi = reels.length;

    if (reels.length === 0) {
      summary.profilesChecked = 1;
      return summary;
    }

    const venueId = await resolveInstagramRadarCollectVenueId(username);
    const newReels: InstagramReelItem[] = [];

    for (const reel of reels) {
      const existing = await this.storiesService.findByMediaId(reel.mediaId);
      if (existing) {
        const row = existing as Record<string, unknown>;
        if (reelStoryNeedsGeminiReprocess(row, { force: forceReprocess })) {
          newReels.push(reel);
          summary.reelsGemini!.reelsReprocessed += 1;
        } else {
          summary.reelsGemini!.reelsSkippedAlreadyKnown += 1;
        }
        continue;
      }
      const contentHash = hashString(`${reel.mediaId}:${reel.videoUrl}`);
      const storyItem = reelItemToStoryItem(reel);
      await this.storiesService.registerNewStory({
        item: storyItem,
        venueId,
        contentHash,
      });
      newReels.push(reel);
    }

    const toProcess = newReels.slice(0, maxProcess);
    summary.storiesNew = toProcess.length;

    const existingEventByMediaId = await findExistingInstagramEventIdsByMediaIds(
      toProcess.map((r) => r.mediaId)
    );
    const limit = getInstagramRadarPipelineLimiter();

    await Promise.all(
      toProcess.map((reel) =>
        limit(async () => {
          const linkedEventId = existingInstagramEventIdForMediaId(
            reel.mediaId,
            existingEventByMediaId
          );
          if (!forceReprocess && linkedEventId) {
            summary.storiesSkippedDuplicate += 1;
            summary.reelsGemini!.reelsSkippedAlreadyKnown += 1;
            // eslint-disable-next-line no-console
            console.log(
              `[Instagram][Reels] Skip reel=${reel.mediaId} — evento ativo ${linkedEventId} (pré-OCR)`
            );
            await this.storiesService.updateStory(reel.mediaId, {
              processingStatus: 'IGNORED',
              linkedEventId,
              lastErrorStage: 'DUPLICATE_EVENT',
              processedAt: new Date().toISOString(),
            });
            return;
          }

          summary.storiesProcessed += 1;
          const workDir = path.join(this.mediaDir(), reel.username, reel.mediaId, 'frames');

          try {
            const frame = await extractAgendaFrameFromReelVideo(reel.videoUrl, workDir);
            summary.reelsGemini!.reelsFrameExtracted += 1;
            summary.reelsGemini!.reelsOcrImageCount += frame.framePaths.length;
            const frameCount = frame.framePaths.length;
            // eslint-disable-next-line no-console
            console.log(
              `[Instagram][Reels] Frames agenda reel=${reel.mediaId}: ${frameCount} quadro(s) de ${frame.sampledFrameCount} amostras` +
                (frame.pickedTimestampSecs.length
                  ? ` (t≈${frame.pickedTimestampSecs.map((t) => t.toFixed(1)).join('s, ')}s)`
                  : '')
            );

            const pipelineInput: StoryPipelineInput = {
              instagramMediaId: reel.mediaId,
              username: reel.username,
              venueId,
              mediaType: 'video',
              mediaUrl: reel.videoUrl,
              thumbnailUrl: reel.thumbnailUrl,
              timestamp: reel.timestamp,
              captionHint: reel.caption,
              permalink: reel.permalink,
              prefetchedLocalImagePath: frame.framePaths[0],
              prefetchedLocalImagePaths:
                frame.framePaths.length > 1 ? frame.framePaths : undefined,
              ingestOrigin: options.ingestOrigin,
            };

            const outcome = await this.pipeline.processStoryRecord(pipelineInput);
            if (outcome.status === 'pending_created') {
              const ids = outcome.eventIds?.length ? outcome.eventIds : [outcome.eventId];
              summary.pendingEventsCreated += ids.length;
              summary.createdPendingEventIds.push(...ids);
            } else if (outcome.status === 'not_event') {
              summary.storiesIgnoredNotEvent += 1;
            } else if (outcome.status === 'low_confidence') {
              summary.storiesIgnoredLowConfidence += 1;
            } else if (outcome.status === 'duplicate_skipped') {
              summary.storiesSkippedDuplicate += 1;
            } else if (outcome.status === 'no_media') {
              summary.reelsGemini!.reelsSkippedNoVideo += 1;
            }
          } catch (err: unknown) {
            summary.storyProcessingErrors += 1;
            summary.reelsGemini!.reelsFrameExtractionErrors += 1;
            const message = err instanceof Error ? err.message : String(err);
            // eslint-disable-next-line no-console
            console.error(`[Instagram][Reels] Falha reel=${reel.mediaId}: ${message}`);
            await this.storiesService.updateStory(reel.mediaId, {
              processingStatus: 'ERROR',
              lastError: message,
              lastErrorStage: 'OCR_ERROR',
              processedAt: new Date().toISOString(),
            });
          } finally {
            await this.cleanupReelWorkDir(workDir);
          }
        })
      )
    );

    summary.profilesChecked = 1;
    return summary;
  }
}