import MonitoredInstagramProfileModel from '../../models/monitoredInstagramProfile';
import VenueModel from '../../models/venue';
import {
  createInstagramAdapter,
  type InstagramAdapterProvider,
} from '../../instagram/adapters/createInstagramAdapter';
import { assertApifyReadyForCollect } from '../../instagram/apifyRuntimeStatus';
import { InstagramAdapter } from '../../instagram/types';
import { createEventExtractorService } from '../eventExtractor/EventExtractorService';
import { createOcrService } from '../ocr/TesseractOcrService';
import { StoriesService } from './StoriesService';
import { StoryProcessingPipeline } from './storyProcessingPipeline';
import { postItemsToStoryItems } from '../../instagram/apifyMediaMapping';
import { hashString } from '../../utils/mediaDownload';
import { createGeminiVisionOcrService } from '../vision/GeminiVisionOcrService';
import { assertGeminiReadyForVision } from '../vision/geminiRuntimeStatus';
import { ApifyInstagramAdapter } from '../../instagram/adapters/ApifyInstagramAdapter';
import type { InstagramPostItem, InstagramStoryItem } from '../../instagram/types';
import {
  CollectionCycleSummary,
  emptyApifyGeminiCollectMeta,
  emptyCollectionSummary,
} from './collectionCycleTypes';
import {
  ensureInstagramRuntimeProbed,
  getInstagramRuntimeStatus,
} from '../../instagram/instagramRuntimeStatus';
import { batchApifyPostSlidesForVision } from './groupApifyPostSlides';
import { isFlyerTechnicalVenueId } from './instagramFlyerVenue';
import { reelStoryNeedsGeminiReprocess } from './reelStoryReprocessPolicy';

export type InstagramCollectionMediaKind = 'stories' | 'posts';

export class InstagramCollectorService {
  private postsBundleCache: {
    username: string;
    posts: InstagramPostItem[];
    rawRows: Record<string, unknown>[];
  } | null = null;

  constructor(
    private readonly adapter: InstagramAdapter,
    private readonly storiesService: StoriesService,
    private readonly pipeline: StoryProcessingPipeline,
    private readonly provider: InstagramAdapterProvider,
    private readonly mediaKind: InstagramCollectionMediaKind = 'stories',
    /** @ = fonte de posts; venue vem do local no post (não exige monitorado). */
    private readonly apifyContentSourcePosts = false
  ) {}

  static createDefault(): InstagramCollectorService {
    return InstagramCollectorService.createForProvider('instagrapi');
  }

  static createForProvider(provider: InstagramAdapterProvider): InstagramCollectorService {
    const storiesService = new StoriesService();
    const pipeline = new StoryProcessingPipeline(
      createOcrService(),
      createEventExtractorService(),
      storiesService
    );
    const safeProvider =
      provider === 'apify' || provider === 'mock' ? provider : 'instagrapi';
    return new InstagramCollectorService(
      createInstagramAdapter(safeProvider),
      storiesService,
      pipeline,
      safeProvider,
      'stories'
    );
  }

  /** Apify coleta + Gemini Vision (não altera o fluxo Instagrapi/Tesseract). */
  static createForApifyGemini(
    mediaKind: InstagramCollectionMediaKind
  ): InstagramCollectorService {
    assertApifyReadyForCollect();
    assertGeminiReadyForVision();
    const storiesService = new StoriesService();
    const pipeline = new StoryProcessingPipeline(
      createGeminiVisionOcrService(),
      createEventExtractorService(),
      storiesService
    );
    return new InstagramCollectorService(
      new ApifyInstagramAdapter(),
      storiesService,
      pipeline,
      'apify',
      mediaKind,
      mediaKind === 'posts'
    );
  }

  private isContentSourceProfile(profile: Record<string, unknown>): boolean {
    return String(profile.id || '') === 'content_source';
  }

  async runCollectionCycle(options?: {
    username?: string;
    /** Processa no máximo N stories nesta chamada (evita timeout em OCR). */
    maxStoriesPerRun?: number;
    /** Limite enviado ao actor Apify (posts ou stories). */
    apifyResultsLimit?: number;
    /** Coleta Apify por URL de post/reel (não “último do perfil”). */
    instagramPostUrl?: string;
    forceReprocess?: boolean;
    /** Radar IG por URL: pula auto-cadastro de estabelecimento (mais rápido). */
    skipEstablishmentAutoRegisterOnDirectUrl?: boolean;
  }): Promise<CollectionCycleSummary> {
    const summary = emptyCollectionSummary();
    if (this.provider === 'apify') {
      assertApifyReadyForCollect();
    } else if (this.provider !== 'mock') {
      await ensureInstagramRuntimeProbed();
      const runtime = getInstagramRuntimeStatus();
      if (!runtime.readyForCollect) {
        const hint = runtime.blockers.join(' | ');
        throw new Error(`Instagram não configurado no servidor: ${hint}`);
      }
    }
    const adapterName = this.provider;

    let targetUsername = options?.username
      ? String(options.username).replace(/^@/, '').trim().toLowerCase()
      : undefined;
    const directPostUrl = options?.instagramPostUrl?.trim();
    const collectFromPostUrl = Boolean(directPostUrl);

    if (collectFromPostUrl && this.provider === 'apify' && this.adapter instanceof ApifyInstagramAdapter) {
      const { parseInstagramPostUrl } = await import('./parseInstagramPostUrl');
      if (!parseInstagramPostUrl(directPostUrl!)) {
        summary.lastProfileError = 'invalid_instagram_post_url';
        throw new Error('URL de post do Instagram inválida.');
      }
      const bundle = await this.adapter.fetchPostsBundleFromPostUrl(directPostUrl!);
      if (!targetUsername || targetUsername === 'unknown') {
        targetUsername = bundle.username.replace(/^@/, '').toLowerCase();
      }
      this.postsBundleCache = {
        username: targetUsername,
        posts: bundle.posts,
        rawRows: bundle.rawRows,
      };
    }

    if (targetUsername) {
      summary.targetUsername = targetUsername;
    }

    if (targetUsername && this.provider === 'apify') {
      summary.apifyGemini = emptyApifyGeminiCollectMeta(targetUsername);
    }

    const venueIdsFromPosts = new Set<string>();

    let profiles: Record<string, unknown>[];
    if (targetUsername) {
      const one = await MonitoredInstagramProfileModel.findOne({ username: targetUsername }).lean();
      profiles = one ? [one as Record<string, unknown>] : [];

      if (summary.apifyGemini && one) {
        summary.apifyGemini.instagramRole = 'monitored_establishment';
        summary.apifyGemini.establishmentVenueId = String(
          (one as Record<string, unknown>).venueId || ''
        );
      }

      if (
        profiles.length === 0 &&
        this.apifyContentSourcePosts &&
        this.mediaKind === 'posts' &&
        this.adapter instanceof ApifyInstagramAdapter &&
        !collectFromPostUrl
      ) {
        const bundle = await this.adapter.fetchPostsBundle(
          targetUsername,
          options?.apifyResultsLimit
        );
        this.postsBundleCache = {
          username: targetUsername,
          posts: bundle.posts,
          rawRows: bundle.rawRows,
        };
        const { registerMonitoredEstablishmentFromApifyDataset } = await import(
          './registerMonitoredFromApifyDataset'
        );
        const establishment = await registerMonitoredEstablishmentFromApifyDataset({
          username: targetUsername,
          rawRows: bundle.rawRows,
        });
        if (establishment) {
          profiles = [establishment.profile as unknown as Record<string, unknown>];
          if (summary.apifyGemini) {
            summary.apifyGemini.instagramRole = 'establishment_auto_registered';
            summary.apifyGemini.establishmentAutoRegistered = true;
            summary.apifyGemini.establishmentVenueId = String(
              establishment.profile.venueId || ''
            );
            const venueDoc = await VenueModel.findOne({
              id: String(establishment.profile.venueId),
            }).lean();
            const venueName = (venueDoc as { name?: string } | null)?.name;
            if (venueName) {
              summary.apifyGemini.establishmentVenueName = String(venueName);
            }
          }
        } else {
          profiles = [
            {
              id: 'content_source',
              username: targetUsername,
              venueId: '',
              active: true,
            },
          ];
          // eslint-disable-next-line no-console
          console.log(
            `[Instagram] @${targetUsername} fonte de posts — último post → Gemini (tag de local opcional)`
          );
        }
      }

      if (
        profiles.length === 0 &&
        this.apifyContentSourcePosts &&
        this.mediaKind === 'posts' &&
        collectFromPostUrl &&
        this.postsBundleCache &&
        targetUsername
      ) {
        const cached = this.postsBundleCache;
        const skipAutoRegister = options?.skipEstablishmentAutoRegisterOnDirectUrl === true;
        if (skipAutoRegister) {
          profiles = [
            {
              id: 'content_source',
              username: targetUsername,
              venueId: '',
              active: true,
            },
          ];
          // eslint-disable-next-line no-console
          console.log(
            `[Instagram] Post direto @${targetUsername} — fast path ${cached.posts.length} slide(s) → Gemini`
          );
        } else {
          const { registerMonitoredEstablishmentFromApifyDataset } = await import(
            './registerMonitoredFromApifyDataset'
          );
          const establishment = await registerMonitoredEstablishmentFromApifyDataset({
            username: targetUsername,
            rawRows: cached.rawRows,
          });
          if (establishment) {
            profiles = [establishment.profile as unknown as Record<string, unknown>];
            if (summary.apifyGemini) {
              summary.apifyGemini.instagramRole = 'establishment_auto_registered';
              summary.apifyGemini.establishmentAutoRegistered = true;
              summary.apifyGemini.establishmentVenueId = String(
                establishment.profile.venueId || ''
              );
            }
          } else {
            profiles = [
              {
                id: 'content_source',
                username: targetUsername,
                venueId: '',
                active: true,
              },
            ];
            // eslint-disable-next-line no-console
            console.log(
              `[Instagram] Post direto @${targetUsername} — ${cached.posts.length} slide(s) → Gemini`
            );
          }
        }
      }

      if (one && !(one as Record<string, unknown>).active) {
        // eslint-disable-next-line no-console
        console.log(
          `[Instagram] Coleta unitária @${targetUsername}: perfil cadastrado mas inactive=true (processando mesmo assim)`
        );
      }
    } else {
      profiles = (await MonitoredInstagramProfileModel.find({ active: true }).lean()) as Record<
        string,
        unknown
      >[];
    }

    summary.profilesActive = profiles.length;
    const scopeLabel = targetUsername
      ? `@${targetUsername}`
      : `${profiles.length} perfil(is) ativo(s)`;
    const authHint =
      process.env.INSTAGRAM_SESSIONID?.trim()
        ? 'sessionid=sim'
        : process.env.INSTAGRAM_SESSION_PATH?.trim()
          ? `session_file=${process.env.INSTAGRAM_SESSION_PATH}`
          : process.env.INSTAGRAM_USERNAME?.trim()
            ? `user=${process.env.INSTAGRAM_USERNAME.slice(0, 3)}***`
            : 'credenciais=AUSENTES';
    // eslint-disable-next-line no-console
    console.log(
      `[Instagram] ========== Coleta iniciada (${scopeLabel}, adapter=${adapterName}, ${authHint}) ==========`
    );

    if (profiles.length === 0) {
      // eslint-disable-next-line no-console
      console.log(
        targetUsername
          ? `[Instagram] @${targetUsername} não monitorado e auto-cadastro Apify não aplicável`
          : '[Instagram] Nenhum perfil ativo. Cadastre via POST /api/admin/instagram-profiles'
      );
      if (targetUsername) {
        summary.targetUsername = targetUsername;
        summary.lastProfileError = 'profile_not_monitored';
      }
      return summary;
    }

    for (const profile of profiles) {
      const username = String(profile.username).replace(/^@/, '');
      const venueId = String(profile.venueId);
      const profileId = String(profile.id || '');
      const now = new Date().toISOString();

      // eslint-disable-next-line no-console
      console.log(`[Instagram] Checking @${username}`);

      try {
        const mediaLabel = this.mediaKind === 'posts' ? 'posts' : 'stories';
        // eslint-disable-next-line no-console
        console.log(
          `[Instagram] Buscando ${mediaLabel} de @${username} (venueId=${venueId})…`
        );
        const stories =
          this.mediaKind === 'posts'
            ? postItemsToStoryItems(
                this.postsBundleCache?.username === username
                  ? this.postsBundleCache.posts
                  : await this.adapter.getPosts(username, options?.apifyResultsLimit)
              )
            : await this.adapter.getStories(username, options?.apifyResultsLimit);
        summary.storiesFromApi += stories.length;
        // eslint-disable-next-line no-console
        let storiesForProfile = stories;
        if (
          this.apifyContentSourcePosts &&
          this.mediaKind === 'posts' &&
          this.isContentSourceProfile(profile) &&
          stories.length > 1 &&
          !collectFromPostUrl
        ) {
          storiesForProfile = (
            await import('./filterStoriesToLatestPost')
          ).filterStoriesToLatestPostOnly(stories);
          // eslint-disable-next-line no-console
          console.log(
            `[Instagram] Modo fonte: post mais recente → ${storiesForProfile.length} slide(s) (de ${stories.length} no Apify)`
          );
        }

        // eslint-disable-next-line no-console
        console.log(
          `[Instagram] API retornou ${storiesForProfile.length} item(ns) (${mediaLabel}) para @${username}`
        );
        for (const s of storiesForProfile) {
          // eslint-disable-next-line no-console
          console.log(
            `[Instagram]   · id=${s.mediaId} type=${s.mediaType} at=${s.timestamp || '?'}`
          );
        }

        const postItemsForVenue =
          this.postsBundleCache?.username === username ? this.postsBundleCache.posts : [];

        const newStories: { item: InstagramStoryItem; venueId: string }[] = [];
        for (const item of storiesForProfile) {
          let itemVenueId = venueId;
          if (
            this.apifyContentSourcePosts &&
            this.postsBundleCache?.rawRows &&
            (collectFromPostUrl ||
              this.isContentSourceProfile(profile) ||
              !itemVenueId ||
              isFlyerTechnicalVenueId(itemVenueId))
          ) {
            const { resolveVenueIdForApifyPostItem } = await import('./resolveVenueIdForApifyPost');
            const postItem =
              postItemsForVenue.find((p) => p.mediaId === item.mediaId) ??
              (item as InstagramPostItem);
            const fromPost = await resolveVenueIdForApifyPostItem(
              postItem,
              this.postsBundleCache.rawRows
            );
            if (fromPost) {
              itemVenueId = fromPost;
              venueIdsFromPosts.add(fromPost);
              if (summary.apifyGemini) {
                summary.apifyGemini.postsResolvedVenueFromTag += 1;
              }
            } else if (!itemVenueId || this.isContentSourceProfile(profile)) {
              const { ensureContentSourceFlyerVenue } = await import(
                './ensureContentSourceFlyerVenue'
              );
              itemVenueId = await ensureContentSourceFlyerVenue(username);
              if (summary.apifyGemini) {
                summary.apifyGemini.postsProcessedWithoutLocationTag += 1;
              }
              // eslint-disable-next-line no-console
              console.log(
                `[Instagram] Post ${item.mediaId} sem tag de local → Gemini (venue flyer ${itemVenueId})`
              );
            }
          }

          const existing = await this.storiesService.findByMediaId(item.mediaId);
          if (existing) {
            const row = existing as Record<string, unknown>;
            const shouldReprocess =
              this.provider === 'apify' && this.mediaKind === 'posts'
                ? reelStoryNeedsGeminiReprocess(row, {
                    force: options?.forceReprocess === true,
                  })
                : (() => {
                    const status = String(row.processingStatus ?? '');
                    const conf = row.extractionConfidence;
                    const reprocessLowConfidence =
                      status === 'IGNORED' &&
                      typeof conf === 'number' &&
                      conf >= 0.45;
                    const reprocessError = status === 'ERROR';
                    return reprocessLowConfidence || reprocessError;
                  })();
            if (shouldReprocess) {
              if (
                summary.apifyGemini &&
                String(row.processingStatus ?? '') === 'PROCESSED' &&
                !String(row.linkedEventId ?? '').trim()
              ) {
                summary.apifyGemini.postsReprocessedStuckProcessed += 1;
              }
              // eslint-disable-next-line no-console
              console.log(
                `[Instagram] Reprocessando slide ${item.mediaId} (Apify/Gemini — registro existente sem extração finalizada)`
              );
              newStories.push({ item, venueId: itemVenueId });
            } else if (this.provider === 'apify' && summary.apifyGemini) {
              summary.apifyGemini.postsSkippedAlreadyKnown += 1;
            }
            continue;
          }
          const contentHash = hashString(`${item.mediaId}:${item.mediaUrl}`);
          await this.storiesService.registerNewStory({ item, venueId: itemVenueId, contentHash });
          newStories.push({ item, venueId: itemVenueId });
        }

        // eslint-disable-next-line no-console
        console.log(
          `[Instagram] ${newStories.length} story/stories novos para processar (@${username})`
        );
        const maxStories = options?.maxStoriesPerRun;
        const toProcess =
          maxStories != null && maxStories > 0 ? newStories.slice(0, maxStories) : newStories;
        summary.storiesNew += toProcess.length;

        const storyInputs = toProcess.map((entry) => ({
          item: entry.item ?? entry,
          venueId: String((entry as { venueId?: string }).venueId ?? venueId),
        }));

        const splitCarouselPerSlide = storyInputs.some(({ venueId: vId }) =>
          isFlyerTechnicalVenueId(vId)
        );
        const processBatches =
          this.provider === 'apify'
            ? batchApifyPostSlidesForVision(storyInputs, {
                oneSlidePerBatch: splitCarouselPerSlide,
              })
            : storyInputs.map((one) => [one]);

        for (const batch of processBatches) {
          const itemVenueId = batch[0]?.venueId;
          if (!itemVenueId) {
            summary.storyProcessingErrors += batch.length;
            continue;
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
          }));

          try {
            const outcome =
              batch.length > 1
                ? await this.pipeline.processStoryGroupRecord(pipelineInputs)
                : await this.pipeline.processStoryRecord(pipelineInputs[0]);

            if (outcome.status === 'pending_created') {
              const ids = outcome.eventIds?.length ? outcome.eventIds : [outcome.eventId];
              summary.pendingEventsCreated += ids.length;
              for (const id of ids) {
                summary.createdPendingEventIds.push(id);
              }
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
            console.log(`[Instagram] Story pipeline error @${username} [${label}]: ${message}`);
          }
        }

        summary.profilesChecked += 1;
        // eslint-disable-next-line no-console
        console.log(`[Instagram] OK @${username}`);

        if (!this.isContentSourceProfile(profile)) {
          await MonitoredInstagramProfileModel.findOneAndUpdate(
            { id: profileId },
            {
              lastCheckedAt: now,
              lastSuccessfulCheckAt: now,
              lastError: '',
              lastErrorStage: '',
              updatedAt: now,
            }
          );
        }
      } catch (err: unknown) {
        summary.profilesFailed += 1;
        const message = err instanceof Error ? err.message : String(err);
        summary.lastProfileError = message;
        // eslint-disable-next-line no-console
        console.error(`[Instagram] ERRO @${username}: ${message}`);
        if (!this.isContentSourceProfile(profile)) {
          await MonitoredInstagramProfileModel.findOneAndUpdate(
            { id: profileId },
            {
              lastCheckedAt: now,
              lastError: message,
              lastErrorStage: 'COLLECTION_ERROR',
              lastErrorAt: now,
              updatedAt: now,
            }
          );
        }
      }
    }

    if (summary.apifyGemini) {
      summary.apifyGemini.venueIdsFromPostTags = [...venueIdsFromPosts];
    }

    // eslint-disable-next-line no-console
    console.log('[Instagram] ========== Coleta finalizada ==========');
    return summary;
  }
}
