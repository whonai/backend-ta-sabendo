import fs from 'fs/promises';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';
import EventModel from '../../models/event';
import VenueModel from '../../models/venue';
import { EventExtractorService } from '../eventExtractor/EventExtractorService';
import { OcrService } from '../../instagram/types';
import { StoriesService } from './StoriesService';
import { findLikelyDuplicateEvent } from './eventDuplicateDetection';
import { downloadToFile, ensureDir, hashFile } from '../../utils/mediaDownload';
import { dayLabelForEvent, isValidYmd, normalizeHm } from '../../utils/eventSchedule';
import { withRetry } from '../../utils/retry';
import { StoryProcessOutcome } from './collectionCycleTypes';
import { ensureMunicipalityOnRecord } from '../geo/municipalityResolver';

const MIN_CONFIDENCE_TO_CREATE = Number(process.env.EVENT_EXTRACTION_MIN_CONFIDENCE || '0.55');

export class StoryProcessingPipeline {
  constructor(
    private readonly ocr: OcrService,
    private readonly extractor: EventExtractorService,
    private readonly storiesService: StoriesService
  ) {}

  private mediaDir(): string {
    return process.env.INSTAGRAM_MEDIA_DIR || path.join(process.cwd(), 'data', 'instagram-media');
  }

  private mergeCaptionWithOcrText(ocrText: string, captionHint?: string): string {
    const caption = (captionHint || '').trim();
    const ocr = (ocrText || '').trim();
    if (!caption) return ocr;
    if (!ocr) return caption;
    if (ocr.includes(caption) || caption.includes(ocr)) return ocr;
    return `${caption}\n\n---\n\n${ocr}`;
  }

  async processStoryRecord(story: {
    instagramMediaId: string;
    username: string;
    venueId: string;
    mediaType?: string;
    mediaUrl?: string;
    thumbnailUrl?: string;
    timestamp?: string;
    captionHint?: string;
    permalink?: string;
  }): Promise<StoryProcessOutcome> {
    const mediaId = story.instagramMediaId;
    // eslint-disable-next-line no-console
    console.log(`[OCR] Processing story ${mediaId}`);

    await this.storiesService.updateStory(mediaId, { processingStatus: 'PROCESSING' });

    const imageUrl =
      story.mediaType === 'video'
        ? story.thumbnailUrl || story.mediaUrl
        : story.mediaUrl || story.thumbnailUrl;

    if (!imageUrl) {
      await this.storiesService.updateStory(mediaId, {
        processingStatus: 'ERROR',
        lastError: 'No media URL for OCR',
        lastErrorStage: 'OCR_ERROR',
        processedAt: new Date().toISOString(),
      });
      // eslint-disable-next-line no-console
      console.log(`[OCR] Failed for story ${mediaId} — no media URL`);
      return { status: 'no_media' };
    }

    const ext = story.mediaType === 'video' ? 'jpg' : 'jpg';
    const localPath = path.join(this.mediaDir(), story.username, `${mediaId}.${ext}`);

    try {
      await ensureDir(path.dirname(localPath));
      await withRetry(() => downloadToFile(imageUrl, localPath), { maxAttempts: 3 });
      const contentHash = await hashFile(localPath);
      await this.storiesService.updateStory(mediaId, { localMediaPath: localPath, contentHash });
      const { size: bytes } = await fs.stat(localPath);
      // eslint-disable-next-line no-console
      console.log(
        `[OCR] Mídia salva ${localPath} (${bytes} bytes) story=${mediaId} @${story.username}`
      );

      const ocrResult = await withRetry(() => this.ocr.extractTextFromImage(localPath), {
        maxAttempts: 2,
      });
      const preview = ocrResult.text.replace(/\s+/g, ' ').trim().slice(0, 120);
      // eslint-disable-next-line no-console
      console.log(
        `[OCR] Texto extraído story=${mediaId}: ${ocrResult.text.length} chars, conf=${(ocrResult.confidence ?? 0).toFixed(1)} · "${preview}${ocrResult.text.length > 120 ? '…' : ''}"`
      );

      const textForExtraction = this.mergeCaptionWithOcrText(ocrResult.text, story.captionHint);
      await this.storiesService.updateStory(mediaId, { ocrText: textForExtraction });

      const permalink =
        story.permalink ||
        `https://instagram.com/stories/${story.username}/${mediaId}`;
      const extraction = this.extractor.extractFromText(
        textForExtraction,
        story.venueId,
        permalink,
        story.timestamp ? new Date(story.timestamp) : new Date()
      );

      if (!extraction.isEvent) {
        // eslint-disable-next-line no-console
        console.log(
          `[EventExtractor] Not an event (confidence ${extraction.confidence.toFixed(2)})`
        );
        await this.storiesService.updateStory(mediaId, {
          processingStatus: 'IGNORED',
          extractionConfidence: extraction.confidence,
          processedAt: new Date().toISOString(),
        });
        return { status: 'not_event' };
      }

      // eslint-disable-next-line no-console
      console.log('[EventExtractor] Event detected');
      // eslint-disable-next-line no-console
      console.log(`[EventExtractor] Confidence: ${extraction.confidence.toFixed(2)}`);

      const lowConfidenceReview = extraction.confidence < MIN_CONFIDENCE_TO_CREATE;
      if (lowConfidenceReview) {
        // eslint-disable-next-line no-console
        console.log(
          `[EventExtractor] Baixa confiança (${extraction.confidence.toFixed(2)} < ${MIN_CONFIDENCE_TO_CREATE}) — criando pending para revisão humana`
        );
        if (!extraction.incompleteFields.includes('low_confidence_review')) {
          extraction.incompleteFields.push('low_confidence_review');
        }
      }

      const venueRaw = await VenueModel.findOne({ id: story.venueId }).lean();
      const venue = venueRaw as Record<string, unknown> | null;

      const dup = await findLikelyDuplicateEvent({
        venueId: story.venueId,
        title: extraction.event.title,
        date: extraction.event.date,
        startTime: extraction.event.startTime,
        venueName: String(venue?.name || extraction.event.venue || ''),
        neighborhood: String(venue?.neighborhood || ''),
      });

      if (dup.isLikelyDuplicate && dup.existingEventId) {
        await this.storiesService.updateStory(mediaId, {
          processingStatus: 'IGNORED',
          linkedEventId: dup.existingEventId,
          extractionConfidence: extraction.confidence,
          processedAt: new Date().toISOString(),
          lastError: '',
          lastErrorStage: 'DUPLICATE_EVENT',
        });
        // eslint-disable-next-line no-console
        console.log(`[Events] Duplicate skipped — existing ${dup.existingEventId}`);
        return { status: 'duplicate_skipped', existingEventId: dup.existingEventId };
      }
      const nowIso = new Date().toISOString();
      const eventId = uuidv4();

      const schedule = {
        date: isValidYmd(extraction.event.date) ? extraction.event.date : '',
        dayLabel: isValidYmd(extraction.event.date)
          ? dayLabelForEvent(extraction.event.date!, new Date())
          : 'Data a confirmar',
        startTime: extraction.event.startTime ? normalizeHm(extraction.event.startTime) : '',
        endTime: extraction.event.endTime ? normalizeHm(extraction.event.endTime) : undefined,
      };

      const priceStr =
        extraction.event.price != null ? `R$ ${extraction.event.price}` : '';

      const doc: Record<string, unknown> = {
        id: eventId,
        status: 'pending',
        title: extraction.event.title || 'Evento (revisar)',
        description: extraction.event.description || textForExtraction.slice(0, 400),
        category: extraction.event.category || 'shows',
        venueId: story.venueId,
        venueName: String(venue?.name || extraction.event.venue || ''),
        address: String(venue?.address || ''),
        neighborhood: String(venue?.neighborhood || 'Centro'),
        coordinates: (venue?.coordinates as { lat: number; lng: number }) || {
          lat: -12.2575,
          lng: -38.9668,
        },
        date: schedule.date,
        dayLabel: schedule.dayLabel,
        startTime: schedule.startTime || '',
        endTime: schedule.endTime,
        price: priceStr,
        imageUrl: story.mediaUrl || '',
        externalLink: extraction.event.sourceUrl || permalink,
        source: 'instagram',
        extractionConfidence: extraction.confidence,
        sourceInstagramUsername: story.username,
        sourceMediaId: mediaId,
        detectedAt: nowIso,
        createdAt: nowIso,
        updatedAt: nowIso,
        artist: extraction.event.artist,
        artists: extraction.event.artists,
        incompleteFields: extraction.incompleteFields,
      };

      ensureMunicipalityOnRecord(doc, venue);

      await EventModel.findOneAndUpdate({ id: eventId }, doc, { upsert: true });

      await this.storiesService.updateStory(mediaId, {
        processingStatus: 'PROCESSED',
        linkedEventId: eventId,
        extractionConfidence: extraction.confidence,
        processedAt: nowIso,
      });

      // eslint-disable-next-line no-console
      console.log('[Events] Event created as PENDING');
      return { status: 'pending_created', eventId };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      const stage = message.toLowerCase().includes('ocr') ? 'OCR_ERROR' : 'EVENT_EXTRACTION_ERROR';
      await this.storiesService.updateStory(mediaId, {
        processingStatus: 'ERROR',
        lastError: message,
        lastErrorStage: stage,
        processedAt: new Date().toISOString(),
      });
      // eslint-disable-next-line no-console
      console.log(`[OCR] Failed for story ${mediaId}`);
      throw err;
    } finally {
      try {
        await fs.access(localPath);
        if (process.env.INSTAGRAM_DELETE_MEDIA_AFTER_OCR === 'true') {
          await fs.unlink(localPath);
        }
      } catch {
        /* ignore */
      }
    }
  }
}
