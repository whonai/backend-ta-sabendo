import { v4 as uuidv4 } from 'uuid';
import EventModel from '../../models/event';
import VenueModel from '../../models/venue';
import { resolveFlyerIaGeo } from '../geo/flyerIaGeocode';
import {
  buildFlyerIaEventsCollectionDoc,
  flyerIaMongoUpsert,
  type FlyerIaPublishInput,
} from './flyerIaEventsCollectionDoc';
import { findExactContentDuplicate } from '../../utils/eventContentDuplicate';
import { FlyerAlreadyRegisteredError } from '../../utils/flyerAlreadyRegistered';
import { normalizeEventPayload } from './normalizeEventPayload';
import { invalidatePublicEventsListCache } from './publicEventsListCache';
import {
  ensureMunicipalityOnRecord,
  resolveMunicipalityCenterById,
} from '../geo/municipalityResolver';
import type { GeoPrecision } from '../geo/ingestGeoValidation';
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
  type FlyerExtractionHints,
  type FlyerPendingReason,
} from './flyerIaAutoPublishPolicy';

const FLYER_REGISTRATION_LOOKUP_PROJECTION = { imageUrl: 0 } as const;

export type FlyerPersistOutcome = {
  row: Record<string, unknown>;
  httpStatus: 200 | 201;
  reusedPendingDuplicate?: boolean;
  persistMessage?: string;
  autoPublished?: boolean;
  pendingReason?: FlyerPendingReason;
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
  applyFlyerAutoPublishDecisionToDoc(doc, decision);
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

  if (!body.isOnline && !hasFinitePin) {
    const geo = await resolveFlyerIaGeo({
      suggestedAddress: body.suggestedAddress,
      venueName: body.venueName,
      neighborhood: body.neighborhood,
      city: body.city,
      state: body.state,
    });
    lat = geo.lat;
    lng = geo.lng;
    geoPrecision = geo.geoPrecision;
    if (!address) address = geo.resolvedAddress;
  }

  if (body.venueId) {
    const venue = await VenueModel.findOne({ id: body.venueId }).lean();
    if (venue) {
      const v = venue as Record<string, unknown>;
      if (!address) address = String(v.address || '');
      if (!body.neighborhood) body.neighborhood = String(v.neighborhood || '');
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
      address,
      incompleteFields,
      municipalityIbgeId: municipalityIbgeId || undefined,
      municipalityName: municipalityName || undefined,
      municipalityUf: municipalityUf || undefined,
      status: body.publishNow ? 'published' : 'pending',
      source: body.source || 'flyer_ia',
    },
    externalId
  );

  const venueDoc = body.venueId
    ? ((await VenueModel.findOne({ id: body.venueId }).lean()) as Record<string, unknown> | null)
    : null;
  ensureMunicipalityOnRecord(doc, venueDoc);
  return { doc, venueDoc };
}

export async function findFlyerRegistrationMatch(doc: Record<string, unknown>): Promise<{
  existingEventId: string;
  existingStatus: string;
  existing: Record<string, unknown>;
} | null> {
  const dup = await findExactContentDuplicate({ candidate: doc });
  if (!dup.isDuplicate || !dup.existingEventId) return null;
  const existingRaw = await EventModel.findOne({ id: dup.existingEventId })
    .select(FLYER_REGISTRATION_LOOKUP_PROJECTION)
    .lean();
  const existing = (existingRaw || {}) as Record<string, unknown>;
  return {
    existingEventId: dup.existingEventId,
    existingStatus: String(existing.status || ''),
    existing,
  };
}

export async function persistFlyerAsPending(body: FlyerPersistBody): Promise<FlyerPersistOutcome> {
  const { doc, venueDoc } = await prepareFlyerPersistDoc(body);
  const match = await findFlyerRegistrationMatch(doc);

  if (match) {
    const existing = match.existing;
    const existingStatus = match.existingStatus;

    if (existingStatus === 'pending') {
      const mergedId = String(existing.id || match.existingEventId);
      const mergedDoc: Record<string, unknown> = {
        ...doc,
        id: mergedId,
        externalId: existing.externalId ?? doc.externalId,
        createdAt: existing.createdAt ?? doc.createdAt,
        updatedAt: new Date().toISOString(),
        status: body.publishNow ? 'published' : 'pending',
      };
      ensureMunicipalityOnRecord(mergedDoc, venueDoc);
      const publishMeta = applyIngestPublishPolicy(body, mergedDoc);
      const normalized = normalizeEventPayload(mergedDoc, { preserveCuratorialStatus: false });
      if (!body.publishNow && !publishMeta.autoPublished) {
        normalized.status = 'pending';
      }
      const upsert = flyerIaMongoUpsert(normalized);
      await EventModel.findOneAndUpdate({ id: mergedId }, upsert);
      invalidatePublicEventsListCache();
      const saved = await EventModel.findOne({ id: mergedId }).lean();
      return {
        row: (saved || normalized) as Record<string, unknown>,
        httpStatus: 200,
        reusedPendingDuplicate: true,
        persistMessage:
          'Este evento já estava na fila de revisão — o card existente foi atualizado (sem duplicata).',
        autoPublished: publishMeta.autoPublished,
        pendingReason: publishMeta.pendingReason,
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
  await EventModel.findOneAndUpdate({ id: doc.id }, upsert, { upsert: true });
  invalidatePublicEventsListCache();
  const saved = await EventModel.findOne({ id: doc.id }).lean();
  return {
    row: (saved || normalized) as Record<string, unknown>,
    httpStatus: 201,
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
    },
  };
}

/** Salva item a item; duplicatas publicadas são ignoradas (log), sem abortar o lote. */
export async function persistFlyerRowsSkippingDuplicates(
  bodies: FlyerPersistBody[],
  logPrefix = '[FlyerPipeline]'
): Promise<FlyerBatchPersistResult> {
  const createdIds: string[] = [];
  let autoPublishedCount = 0;
  let pendingCreatedCount = 0;
  let skippedAlreadyRegistered = 0;
  let updatedPendingDuplicates = 0;
  let discarded = 0;
  let errors = 0;
  const itemLogs: FlyerPersistItemLog[] = [];

  for (let index = 0; index < bodies.length; index += 1) {
    const body = bodies[index]!;
    const ctx = flyerEventLogContext(body);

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
        const statusNote = outcome.autoPublished ? 'publicado (auto)' : 'pending existente';
        logFlyerPersistLine(logPrefix, 'ATUALIZADO', `${ctx} — id=${id} (${statusNote})`);
        appendFlyerPersistItemLog(itemLogs, {
          action: 'ATUALIZADO',
          eventId: id,
          title: body.title,
          date: body.date,
          locationLabel: body.venueName,
          reason: outcome.autoPublished
            ? 'alta confiança — pending existente atualizado e publicado'
            : outcome.pendingReason,
        });
        if (outcome.autoPublished) autoPublishedCount += 1;
      } else if (id) {
        if (outcome.autoPublished) {
          autoPublishedCount += 1;
          logFlyerPersistLine(
            logPrefix,
            'AUTO_PUBLICADO',
            `${ctx} — id=${id} · critério=alta_confiança`
          );
          appendFlyerPersistItemLog(itemLogs, {
            action: 'AUTO_PUBLICADO',
            eventId: id,
            title: body.title,
            date: body.date,
            locationLabel: body.venueName,
            reason: 'alta confiança',
          });
        } else {
          pendingCreatedCount += 1;
          const pendingReason = outcome.pendingReason || 'incomplete_fields';
          logFlyerPersistLine(
            logPrefix,
            'PENDENTE',
            `${ctx} — id=${id} · motivo=${pendingReason}`
          );
          appendFlyerPersistItemLog(itemLogs, {
            action: 'PENDENTE',
            eventId: id,
            title: body.title,
            date: body.date,
            locationLabel: body.venueName,
            reason: pendingReason,
          });
        }
      }
    } catch (err: unknown) {
      if (err instanceof FlyerAlreadyRegisteredError) {
        skippedAlreadyRegistered += 1;
        const hint = flyerAlreadyRegisteredStatusHint(err.existingStatus);
        const reason = `${hint} · id=${err.existingEventId}`;
        logFlyerPersistLine(logPrefix, 'PULADO_DUPLICADO', `${ctx} — ${reason}`);
        appendFlyerPersistItemLog(itemLogs, {
          action: 'PULADO_DUPLICADO',
          eventId: err.existingEventId,
          title: body.title,
          date: body.date,
          locationLabel: body.venueName,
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