import { Router } from 'express';
import express from 'express';
import { v4 as uuidv4 } from 'uuid';
import EventModel from '../models/event';
import VenueModel from '../models/venue';
import { toAdminPendingEventListItem } from '../mappers';
import { extractFlyerEventsWithGemini } from '../services/eventExtractor/geminiFlyerFieldExtraction';
import { resolveFlyerIaGeo } from '../services/geo/flyerIaGeocode';
import {
  buildFlyerIaEventsCollectionDoc,
  flyerIaMongoUpsert,
  type FlyerIaPublishInput,
} from '../services/events/flyerIaEventsCollectionDoc';
import { findExactContentDuplicate } from '../utils/eventContentDuplicate';
import {
  DUPLICATE_EVENT_PUBLISH_CODE,
  FLYER_PUBLISH_BATCH_MAX,
  FlyerAlreadyRegisteredError,
  previewFromExistingFlyer,
  summarizeFlyerBatchResults,
  type FlyerBatchItemResult,
} from '../utils/flyerAlreadyRegistered';
import { normalizeEventPayload } from '../services/events/normalizeEventPayload';
import { invalidatePublicEventsListCache } from '../services/events/publicEventsListCache';
import { enrichPrintExtractedEvent } from '../services/events/printImportEnrichment';
import {
  ensureMunicipalityOnRecord,
  resolveMunicipalityCenterById,
} from '../services/geo/municipalityResolver';
import { dayDiffYmd, formatYmdInBahia, isValidYmd } from '../utils/eventSchedule';

const router = Router();

const jsonLarge = express.json({ limit: '25mb' });
const MAX_IMAGES_PER_BATCH = 12;
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;

type ExtractBody = {
  imageBase64?: string;
  mimeType?: string;
  caption?: string;
  externalLink?: string;
};

type BatchExtractBody = ExtractBody & {
  images?: { imageBase64: string; mimeType?: string }[];
};

function parseImageFromRaw(rawInput: string, mimeTypeFallback?: string): {
  buffer: Buffer;
  mimeType?: string;
} {
  const raw = rawInput.trim();
  if (!raw) {
    throw new Error('Envie imageBase64 (data URL ou base64 puro)');
  }

  const dataUrl = raw.match(/^data:([^;]+);base64,(.+)$/i);
  if (dataUrl) {
    return { buffer: Buffer.from(dataUrl[2]!, 'base64'), mimeType: dataUrl[1] };
  }

  return { buffer: Buffer.from(raw, 'base64'), mimeType: mimeTypeFallback };
}

export type FlyerIaExtractGeoJson = {
  lat: number | null;
  lng: number | null;
  geoPrecision: string | null;
  citySlug: string | null;
  location: { type: 'Point'; coordinates: [number, number] } | null;
  resolvedAddress: string;
  found: boolean;
};

function mapEnrichedGeoToJson(geo: Awaited<ReturnType<typeof enrichPrintExtractedEvent>>['geo']): FlyerIaExtractGeoJson {
  const found = geo.found;
  if (!found) {
    return {
      lat: null,
      lng: null,
      geoPrecision: null,
      citySlug: null,
      location: null,
      resolvedAddress: geo.resolvedAddress,
      found: false,
    };
  }
  return {
    lat: geo.lat,
    lng: geo.lng,
    geoPrecision: geo.geoPrecision,
    citySlug: geo.citySlug,
    location: geo.location,
    resolvedAddress: geo.resolvedAddress,
    found: true,
  };
}

async function buildExtractRowsForImage(
  buffer: Buffer,
  mimeType: string | undefined,
  caption: string | undefined,
  externalLink: string
) {
  if (buffer.length < 64) {
    throw new Error('Imagem inválida ou vazia');
  }
  if (buffer.length > MAX_IMAGE_BYTES) {
    throw new Error('Imagem muito grande (máx. ~12 MB)');
  }

  const extractedList = await extractFlyerEventsWithGemini({
    imageBuffer: buffer,
    mimeType,
    caption,
  });

  const events: {
    extracted: (typeof extractedList)[0] & { externalLink: string };
    geo: FlyerIaExtractGeoJson;
    venueId?: string;
    address: string;
    incompleteFields: string[];
    inferredFields: string[];
  }[] = [];

  for (const extracted of extractedList) {
    const enriched = await enrichPrintExtractedEvent(extracted);
    events.push({
      extracted: { ...enriched.extracted, externalLink },
      geo: mapEnrichedGeoToJson(enriched.geo),
      venueId: enriched.venueId,
      address: enriched.address,
      incompleteFields: enriched.incompleteFields,
      inferredFields: enriched.inferredFields,
    });
  }

  return events;
}

function formatFlyerExtractError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : 'Falha na extração do flyer';
  const lower = raw.toLowerCase();
  const jsonSyntaxNoise =
    lower.includes('expected double-quoted property name') ||
    lower.includes('unexpected token') ||
    lower.includes('json.parse') ||
    (lower.includes('position') && lower.includes('line') && lower.includes('column'));
  const message =
    lower.includes('fetch failed') || lower.includes('falha de rede')
      ? 'Não foi possível contactar o serviço de IA (rede). Aguarde ~1 minuto e tente de novo.'
      : lower.includes('gemini não configurado')
        ? raw
        : jsonSyntaxNoise
          ? 'Não conseguimos interpretar a programação deste print. Tente recortar a imagem ou dividir em partes menores.'
          : lower.includes('não foi possível ler a programação')
            ? 'Não conseguimos interpretar a programação deste print. Tente recortar a imagem ou dividir em partes menores.'
          : raw.startsWith('flyer ia:')
            ? raw.replace(/^flyer ia:\s*/i, '')
            : raw;
  const status =
    lower.includes('http 429') ? 429 : lower.includes('gemini não configurado') ? 503 : 502;
  return { status, message };
}

type FlyerPersistOutcome = {
  row: Record<string, unknown>;
  httpStatus: 200 | 201;
  reusedPendingDuplicate?: boolean;
  persistMessage?: string;
};

type FlyerPersistBody = FlyerIaPublishInput & {
  lat?: number | null;
  lng?: number | null;
  venueId?: string;
  incompleteFields?: string[];
  publishNow?: boolean;
};

async function prepareFlyerPersistDoc(body: FlyerPersistBody): Promise<{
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
    lat != null &&
    lng != null &&
    Number.isFinite(lat) &&
    Number.isFinite(lng);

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
  const incompleteFields = [...new Set([...(body.incompleteFields ?? []), ...(dateInPast ? ['date'] : [])])];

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

  const externalId = uuidv4();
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

async function findFlyerRegistrationMatch(doc: Record<string, unknown>): Promise<{
  existingEventId: string;
  existingStatus: string;
  existing: Record<string, unknown>;
} | null> {
  const dup = await findExactContentDuplicate({ candidate: doc });
  if (!dup.isDuplicate || !dup.existingEventId) return null;
  const existingRaw = await EventModel.findOne({ id: dup.existingEventId }).lean();
  const existing = (existingRaw || {}) as Record<string, unknown>;
  return {
    existingEventId: dup.existingEventId,
    existingStatus: String(existing.status || ''),
    existing,
  };
}

async function persistFlyerAsPending(body: FlyerPersistBody): Promise<FlyerPersistOutcome> {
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
      const normalized = normalizeEventPayload(mergedDoc, { preserveCuratorialStatus: false });
      if (!body.publishNow) {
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
      };
    }

    throw new FlyerAlreadyRegisteredError(existingStatus, match.existingEventId);
  }

  const normalized = normalizeEventPayload(doc, { preserveCuratorialStatus: false });
  if (!body.publishNow) {
    normalized.status = 'pending';
  }
  const upsert = flyerIaMongoUpsert(normalized);
  await EventModel.findOneAndUpdate({ id: doc.id }, upsert, { upsert: true });
  invalidatePublicEventsListCache();
  const saved = await EventModel.findOne({ id: doc.id }).lean();
  return {
    row: (saved || normalized) as Record<string, unknown>,
    httpStatus: 201,
  };
}

async function previewOneFlyerRegistration(
  body: FlyerPersistBody,
  index: number
): Promise<ReturnType<typeof previewFromExistingFlyer>> {
  try {
    const { doc } = await prepareFlyerPersistDoc({ ...body, publishNow: false });
    const match = await findFlyerRegistrationMatch(doc);
    return previewFromExistingFlyer(
      index,
      match
        ? { existingEventId: match.existingEventId, existingStatus: match.existingStatus }
        : null
    );
  } catch (err: unknown) {
    return {
      index,
      alreadyRegistered: false,
      inReviewQueue: false,
      message: err instanceof Error ? err.message : 'Não foi possível conferir este item',
    };
  }
}

function readFlyerEventsBody(body: unknown): { events: unknown[] } | { error: string } {
  const raw = (body as { events?: unknown } | null)?.events;
  if (!Array.isArray(raw) || raw.length === 0) {
    return { error: 'Envie events[] com ao menos um item' };
  }
  if (raw.length > FLYER_PUBLISH_BATCH_MAX) {
    return { error: `Máximo de ${FLYER_PUBLISH_BATCH_MAX} eventos por lote` };
  }
  return { events: raw };
}

router.post('/events/extract-flyer', jsonLarge, async (req, res) => {
  try {
    const body = req.body as ExtractBody;
    const { buffer, mimeType } = parseImageFromRaw(body.imageBase64 || '', body.mimeType);
    const captionParts = [(body.caption || '').trim()];
    if (body.externalLink?.trim()) {
      captionParts.push(`Link informado: ${body.externalLink.trim()}`);
    }
    const caption = captionParts.filter(Boolean).join('\n') || undefined;
    const externalLink = body.externalLink?.trim() || '';

    const events = await buildExtractRowsForImage(buffer, mimeType, caption, externalLink);
    const first = events[0];
    if (!first) {
      return res.status(422).json({ message: 'Nenhum evento identificado na imagem' });
    }

    res.json({
      events,
      extracted: first.extracted,
      geo: first.geo,
    });
  } catch (err: unknown) {
    if (err instanceof Error && err.message.includes('muito grande')) {
      return res.status(400).json({ message: err.message });
    }
    const { status, message } = formatFlyerExtractError(err);
    res.status(status).json({ message, code: 'flyer_extract_failed' });
  }
});

router.post('/events/extract-from-images', jsonLarge, async (req, res) => {
  try {
    const body = req.body as BatchExtractBody;
    const externalLink = body.externalLink?.trim() || '';
    const captionParts = [(body.caption || '').trim()];
    if (externalLink) captionParts.push(`Link informado: ${externalLink}`);
    const caption = captionParts.filter(Boolean).join('\n') || undefined;

    const images: { buffer: Buffer; mimeType?: string }[] = [];
    if (Array.isArray(body.images) && body.images.length > 0) {
      for (const item of body.images.slice(0, MAX_IMAGES_PER_BATCH)) {
        images.push(parseImageFromRaw(item.imageBase64, item.mimeType));
      }
    } else if (body.imageBase64?.trim()) {
      images.push(parseImageFromRaw(body.imageBase64, body.mimeType));
    } else {
      return res.status(400).json({ message: 'Envie images[] ou imageBase64' });
    }

    const batches: {
      imageIndex: number;
      events: Awaited<ReturnType<typeof buildExtractRowsForImage>>;
    }[] = [];

    for (let i = 0; i < images.length; i += 1) {
      const img = images[i]!;
      const events = await buildExtractRowsForImage(
        img.buffer,
        img.mimeType,
        caption,
        externalLink
      );
      batches.push({ imageIndex: i, events });
    }

    const flat = batches.flatMap((b) => b.events);
    const first = flat[0];
    res.json({
      batches,
      events: flat,
      extracted: first?.extracted,
      geo: first?.geo,
    });
  } catch (err: unknown) {
    if (err instanceof Error && (err.message.includes('muito grande') || err.message.includes('inválida'))) {
      return res.status(400).json({ message: err.message });
    }
    const { status, message } = formatFlyerExtractError(err);
    res.status(status).json({ message, code: 'flyer_extract_failed' });
  }
});

router.post('/events/publish-flyer', jsonLarge, async (req, res) => {
  try {
    const body = req.body as FlyerIaPublishInput & {
      lat?: number | null;
      lng?: number | null;
      venueId?: string;
      incompleteFields?: string[];
    };
    const outcome = await persistFlyerAsPending({ ...body, publishNow: false });
    res.status(outcome.httpStatus).json({
      ...toAdminPendingEventListItem(outcome.row),
      ...(outcome.reusedPendingDuplicate ? { reusedPendingDuplicate: true } : {}),
      ...(outcome.persistMessage ? { persistMessage: outcome.persistMessage } : {}),
    });
  } catch (err: unknown) {
    if (err instanceof FlyerAlreadyRegisteredError || (err as { code?: string }).code === DUPLICATE_EVENT_PUBLISH_CODE) {
      const tagged = err as FlyerAlreadyRegisteredError;
      return res.status(409).json({
        code: DUPLICATE_EVENT_PUBLISH_CODE,
        message: err instanceof Error ? err.message : 'Duplicado',
        existingEventId: tagged.existingEventId,
        existingStatus: tagged.existingStatus,
      });
    }
    const message = err instanceof Error ? err.message : 'Falha ao salvar na fila';
    res.status(500).json({ message, code: 'flyer_pending_failed' });
  }
});

router.post('/events/check-flyer-duplicates', jsonLarge, async (req, res) => {
  const parsed = readFlyerEventsBody(req.body);
  if ('error' in parsed) {
    return res.status(400).json({ message: parsed.error });
  }

  const items = [];
  for (let index = 0; index < parsed.events.length; index += 1) {
    const item = parsed.events[index] as FlyerPersistBody;
    items.push(await previewOneFlyerRegistration(item, index));
  }
  res.json({ items });
});

router.post('/events/publish-flyer-batch', jsonLarge, async (req, res) => {
  try {
    const parsed = readFlyerEventsBody(req.body);
    if ('error' in parsed) {
      return res.status(400).json({ message: parsed.error });
    }

    const saved: (ReturnType<typeof toAdminPendingEventListItem> & {
      reusedPendingDuplicate?: boolean;
      persistMessage?: string;
    })[] = [];
    const results: (FlyerBatchItemResult & { id?: string })[] = [];
    let reusedCount = 0;

    for (let index = 0; index < parsed.events.length; index += 1) {
      const item = parsed.events[index];
      try {
        const outcome = await persistFlyerAsPending({
          ...(item as FlyerPersistBody),
          publishNow: false,
        });
        if (outcome.reusedPendingDuplicate) reusedCount += 1;
        const row = {
          ...toAdminPendingEventListItem(outcome.row),
          ...(outcome.reusedPendingDuplicate ? { reusedPendingDuplicate: true } : {}),
          ...(outcome.persistMessage ? { persistMessage: outcome.persistMessage } : {}),
        };
        saved.push(row);
        results.push({
          index,
          outcome: 'saved',
          id: row.id,
          reusedPendingDuplicate: outcome.reusedPendingDuplicate,
          message: outcome.persistMessage,
        });
      } catch (err: unknown) {
        if (
          err instanceof FlyerAlreadyRegisteredError ||
          (err as { code?: string }).code === DUPLICATE_EVENT_PUBLISH_CODE
        ) {
          const tagged = err as FlyerAlreadyRegisteredError;
          results.push({
            index,
            outcome: 'already_registered',
            existingEventId: tagged.existingEventId,
            existingStatus: tagged.existingStatus,
            message: err instanceof Error ? err.message : 'Mesmo conteúdo já cadastrado.',
          });
          continue;
        }
        results.push({
          index,
          outcome: 'failed',
          message: err instanceof Error ? err.message : 'Falha ao salvar item',
        });
      }
    }

    const summary = summarizeFlyerBatchResults(results);
    res.status(200).json({
      items: saved,
      count: saved.length,
      reusedPendingDuplicates: reusedCount,
      results,
      summary,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Falha ao salvar lote';
    res.status(500).json({ message, code: 'flyer_pending_batch_failed' });
  }
});

export default router;