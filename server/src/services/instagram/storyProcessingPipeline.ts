import fs from 'fs/promises';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';
import EventModel from '../../models/event';
import VenueModel from '../../models/venue';
import { EventExtractorService } from '../eventExtractor/EventExtractorService';
import { decideFlyerExtractionMode } from '../eventExtractor/flyerExtractionMode';
import { classifyFlyerModeWithGemini } from '../eventExtractor/geminiFlyerModeClassification';
import {
  extractAgendaEventsWithGemini,
  type ParsedAgendaEvent,
} from '../eventExtractor/geminiAgendaEventExtraction';
import { formatYmdInBahia, isValidYmd } from '../../utils/eventSchedule';
import { OcrService } from '../../instagram/types';
import { StoriesService } from './StoriesService';
import { findLikelyDuplicateEvent } from './eventDuplicateDetection';
import { downloadToFile, ensureDir, hashFile } from '../../utils/mediaDownload';
import { withRetry } from '../../utils/retry';
import { StoryProcessOutcome } from './collectionCycleTypes';
import { resolveEventVenueNameFromExtraction } from './flyerVenueDisplay';
import {
  applyFeiraKnownVenueHints,
  normalizeIngestNeighborhood,
} from '../geo/feiraKnownVenues';
import { sanitizeEventTitle } from '../../utils/sanitizePublicEventText';
import {
  buildInstagramEventsCollectionDoc,
  flyerPrimaryExtractionText,
  instagramExternalIdFromMediaId,
  instagramIngestMongoUpdate,
  resolveInstagramCitySlug,
  storeOcrTextForReview,
} from '../events/instagramEventsCollectionDoc';
import { resolveInstagramIngestGeo } from '../geo/instagramIngestGeo';
import { extractFlyerEventsWithGemini } from '../eventExtractor/geminiFlyerFieldExtraction';
import type { GeminiFlyerExtractedFields } from '../eventExtractor/flyerIaExtractedFields';
import {
  extractCitySlugFromAddressOrText,
  municipalityToCitySlug,
} from '../../utils/eventsIngestSchedule';
import { isFlyerTechnicalVenueId } from './instagramFlyerVenue';
import { getInstagramRadarPipelineLimiter } from '../../utils/controlledConcurrency';

const MIN_CONFIDENCE_TO_CREATE = Number(process.env.EVENT_EXTRACTION_MIN_CONFIDENCE || '0.55');

function agendaMultiExtractEnabled(): boolean {
  const flag = String(process.env.EVENT_AGENDA_MULTI_EXTRACT ?? 'true').trim().toLowerCase();
  return flag !== 'false' && flag !== '0';
}

function normalizeStoryInstagramUsername(raw: string): string {
  return raw.trim().replace(/^@+/, '').toLowerCase();
}

/** Campos de proveniência gravados em `events` (Radar IG, coleta Apify, etc.). */
function instagramEventProvenanceFields(story: StoryPipelineInput): Record<string, unknown> {
  const fields: Record<string, unknown> = {
    sourceInstagramUsername: normalizeStoryInstagramUsername(story.username),
    sourceMediaId: story.instagramMediaId,
  };
  const origin = story.ingestOrigin?.trim();
  if (origin) fields.origin = origin;
  return fields;
}

export type StoryPipelineInput = {
  instagramMediaId: string;
  username: string;
  venueId: string;
  /** Ex.: `instagram-radar` na cron do Radar IG. */
  ingestOrigin?: string;
  mediaType?: string;
  mediaUrl?: string;
  thumbnailUrl?: string;
  timestamp?: string;
  captionHint?: string;
  permalink?: string;
  /** Reels: frame de agenda já extraído do vídeo (pula download da thumbnail). */
  prefetchedLocalImagePath?: string;
  /** Reels: vários quadros informativos do mesmo vídeo → 1 OCR Gemini. */
  prefetchedLocalImagePaths?: string[];
};

export class StoryProcessingPipeline {
  constructor(
    private readonly ocr: OcrService,
    private readonly extractor: EventExtractorService,
    private readonly storiesService: StoriesService
  ) {}

  private mediaDir(): string {
    return process.env.INSTAGRAM_MEDIA_DIR || path.join(process.cwd(), 'data', 'instagram-media');
  }

  private buildFlyerExtractedAddress(fields: GeminiFlyerExtractedFields): string {
    const suggested = fields.suggestedAddress.trim();
    if (suggested.length >= 4) return suggested;
    return [fields.venueName, fields.neighborhood, fields.city]
      .map((part) => String(part || '').trim())
      .filter((part) => part.length > 0)
      .join(', ');
  }

  private citySlugHintFromFlyerFields(fields: GeminiFlyerExtractedFields): string | undefined {
    const city = fields.city.trim();
    if (!city) return undefined;
    const uf = (fields.state || 'BA').trim().toUpperCase().slice(0, 2) || 'BA';
    return municipalityToCitySlug(city, uf);
  }

  private async runFlyerTechnicalVenueStructuredExtraction(
    story: StoryPipelineInput,
    localImagePath: string,
    groupMediaIds: string[]
  ): Promise<StoryProcessOutcome> {
    const buffer = await fs.readFile(localImagePath);
    const permalink =
      story.permalink ||
      `https://instagram.com/stories/${story.username}/${story.instagramMediaId}`;

    const events = await extractFlyerEventsWithGemini({
      imageBuffer: buffer,
      caption: story.captionHint,
    });

    const createdIds: string[] = [];
    let duplicateEventId: string | undefined;

    for (const item of events) {
      const address = this.buildFlyerExtractedAddress(item);
      const venueHints = applyFeiraKnownVenueHints({
        venueName: resolveEventVenueNameFromExtraction(item.venueName, ''),
        neighborhood: normalizeIngestNeighborhood(item.neighborhood),
        municipalityName: item.city,
      });
      const neighborhood = venueHints.neighborhood;
      const venueName = venueHints.venueName;
      const priceStr = item.isFree
        ? 'Gratuito'
        : item.price
          ? item.price.startsWith('R$')
            ? item.price
            : `R$ ${item.price}`
          : '';

      const saved = await this.persistPendingEvent(
        story,
        groupMediaIds,
        `[flyer-gemini] ${item.title}`,
        permalink,
        {
          title: item.title,
          date: item.date || '',
          startTime: item.startTime || '',
          priceStr,
          venueName,
          address,
          neighborhood,
          coordinates: { lat: Number.NaN, lng: Number.NaN },
          artists: item.artists?.length ? item.artists : undefined,
          citySlugHint: this.citySlugHintFromFlyerFields(item),
          municipalityName: item.city || null,
          municipalityUf: item.state || null,
        }
      );

      if (saved.kind === 'created') {
        createdIds.push(saved.eventId);
      } else {
        duplicateEventId = saved.eventId;
      }
    }

    if (createdIds.length === 0) {
      if (duplicateEventId) {
        return { status: 'duplicate_skipped', existingEventId: duplicateEventId };
      }
      throw new Error('Flyer Gemini: nenhum evento criado');
    }

    const nowIso = new Date().toISOString();
    await this.updateStoriesGroup(groupMediaIds, {
      processingStatus: 'PROCESSED',
      linkedEventId: createdIds[0],
      extractionConfidence: 0.85,
      processedAt: nowIso,
      ocrText: storeOcrTextForReview(
        events
          .map((e) => `${e.title} | ${e.date || '?'} ${e.startTime} | ${e.venueName} | ${e.city}`)
          .join('\n'),
        story.captionHint
      ),
    });

    // eslint-disable-next-line no-console
    console.log(
      `[EventExtractor] Flyer Gemini: ${createdIds.length} evento(s) PENDING (slide individual)`
    );

    return {
      status: 'pending_created',
      eventId: createdIds[0]!,
      eventIds: createdIds.length > 1 ? createdIds : undefined,
    };
  }

  private storyImageUrl(story: StoryPipelineInput): string | undefined {
    return story.mediaType === 'video'
      ? story.thumbnailUrl || story.mediaUrl
      : story.mediaUrl || story.thumbnailUrl;
  }

  private async updateStoriesGroup(
    mediaIds: string[],
    patch: Record<string, unknown>
  ): Promise<void> {
    await Promise.all(mediaIds.map((id) => this.storiesService.updateStory(id, patch)));
  }

  private async persistPendingEvent(
    story: StoryPipelineInput,
    groupMediaIds: string[],
    textForExtraction: string,
    permalink: string,
    input: {
      title: string;
      date: string;
      startTime: string;
      endTime?: string;
      priceStr: string;
      venueName: string;
      address: string;
      neighborhood: string;
      coordinates: { lat: number; lng: number };
      artists?: string[];
      citySlugHint?: string | null;
      municipalityName?: string | null;
      municipalityUf?: string | null;
    }
  ): Promise<
    | { kind: 'created'; eventId: string }
    | { kind: 'duplicate'; eventId: string }
  > {
    const venueRaw = await VenueModel.findOne({ id: story.venueId }).lean();
    const venue = venueRaw as Record<string, unknown> | null;

    const title = sanitizeEventTitle(input.title || 'Evento (revisar)');

    const dup = await findLikelyDuplicateEvent({
      venueId: story.venueId,
      title,
      date: input.date,
      startTime: input.startTime,
      venueName: input.venueName,
      neighborhood: input.neighborhood,
      externalId: instagramExternalIdFromMediaId(story.instagramMediaId),
    });

    if (dup.isLikelyDuplicate && dup.existingEventId) {
      // eslint-disable-next-line no-console
      console.log(`[Events] Duplicate skipped — existing ${dup.existingEventId} (${title})`);
      return { kind: 'duplicate', eventId: dup.existingEventId };
    }

    const nowIso = new Date().toISOString();
    const eventId = uuidv4();
    const dateYmd = isValidYmd(input.date) ? input.date : '';

    const citySlug = resolveInstagramCitySlug({
      id: eventId,
      externalId: instagramExternalIdFromMediaId(story.instagramMediaId),
      title,
      dateYmd,
      startTimeHm: input.startTime || '',
      venueName: input.venueName,
      address: input.address,
      neighborhood: input.neighborhood,
      lat: input.coordinates.lat,
      lng: input.coordinates.lng,
      priceStr: input.priceStr,
      imageUrl: story.mediaUrl || '',
      externalLink: permalink,
      citySlugHint: input.citySlugHint,
      municipalityName: input.municipalityName,
      municipalityUf: input.municipalityUf,
    });

    const resolvedGeo = await resolveInstagramIngestGeo({
      lat: input.coordinates.lat,
      lng: input.coordinates.lng,
      address: input.address,
      venueName: input.venueName,
      citySlug,
    });

    const doc = buildInstagramEventsCollectionDoc({
      id: eventId,
      externalId: instagramExternalIdFromMediaId(story.instagramMediaId),
      title,
      artists: input.artists,
      dateYmd,
      startTimeHm: input.startTime || '',
      endTimeHm: input.endTime,
      venueName: input.venueName,
      address: input.address,
      neighborhood: input.neighborhood,
      lat: resolvedGeo?.lat ?? Number.NaN,
      lng: resolvedGeo?.lng ?? Number.NaN,
      geoPrecision: resolvedGeo?.geoPrecision,
      priceStr: input.priceStr,
      imageUrl: story.mediaUrl || '',
      externalLink: permalink,
      status: 'pending',
      citySlugHint: input.citySlugHint,
      municipalityName:
        input.municipalityName ?? (venue?.municipalityName as string | undefined) ?? null,
      municipalityUf: input.municipalityUf ?? (venue?.municipalityUf as string | undefined) ?? null,
      nowIso,
    });

    Object.assign(doc, instagramEventProvenanceFields(story));

    const { $set, $unset } = instagramIngestMongoUpdate(doc);
    await EventModel.findOneAndUpdate(
      { id: eventId },
      { $set, $unset },
      { upsert: true }
    );
    return { kind: 'created', eventId };
  }

  private async runAgendaMultiExtraction(
    story: StoryPipelineInput,
    textForExtraction: string,
    groupMediaIds: string[]
  ): Promise<StoryProcessOutcome> {
    const mediaId = story.instagramMediaId;
    const permalink =
      story.permalink ||
      `https://instagram.com/stories/${story.username}/${mediaId}`;

    const refDate = story.timestamp ? new Date(story.timestamp) : new Date();
    const refYmd = formatYmdInBahia(refDate);

    const items = await extractAgendaEventsWithGemini(textForExtraction, {
      referenceIsoDate: refYmd,
    });

    const venueRaw = await VenueModel.findOne({ id: story.venueId }).lean();
    const venue = venueRaw as Record<string, unknown> | null;
    const venueCoords = venue?.coordinates as { lat: number; lng: number } | undefined;
    const flyerVenue = isFlyerTechnicalVenueId(story.venueId);
    const defaultCoords = flyerVenue
      ? { lat: Number.NaN, lng: Number.NaN }
      : {
          lat: venueCoords?.lat ?? Number.NaN,
          lng: venueCoords?.lng ?? Number.NaN,
        };

  const createdIds: string[] = [];
    for (const item of items) {
      const saved = await this.persistPendingFromAgendaItem(
        story,
        textForExtraction,
        permalink,
        item,
        defaultCoords,
        venue
      );
      if (saved.kind === 'created') createdIds.push(saved.eventId);
    }

    if (createdIds.length === 0) {
      throw new Error('Agenda multi: nenhum evento novo (duplicados ou vazio)');
    }

    const nowIso = new Date().toISOString();
    await this.updateStoriesGroup(groupMediaIds, {
      processingStatus: 'PROCESSED',
      linkedEventId: createdIds[0],
      extractionConfidence: 0.9,
      processedAt: nowIso,
    });

    // eslint-disable-next-line no-console
    console.log(`[Events] ${createdIds.length} evento(s) PENDING (agenda flyer)`);
    return { status: 'pending_created', eventId: createdIds[0], eventIds: createdIds };
  }

  private async persistPendingFromAgendaItem(
    story: StoryPipelineInput,
    textForExtraction: string,
    permalink: string,
    item: ParsedAgendaEvent,
    defaultCoords: { lat: number; lng: number },
    venue: Record<string, unknown> | null
  ): Promise<
    | { kind: 'created'; eventId: string }
    | { kind: 'duplicate'; eventId: string }
  > {
    const venueName = resolveEventVenueNameFromExtraction(
      item.venueName,
      String(venue?.name || '')
    );
    const flyerVenue = isFlyerTechnicalVenueId(story.venueId);
    const address = flyerVenue
      ? item.address?.trim() || ''
      : item.address || String(venue?.address || '');
    const neighborhoodRaw = flyerVenue
      ? normalizeIngestNeighborhood(item.neighborhood)
      : normalizeIngestNeighborhood(item.neighborhood) ||
        normalizeIngestNeighborhood(String(venue?.neighborhood || ''));
    const citySlugHint = flyerVenue
      ? extractCitySlugFromAddressOrText(
          [address, neighborhoodRaw, venueName].filter(Boolean).join(', ')
        ) ?? undefined
      : undefined;
    const venueHints = applyFeiraKnownVenueHints({
      venueName,
      neighborhood: neighborhoodRaw,
      citySlug: citySlugHint,
      municipalityName: flyerVenue ? null : (venue?.municipalityName as string | undefined),
    });
    const neighborhood = venueHints.neighborhood;
    const resolvedVenueName = venueHints.venueName;
    const priceStr = item.price != null ? `R$ ${item.price}` : '';
    const coords = flyerVenue
      ? { lat: Number.NaN, lng: Number.NaN }
      : defaultCoords;

    return this.persistPendingEvent(story, [story.instagramMediaId], textForExtraction, permalink, {
      title: item.title,
      date: item.date || '',
      startTime: item.startTime || '',
      priceStr,
      venueName: resolvedVenueName,
      address,
      neighborhood,
      coordinates: coords,
      artists: item.artists,
      citySlugHint,
      municipalityName: flyerVenue ? null : (venue?.municipalityName as string | undefined),
      municipalityUf: flyerVenue ? null : (venue?.municipalityUf as string | undefined),
    });
  }

  private async runExtractionAfterOcr(
    story: StoryPipelineInput,
    textForExtraction: string,
    groupMediaIds: string[]
  ): Promise<StoryProcessOutcome> {
    const mediaId = story.instagramMediaId;
    const permalink =
      story.permalink ||
      `https://instagram.com/stories/${story.username}/${mediaId}`;

    if (isFlyerTechnicalVenueId(story.venueId) && agendaMultiExtractEnabled()) {
      try {
        // eslint-disable-next-line no-console
        console.log('[EventExtractor] Divulgador: tentando agenda JSON (endereço por slide)');
        return await this.runAgendaMultiExtraction(story, textForExtraction, groupMediaIds);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        // eslint-disable-next-line no-console
        console.warn(`[EventExtractor] Agenda JSON divulgador falhou (${message}) — extrator único`);
      }
    }

    const flyerMode = decideFlyerExtractionMode(textForExtraction);
    // eslint-disable-next-line no-console
    console.log(
      `[EventExtractor] Modo flyer: ${flyerMode.mode} (${flyerMode.reason}; horários=${flyerMode.uniqueTimeSlots}; linhas-agenda=${flyerMode.agendaStyleRows})`
    );

    let useAgendaMulti = false;
    if (agendaMultiExtractEnabled()) {
      if (flyerMode.mode === 'multi_agenda') {
        useAgendaMulti = true;
      } else if (flyerMode.mode === 'ambiguous') {
        try {
          const geminiMode = await classifyFlyerModeWithGemini(textForExtraction);
          useAgendaMulti = geminiMode === 'agenda';
          // eslint-disable-next-line no-console
          console.log(`[EventExtractor] Gemini classificou flyer como: ${geminiMode}`);
        } catch (err: unknown) {
          const message = err instanceof Error ? err.message : String(err);
          // eslint-disable-next-line no-console
          console.warn(`[EventExtractor] Classificação Gemini falhou (${message}) — evento único`);
          useAgendaMulti = false;
        }
      }
    }

    if (useAgendaMulti) {
      try {
        // eslint-disable-next-line no-console
        console.log('[EventExtractor] Extrair agenda — vários eventos (Gemini JSON)');
        const outcome = await this.runAgendaMultiExtraction(story, textForExtraction, groupMediaIds);
        const createdCount =
          outcome.status === 'pending_created'
            ? outcome.eventIds?.length ?? 1
            : 0;
        if (createdCount === 1) {
          // eslint-disable-next-line no-console
          console.log('[EventExtractor] Agenda retornou 1 item — ok (flyer de evento único)');
        }
        return outcome;
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        // eslint-disable-next-line no-console
        console.warn(`[EventExtractor] Agenda multi falhou (${message}) — fallback evento único`);
      }
    }

    const flyerText = flyerPrimaryExtractionText(textForExtraction, story.captionHint);
    const extraction = this.extractor.extractFromText(
      flyerText,
      story.venueId,
      permalink,
      story.timestamp ? new Date(story.timestamp) : new Date(),
      { captionText: story.captionHint }
    );

    if (!extraction.isEvent) {
      const reelAgendaFallback =
        story.mediaType === 'video' &&
        textForExtraction.trim().length >= 50 &&
        (flyerMode.mode === 'multi_agenda' ||
          flyerMode.agendaStyleRows >= 2 ||
          flyerMode.uniqueTimeSlots >= 2);

      if (reelAgendaFallback && agendaMultiExtractEnabled()) {
        // eslint-disable-next-line no-console
        console.log(
          '[EventExtractor] Reel: extrator single disse não-evento, mas OCR parece agenda — tentando multi'
        );
        try {
          return await this.runAgendaMultiExtraction(story, textForExtraction, groupMediaIds);
        } catch (err: unknown) {
          const message = err instanceof Error ? err.message : String(err);
          // eslint-disable-next-line no-console
          console.warn(`[EventExtractor] Reel agenda fallback falhou (${message})`);
        }
      }

      // eslint-disable-next-line no-console
      console.log(
        `[EventExtractor] Not an event (confidence ${extraction.confidence.toFixed(2)})`
      );
      await this.updateStoriesGroup(groupMediaIds, {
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

    if (extraction.confidence < MIN_CONFIDENCE_TO_CREATE) {
      // eslint-disable-next-line no-console
      console.log(
        `[EventExtractor] Baixa confiança (${extraction.confidence.toFixed(2)} < ${MIN_CONFIDENCE_TO_CREATE}) — criando pending para revisão humana`
      );
    }

    const venueRaw = await VenueModel.findOne({ id: story.venueId }).lean();
    const venue = venueRaw as Record<string, unknown> | null;
    const venueCoords = venue?.coordinates as { lat: number; lng: number } | undefined;
    const flyerVenue = isFlyerTechnicalVenueId(story.venueId);
    const defaultCoords = flyerVenue
      ? { lat: Number.NaN, lng: Number.NaN }
      : {
          lat: venueCoords?.lat ?? Number.NaN,
          lng: venueCoords?.lng ?? Number.NaN,
        };

    const extractedVenueName = resolveEventVenueNameFromExtraction(
      extraction.event.venue,
      flyerVenue ? '' : String(venue?.name || '')
    );
    const address = flyerVenue ? '' : String(venue?.address || '');
    const neighborhoodRaw = flyerVenue
      ? ''
      : normalizeIngestNeighborhood(String(venue?.neighborhood || ''));
    const citySlugHintExtraction =
      extraction.event.citySlug ||
      (flyerVenue ? extractCitySlugFromAddressOrText(textForExtraction) ?? undefined : undefined);
    const venueHints = applyFeiraKnownVenueHints({
      venueName: extractedVenueName,
      neighborhood: neighborhoodRaw,
      citySlug: citySlugHintExtraction,
      municipalityName: flyerVenue ? null : (venue?.municipalityName as string | undefined),
    });

    const priceStr = extraction.event.price != null ? `R$ ${extraction.event.price}` : '';
    const saved = await this.persistPendingEvent(
      story,
      groupMediaIds,
      textForExtraction,
      extraction.event.sourceUrl || permalink,
      {
        title: extraction.event.title || 'Evento (revisar)',
        date: extraction.event.date || '',
        startTime: extraction.event.startTime || '',
        endTime: extraction.event.endTime || undefined,
        priceStr,
        venueName: venueHints.venueName,
        address,
        neighborhood: venueHints.neighborhood,
        coordinates: defaultCoords,
        artists: extraction.event.artists,
        citySlugHint: citySlugHintExtraction,
        municipalityName: flyerVenue ? null : (venue?.municipalityName as string | undefined),
        municipalityUf: flyerVenue ? null : (venue?.municipalityUf as string | undefined),
      }
    );

    if (saved.kind === 'duplicate') {
      await this.updateStoriesGroup(groupMediaIds, {
        processingStatus: 'IGNORED',
        linkedEventId: saved.eventId,
        extractionConfidence: extraction.confidence,
        processedAt: new Date().toISOString(),
        lastError: '',
        lastErrorStage: 'DUPLICATE_EVENT',
      });
      return { status: 'duplicate_skipped', existingEventId: saved.eventId };
    }

    const nowIso = new Date().toISOString();
    await this.updateStoriesGroup(groupMediaIds, {
      processingStatus: 'PROCESSED',
      linkedEventId: saved.eventId,
      extractionConfidence: extraction.confidence,
      processedAt: nowIso,
    });

    // eslint-disable-next-line no-console
    console.log('[Events] Event created as PENDING');
    return { status: 'pending_created', eventId: saved.eventId };
  }

  /** Sem Apify/OCR: usa texto já salvo no Mongo (admin reprocessar extração). */
  async reprocessExtractionFromOcr(
    stories: StoryPipelineInput[],
    ocrText: string
  ): Promise<StoryProcessOutcome> {
    if (stories.length === 0) {
      return { status: 'no_media' };
    }
    const groupMediaIds = stories.map((s) => s.instagramMediaId);
    const primary = stories[0];
    // eslint-disable-next-line no-console
    console.log(
      `[EventExtractor] Reprocessamento OCR @${primary.username} (${groupMediaIds.length} slide(s), ${ocrText.length} chars)`
    );
    return this.runExtractionAfterOcr(primary, ocrText, groupMediaIds);
  }

  /** Carrossel Apify: N slides → 1 download batch + 1 chamada Gemini (ponto2). */
  async processStoryGroupRecord(stories: StoryPipelineInput[]): Promise<StoryProcessOutcome> {
    if (stories.length === 0) {
      return { status: 'no_media' };
    }
    if (stories.length === 1) {
      return this.processStoryRecord(stories[0]);
    }

    const sorted = [...stories].sort((a, b) =>
      a.instagramMediaId.localeCompare(b.instagramMediaId)
    );
    const primary = sorted[0];
    const groupMediaIds = sorted.map((s) => s.instagramMediaId);
    const parentKey = primary.instagramMediaId.includes('__')
      ? primary.instagramMediaId.split('__')[0]
      : primary.instagramMediaId;

    // eslint-disable-next-line no-console
    console.log(
      `[OCR] Carrossel ${parentKey}: ${sorted.length} slide(s) → 1 requisição Gemini`
    );

    await this.updateStoriesGroup(groupMediaIds, { processingStatus: 'PROCESSING' });

    const localPaths: string[] = [];

    try {
      const downloadLimiter = getInstagramRadarPipelineLimiter();
      const downloadResults = await Promise.all(
        sorted.map((story) =>
          downloadLimiter(async () => {
            const imageUrl = this.storyImageUrl(story);
            const mediaId = story.instagramMediaId;
            if (!imageUrl) {
              return { ok: false as const, mediaId };
            }
            const localPath = path.join(this.mediaDir(), story.username, `${mediaId}.jpg`);
            await ensureDir(path.dirname(localPath));
            await withRetry(() => downloadToFile(imageUrl, localPath), { maxAttempts: 3 });
            const contentHash = await hashFile(localPath);
            await this.storiesService.updateStory(mediaId, { localMediaPath: localPath, contentHash });
            return { ok: true as const, localPath };
          })
        )
      );

      const missingMedia = downloadResults.find((r) => !r.ok);
      if (missingMedia && !missingMedia.ok) {
        await this.updateStoriesGroup(groupMediaIds, {
          processingStatus: 'ERROR',
          lastError: 'No media URL for OCR',
          lastErrorStage: 'OCR_ERROR',
          processedAt: new Date().toISOString(),
        });
        return { status: 'no_media' };
      }

      for (const r of downloadResults) {
        if (r.ok) {
          localPaths.push(r.localPath);
        }
      }

      const runOcr = () => {
        if (this.ocr.extractTextFromImages) {
          return this.ocr.extractTextFromImages(localPaths, {
            captionHint: primary.captionHint,
            multiImageKind: 'carousel',
          });
        }
        return this.ocr.extractTextFromImage(localPaths[0]);
      };

      const ocrResult = await withRetry(runOcr, { maxAttempts: 2 });
      const preview = ocrResult.text.replace(/\s+/g, ' ').trim().slice(0, 120);
      // eslint-disable-next-line no-console
      console.log(
        `[OCR] Texto carrossel ${parentKey}: ${ocrResult.text.length} chars · "${preview}${ocrResult.text.length > 120 ? '…' : ''}"`
      );

      const textForExtraction = flyerPrimaryExtractionText(ocrResult.text, primary.captionHint);
      await this.updateStoriesGroup(groupMediaIds, {
        ocrText: storeOcrTextForReview(ocrResult.text, primary.captionHint),
      });

      return await this.runExtractionAfterOcr(primary, textForExtraction, groupMediaIds);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      const stage = message.toLowerCase().includes('gemini') || message.toLowerCase().includes('ocr')
        ? 'OCR_ERROR'
        : 'EVENT_EXTRACTION_ERROR';
      await this.updateStoriesGroup(groupMediaIds, {
        processingStatus: 'ERROR',
        lastError: message,
        lastErrorStage: stage,
        processedAt: new Date().toISOString(),
      });
      // eslint-disable-next-line no-console
      console.log(`[OCR] Failed for carrossel ${parentKey}`);
      throw err;
    } finally {
      if (process.env.INSTAGRAM_DELETE_MEDIA_AFTER_OCR === 'true') {
        for (const localPath of localPaths) {
          try {
            await fs.unlink(localPath);
          } catch {
            /* ignore */
          }
        }
      }
    }
  }

  async processStoryRecord(story: StoryPipelineInput): Promise<StoryProcessOutcome> {
    const mediaId = story.instagramMediaId;
    // eslint-disable-next-line no-console
    console.log(`[OCR] Processing story ${mediaId}`);

    await this.storiesService.updateStory(mediaId, { processingStatus: 'PROCESSING' });

    const imageUrl = this.storyImageUrl(story);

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

    const prefetchedFrames = [
      ...(story.prefetchedLocalImagePaths?.length
        ? story.prefetchedLocalImagePaths
        : story.prefetchedLocalImagePath
          ? [story.prefetchedLocalImagePath]
          : []),
    ];

    try {
      await ensureDir(path.dirname(localPath));
      if (prefetchedFrames.length > 0) {
        await fs.copyFile(prefetchedFrames[0], localPath);
      } else {
        await withRetry(() => downloadToFile(imageUrl, localPath), { maxAttempts: 3 });
      }
      const contentHash = await hashFile(localPath);
      await this.storiesService.updateStory(mediaId, { localMediaPath: localPath, contentHash });
      const { size: bytes } = await fs.stat(localPath);
      // eslint-disable-next-line no-console
      console.log(
        `[OCR] Mídia salva ${localPath} (${bytes} bytes) story=${mediaId} @${story.username}` +
          (prefetchedFrames.length > 1 ? ` · ${prefetchedFrames.length} frames do reel` : '')
      );

      const imagePathForFlyer = prefetchedFrames[0] ?? localPath;
      if (isFlyerTechnicalVenueId(story.venueId)) {
        try {
          return await this.runFlyerTechnicalVenueStructuredExtraction(
            story,
            imagePathForFlyer,
            [mediaId]
          );
        } catch (flyerErr: unknown) {
          const flyerMessage = flyerErr instanceof Error ? flyerErr.message : String(flyerErr);
          // eslint-disable-next-line no-console
          console.warn(
            `[EventExtractor] Flyer Gemini slide falhou (${flyerMessage}) — fallback OCR transcrição`
          );
        }
      }

      const runOcr = () => {
        if (prefetchedFrames.length > 1 && this.ocr.extractTextFromImages) {
          return this.ocr.extractTextFromImages(prefetchedFrames, {
            captionHint: story.captionHint,
            multiImageKind: 'reel',
          });
        }
        return this.ocr.extractTextFromImage(prefetchedFrames[0] ?? localPath);
      };

      const ocrResult = await withRetry(runOcr, {
        maxAttempts: 2,
      });
      const preview = ocrResult.text.replace(/\s+/g, ' ').trim().slice(0, 120);
      // eslint-disable-next-line no-console
      console.log(
        `[OCR] Texto extraído story=${mediaId}: ${ocrResult.text.length} chars, conf=${(ocrResult.confidence ?? 0).toFixed(1)} · "${preview}${ocrResult.text.length > 120 ? '…' : ''}"`
      );

      const textForExtraction = flyerPrimaryExtractionText(ocrResult.text, story.captionHint);
      await this.storiesService.updateStory(mediaId, {
        ocrText: storeOcrTextForReview(ocrResult.text, story.captionHint),
      });

      return await this.runExtractionAfterOcr(story, textForExtraction, [mediaId]);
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
      const deleteMedia =
        (process.env.INSTAGRAM_DELETE_MEDIA_AFTER_OCR ?? 'true').trim().toLowerCase() !== 'false';
      if (deleteMedia) {
        try {
          await fs.access(localPath);
          await fs.unlink(localPath);
        } catch {
          /* ignore */
        }
        if (prefetchedFrames.length > 0) {
          const frameDirs = new Set(prefetchedFrames.map((p) => path.dirname(p)));
          await Promise.all(
            [...frameDirs].map((dir) =>
              fs.rm(dir, { recursive: true, force: true }).catch(() => undefined)
            )
          );
        }
      }
    }
  }
}
