import { v4 as uuidv4 } from 'uuid';
import EventModel from '../../models/event';
import VenueModel from '../../models/venue';
import {
  buildFlyerIaResolvedGeoFromVenue,
  isWeakFlyerIaGeoPrecision,
  resolveFlyerIaGeo,
} from '../geo/flyerIaGeocode';
import { isFlyerTechnicalVenueId } from '../instagram/instagramFlyerVenue';
import {
  buildFlyerIaEventsCollectionDoc,
  flyerIaMongoUpsert,
  type FlyerIaPublishInput,
} from './flyerIaEventsCollectionDoc';
import { FlyerAlreadyRegisteredError } from '../../utils/flyerAlreadyRegistered';
import { collectIgnoreCacheFromEnv } from '../../utils/collectIgnoreCache';
import {
  dedupeFlyerPersistBodiesInBatch,
  findFlyerRegistrationMatch,
  mergeFlyerIngestIntoExistingDoc,
} from './flyerIaIngestDuplicate';

export { findFlyerRegistrationMatch } from './flyerIaIngestDuplicate';
import { upsertValidatedVenueLocationFromPublishedEvent } from '../geo/flyerValidatedLocationService';
import { normalizeEventPayload } from './normalizeEventPayload';
import { invalidatePublicEventsListCache } from './publicEventsListCache';
import { upsertEventWithEnrichment } from './eventIngestionService';
import {
  ensureMunicipalityOnRecord,
  resolveMunicipalityCenterById,
} from '../geo/municipalityResolver';
import type { GeoPrecision } from '../geo/ingestGeoValidation';
import {
  applyEventGeoResolutionToDoc,
  resolveEventGeoZeroLoss,
} from '../geo/eventGeoResolution';
import type { FlyerLocationCandidate } from '../geo/eventGeoTypes';
import { dayDiffYmd, formatYmdInBahia, isValidYmd } from '../../utils/eventSchedule';
import type { EnrichedFlyerExtractRow } from './flyerIaImageExtractService';
import { isDateBeyondPublicListHorizon } from './printImportEnrichment';
import { PUBLIC_EVENTS_TAB_HORIZON_DAYS } from './publicEventsListPagination';
import {
  appendFlyerPersistItemLog,
  flyerEventLogContext,
  logFlyerPersistLine,
  type FlyerPersistItemLog,
} from './flyerPersistStructuredLog';
import { flyerAlreadyRegisteredStatusHint } from '../../utils/flyerAlreadyRegistered';
import {
  applyFlyerAutoPublishDecisionToDoc,
  evaluateFlyerAutoPublishDecision,
  FlyerIngestDiscardedError,
  shouldDiscardIngestForAutoPublishDecision,
  type FlyerExtractionHints,
  FLYER_PENDING_REASON,
  type FlyerPendingReason,
} from './flyerIaAutoPublishPolicy';

export type FlyerPersistOutcome = {
  row: Record<string, unknown>;
  httpStatus: 200 | 201;
  reusedPendingDuplicate?: boolean;
  persistMessage?: string;
  autoPublished?: boolean;
  pendingReason?: FlyerPendingReason;
  mergeKind?: 'exact' | 'fuzzy';
};

export type FlyerPersistBody = FlyerIaPublishInput & {
  lat?: number | null;
  lng?: number | null;
  venueId?: string;
  incompleteFields?: string[];
  publishNow?: boolean;
  /** Pipeline automático (Radar / Motor): aplica política de alta confiança quando true (default). */
  ingestAutoPublishEnabled?: boolean;
  extractionHints?: FlyerExtractionHints;
  /** Id fixo (ex. shortcode IG + índice no lote) em vez de UUID aleatório. */
  fixedExternalId?: string;
  addressRaw?: string;
  locationCandidates?: FlyerLocationCandidate[];
  geoStatus?: 'verified' | 'fallback_center' | 'needs_review';
};

function shouldApplyIngestAutoPublishPolicy(body: FlyerPersistBody): boolean {
  return !body.publishNow && body.ingestAutoPublishEnabled === true;
}

function applyIngestPublishPolicy(body: FlyerPersistBody, doc: Record<string, unknown>): {
  autoPublished: boolean;
  pendingReason?: FlyerPendingReason;
} {
  if (!shouldApplyIngestAutoPublishPolicy(body)) {
    return { autoPublished: false };
  }
  const decision = evaluateFlyerAutoPublishDecision(doc, body.extractionHints);
  applyFlyerAutoPublishDecisionToDoc(doc, decision, body.extractionHints);
  if (decision.autoPublish) {
    return { autoPublished: true };
  }
  return { autoPublished: false, pendingReason: decision.pendingReason };
}

export async function prepareFlyerPersistDoc(body: FlyerPersistBody): Promise<{
  doc: Record<string, unknown>;
  venueDoc: Record<string, unknown> | null;
}> {
  const title = (body.title || '').trim();
  if (title.length < 2) {
    throw new Error('Título obrigatório');
  }

  let lat = body.lat;
  let lng = body.lng;
  let geoPrecision = body.geoPrecision;
  let address = body.address?.trim();

  const hasFinitePin =
    lat != null && lng != null && Number.isFinite(lat) && Number.isFinite(lng);

  let geoStatus = body.geoStatus;

  if (!body.isOnline && !hasFinitePin) {
    const resolution = await resolveEventGeoZeroLoss({
      suggestedAddress: body.suggestedAddress,
      venueName: body.venueName,
      neighborhood: body.neighborhood,
      city: body.city,
      state: body.state,
      locationCandidates: body.locationCandidates,
      enableWebSearchVenueFallback: true,
    });
    geoStatus = resolution.geoStatus;
    if (resolution.mapPinVisible && resolution.lat != null && resolution.lng != null) {
      lat = resolution.lat;
      lng = resolution.lng;
    } else {
      lat = null;
      lng = null;
    }
    geoPrecision = resolution.geoPrecision;
    if (!address) address = resolution.resolvedAddress;
  }

  if (body.venueId) {
    const venue = await VenueModel.findOne({ id: body.venueId }).lean();
    if (venue) {
      const v = venue as Record<string, unknown>;
      if (!address) address = String(v.address || '');
      if (!body.neighborhood) body.neighborhood = String(v.neighborhood || '');
      const suggestedStrong = String(body.suggestedAddress || '').trim().length >= 6;
      const useLinkedVenueGeo =
        !isFlyerTechnicalVenueId(body.venueId) &&
        !suggestedStrong &&
        isWeakFlyerIaGeoPrecision(geoPrecision);
      if (useLinkedVenueGeo) {
        const fromVenue = buildFlyerIaResolvedGeoFromVenue(v);
        if (fromVenue) {
          lat = fromVenue.lat;
          lng = fromVenue.lng;
          geoPrecision = fromVenue.geoPrecision;
          if (!address) address = fromVenue.resolvedAddress;
        }
      } else {
        const coords = v.coordinates as { lat?: number; lng?: number } | undefined;
        if (
          coords &&
          Number.isFinite(coords.lat) &&
          Number.isFinite(coords.lng) &&
          (lat == null || lng == null)
        ) {
          lat = coords.lat;
          lng = coords.lng;
          geoPrecision = geoPrecision || 'exact';
        }
      }
    }
  }

  const todayYmd = formatYmdInBahia(new Date());
  const eventDate = String(body.date || '').trim();
  const dateInPast = isValidYmd(eventDate) && dayDiffYmd(todayYmd, eventDate) < 0;
  const incompleteFields = [
    ...new Set([...(body.incompleteFields ?? []), ...(dateInPast ? ['date'] : [])]),
  ];

  if (body.publishNow) {
    if (dateInPast) {
      throw new Error('Data no passado — revise na fila antes de publicar no mapa.');
    }
  }

  const municipalityIbgeId = String(body.municipalityIbgeId || '').trim();
  const municipalityName = String(body.municipalityName || body.city || '').trim();
  const municipalityUf = String(body.municipalityUf || body.state || 'BA')
    .trim()
    .toUpperCase()
    .slice(0, 2);

  const pinAfterVenue =
    lat != null && lng != null && Number.isFinite(lat) && Number.isFinite(lng);
  if (!body.isOnline && !pinAfterVenue) {
    const ibgeForCenter = municipalityIbgeId;
    if (ibgeForCenter) {
      const center = resolveMunicipalityCenterById(ibgeForCenter);
      if (center) {
        lat = center.lat;
        lng = center.lng;
        geoPrecision = geoPrecision || 'city_center';
      }
    }
  }

  const externalId = (body.fixedExternalId || uuidv4()).trim();
  const doc = buildFlyerIaEventsCollectionDoc(
    {
      ...body,
      title,
      lat: lat ?? null,
      lng: lng ?? null,
      geoPrecision,
      geoStatus,
      address,
      addressRaw: body.addressRaw,
      locationCandidates: body.locationCandidates,
      incompleteFields,
      municipalityIbgeId: municipalityIbgeId || undefined,
      municipalityName: municipalityName || undefined,
      municipalityUf: municipalityUf || undefined,
      status: body.publishNow ? 'published' : 'pending',
      source: body.source || 'flyer_ia',
    },
    externalId
  );

  if (geoStatus) {
    applyEventGeoResolutionToDoc(doc, {
      lat: lat ?? null,
      lng: lng ?? null,
      geoPrecision: geoPrecision || 'pending',
      geoStatus,
      citySlug: String(doc.citySlug || ''),
      resolvedAddress: address || '',
      mapPinVisible: geoStatus !== 'needs_review',
    });
  }

  const venueDoc = body.venueId
    ? ((await VenueModel.findOne({ id: body.venueId }).lean()) as Record<string, unknown> | null)
    : null;
  ensureMunicipalityOnRecord(doc, venueDoc);
  return { doc, venueDoc };
}

function assertIngestNotDiscarded(body: FlyerPersistBody, doc: Record<string, unknown>): void {
  if (!shouldApplyIngestAutoPublishPolicy(body)) return;
  const decision = evaluateFlyerAutoPublishDecision(doc, body.extractionHints);
  if (shouldDiscardIngestForAutoPublishDecision(body, decision) && !decision.autoPublish) {
    throw new FlyerIngestDiscardedError(decision.pendingReason, decision.detail);
  }
}

export async function persistFlyerAsPending(
  body: FlyerPersistBody,
  /** Separado do body para o corpo de uma requisição não se declarar manual. */
  options: { manualPublish?: boolean } = {}
): Promise<FlyerPersistOutcome> {
  const { doc, venueDoc } = await prepareFlyerPersistDoc(body);
  assertIngestNotDiscarded(body, doc);
  const match = await findFlyerRegistrationMatch(doc);

  if (match) {
    const existing = match.existing;
    const existingStatus = match.existingStatus;

    if (existingStatus === 'pending') {
      const mergedId = String(existing.id || match.existingEventId);
      const mergedDoc = mergeFlyerIngestIntoExistingDoc(existing, {
        ...doc,
        id: mergedId,
        status: body.publishNow ? 'published' : 'pending',
      });
      ensureMunicipalityOnRecord(mergedDoc, venueDoc);
      assertIngestNotDiscarded(body, mergedDoc);
      const publishMeta = applyIngestPublishPolicy(body, mergedDoc);
      const normalized = normalizeEventPayload(mergedDoc, { preserveCuratorialStatus: false });
      if (!body.publishNow && !publishMeta.autoPublished) {
        normalized.status = 'pending';
      }
      const upsert = flyerIaMongoUpsert(normalized);
      const savedResult = await upsertEventWithEnrichment(normalized, {
        unset: upsert.$unset,
        bindToId: true,
        authoritative: true,
      });
      invalidatePublicEventsListCache();
      const saved = await EventModel.findOne({ id: savedResult.eventId }).lean();
      const savedRow = (saved || normalized) as Record<string, unknown>;
      if (publishMeta.autoPublished) {
        await upsertValidatedVenueLocationFromPublishedEvent(savedRow);
      }
      return {
        row: savedRow,
        httpStatus: 200,
        reusedPendingDuplicate: true,
        persistMessage:
          match.matchKind === 'fuzzy'
            ? 'Evento semelhante já estava na fila — dados mesclados (carrossel/frame).'
            : 'Este evento já estava na fila de revisão — o card existente foi atualizado (sem duplicata).',
        autoPublished: publishMeta.autoPublished,
        pendingReason: publishMeta.pendingReason,
        mergeKind: match.matchKind,
      };
    }

    const normalizedIncoming = normalizeEventPayload(
      { ...doc, id: match.existingEventId },
      { preserveCuratorialStatus: true }
    );
    await upsertEventWithEnrichment(normalizedIncoming, {
      unset: flyerIaMongoUpsert(normalizedIncoming).$unset,
      bindToId: true,
      authoritative: true,
    });
    invalidatePublicEventsListCache();
    if (collectIgnoreCacheFromEnv(process.env, ['INSTAGRAM_RADAR_IGNORE_CACHE'])) {
      const saved = await EventModel.findOne({ id: match.existingEventId }).lean();
      return {
        row: (saved || normalizedIncoming) as Record<string, unknown>,
        httpStatus: 200,
        reusedPendingDuplicate: true,
        persistMessage: 'Evento publicado atualizado (INSTAGRAM_RADAR_IGNORE_CACHE).',
        autoPublished: false,
        pendingReason: undefined,
        mergeKind: match.matchKind,
      };
    }
    throw new FlyerAlreadyRegisteredError(existingStatus, match.existingEventId);
  }

  const publishMeta = applyIngestPublishPolicy(body, doc);
  const normalized = normalizeEventPayload(doc, { preserveCuratorialStatus: false });
  if (!body.publishNow && !publishMeta.autoPublished) {
    normalized.status = 'pending';
  }
  const upsert = flyerIaMongoUpsert(normalized);
  const savedResult = await upsertEventWithEnrichment(normalized, {
    unset: upsert.$unset,
    manualPublish: options.manualPublish,
  });
  if (savedResult.skipReason === 'deleted') {
    throw new FlyerIngestDiscardedError(
      FLYER_PENDING_REASON.DELETED_BY_ADMIN,
      'evento apagado por um admin — a coleta automática não recria'
    );
  }
  invalidatePublicEventsListCache();
  const saved = await EventModel.findOne({ id: savedResult.eventId }).lean();
  const savedRow = (saved || normalized) as Record<string, unknown>;
  if (publishMeta.autoPublished) {
    await upsertValidatedVenueLocationFromPublishedEvent(savedRow);
  }
  const mergedExisting = savedResult.action !== 'insert';
  return {
    row: savedRow,
    httpStatus: mergedExisting ? 200 : 201,
    reusedPendingDuplicate: mergedExisting,
    persistMessage: mergedExisting
      ? 'Evento já existente na mesma data e cidade — dados mesclados sem duplicar o card.'
      : undefined,
    autoPublished: publishMeta.autoPublished,
    pendingReason: publishMeta.pendingReason,
  };
}

export type FlyerBatchPersistResult = {
  createdIds: string[];
  autoPublishedCount: number;
  pendingCreatedCount: number;
  skippedAlreadyRegistered: number;
  updatedPendingDuplicates: number;
  discarded: number;
  errors: number;
  itemLogs: FlyerPersistItemLog[];
};

export function enrichedFlyerRowToPersistBody(
  row: EnrichedFlyerExtractRow,
  options: {
    imageUrl: string;
    externalLink: string;
    source?: string;
    venueIdFallback?: string;
    fixedExternalId?: string;
  }
): FlyerPersistBody {
  const { extracted, geo, venueId, address, incompleteFields } = row;
  return {
    title: extracted.title,
    description: extracted.description,
    artists: extracted.artists,
    category: extracted.category,
    date: extracted.date,
    startTime: extracted.startTime,
    venueName: extracted.venueName,
    venueId: venueId || options.venueIdFallback,
    neighborhood: extracted.neighborhood,
    city: extracted.city,
    state: extracted.state,
    suggestedAddress: extracted.suggestedAddress,
    address,
    price: extracted.price,
    isFree: extracted.isFree,
    isOnline: extracted.isOnline,
    lat: geo.lat,
    lng: geo.lng,
    geoPrecision: (geo.geoPrecision || undefined) as GeoPrecision | undefined,
    imageUrl: options.imageUrl,
    externalLink: options.externalLink || extracted.externalLink,
    incompleteFields,
    municipalityName: extracted.city,
    municipalityUf: extracted.state,
    source: options.source || 'flyer_ia',
    fixedExternalId: options.fixedExternalId,
    publishNow: false,
    ingestAutoPublishEnabled: true,
    extractionHints: {
      titleInferred: extracted.titleInferred,
      dateInferred: extracted.dateInferred,
      dateInPast: extracted.dateInPast,
      geminiConfidence: extracted.confidence,
      reviewReason: extracted.reviewReason,
    },
    ...(extracted.fieldProvenance ? { fieldProvenance: extracted.fieldProvenance } : {}),
  };
}

/** Salva item a item; duplicatas publicadas são ignoradas (log), sem abortar o lote. */
export async function persistFlyerRowsSkippingDuplicates(
  bodies: FlyerPersistBody[],
  logPrefix = '[FlyerPipeline]'
): Promise<FlyerBatchPersistResult> {
  const dedupedBodies = dedupeFlyerPersistBodiesInBatch(bodies);
  if (dedupedBodies.length < bodies.length) {
    logFlyerPersistLine(
      logPrefix,
      'RESUMO',
      `dedup_lote frames=${bodies.length - dedupedBodies.length} removidos antes da persistência`
    );
  }

  const createdIds: string[] = [];
  let autoPublishedCount = 0;
  let pendingCreatedCount = 0;
  let skippedAlreadyRegistered = 0;
  let updatedPendingDuplicates = 0;
  let discarded = 0;
  let errors = 0;
  const itemLogs: FlyerPersistItemLog[] = [];

  for (let index = 0; index < dedupedBodies.length; index += 1) {
    const body = dedupedBodies[index]!;
    const ctx = flyerEventLogContext(body);
    const frameLabel = body.fixedExternalId ? `frame=${body.fixedExternalId}` : undefined;
    const confidenceLabel = body.extractionHints?.geminiConfidence
      ? `conf=${body.extractionHints.geminiConfidence}`
      : undefined;
    const logSuffix = [frameLabel, confidenceLabel].filter(Boolean).join(' · ');

    const eventDate = String(body.date || '').trim();
    if (eventDate && isDateBeyondPublicListHorizon(eventDate)) {
      discarded += 1;
      const reason = `fora do horizonte de ${PUBLIC_EVENTS_TAB_HORIZON_DAYS} dias (data ${eventDate})`;
      logFlyerPersistLine(logPrefix, 'DESCARTADO', `${ctx} — ${reason}`);
      appendFlyerPersistItemLog(itemLogs, {
        action: 'DESCARTADO',
        title: body.title,
        date: eventDate,
        locationLabel: body.venueName,
        sourceFrame: body.fixedExternalId,
        confidence: body.extractionHints?.geminiConfidence,
        reason,
      });
      continue;
    }

    try {
      const outcome = await persistFlyerAsPending(body);
      const id = String(outcome.row.id || '');
      if (id) createdIds.push(id);
      if (outcome.reusedPendingDuplicate) {
        updatedPendingDuplicates += 1;
        const isFuzzyMerge = outcome.mergeKind === 'fuzzy';
        const logAction = isFuzzyMerge ? 'MERGED' : 'ATUALIZADO';
        const statusNote = outcome.autoPublished ? 'publicado (auto)' : 'pending existente';
        const detail = [logSuffix, `id=${id}`, `(${statusNote})`].filter(Boolean).join(' — ');
        logFlyerPersistLine(logPrefix, logAction, `${ctx} — ${detail}`);
        const mergeReason =
          body.extractionHints?.reviewReason ||
          (outcome.autoPublished
            ? 'alta confiança — pending existente atualizado e publicado'
            : outcome.pendingReason);
        appendFlyerPersistItemLog(itemLogs, {
          action: logAction,
          eventId: id,
          title: body.title,
          date: body.date,
          locationLabel: body.venueName,
          sourceFrame: body.fixedExternalId,
          confidence: body.extractionHints?.geminiConfidence,
          reason: mergeReason,
        });
        if (outcome.autoPublished) autoPublishedCount += 1;
      } else if (id) {
        if (outcome.autoPublished) {
          autoPublishedCount += 1;
          logFlyerPersistLine(
            logPrefix,
            'AUTO_PUBLICADO',
            `${ctx} — ${[logSuffix, `id=${id}`, 'critério=gemini_high+geo_ok'].filter(Boolean).join(' · ')}`
          );
          appendFlyerPersistItemLog(itemLogs, {
            action: 'AUTO_PUBLICADO',
            eventId: id,
            title: body.title,
            date: body.date,
            locationLabel: body.venueName,
            sourceFrame: body.fixedExternalId,
            confidence: body.extractionHints?.geminiConfidence,
            reason: body.extractionHints?.reviewReason || 'alta confiança',
          });
        } else {
          pendingCreatedCount += 1;
          const pendingReason = outcome.pendingReason || 'incomplete_fields';
          const pendingDiag =
            body.extractionHints?.reviewReason || pendingReason;
          logFlyerPersistLine(
            logPrefix,
            'PENDENTE',
            `${ctx} — ${[logSuffix, `id=${id}`, `motivo=${pendingReason}`, pendingDiag !== pendingReason ? `diag=${pendingDiag}` : ''].filter(Boolean).join(' · ')}`
          );
          appendFlyerPersistItemLog(itemLogs, {
            action: 'PENDENTE',
            eventId: id,
            title: body.title,
            date: body.date,
            locationLabel: body.venueName,
            sourceFrame: body.fixedExternalId,
            confidence: body.extractionHints?.geminiConfidence,
            reason: pendingDiag,
          });
        }
      }
    } catch (err: unknown) {
      if (err instanceof FlyerIngestDiscardedError) {
        discarded += 1;
        const reason =
          err.detail?.trim() || `baixa confiança (${err.pendingReason})`;
        logFlyerPersistLine(logPrefix, 'DESCARTADO', `${ctx} — ${reason}`);
        appendFlyerPersistItemLog(itemLogs, {
          action: 'DESCARTADO',
          title: body.title,
          date: body.date,
          locationLabel: body.venueName,
          sourceFrame: body.fixedExternalId,
          confidence: body.extractionHints?.geminiConfidence,
          reason,
        });
        continue;
      }
      if (err instanceof FlyerAlreadyRegisteredError) {
        skippedAlreadyRegistered += 1;
        const hint = flyerAlreadyRegisteredStatusHint(err.existingStatus);
        const reason = `${hint} · id=${err.existingEventId}`;
        logFlyerPersistLine(logPrefix, 'DUPLICADO', `${ctx} — ${reason}`);
        appendFlyerPersistItemLog(itemLogs, {
          action: 'DUPLICADO',
          eventId: err.existingEventId,
          title: body.title,
          date: body.date,
          locationLabel: body.venueName,
          sourceFrame: body.fixedExternalId,
          confidence: body.extractionHints?.geminiConfidence,
          reason,
        });
        continue;
      }
      errors += 1;
      const message = err instanceof Error ? err.message : String(err);
      logFlyerPersistLine(logPrefix, 'ERRO', `${ctx} — ${message}`);
      appendFlyerPersistItemLog(itemLogs, {
        action: 'ERRO',
        title: body.title,
        date: body.date,
        locationLabel: body.venueName,
        reason: message,
      });
    }
  }

  logFlyerPersistLine(
    logPrefix,
    'RESUMO',
    `auto_publicado=${autoPublishedCount} pendente=${pendingCreatedCount}` +
      ` atualizado=${updatedPendingDuplicates} pulado_duplicado=${skippedAlreadyRegistered}` +
      ` descartado=${discarded} erro=${errors}`
  );

  return {
    createdIds,
    autoPublishedCount,
    pendingCreatedCount,
    skippedAlreadyRegistered,
    updatedPendingDuplicates,
    discarded,
    errors,
    itemLogs,
  };
}