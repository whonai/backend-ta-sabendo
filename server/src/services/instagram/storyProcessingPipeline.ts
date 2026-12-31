import fs from 'fs/promises';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';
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
  instagramIngestExternalId,
  instagramIngestMongoUpdate,
  resolveInstagramCitySlug,
  storeOcrTextForReview,
} from '../events/instagramEventsCollectionDoc';
import { enrichPrintExtractedEvent } from '../events/printImportEnrichment';
import type { GeminiFlyerExtractedFields } from '../eventExtractor/flyerIaExtractedFields';
import type { GeoPrecision } from '../geo/ingestGeoValidation';
import { upsertEventWithEnrichment } from '../events/eventIngestionService';
import { resolveInstagramIngestGeo } from '../geo/instagramIngestGeo';
import { extractCitySlugFromAddressOrText } from '../../utils/eventsIngestSchedule';
import { isFlyerTechnicalVenueId } from './instagramFlyerVenue';
import { getInstagramRadarPipelineLimiter } from '../../utils/controlledConcurrency';
import { ingestInstagramFlyerFromLocalImage } from './instagramFlyerIngestService';
import { mimeTypeFromImagePath } from '../events/flyerImageDataUrl';
import {
  applyFlyerAutoPublishDecisionToDoc,
  evaluateFlyerAutoPublishDecision,
} from '../events/flyerIaAutoPublishPolicy';
import { upsertValidatedVenueLocationFromPublishedEvent } from '../geo/flyerValidatedLocationService';



const MIN_CONFIDENCE_TO_CREATE = Number(process.env.EVENT_EXTRACTION_MIN_CONFIDENCE || '0.55');

function agendaItemToFlyerExtractedFields(item: ParsedAgendaEvent): GeminiFlyerExtractedFields {
  const priceStr = item.price != null ? `R$ ${item.price}` : '';
  return {
    title: item.title,
    artists: item.artists ?? [],
    category: 'shows',
    date: item.date && isValidYmd(item.date) ? item.date : '',
    startTime: item.startTime && /^\d{2}:\d{2}$/.test(item.startTime) ? item.startTime : '',
    venueName: item.venueName?.trim() || 'Local a confirmar',
    neighborhood: item.neighborhood?.trim() || '',
    city: '',
    state: 'BA',
    suggestedAddress: item.address?.trim() || '',
    isOnline: false,
    price: priceStr,
    isFree: false,
    ...(item.description?.trim() ? { description: item.description.trim() } : {}),
  };
}

async function resolveFlyerDivulgadorGeoFromAgendaItem(item: ParsedAgendaEvent): Promise<{
  venueName: string;
  address: string;
  neighborhood: string;
  coordinates: { lat: number; lng: number };
  geoPrecision?: GeoPrecision;
  municipalityName?: string | null;
  municipalityUf?: string | null;
  citySlugHint?: string;
}> {
  const enriched = await enrichPrintExtractedEvent(agendaItemToFlyerExtractedFields(item), {
    linkedVenueId: undefined,
  });
  const lat = enriched.geo.lat;
  const lng = enriched.geo.lng;
  const hasPin = lat != null && lng != null && Number.isFinite(lat) && Number.isFinite(lng);
  const citySlugHint =
    enriched.geo.citySlug ||
    extractCitySlugFromAddressOrText(
      [enriched.address, enriched.extracted.neighborhood, enriched.extracted.venueName]
        .filter(Boolean)
        .join(', ')
    ) ||
    undefined;

  return {
    venueName: enriched.extracted.venueName,
    address: enriched.address,
    neighborhood: enriched.extracted.neighborhood?.trim() || '',
    coordinates: hasPin
      ? { lat: lat!, lng: lng! }
      : { lat: Number.NaN, lng: Number.NaN },
    geoPrecision: enriched.geo.geoPrecision,
    municipalityName: enriched.extracted.city?.trim() || null,
    municipalityUf: enriched.extracted.state?.trim() || 'BA',
    citySlugHint,
  };
}

function agendaMultiExtractEnabled(): boolean {
  const flag = String(process.env.EVENT_AGENDA_MULTI_EXTRACT ?? 'true').trim().toLowerCase();
  return flag !== 'false' && flag !== '0';
}

function captionPersistPatch(captionHint?: string): { caption?: string } {
  const caption = captionHint?.trim();
  return caption ? { caption } : {};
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
  ) { }

  private mediaDir(): string {
    return process.env.INSTAGRAM_MEDIA_DIR || path.join(process.cwd(), 'data', 'instagram-media');
  }

  private async runFlyerTechnicalVenueStructuredExtraction(
    story: StoryPipelineInput,
    localImagePaths: string[],
    groupMediaIds: string[]
  ): Promise<StoryProcessOutcome> {
    const primaryPath = localImagePaths[0]!;
    const outcome = await ingestInstagramFlyerFromLocalImage({
      localImagePath: primaryPath,
      localImagePaths,
      mimeType: mimeTypeFromImagePath(primaryPath),
      story,
      groupMediaIds,
    });

    if (outcome.status === 'not_event') {
      await this.updateStoriesGroup(groupMediaIds, {
        processingStatus: 'IGNORED',
        extractionConfidence: 0.2,
        processedAt: new Date().toISOString(),
        lastErrorStage: 'NOT_EVENT',
      });
      return outcome;
    }

    const nowIso = new Date().toISOString();

    if (outcome.status === 'pending_created') {
      const count = outcome.eventIds?.length ?? 1;
      await this.updateStoriesGroup(groupMediaIds, {
        processingStatus: 'PROCESSED',
        linkedEventId: outcome.eventId,
        extractionConfidence: 0.9,
        processedAt: nowIso,
        ocrText: storeOcrTextForReview(
          `[flyer-ia unificado] ${count} evento(s) na fila`,
          story.captionHint
        ),
      });
      return outcome;
    }

    if (outcome.status === 'duplicate_skipped') {
      await this.updateStoriesGroup(groupMediaIds, {
        processingStatus: 'IGNORED',
        lastErrorStage: 'DUPLICATE_EVENT',
        processedAt: nowIso,
      });
      return outcome;
    }

    return outcome;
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
      description?: string;
      citySlugHint?: string | null;
      municipalityName?: string | null;
      municipalityUf?: string | null;
      geoPrecision?: GeoPrecision;
      ingestRowIndex?: number;
      ingestRowTotal?: number;
    }
  ): Promise<
    | { kind: 'created'; eventId: string }
    | { kind: 'duplicate'; eventId: string }
    | { kind: 'skipped_noise' }
  > {
    const venueRaw = await VenueModel.findOne({ id: story.venueId }).lean();
    const venue = venueRaw as Record<string, unknown> | null;

    const title = sanitizeEventTitle(input.title || 'Evento (revisar)');

    const nowIso = new Date().toISOString();
    const eventId = uuidv4();
    const dateYmd = isValidYmd(input.date) ? input.date : '';
    const externalId = instagramIngestExternalId(
      story.instagramMediaId,
      input.ingestRowIndex,
      input.ingestRowTotal
    );

    const citySlug = resolveInstagramCitySlug({
      id: eventId,
      externalId,
      title,
      dateYmd,
      startTimeHm: input.startTime || '',
      venueName: input.venueName,
      address: input.address,
      neighborhood: input.neighborhood,
      lat: input.coordinates.lat,
      lng: input.coordinates.lng,
      priceStr: input.priceStr,
      imageUrl: '',
      externalLink: permalink,
      citySlugHint: input.citySlugHint,
      municipalityName: input.municipalityName,
      municipalityUf: input.municipalityUf,
    });

    const flyerVenue = isFlyerTechnicalVenueId(story.venueId);
    let resolvedGeo = await resolveInstagramIngestGeo({
      lat: input.coordinates.lat,
      lng: input.coordinates.lng,
      address: input.address,
      venueName: input.venueName,
      neighborhood: input.neighborhood,
      citySlug,
    });
    if (
      flyerVenue &&
      input.geoPrecision &&
      resolvedGeo == null &&
      Number.isFinite(input.coordinates.lat) &&
      Number.isFinite(input.coordinates.lng)
    ) {
      resolvedGeo = {
        lat: input.coordinates.lat,
        lng: input.coordinates.lng,
        geoPrecision: input.geoPrecision,
      };
    }

    const doc = buildInstagramEventsCollectionDoc({
      id: eventId,
      externalId,
      title,
      description: input.description,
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
      imageUrl: '',
      externalLink: permalink,
      status: 'pending',
      citySlugHint: input.citySlugHint,
      municipalityName:
        input.municipalityName ?? (venue?.municipalityName as string | undefined) ?? null,
      municipalityUf: input.municipalityUf ?? (venue?.municipalityUf as string | undefined) ?? null,
      nowIso,
    });

    Object.assign(doc, instagramEventProvenanceFields(story));

    // Avalia se o evento está completo e válido para publicar direto ('published')
    const publishDecision = evaluateFlyerAutoPublishDecision(doc);
    applyFlyerAutoPublishDecisionToDoc(doc, publishDecision);
    if (publishDecision.autoPublish) {
      doc.status = 'published';
    }

    const { $unset } = instagramIngestMongoUpdate(doc);
    const saved = await upsertEventWithEnrichment(doc, { unset: $unset });
    if (saved.action === 'skip') return { kind: 'skipped_noise' };
    if (saved.action === 'insert') {
      if (publishDecision.autoPublish) {
        await upsertValidatedVenueLocationFromPublishedEvent(doc);
      }
      return { kind: 'created', eventId: saved.eventId };
    }
    return { kind: 'duplicate', eventId: saved.eventId };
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
    const agendaTotal = items.length;
    for (let rowIndex = 0; rowIndex < items.length; rowIndex += 1) {
      const item = items[rowIndex]!;
      const saved = await this.persistPendingFromAgendaItem(
        story,
        textForExtraction,
        permalink,
        item,
        defaultCoords,
        venue,
        rowIndex,
        agendaTotal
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
    venue: Record<string, unknown> | null,
    ingestRowIndex: number,
    ingestRowTotal: number
  ): Promise<
    | { kind: 'created'; eventId: string }
    | { kind: 'duplicate'; eventId: string }
    | { kind: 'skipped_noise' }
  > {
    const venueName = resolveEventVenueNameFromExtraction(
      item.venueName,
      String(venue?.name || '')
    );
    const flyerVenue = isFlyerTechnicalVenueId(story.venueId);
    let address = flyerVenue
      ? item.address?.trim() || ''
      : item.address || String(venue?.address || '');
    let neighborhoodRaw = flyerVenue
      ? normalizeIngestNeighborhood(item.neighborhood)
      : normalizeIngestNeighborhood(item.neighborhood) ||
      normalizeIngestNeighborhood(String(venue?.neighborhood || ''));
    let citySlugHint = flyerVenue
      ? extractCitySlugFromAddressOrText(
        [address, neighborhoodRaw, venueName].filter(Boolean).join(', ')
      ) ?? undefined
      : undefined;
    let venueHints = applyFeiraKnownVenueHints({
      venueName,
      neighborhood: neighborhoodRaw,
      citySlug: citySlugHint,
      municipalityName: flyerVenue ? null : (venue?.municipalityName as string | undefined),
    });
    let neighborhood = venueHints.neighborhood;
    let resolvedVenueName = venueHints.venueName;
    const priceStr = item.price != null ? `R$ ${item.price}` : '';
    let coords = flyerVenue ? { lat: Number.NaN, lng: Number.NaN } : defaultCoords;
    let geoPrecision: GeoPrecision | undefined;
    let municipalityName = flyerVenue
      ? null
      : (venue?.municipalityName as string | undefined);
    let municipalityUf = flyerVenue ? null : (venue?.municipalityUf as string | undefined);

    if (flyerVenue) {
      const geoResolved = await resolveFlyerDivulgadorGeoFromAgendaItem(item);
      resolvedVenueName = geoResolved.venueName;
      address = geoResolved.address;
      neighborhood = geoResolved.neighborhood;
      coords = geoResolved.coordinates;
      geoPrecision = geoResolved.geoPrecision;
      municipalityName = geoResolved.municipalityName ?? null;
      municipalityUf = geoResolved.municipalityUf ?? 'BA';
      citySlugHint = geoResolved.citySlugHint;
    }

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
      description: item.description || undefined,
      citySlugHint,
      municipalityName,
      municipalityUf,
      geoPrecision,
      ingestRowIndex,
      ingestRowTotal,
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
    const addressFromCaption = extraction.event.address?.trim() || '';
    const address = flyerVenue
      ? addressFromCaption
      : String(venue?.address || '') || addressFromCaption;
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
    let persistVenueName = venueHints.venueName;
    let persistAddress = address;
    let persistNeighborhood = venueHints.neighborhood;
    let persistCoords = defaultCoords;
    let persistCitySlugHint = citySlugHintExtraction;
    let persistMunicipalityName = flyerVenue
      ? null
      : (venue?.municipalityName as string | undefined);
    let persistMunicipalityUf = flyerVenue ? null : (venue?.municipalityUf as string | undefined);
    let singleEventGeoPrecision: GeoPrecision | undefined;

    if (flyerVenue) {
      const enriched = await enrichPrintExtractedEvent(
        {
          title: extraction.event.title || 'Evento (revisar)',
          artists: extraction.event.artists ?? [],
          category: 'shows',
          date:
            extraction.event.date && isValidYmd(extraction.event.date)
              ? extraction.event.date
              : '',
          startTime: extraction.event.startTime || '',
          venueName: extractedVenueName || 'Local a confirmar',
          neighborhood: neighborhoodRaw,
          city: '',
          state: 'BA',
          suggestedAddress: addressFromCaption,
          isOnline: false,
          price: priceStr,
          isFree: false,
          ...(extraction.event.description
            ? { description: extraction.event.description }
            : {}),
        },
        { linkedVenueId: undefined }
      );
      persistVenueName = enriched.extracted.venueName;
      persistAddress = enriched.address;
      persistNeighborhood = enriched.extracted.neighborhood?.trim() || '';
      const lat = enriched.geo.lat;
      const lng = enriched.geo.lng;
      if (lat != null && lng != null && Number.isFinite(lat) && Number.isFinite(lng)) {
        persistCoords = { lat, lng };
      }
      singleEventGeoPrecision = enriched.geo.geoPrecision;
      persistMunicipalityName = enriched.extracted.city?.trim() || null;
      persistMunicipalityUf = enriched.extracted.state?.trim() || 'BA';
      persistCitySlugHint = enriched.geo.citySlug || persistCitySlugHint;
    }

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
        venueName: persistVenueName,
        address: persistAddress,
        neighborhood: persistNeighborhood,
        coordinates: persistCoords,
        artists: extraction.event.artists,
        description: extraction.event.description || undefined,
        citySlugHint: persistCitySlugHint,
        municipalityName: persistMunicipalityName,
        municipalityUf: persistMunicipalityUf,
        geoPrecision: singleEventGeoPrecision,
      }
    );

    if (saved.kind === 'skipped_noise') {
      await this.updateStoriesGroup(groupMediaIds, {
        processingStatus: 'IGNORED',
        processedAt: new Date().toISOString(),
        lastError: '',
        lastErrorStage: 'INGEST_NOISE_TITLE',
      });
      return { status: 'not_event' };
    }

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

    await this.updateStoriesGroup(groupMediaIds, {
      processingStatus: 'PROCESSING',
      ...captionPersistPatch(primary.captionHint),
    });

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
        return this.ocr.extractTextFromImage(localPaths[0], {
          captionHint: primary.captionHint,
        });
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
        ...captionPersistPatch(primary.captionHint),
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

    await this.storiesService.updateStory(mediaId, {
      processingStatus: 'PROCESSING',
      ...captionPersistPatch(story.captionHint),
    });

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

      const flyerFramePaths =
        prefetchedFrames.length > 0 ? prefetchedFrames : [localPath];
      if (isFlyerTechnicalVenueId(story.venueId)) {
        try {
          return await this.runFlyerTechnicalVenueStructuredExtraction(
            story,
            flyerFramePaths,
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
        return this.ocr.extractTextFromImage(prefetchedFrames[0] ?? localPath, {
          captionHint: story.captionHint,
        });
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
        ...captionPersistPatch(story.captionHint),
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
