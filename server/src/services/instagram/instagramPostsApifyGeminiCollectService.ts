import { ApifyInstagramAdapter } from '../../instagram/adapters/ApifyInstagramAdapter';
import { assertApifyReadyForCollect } from '../../instagram/apifyRuntimeStatus';
import { postItemsToStoryItems } from '../../instagram/apifyMediaMapping';
import type { InstagramPostItem, InstagramStoryItem } from '../../instagram/types';
import { hashString } from '../../utils/mediaDownload';
import { createEventExtractorService } from '../eventExtractor/EventExtractorService';
import { createGeminiVisionOcrService } from '../vision/GeminiVisionOcrService';
import { assertGeminiReadyForVision } from '../vision/geminiRuntimeStatus';
import {
  type CollectionCycleSummary,
  emptyApifyGeminiCollectMeta,
  emptyCollectionSummary,
} from './collectionCycleTypes';
import { resolveInstagramRadarCollectVenueId } from './resolveInstagramRadarCollectVenueId';
import { batchApifyPostSlidesForVision } from './groupApifyPostSlides';
import { isFlyerTechnicalVenueId } from './instagramFlyerVenue';
import {
  dedupeRadarMediaBatch,
  filterRadarMediaByReservedKeys,
  registerRadarMediaKeys,
} from './instagramRadarMediaSieve';
import { isInstagramReelUrl } from './parseInstagramPostUrl';
import { reelStoryNeedsGeminiReprocess } from './reelStoryReprocessPolicy';
import { StoriesService } from './StoriesService';
import { StoryProcessingPipeline } from './storyProcessingPipeline';
import {
  existingInstagramEventIdForMediaId,
  findExistingInstagramEventIdsByMediaIds,
} from './eventDuplicateDetection';
import { getInstagramRadarPipelineLimiter } from '../../utils/controlledConcurrency';
import { instagramRadarIgnoreCache } from './instagramRadarIgnoreCache';

export type RunInstagramPostsApifyGeminiCollectOptions = {
  username: string;
  maxPostsPerRun?: number;
  apifyResultsLimit?: number;
  apifyOnlyPostsNewerThan?: string;
  apifyLookbackDays?: number;
  sharedDedupeKeys?: Set<string>;
  ingestOrigin?: string;
};

export class InstagramPostsApifyGeminiCollectService {
  constructor(
    private readonly adapter: ApifyInstagramAdapter,
    private readonly storiesService: StoriesService,
    private readonly pipeline: StoryProcessingPipeline
  ) {}

  static create(): InstagramPostsApifyGeminiCollectService {
    assertApifyReadyForCollect();
    assertGeminiReadyForVision();
    const storiesService = new StoriesService();
    const pipeline = new StoryProcessingPipeline(
      createGeminiVisionOcrService(),
      createEventExtractorService(),
      storiesService
    );
    return new InstagramPostsApifyGeminiCollectService(
      new ApifyInstagramAdapter(),
      storiesService,
      pipeline
    );
  }

  async run(
    options: RunInstagramPostsApifyGeminiCollectOptions
  ): Promise<CollectionCycleSummary> {
    const username = String(options.username).replace(/^@/, '').trim().toLowerCase();
    if (!username) {
      throw new Error('Informe @username para coleta de posts.');
    }

    const summary = emptyCollectionSummary();
    summary.profilesActive = 1;
    summary.targetUsername = username;
    summary.apifyGemini = emptyApifyGeminiCollectMeta(username);
    const forceReprocess = instagramRadarIgnoreCache();
    if (forceReprocess) {
      // eslint-disable-next-line no-console
      console.log(
        '[Instagram][Posts] INSTAGRAM_RADAR_IGNORE_CACHE ativo — reprocessando mídia e upsert em eventos existentes.'
      );
    }

    const apifyLimit = options.apifyResultsLimit ?? options.maxPostsPerRun ?? 5;
    const maxProcess = options.maxPostsPerRun ?? apifyLimit;

    let posts: InstagramPostItem[];
    try {
      // eslint-disable-next-line no-console
      console.log(
        `[Instagram][Posts] Coleta @${username} (Apify posts + Gemini), limit=${apifyLimit}`
      );
      posts = await this.adapter.getPosts(username, apifyLimit, {
        onlyPostsNewerThan: options.apifyOnlyPostsNewerThan,
        lookbackDaysForClientFilter: options.apifyLookbackDays,
      });
    } catch (err: unknown) {
      summary.profilesFailed = 1;
      summary.lastProfileError = err instanceof Error ? err.message : String(err);
      throw err;
    }

    posts = posts.filter((p) => !p.permalink || !isInstagramReelUrl(p.permalink));

    const afterCross = filterRadarMediaByReservedKeys(posts, options.sharedDedupeKeys);
    if (afterCross.skippedCrossType > 0) {
      summary.apifyGemini!.postsSkippedCrossType += afterCross.skippedCrossType;
      // eslint-disable-next-line no-console
      console.log(
        `[Instagram][Posts] Peneira cross-tipo: ${afterCross.skippedCrossType} slide(s) já vistos na rodada`
      );
    }

    const batchDedupe = dedupeRadarMediaBatch(afterCross.items);
    if (batchDedupe.skippedInBatch > 0) {
      summary.apifyGemini!.postsSkippedDedupeInBatch += batchDedupe.skippedInBatch;
      // eslint-disable-next-line no-console
      console.log(
        `[Instagram][Posts] Peneira lote: ${batchDedupe.skippedInBatch} duplicata(s) shortcode/URL`
      );
    }
    posts = batchDedupe.items;
    if (options.sharedDedupeKeys) {
      registerRadarMediaKeys(posts, options.sharedDedupeKeys);
    }

    const stories = postItemsToStoryItems(posts);
    summary.storiesFromApi = stories.length;

    if (stories.length === 0) {
      summary.profilesChecked = 1;
      return summary;
    }

    const venueId = await resolveInstagramRadarCollectVenueId(username);
    const newStories: { item: InstagramStoryItem; venueId: string }[] = [];

    for (const item of stories) {
      const existing = await this.storiesService.findByMediaId(item.mediaId);
      if (existing) {
        const row = existing as Record<string, unknown>;
        if (reelStoryNeedsGeminiReprocess(row, { force: forceReprocess })) {
          if (
            String(row.processingStatus ?? '') === 'PROCESSED' &&
            !String(row.linkedEventId ?? '').trim()
          ) {
            summary.apifyGemini!.postsReprocessedStuckProcessed += 1;
          }
          newStories.push({ item, venueId });
        } else {
          summary.apifyGemini!.postsSkippedAlreadyKnown += 1;
        }
        continue;
      }
      const contentHash = hashString(`${item.mediaId}:${item.mediaUrl}`);
      await this.storiesService.registerNewStory({ item, venueId, contentHash });
      newStories.push({ item, venueId });
    }

    const allBatches = batchApifyPostSlidesForVision(newStories, {
      oneSlidePerBatch: isFlyerTechnicalVenueId(venueId),
    });

    // Para divulgador (1 slide = 1 evento), processa todos os slides dos posts trazidos;
    // para perfil normal, limita pela quantidade de POSTS/CARROSSÉIS inteiros.
    const batches =
      !isFlyerTechnicalVenueId(venueId) && maxProcess != null && maxProcess > 0
        ? allBatches.slice(0, maxProcess)
        : allBatches;

    const toProcessEntries = batches.flat();
    summary.storiesNew = toProcessEntries.length;


    const existingEventByMediaId = await findExistingInstagramEventIdsByMediaIds(
      toProcessEntries.map(({ item }) => item.mediaId)
    );
    const limit = getInstagramRadarPipelineLimiter();

    await Promise.all(
      batches.map((batch) =>
        limit(async () => {
          const skipId = batch
            .map(({ item }) =>
              existingInstagramEventIdForMediaId(item.mediaId, existingEventByMediaId)
            )
            .find(Boolean);
          if (!forceReprocess && skipId) {
            summary.storiesSkippedDuplicate += batch.length;
            summary.apifyGemini!.postsSkippedAlreadyKnown += batch.length;
            const label = batch.map((b) => b.item.mediaId).join(',');
            // eslint-disable-next-line no-console
            console.log(
              `[Instagram][Posts] Skip batch [${label}] — evento ativo ${skipId} (pré-OCR)`
            );
            for (const { item } of batch) {
              await this.storiesService.updateStory(item.mediaId, {
                processingStatus: 'IGNORED',
                linkedEventId: skipId,
                lastErrorStage: 'DUPLICATE_EVENT',
                processedAt: new Date().toISOString(),
              });
            }
            return;
          }

          summary.storiesProcessed += batch.length;
          const pipelineInputs = batch.map(({ item, venueId: vId }) => ({
            instagramMediaId: item.mediaId,
            username: item.username,
            venueId: vId,
            mediaType: item.mediaType,
            mediaUrl: item.mediaUrl,
            thumbnailUrl: item.thumbnailUrl,
            timestamp: item.timestamp,
            captionHint: item.caption,
            permalink: item.permalink,
            ingestOrigin: options.ingestOrigin,
          }));

          try {
            const outcome =
              batch.length > 1
                ? await this.pipeline.processStoryGroupRecord(pipelineInputs)
                : await this.pipeline.processStoryRecord(pipelineInputs[0]!);

            if (outcome.status === 'pending_created') {
              const ids = outcome.eventIds?.length ? outcome.eventIds : [outcome.eventId];
              summary.pendingEventsCreated += ids.length;
              summary.createdPendingEventIds.push(...ids);
            } else if (outcome.status === 'not_event') {
              summary.storiesIgnoredNotEvent += batch.length;
            } else if (outcome.status === 'low_confidence') {
              summary.storiesIgnoredLowConfidence += batch.length;
            } else if (outcome.status === 'duplicate_skipped') {
              summary.storiesSkippedDuplicate += batch.length;
            }
          } catch (err: unknown) {
            summary.storyProcessingErrors += batch.length;
            const message = err instanceof Error ? err.message : String(err);
            const label = batch.map((b) => b.item.mediaId).join(',');
            // eslint-disable-next-line no-console
            console.error(`[Instagram][Posts] Falha pipeline [${label}]: ${message}`);
            for (const { item } of batch) {
              try {
                await this.storiesService.updateStory(item.mediaId, {
                  processingStatus: 'ERROR',
                  lastError: message,
                  lastErrorStage: 'OCR_ERROR',
                  processedAt: new Date().toISOString(),
                });
              } catch {
                /* ignore per-item persist error */
              }
            }
          }
        })
      )
    );

    summary.profilesChecked = 1;
    return summary;
  }
}