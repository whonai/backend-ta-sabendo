import EventModel from '../../models/event';
import { upsertEventWithEnrichment } from '../events/eventIngestionService';
import InstagramStoryModel from '../../models/instagramStory';
import { createEventExtractorService } from '../eventExtractor/EventExtractorService';
import { createGeminiVisionOcrService } from '../vision/GeminiVisionOcrService';
import { StoriesService } from './StoriesService';
import {
  StoryProcessingPipeline,
  type StoryPipelineInput,
} from './storyProcessingPipeline';
import { parentPostKey } from './instagramPostGroupKey';
import { OCR_REVIEW_CAPTION_MARKER } from '../events/instagramEventsCollectionDoc';

export type ReprocessExtractionResult = {
  username: string;
  slidesInGroup: number;
  rejectedPendingEventIds: string[];
  outcome: Awaited<ReturnType<StoryProcessingPipeline['reprocessExtractionFromOcr']>>;
};

function captionSavedOnStory(row: Record<string, unknown>): string | undefined {
  const saved = typeof row.caption === 'string' ? row.caption.trim() : '';
  if (saved) return saved;
  const ocr = typeof row.ocrText === 'string' ? row.ocrText : '';
  const markerAt = ocr.indexOf(OCR_REVIEW_CAPTION_MARKER);
  if (markerAt < 0) return undefined;
  const recovered = ocr.slice(markerAt + OCR_REVIEW_CAPTION_MARKER.length).trim();
  return recovered || undefined;
}

function rowToPipelineInput(row: Record<string, unknown>): StoryPipelineInput {
  return {
    instagramMediaId: String(row.instagramMediaId),
    username: String(row.username),
    venueId: String(row.venueId),
    mediaType: row.mediaType ? String(row.mediaType) : undefined,
    mediaUrl: row.mediaUrl ? String(row.mediaUrl) : undefined,
    thumbnailUrl: row.thumbnailUrl ? String(row.thumbnailUrl) : undefined,
    timestamp: row.timestamp ? String(row.timestamp) : undefined,
    captionHint: captionSavedOnStory(row),
    permalink: undefined,
  };
}

/** Rejeita pending antigo(s) ligado(s) ao carrossel antes de extrair de novo. */
async function rejectLinkedPendingEvents(linkedEventIds: string[]): Promise<string[]> {
  const rejected: string[] = [];
  for (const id of [...new Set(linkedEventIds)].filter(Boolean)) {
    const updatedAt = new Date().toISOString();
    const existing = await EventModel.findOne({ id, status: 'pending' }).lean();
    if (!existing) continue;
    await upsertEventWithEnrichment(
      { ...(existing as Record<string, unknown>), status: 'rejected', updatedAt },
      { bindToId: true, authoritative: true }
    );
    rejected.push(id);
  }
  return rejected;
}

/**
 * Re-roda só a extração (modo agenda ou evento único) usando OCR já salvo — sem Apify.
 */
export async function reprocessLatestPostExtractionForUsername(
  username: string,
  options?: { rejectLinkedPending?: boolean }
): Promise<ReprocessExtractionResult> {
  const clean = username.trim().replace(/^@+/, '').toLowerCase();
  const rows = (await InstagramStoryModel.find({
    username: clean,
    ocrText: { $exists: true, $nin: [null, ''] },
    processingStatus: { $in: ['PROCESSED', 'ERROR'] },
  })
    .sort({ timestamp: -1, updatedAt: -1 })
    .limit(80)
    .lean()) as Record<string, unknown>[];

  if (rows.length === 0) {
    throw new Error(
      `Nenhum story com OCR salvo para @${clean}. Rode a coleta Apify+Gemini primeiro.`
    );
  }

  const groups = new Map<string, Record<string, unknown>[]>();
  for (const row of rows) {
    const key = parentPostKey(String(row.instagramMediaId));
    const list = groups.get(key) ?? [];
    list.push(row);
    groups.set(key, list);
  }

  let bestKey = '';
  let bestTs = '';
  for (const [key, list] of groups) {
    const ts = String(list[0]?.timestamp ?? list[0]?.updatedAt ?? '');
    if (!bestKey || ts > bestTs) {
      bestKey = key;
      bestTs = ts;
    }
  }

  const groupRows = (groups.get(bestKey) ?? []).sort((a, b) =>
    String(a.instagramMediaId).localeCompare(String(b.instagramMediaId))
  );

  const linkedIds = groupRows
    .map((r) => String(r.linkedEventId ?? ''))
    .filter(Boolean);

  const rejectLinked = options?.rejectLinkedPending !== false;
  const rejectedPendingEventIds = rejectLinked ? await rejectLinkedPendingEvents(linkedIds) : [];

  const ocrText = String(groupRows[0]?.ocrText ?? '').trim();
  if (!ocrText) {
    throw new Error('OCR vazio no banco para este post — colete de novo.');
  }

  const pipeline = new StoryProcessingPipeline(
    createGeminiVisionOcrService(),
    createEventExtractorService(),
    new StoriesService()
  );

  const inputs = groupRows.map(rowToPipelineInput);
  const groupCaption = inputs.map((input) => input.captionHint?.trim()).find(Boolean);
  if (groupCaption) {
    for (const input of inputs) {
      if (!input.captionHint?.trim()) input.captionHint = groupCaption;
    }
  }
  const outcome = await pipeline.reprocessExtractionFromOcr(inputs, ocrText);

  return {
    username: clean,
    slidesInGroup: inputs.length,
    rejectedPendingEventIds,
    outcome,
  };
}