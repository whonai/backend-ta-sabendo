import fs from 'fs/promises';
import {
  extractAndEnrichFlyerRowsFromImage,
  type EnrichedFlyerExtractRow,
} from '../events/flyerIaImageExtractService';
import {
  flyerImageBufferToDataUrl,
  mimeTypeFromImagePath,
  optimizeFlyerImageBufferForPersist,
} from '../events/flyerImageDataUrl';
import {
  enrichedFlyerRowToPersistBody,
  persistFlyerRowsSkippingDuplicates,
} from '../events/flyerIaPersistService';
import type { FlyerPersistItemLog } from '../events/flyerPersistStructuredLog';
import EventModel from '../../models/event';
import { flyerIaMongoUpsert } from '../events/flyerIaEventsCollectionDoc';
import { normalizeEventPayload } from '../events/normalizeEventPayload';
import { invalidatePublicEventsListCache } from '../events/publicEventsListCache';
import { upsertEventWithEnrichment } from '../events/eventIngestionService';
import { instagramIngestExternalId } from '../events/instagramEventsCollectionDoc';
import { isFlyerTechnicalVenueId } from './instagramFlyerVenue';
import type { StoryPipelineInput } from './storyProcessingPipeline';
import { StoryProcessOutcome } from './collectionCycleTypes';
import { formatYmdInBahia, isValidYmd } from '../../utils/eventSchedule';
import { uploadFlyerBufferToCloudinary } from '../../utils/cloudinaryFlyerUpload';

export type InstagramFlyerProvenance = {
  username: string;
  instagramMediaId: string;
  permalink: string;
  venueId: string;
  ingestOrigin?: string;
  captionHint?: string;
  /** ISO da publicação — ancora datas relativas na legenda. */
  postTimestamp?: string;
};

export type InstagramFlyerIngestParams = {
  localImagePath: string;
  localImagePaths?: string[];
  mimeType?: string;
  story: StoryPipelineInput;
  groupMediaIds: string[];
};

export type InstagramFlyerIngestResult = {
  createdIds: string[];
  autoPublishedCount: number;
  pendingCreated: number;
  skippedAlreadyRegistered: number;
  updatedPendingDuplicates: number;
  eventsExtracted: number;
  discarded: number;
  persistErrors: number;
  itemLogs: FlyerPersistItemLog[];
  genericNoticeDiscarded?: boolean;
};

function normalizeStoryInstagramUsername(raw: string): string {
  return raw.trim().replace(/^@+/, '').toLowerCase();
}

function provenanceFromStory(story: StoryPipelineInput): InstagramFlyerProvenance {
  return {
    username: story.username,
    instagramMediaId: story.instagramMediaId,
    permalink:
      story.permalink ||
      `https://instagram.com/stories/${story.username}/${story.instagramMediaId}`,
    venueId: story.venueId,
    ingestOrigin: story.ingestOrigin,
    captionHint: story.captionHint,
    postTimestamp: story.timestamp,
  };
}

function instagramProvenanceFields(provenance: InstagramFlyerProvenance): Record<string, unknown> {
  const fields: Record<string, unknown> = {
    sourceInstagramUsername: normalizeStoryInstagramUsername(provenance.username),
    sourceMediaId: provenance.instagramMediaId,
  };
  const origin = provenance.ingestOrigin?.trim();
  if (origin) fields.origin = origin;
  return fields;
}

function externalIdForFlyerRow(mediaId: string, index: number, total: number): string {
  return instagramIngestExternalId(mediaId, index, total);
}

async function applyInstagramProvenance(
  eventIds: string[],
  provenance: InstagramFlyerProvenance
): Promise<void> {
  const extra = instagramProvenanceFields(provenance);
  const nowIso = new Date().toISOString();
  await Promise.all(
    eventIds.map(async (id) => {
      const existing = await EventModel.findOne({ id }).lean();
      if (!existing) return;
      const merged = {
        ...(existing as Record<string, unknown>),
        ...extra,
        updatedAt: nowIso,
      };
      const normalized = normalizeEventPayload(merged, { preserveCuratorialStatus: true });
      const upsert = flyerIaMongoUpsert(normalized);
      await upsertEventWithEnrichment(normalized, {
        unset: upsert.$unset,
        bindToId: true,
        authoritative: true,
      });
    })
  );
  invalidatePublicEventsListCache();
}

/**
 * Extrai flyer por imagem (mesmo pipeline do Motor Flyer IA), persiste capa em data URL
 * e grava cada evento inédito como `pending`.
 */
export async function ingestInstagramFlyerFromBuffer(
  buffer: Buffer | Buffer[],
  mimeType: string | undefined,
  provenance: InstagramFlyerProvenance,
  logPrefix = '[Instagram][FlyerIA]',
  mimeTypes?: Array<string | undefined>
): Promise<InstagramFlyerIngestResult> {
  const permalink = provenance.permalink;
  const captionParts = [(provenance.captionHint || '').trim()].filter(Boolean);
  const caption = captionParts.length ? captionParts.join('\n') : undefined;
  const buffers = Array.isArray(buffer) ? buffer : [buffer];
  const coverBuffer = buffers[0]!;

  let rows: EnrichedFlyerExtractRow[];
  try {
    const postTimestamp = provenance.postTimestamp?.trim();
    const referenceFromPost =
      postTimestamp && !Number.isNaN(Date.parse(postTimestamp))
        ? formatYmdInBahia(new Date(postTimestamp))
        : undefined;
    const linkedVenueId = isFlyerTechnicalVenueId(provenance.venueId)
      ? undefined
      : provenance.venueId;
    rows = await extractAndEnrichFlyerRowsFromImage(
      buffers,
      mimeType,
      caption,
      permalink,
      mimeTypes,
      {
        postTimestamp: referenceFromPost ? postTimestamp : undefined,
        referenceYmd: referenceFromPost && isValidYmd(referenceFromPost) ? referenceFromPost : undefined,
        logPrefix,
        linkedVenueId,
      }
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    if (/aviso gen[eé]rico/i.test(message)) {
      // eslint-disable-next-line no-console
      console.log(
        `${logPrefix} mídia=${provenance.instagramMediaId}: descartado (aviso genérico / sem evento)`
      );
      return {
        createdIds: [],
        autoPublishedCount: 0,
        pendingCreated: 0,
        skippedAlreadyRegistered: 0,
        updatedPendingDuplicates: 0,
        eventsExtracted: 0,
        discarded: 1,
        persistErrors: 0,
        itemLogs: [],
        genericNoticeDiscarded: true,
      };
    }
    throw err;
  }

  const { buffer: persistBuffer, mimeType: persistMime } = await optimizeFlyerImageBufferForPersist(
    coverBuffer,
    mimeType ?? mimeTypes?.[0]
  );

  let persistedImageUrl = '';
  try {
    persistedImageUrl = await uploadFlyerBufferToCloudinary(persistBuffer, persistMime);
  } catch (uploadErr: unknown) {
    // eslint-disable-next-line no-console
    console.warn(
      `${logPrefix} mídia=${provenance.instagramMediaId}: falha no upload Cloudinary, salvando sem base64`,
      uploadErr instanceof Error ? uploadErr.message : uploadErr
    );
    persistedImageUrl = '';
  }
  

  if (rows.length === 0) {
    throw new Error('Flyer Gemini: nenhum evento identificado na imagem');
  }

  const bodies = rows.map((row, index) =>
    enrichedFlyerRowToPersistBody(row, {
      imageUrl: persistedImageUrl,
      externalLink: permalink,
      source: 'instagram',
      venueIdFallback: provenance.venueId,
      fixedExternalId: externalIdForFlyerRow(
        provenance.instagramMediaId,
        index,
        rows.length
      ),
    })
  );

  const batch = await persistFlyerRowsSkippingDuplicates(bodies, logPrefix);

  if (batch.createdIds.length > 0) {
    await applyInstagramProvenance(batch.createdIds, provenance);
  }

  // eslint-disable-next-line no-console
  console.log(
    `${logPrefix} resumo mídia=${provenance.instagramMediaId}: extraídos=${rows.length}` +
      ` auto_publicado=${batch.autoPublishedCount} pendente=${batch.pendingCreatedCount}` +
      ` atualizado=${batch.updatedPendingDuplicates}` +
      ` pulado_duplicado=${batch.skippedAlreadyRegistered}` +
      ` descartado=${batch.discarded}` +
      ` erro=${batch.errors}`
  );

  return {
    createdIds: batch.createdIds,
    autoPublishedCount: batch.autoPublishedCount,
    pendingCreated: batch.pendingCreatedCount,
    skippedAlreadyRegistered: batch.skippedAlreadyRegistered,
    updatedPendingDuplicates: batch.updatedPendingDuplicates,
    eventsExtracted: rows.length,
    discarded: batch.discarded,
    persistErrors: batch.errors,
    itemLogs: batch.itemLogs,
  };
}

export async function ingestInstagramFlyerFromLocalImage(
  params: InstagramFlyerIngestParams
): Promise<StoryProcessOutcome> {
  const { localImagePath, story } = params;
  const pathList =
    params.localImagePaths && params.localImagePaths.length > 0
      ? params.localImagePaths
      : [localImagePath];
  const buffers = await Promise.all(pathList.map((p) => fs.readFile(p)));
  const mimeTypes = pathList.map((p) => mimeTypeFromImagePath(p));
  const mimeType = params.mimeType || mimeTypes[0];
  const provenance = provenanceFromStory(story);

  const result = await ingestInstagramFlyerFromBuffer(buffers, mimeType, provenance, undefined, mimeTypes);

  if (result.genericNoticeDiscarded) {
    return { status: 'not_event' };
  }

  if (result.createdIds.length === 0) {
    return {
      status: 'duplicate_skipped',
      existingEventId: 'batch-all-already-registered',
    };
  }

  return {
    status: 'pending_created',
    eventId: result.createdIds[0]!,
    eventIds: result.createdIds.length > 1 ? result.createdIds : undefined,
  };
}