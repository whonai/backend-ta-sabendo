import fs from 'fs/promises';
import {
  extractAndEnrichFlyerRowsFromImage,
  type EnrichedFlyerExtractRow,
} from '../events/flyerIaImageExtractService';
import {
  flyerImageBufferToDataUrl,
  mimeTypeFromImagePath,
} from '../events/flyerImageDataUrl';
import {
  enrichedFlyerRowToPersistBody,
  persistFlyerRowsSkippingDuplicates,
} from '../events/flyerIaPersistService';
import EventModel from '../../models/event';
import { flyerIaMongoUpsert } from '../events/flyerIaEventsCollectionDoc';
import { normalizeEventPayload } from '../events/normalizeEventPayload';
import { invalidatePublicEventsListCache } from '../events/publicEventsListCache';
import { instagramExternalIdFromMediaId } from '../events/instagramEventsCollectionDoc';
import type { StoryPipelineInput } from './storyProcessingPipeline';
import { StoryProcessOutcome } from './collectionCycleTypes';

export type InstagramFlyerIngestParams = {
  localImagePath: string;
  mimeType?: string;
  story: StoryPipelineInput;
  groupMediaIds: string[];
};

function normalizeStoryInstagramUsername(raw: string): string {
  return raw.trim().replace(/^@+/, '').toLowerCase();
}

function instagramProvenanceFields(story: StoryPipelineInput): Record<string, unknown> {
  const fields: Record<string, unknown> = {
    sourceInstagramUsername: normalizeStoryInstagramUsername(story.username),
    sourceMediaId: story.instagramMediaId,
  };
  const origin = story.ingestOrigin?.trim();
  if (origin) fields.origin = origin;
  return fields;
}

function externalIdForFlyerRow(mediaId: string, index: number, total: number): string {
  const base = instagramExternalIdFromMediaId(mediaId);
  return total > 1 ? `${base}__${index}` : base;
}

async function applyInstagramProvenance(
  eventIds: string[],
  story: StoryPipelineInput
): Promise<void> {
  const extra = instagramProvenanceFields(story);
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
      await EventModel.findOneAndUpdate({ id }, upsert);
    })
  );
  invalidatePublicEventsListCache();
}

/**
 * Extrai flyer por imagem (mesmo pipeline do Motor Flyer IA), persiste capa em data URL
 * e grava cada evento inédito como `pending`.
 */
export async function ingestInstagramFlyerFromLocalImage(
  params: InstagramFlyerIngestParams
): Promise<StoryProcessOutcome> {
  const { localImagePath, story, groupMediaIds } = params;
  const buffer = await fs.readFile(localImagePath);
  const mimeType = params.mimeType || mimeTypeFromImagePath(localImagePath);
  const permalink =
    story.permalink ||
    `https://instagram.com/stories/${story.username}/${story.instagramMediaId}`;

  const captionParts = [(story.captionHint || '').trim()].filter(Boolean);
  const caption = captionParts.length ? captionParts.join('\n') : undefined;

  const persistedImageUrl = flyerImageBufferToDataUrl(buffer, mimeType);

  const rows: EnrichedFlyerExtractRow[] = await extractAndEnrichFlyerRowsFromImage(
    buffer,
    mimeType,
    caption,
    permalink
  );

  if (rows.length === 0) {
    throw new Error('Flyer Gemini: nenhum evento identificado na imagem');
  }

  const bodies = rows.map((row, index) =>
    enrichedFlyerRowToPersistBody(row, {
      imageUrl: persistedImageUrl,
      externalLink: permalink,
      source: 'instagram',
      venueIdFallback: story.venueId,
      fixedExternalId: externalIdForFlyerRow(story.instagramMediaId, index, rows.length),
    })
  );

  const batch = await persistFlyerRowsSkippingDuplicates(bodies, '[Instagram][FlyerIA]');

  if (batch.createdIds.length === 0) {
    return {
      status: 'duplicate_skipped',
      existingEventId: 'batch-all-already-registered',
    };
  }

  await applyInstagramProvenance(batch.createdIds, story);

  // eslint-disable-next-line no-console
  console.log(
    `[Instagram][FlyerIA] ${batch.createdIds.length} pending (ignorados=${batch.skippedAlreadyRegistered}, atualizados=${batch.updatedPendingDuplicates}) mídia=${story.instagramMediaId} · ${rows.length} item(ns) no flyer`
  );

  return {
    status: 'pending_created',
    eventId: batch.createdIds[0]!,
    eventIds: batch.createdIds.length > 1 ? batch.createdIds : undefined,
  };
}