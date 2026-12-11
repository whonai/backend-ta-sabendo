import { Router } from 'express';
import express from 'express';
import { toAdminPendingEventListItem } from '../mappers';
import {
  extractAndEnrichFlyerRowsFromImage,
  formatFlyerExtractError,
  type FlyerIaExtractGeoJson,
} from '../services/events/flyerIaImageExtractService';
import { FLYER_IMAGE_MAX_BYTES } from '../services/events/flyerImageDataUrl';
import {
  persistFlyerAsPending,
  prepareFlyerPersistDoc,
  findFlyerRegistrationMatch,
  type FlyerPersistBody,
} from '../services/events/flyerIaPersistService';
import type { FlyerIaPublishInput } from '../services/events/flyerIaEventsCollectionDoc';
import {
  DUPLICATE_EVENT_PUBLISH_CODE,
  FLYER_PUBLISH_BATCH_MAX,
  FlyerAlreadyRegisteredError,
  previewFromExistingFlyer,
  summarizeFlyerBatchResults,
  type FlyerBatchItemResult,
} from '../utils/flyerAlreadyRegistered';

const router = Router();

const jsonLarge = express.json({ limit: '25mb' });
const MAX_IMAGES_PER_BATCH = 12;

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

export type { FlyerIaExtractGeoJson };

async function buildExtractRowsForImage(
  buffer: Buffer,
  mimeType: string | undefined,
  caption: string | undefined,
  externalLink: string
) {
  if (buffer.length > FLYER_IMAGE_MAX_BYTES) {
    throw new Error('Imagem muito grande (máx. ~12 MB)');
  }
  return extractAndEnrichFlyerRowsFromImage(buffer, mimeType, caption, externalLink);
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

    for (let imageIndex = 0; imageIndex < images.length; imageIndex += 1) {
      const { buffer, mimeType } = images[imageIndex]!;
      const events = await buildExtractRowsForImage(buffer, mimeType, caption, externalLink);
      batches.push({ imageIndex, events });
    }

    const flat = batches.flatMap((b) =>
      b.events.map((ev) => ({ ...ev, imageIndex: b.imageIndex }))
    );

    if (flat.length === 0) {
      return res.status(422).json({ message: 'Nenhum evento identificado nas imagens' });
    }

    res.json({
      events: flat,
      batches,
      extracted: flat[0]?.extracted,
      geo: flat[0]?.geo,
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