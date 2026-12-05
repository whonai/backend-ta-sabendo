import { Router } from 'express';
import express from 'express';
import { v4 as uuidv4 } from 'uuid';
import EventModel from '../models/event';
import { toAppEvent } from '../mappers';
import { extractFlyerFieldsWithGemini } from '../services/eventExtractor/geminiFlyerFieldExtraction';
import { resolveFlyerIaGeo } from '../services/geo/flyerIaGeocode';
import {
  buildFlyerIaEventsCollectionDoc,
  flyerIaMongoUpsert,
  type FlyerIaPublishInput,
} from '../services/events/flyerIaEventsCollectionDoc';
import { notifyOnPublishTransition } from '../services/eventPublish';
import { findExactContentDuplicate } from '../utils/eventContentDuplicate';

const router = Router();

const jsonLarge = express.json({ limit: '14mb' });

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

    const extracted = await extractFlyerFieldsWithGemini({
      imageBuffer: buffer,
      mimeType,
      caption: caption || undefined,
    });

    const geo = await resolveFlyerIaGeo({
      venueName: extracted.venueName,
      neighborhood: extracted.neighborhood,
      city: extracted.city,
      state: extracted.state,
    });

    res.json({
      extracted: {
        ...extracted,
        externalLink: body.externalLink?.trim() || '',
      },
      geo: geo
        ? {
            lat: geo.lat,
            lng: geo.lng,
            geoPrecision: geo.geoPrecision,
            citySlug: geo.citySlug,
            location: geo.location,
            found: true,
          }
        : {
            lat: null,
            lng: null,
            geoPrecision: null,
            citySlug: null,
            location: null,
            found: false,
          },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Falha na extração do flyer';
    const lower = message.toLowerCase();
    const status =
      lower.includes('gemini') && lower.includes('http 429') ? 429 : 502;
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

    if (
      (lat == null || lng == null || !Number.isFinite(lat) || !Number.isFinite(lng)) &&
      body.venueName
    ) {
      const geo = await resolveFlyerIaGeo({
        venueName: body.venueName,
        neighborhood: body.neighborhood,
        city: body.city,
        state: body.state,
      });
      if (geo) {
        lat = geo.lat;
        lng = geo.lng;
        geoPrecision = geo.geoPrecision;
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
      },
      externalId
    );

    if (String(doc.status) !== 'published') {
      return res.status(400).json({
        message:
          'Coordenadas não encontradas. Ajuste local/cidade ou lat/lng antes de publicar.',
        code: 'flyer_missing_geo',
      });
    }

    const dup = await findExactContentDuplicate({ candidate: doc });
    if (dup.isDuplicate) {
      return res.status(409).json({
        code: 'duplicate_event_publish',
        message: 'Já existe evento com o mesmo conteúdo publicado ou na fila.',
        existingEventId: dup.existingEventId,
      });
    }

    doc.status = 'published';
    const upsert = flyerIaMongoUpsert(doc);
    await EventModel.findOneAndUpdate({ id: doc.id }, upsert, { upsert: true });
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