import { Router } from 'express';
import express from 'express';
import { v4 as uuidv4 } from 'uuid';
import EventModel from '../models/event';
import { toAppEvent } from '../mappers';
import { extractFlyerEventsWithGemini } from '../services/eventExtractor/geminiFlyerFieldExtraction';
import { buildFlyerIaGeoPreview, resolveFlyerIaGeo } from '../services/geo/flyerIaGeocode';
import {
  buildFlyerIaEventsCollectionDoc,
  flyerIaMongoUpsert,
  type FlyerIaPublishInput,
} from '../services/events/flyerIaEventsCollectionDoc';
import { notifyOnPublishTransition } from '../services/eventPublish';
import { findExactContentDuplicate } from '../utils/eventContentDuplicate';
import { normalizeEventPayload } from '../services/events/normalizeEventPayload';
import { invalidatePublicEventsListCache } from '../services/events/publicEventsListCache';

const router = Router();

const jsonLarge = express.json({ limit: '15mb' });

type ExtractBody = {
  imageBase64?: string;
  mimeType?: string;
  caption?: string;
  externalLink?: string;
};

function parseImageFromBody(body: ExtractBody): { buffer: Buffer; mimeType?: string } {
  const raw = (body.imageBase64 || '').trim();
  if (!raw) {
    throw new Error('Envie imageBase64 (data URL ou base64 puro)');
  }

  const dataUrl = raw.match(/^data:([^;]+);base64,(.+)$/i);
  if (dataUrl) {
    const mimeType = dataUrl[1];
    const b64 = dataUrl[2]!;
    return { buffer: Buffer.from(b64, 'base64'), mimeType };
  }

  return { buffer: Buffer.from(raw, 'base64'), mimeType: body.mimeType };
}

type FlyerIaExtractGeoJson =
  | {
      lat: number;
      lng: number;
      geoPrecision: string;
      citySlug: string;
      location: { type: 'Point'; coordinates: [number, number] };
      resolvedAddress: string;
      found: true;
    }
  | {
      lat: null;
      lng: null;
      geoPrecision: null;
      citySlug: null;
      location: null;
      resolvedAddress: string;
      found: false;
    };

function geoToJson(geo: Awaited<ReturnType<typeof resolveFlyerIaGeo>>): FlyerIaExtractGeoJson {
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

router.post('/events/extract-flyer', jsonLarge, async (req, res) => {
  try {
    const body = req.body as ExtractBody;
    const { buffer, mimeType } = parseImageFromBody(body);
    if (buffer.length < 64) {
      return res.status(400).json({ message: 'Imagem inválida ou vazia' });
    }
    if (buffer.length > 12 * 1024 * 1024) {
      return res.status(400).json({ message: 'Imagem muito grande (máx. ~12 MB)' });
    }

    const captionParts = [(body.caption || '').trim()];
    if (body.externalLink?.trim()) {
      captionParts.push(`Link informado: ${body.externalLink.trim()}`);
    }
    const caption = captionParts.filter(Boolean).join('\n');
    const externalLink = body.externalLink?.trim() || '';

    const extractedList = await extractFlyerEventsWithGemini({
      imageBuffer: buffer,
      mimeType,
      caption: caption || undefined,
    });

    const events: {
      extracted: (typeof extractedList)[0] & { externalLink: string };
      geo: FlyerIaExtractGeoJson;
    }[] = [];

    for (const extracted of extractedList) {
      let geoPayload: FlyerIaExtractGeoJson;
      if (extracted.isOnline) {
        geoPayload = {
          lat: null,
          lng: null,
          geoPrecision: null,
          citySlug: null,
          location: null,
          resolvedAddress: 'Evento online',
          found: false,
        };
      } else {
        const geo = buildFlyerIaGeoPreview({
          suggestedAddress: extracted.suggestedAddress,
          venueName: extracted.venueName,
          neighborhood: extracted.neighborhood,
          city: extracted.city,
          state: extracted.state,
        });
        geoPayload = geoToJson(geo);
      }

      events.push({
        extracted: { ...extracted, externalLink },
        geo: geoPayload,
      });
    }

    const first = events[0]!;

    res.json({
      events,
      extracted: first.extracted,
      geo: first.geo,
    });
  } catch (err: unknown) {
    const raw = err instanceof Error ? err.message : 'Falha na extração do flyer';
    const lower = raw.toLowerCase();
    const message =
      lower.includes('fetch failed') || lower.includes('falha de rede')
        ? 'Não foi possível contactar o serviço de IA (rede). Aguarde ~1 minuto e tente de novo.'
        : lower.includes('gemini não configurado')
          ? raw
          : raw.startsWith('flyer ia:')
            ? raw.replace(/^flyer ia:\s*/i, '')
            : raw;
    const status =
      lower.includes('http 429') ? 429 : lower.includes('gemini não configurado') ? 503 : 502;
    res.status(status).json({ message, code: 'flyer_extract_failed' });
  }
});

router.post('/events/publish-flyer', async (req, res) => {
  try {
    const body = req.body as FlyerIaPublishInput & { lat?: number; lng?: number };
    const title = (body.title || '').trim();
    if (title.length < 2) {
      return res.status(400).json({ message: 'Título obrigatório' });
    }

    let lat = body.lat;
    let lng = body.lng;
    let geoPrecision = body.geoPrecision;
    let address = body.address?.trim();

    const confidentPin =
      body.geoPrecision === 'exact' ||
      body.geoPrecision === 'approximate' ||
      body.geoPrecision === 'neighborhood';

    const needsGeo =
      !body.isOnline &&
      (!confidentPin ||
        lat == null ||
        lng == null ||
        !Number.isFinite(lat) ||
        !Number.isFinite(lng));

    if (needsGeo) {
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

    const externalId = uuidv4();
    const doc = buildFlyerIaEventsCollectionDoc(
      {
        ...body,
        title,
        lat: lat ?? null,
        lng: lng ?? null,
        geoPrecision,
        address,
      },
      externalId
    );

    const dup = await findExactContentDuplicate({ candidate: doc });
    if (dup.isDuplicate) {
      return res.status(409).json({
        code: 'duplicate_event_publish',
        message: 'Já existe evento com o mesmo conteúdo publicado ou na fila.',
        existingEventId: dup.existingEventId,
      });
    }

    doc.status = 'published';
    const normalized = normalizeEventPayload(doc, { preserveCuratorialStatus: false });
    const upsert = flyerIaMongoUpsert(normalized);
    await EventModel.findOneAndUpdate({ id: doc.id }, upsert, { upsert: true });
    invalidatePublicEventsListCache();
    const saved = await EventModel.findOne({ id: doc.id }).lean();
    notifyOnPublishTransition(undefined, saved as Record<string, unknown>);

    res.status(201).json({
      ...toAppEvent((saved || doc) as Record<string, unknown>),
      status: 'published',
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Falha ao publicar flyer';
    res.status(500).json({ message, code: 'flyer_publish_failed' });
  }
});

export default router;