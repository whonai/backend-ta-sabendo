import { geminiGenerateContent, extractGeminiResponseText } from '../vision/geminiGenerateContent';
import { bufferAsGeminiInlinePart } from '../vision/geminiImagePrepare';
import {
  formatYmdInBahia,
  isValidYmd,
  normalizeHm,
} from '../../utils/eventSchedule';
import { normalizeFlyerIaGeminiCategory } from './flyerIaCategory';
import {
  buildFlyerCaptureVisionPrompt,
  FLYER_CAPTURE_RESPONSE_SCHEMA,
} from './flyerCaptureGeminiSchema';
import { coerceCaptureEventsPayload } from './flyerCaptureEventMap';

export type { GeminiFlyerExtractedFields } from './flyerIaExtractedFields';
import type { GeminiFlyerExtractedFields } from './flyerIaExtractedFields';

function parseFlyerJson(raw: string): Record<string, unknown> {
  const trimmed = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  const data = JSON.parse(trimmed) as Record<string, unknown>;
  if (!data || typeof data !== 'object') {
    throw new Error('Flyer IA: JSON inválido');
  }
  return data;
}

function hasPhysicalVenueHint(data: Record<string, unknown>): boolean {
  const venue = String(data.venueName || '').trim();
  const neighborhood = String(data.neighborhood || '').trim();
  const suggested = String(data.suggestedAddress || '').trim();
  if (neighborhood.length >= 2) return true;
  if (suggested.length >= 4) return true;
  if (venue.length >= 2 && venue !== 'Local a confirmar') return true;
  return false;
}

export function coerceFlyerEventItem(data: Record<string, unknown>): GeminiFlyerExtractedFields {
  const title = String(data.title || '').trim();
  if (title.length < 2) {
    throw new Error('Flyer IA: título não identificado na imagem');
  }

  const artistsRaw = data.artists;
  const artists = Array.isArray(artistsRaw)
    ? artistsRaw.map((a) => String(a).trim()).filter((a) => a.length > 0)
    : [];

  let date = String(data.date || '').trim();
  if (!isValidYmd(date)) {
    date = '';
  }

  let startTime = normalizeHm(String(data.startTime || '20:00'));
  if (!/^\d{2}:\d{2}$/.test(startTime)) {
    startTime = '20:00';
  }

  const state = String(data.state || 'BA')
    .trim()
    .toUpperCase()
    .slice(0, 2);
  const price = String(data.price || '').trim();
  const isFree = Boolean(data.isFree) || /^gr[aá]tis$/i.test(price);

  const physical = hasPhysicalVenueHint(data);
  let isOnline = Boolean(data.isOnline);
  if (physical) {
    isOnline = false;
  }

  return {
    title,
    artists,
    category: normalizeFlyerIaGeminiCategory(String(data.category || 'shows'), {
      title,
    }),
    date,
    startTime,
    venueName: String(data.venueName || '').trim() || (isOnline ? 'Online' : 'Local a confirmar'),
    neighborhood: String(data.neighborhood || '').trim(),
    city: String(data.city || '').trim() || 'Feira de Santana',
    state: state || 'BA',
    suggestedAddress: String(data.suggestedAddress || '').trim(),
    isOnline,
    price: isFree ? 'Gratuito' : price || '',
    isFree,
  };
}

function coerceFlyerEventsPayload(
  data: Record<string, unknown>,
  referenceYmd: string
): GeminiFlyerExtractedFields[] {
  if (Array.isArray(data.eventos) && data.eventos.length > 0) {
    return coerceCaptureEventsPayload(data, referenceYmd);
  }

  const eventsRaw = data.events;
  if (Array.isArray(eventsRaw) && eventsRaw.length > 0) {
    return eventsRaw.map((item) =>
      coerceFlyerEventItem(item as Record<string, unknown>)
    );
  }
  // Compat: resposta antiga em objeto único
  if (data.title) {
    return [coerceFlyerEventItem(data)];
  }
  throw new Error('Flyer IA: nenhum evento identificado na imagem');
}

export async function extractFlyerEventsWithGemini(input: {
  imageBuffer: Buffer;
  mimeType?: string;
  caption?: string;
}): Promise<GeminiFlyerExtractedFields[]> {
  const todayYmd = formatYmdInBahia(new Date());
  const { mimeType, base64 } = await bufferAsGeminiInlinePart(input.imageBuffer, input.mimeType);

  const parts: object[] = [{ text: buildFlyerCaptureVisionPrompt(todayYmd) }];
  const caption = (input.caption || '').trim();
  if (caption) {
    parts.push({
      text: `Texto complementar / legenda (uso secundário):\n${caption.slice(0, 4000)}`,
    });
  }
  parts.push({ inline_data: { mime_type: mimeType, data: base64 } });

  const payload = await geminiGenerateContent(parts, {
    throttleMode: 'interactive',
    generationConfig: {
      temperature: 0.12,
      maxOutputTokens: 4096,
      responseMimeType: 'application/json',
      responseSchema: FLYER_CAPTURE_RESPONSE_SCHEMA as unknown as Record<string, unknown>,
    },
  });

  const raw = extractGeminiResponseText(payload);
  if (!raw) {
    throw new Error('Flyer IA: Gemini não retornou dados');
  }

  return coerceFlyerEventsPayload(parseFlyerJson(raw), todayYmd);
}

/** Mantido para chamadas legadas — retorna o primeiro evento. */
export async function extractFlyerFieldsWithGemini(input: {
  imageBuffer: Buffer;
  mimeType?: string;
  caption?: string;
}): Promise<GeminiFlyerExtractedFields> {
  const events = await extractFlyerEventsWithGemini(input);
  return events[0]!;
}