import MonitoredInstagramProfileModel from '../../models/monitoredInstagramProfile';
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
import {
  CollectionCycleSummary,
  emptyCollectionSummary,
} from './collectionCycleTypes';
import {
  ensureInstagramRuntimeProbed,
  getInstagramRuntimeStatus,
} from '../../instagram/instagramRuntimeStatus';

export type InstagramCollectionMediaKind = 'stories' | 'posts';

export class InstagramCollectorService {
  constructor(
    private readonly adapter: InstagramAdapter,
    private readonly storiesService: StoriesService,
    private readonly pipeline: StoryProcessingPipeline,
    private readonly provider: InstagramAdapterProvider,
    private readonly mediaKind: InstagramCollectionMediaKind = 'stories'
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
      mediaKind
    );
  }

  async runCollectionCycle(options?: {
    username?: string;
    /** Processa no máximo N stories nesta chamada (evita timeout em OCR). */
    maxStoriesPerRun?: number;
    /** Limite enviado ao actor Apify (posts ou stories). */
    apifyResultsLimit?: number;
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

    const targetUsername = options?.username
      ? String(options.username).replace(/^@/, '').trim().toLowerCase()
      : undefined;
    if (targetUsername) {
      summary.targetUsername = targetUsername;
    }

    let profiles: Record<string, unknown>[];
    if (targetUsername) {
      const one = await MonitoredInstagramProfileModel.findOne({ username: targetUsername }).lean();
      profiles = one ? [one as Record<string, unknown>] : [];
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
        '[Instagram] Nenhum perfil ativo. Cadastre via POST /api/admin/instagram-profiles'
      );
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
                await this.adapter.getPosts(username, options?.apifyResultsLimit)
              )
            : await this.adapter.getStories(username, options?.apifyResultsLimit);
        summary.storiesFromApi += stories.length;
        // eslint-disable-next-line no-console
        console.log(
          `[Instagram] API retornou ${stories.length} item(ns) (${mediaLabel}) para @${username}`
        );
        for (const s of stories) {
          // eslint-disable-next-line no-console
          console.log(
            `[Instagram]   · id=${s.mediaId} type=${s.mediaType} at=${s.timestamp || '?'}`
          );
        }

        const newStories = [];
        for (const item of stories) {
          const existing = await this.storiesService.findByMediaId(item.mediaId);
          if (existing) {
            const row = existing as {
              processingStatus?: string;
              extractionConfidence?: number;
            };
            const reprocessLowConfidence =
              row.processingStatus === 'IGNORED' &&
              typeof row.extractionConfidence === 'number' &&
              row.extractionConfidence >= 0.45;
            if (reprocessLowConfidence) {
              // eslint-disable-next-line no-console
              console.log(
                `[Instagram] Reprocessando story ${item.mediaId} (antes descartado por confiança ${row.extractionConfidence})`
              );
              newStories.push(item);
            }
            continue;
          }
          const contentHash = hashString(`${item.mediaId}:${item.mediaUrl}`);
          await this.storiesService.registerNewStory({ item, venueId, contentHash });
          newStories.push(item);
        }

        // eslint-disable-next-line no-console
        console.log(
          `[Instagram] ${newStories.length} story/stories novos para processar (@${username})`
        );
        const maxStories = options?.maxStoriesPerRun;
        const toProcess =
          maxStories != null && maxStories > 0 ? newStories.slice(0, maxStories) : newStories;
        summary.storiesNew += toProcess.length;

        for (const item of toProcess) {
          try {
            summary.storiesProcessed += 1;
            const outcome = await this.pipeline.processStoryRecord({
              instagramMediaId: item.mediaId,
              username: item.username,
              venueId,
              mediaType: item.mediaType,
              mediaUrl: item.mediaUrl,
              thumbnailUrl: item.thumbnailUrl,
              timestamp: item.timestamp,
              captionHint: item.caption,
              permalink: item.permalink,
            });
            if (outcome.status === 'pending_created') {
              summary.pendingEventsCreated += 1;
            } else if (outcome.status === 'not_event') {
              summary.storiesIgnoredNotEvent += 1;
            } else if (outcome.status === 'low_confidence') {
              summary.storiesIgnoredLowConfidence += 1;
            } else if (outcome.status === 'duplicate_skipped') {
              summary.storiesSkippedDuplicate += 1;
            }
          } catch (err: unknown) {
            summary.storyProcessingErrors += 1;
            const message = err instanceof Error ? err.message : String(err);
            // eslint-disable-next-line no-console
            console.log(`[Instagram] Story pipeline error @${username} ${item.mediaId}: ${message}`);
          }
        }

        summary.profilesChecked += 1;
        // eslint-disable-next-line no-console
        console.log(`[Instagram] OK @${username}`);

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
      } catch (err: unknown) {
        summary.profilesFailed += 1;
        const message = err instanceof Error ? err.message : String(err);
        summary.lastProfileError = message;
        // eslint-disable-next-line no-console
        console.error(`[Instagram] ERRO @${username}: ${message}`);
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

    // eslint-disable-next-line no-console
    console.log('[Instagram] ========== Coleta finalizada ==========');
    return summary;
  }
}
