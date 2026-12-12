import { geminiGenerateContent, extractGeminiResponseText } from '../vision/geminiGenerateContent';
import { bufferAsGeminiInlinePart } from '../vision/geminiImagePrepare';
import {
  formatYmdInBahia,
  isValidYmd,
  normalizeHm,
} from '../../utils/eventSchedule';
import { normalizeFlyerIaGeminiCategory } from './flyerIaCategory';
import {
  mapGeminiConfiancaExtracao,
  normalizeFlyerReviewReason,
} from './flyerIaGeminiConfidence';
import {
  buildFlyerCaptureVisionPrompt,
  FLYER_CAPTURE_RESPONSE_SCHEMA,
} from './flyerCaptureGeminiSchema';
import { coerceCaptureEventsPayload } from './flyerCaptureEventMap';
import {
  isFlyerGeminiJsonParseFailure,
  parseFlyerGeminiJsonPayload,
} from './flyerGeminiJsonParse';
import { consolidateSameSessionFlyerEvents } from './flyerConsolidateSameSession';
import { resolveFlyerDisplayTitle } from './flyerResolveDisplayTitle';
import { propagateFlyerSessionDates } from './flyerSessionDatePropagation';
import { partitionFlyerExtractRows } from './flyerGenericNoticeFilter';

export type { GeminiFlyerExtractedFields } from './flyerIaExtractedFields';
import type { GeminiFlyerExtractedFields } from './flyerIaExtractedFields';

/** Alinhado ao default de geminiGenerateContent e limite típico dos modelos vision. */
const FLYER_GEMINI_MAX_OUTPUT_TOKENS = 8192;

const FLYER_SEQUENCE_FRAMES_SUFFIX = `

SEQUÊNCIA DE QUADROS:
- As imagens seguintes são quadros diferentes do MESMO post/reel, em ordem cronológica.
- Se o primeiro quadro tiver data (DD/MM ou dia da semana) e quadros seguintes listarem apenas atrações/horários do MESMO dia, repita a mesma data para todos os eventos desse dia.
- Não duplique o mesmo evento em quadros repetidos; extraia o conjunto consolidado.`;

const FLYER_JSON_RETRY_PROMPT_SUFFIX = `

RETRY — resposta anterior falhou no parse JSON:
- JSON compacto e válido acima de tudo.
- Strings curtas (máx. ~80 caracteres em atracao, titulo_evento, local_nome).
- Escape aspas internas com \\".
- Sem vírgula trailing; feche todos os arrays e objetos.`;

function hasPhysicalVenueHint(data: Record<string, unknown>): boolean {
  const venue = String(data.venueName || '').trim();
  const neighborhood = String(data.neighborhood || '').trim();
  const suggested = String(data.suggestedAddress || '').trim();
  if (neighborhood.length >= 2) return true;
  if (suggested.length >= 4) return true;
  if (venue.length >= 2 && venue !== 'Local a confirmar') return true;
  return false;
}

export function coerceFlyerEventItem(
  data: Record<string, unknown>,
  options?: { captionHint?: string }
): GeminiFlyerExtractedFields | null {
  const artistsRaw = data.artists;
  const artists = Array.isArray(artistsRaw)
    ? artistsRaw.map((a) => String(a).trim()).filter((a) => a.length > 0)
    : [];
  const firstArtist = artists[0] ?? '';

  const titleResolved = resolveFlyerDisplayTitle({
    tituloEvento: data.title != null ? String(data.title) : null,
    atracao: firstArtist,
    atracoes: artists.length > 0 ? artists : undefined,
    localNome: data.venueName != null ? String(data.venueName) : null,
    dataDiaMes: isValidYmd(String(data.date || '').trim()) ? String(data.date) : null,
    horarioInicio: data.startTime != null ? String(data.startTime) : null,
    captionHint: options?.captionHint,
  });
  if (titleResolved.title.length < 2) {
    return null;
  }
  const title = titleResolved.title;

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

  const descriptionRaw = data.description != null ? String(data.description).trim() : '';
  const confidence = mapGeminiConfiancaExtracao(data.confianca_extracao ?? data.confidence);
  const reviewReason = normalizeFlyerReviewReason(data.motivo_revisao ?? data.reviewReason);
  return {
    title,
    ...(descriptionRaw.length >= 2 ? { description: descriptionRaw } : {}),
    artists,
    category: normalizeFlyerIaGeminiCategory(
      String(data.categoria_evento || data.category || 'shows'),
      {
        title,
        description: descriptionRaw.length >= 2 ? descriptionRaw : undefined,
        venueName: String(data.venueName || '').trim() || undefined,
      }
    ),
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
    ...(titleResolved.titleInferred ? { titleInferred: true } : {}),
    ...(confidence ? { confidence } : {}),
    ...(reviewReason ? { reviewReason } : {}),
  };
}

function collectCoercedEvents(
  rows: Array<GeminiFlyerExtractedFields | null>
): GeminiFlyerExtractedFields[] {
  const events = rows.filter((row): row is GeminiFlyerExtractedFields => row != null);
  if (events.length === 0) {
    throw new Error('Flyer IA: nenhum evento identificado na imagem');
  }
  return propagateFlyerSessionDates(consolidateSameSessionFlyerEvents(events));
}

function coerceFlyerEventsPayload(
  data: Record<string, unknown>,
  referenceYmd: string,
  captionHint?: string
): GeminiFlyerExtractedFields[] {
  if (Array.isArray(data.eventos) && data.eventos.length > 0) {
    return coerceCaptureEventsPayload(data, referenceYmd, { captionHint });
  }

  const eventsRaw = data.events;
  if (Array.isArray(eventsRaw) && eventsRaw.length > 0) {
    const hasCaptureShape = eventsRaw.some((item) => {
      const row = item as Record<string, unknown>;
      return row.atracao != null || row.titulo_evento != null;
    });
    if (hasCaptureShape) {
      return coerceCaptureEventsPayload(data, referenceYmd, { captionHint });
    }
    return collectCoercedEvents(
      eventsRaw.map((item) =>
        coerceFlyerEventItem(item as Record<string, unknown>, { captionHint })
      )
    );
  }
  // Compat: resposta antiga em objeto único
  if (data.title != null || data.venueName != null || data.date != null) {
    const single = coerceFlyerEventItem(data, { captionHint });
    if (single) {
      return [single];
    }
  }
  throw new Error('Flyer IA: nenhum evento identificado na imagem');
}

async function requestFlyerGeminiJson(input: {
  images: Array<{ mimeType: string; base64: string }>;
  caption?: string;
  todayYmd: string;
  promptSuffix?: string;
}): Promise<string> {
  const promptText =
    buildFlyerCaptureVisionPrompt(input.todayYmd) + (input.promptSuffix ?? '');

  const parts: object[] = [{ text: promptText }];
  const caption = (input.caption || '').trim();
  if (caption) {
    parts.push({
      text: `Texto complementar / legenda (uso secundário):\n${caption.slice(0, 4000)}`,
    });
  }
  for (const image of input.images) {
    parts.push({ inline_data: { mime_type: image.mimeType, data: image.base64 } });
  }

  const payload = await geminiGenerateContent(parts, {
    throttleMode: 'interactive',
    generationConfig: {
      temperature: 0.12,
      maxOutputTokens: FLYER_GEMINI_MAX_OUTPUT_TOKENS,
      responseMimeType: 'application/json',
      responseSchema: FLYER_CAPTURE_RESPONSE_SCHEMA as unknown as Record<string, unknown>,
    },
  });

  const raw = extractGeminiResponseText(payload);
  if (!raw) {
    throw new Error('Flyer IA: Gemini não retornou dados');
  }
  return raw;
}

function coerceFromGeminiRaw(
  raw: string,
  referenceYmd: string,
  captionHint?: string
): GeminiFlyerExtractedFields[] {
  return coerceFlyerEventsPayload(parseFlyerGeminiJsonPayload(raw), referenceYmd, captionHint);
}

export type ExtractFlyerEventsWithGeminiInput = {
  imageBuffer?: Buffer;
  imageBuffers?: Buffer[];
  mimeType?: string;
  mimeTypes?: Array<string | undefined>;
  caption?: string;
};

function selectFlyerGeminiBuffers(input: ExtractFlyerEventsWithGeminiInput): Buffer[] {
  if (input.imageBuffers && input.imageBuffers.length > 0) {
    return input.imageBuffers;
  }
  if (input.imageBuffer) {
    return [input.imageBuffer];
  }
  throw new Error('Flyer IA: nenhuma imagem fornecida');
}

async function inlineImagesFromBuffers(
  buffers: Buffer[],
  mimeType?: string,
  mimeTypes?: Array<string | undefined>
): Promise<Array<{ mimeType: string; base64: string }>> {
  const out: Array<{ mimeType: string; base64: string }> = [];
  for (let i = 0; i < buffers.length; i += 1) {
    const part = await bufferAsGeminiInlinePart(
      buffers[i]!,
      mimeTypes?.[i] ?? mimeType
    );
    out.push(part);
  }
  return out;
}

export async function extractFlyerEventsWithGemini(
  input: ExtractFlyerEventsWithGeminiInput
): Promise<GeminiFlyerExtractedFields[]> {
  const todayYmd = formatYmdInBahia(new Date());
  const buffers = selectFlyerGeminiBuffers(input);
  const images = await inlineImagesFromBuffers(buffers, input.mimeType, input.mimeTypes);
  const captionHint = (input.caption || '').trim() || undefined;

  const sequenceSuffix =
    images.length > 1 ? FLYER_SEQUENCE_FRAMES_SUFFIX : '';

  const visionInput = {
    images,
    caption: input.caption,
    todayYmd,
    promptSuffix: sequenceSuffix,
  };

  let lastParseError: unknown;
  const coerceOrThrow = (raw: string): GeminiFlyerExtractedFields[] =>
    coerceFromGeminiRaw(raw, todayYmd, captionHint);

  let events: GeminiFlyerExtractedFields[];
  try {
    const raw = await requestFlyerGeminiJson(visionInput);
    events = coerceOrThrow(raw);
  } catch (err: unknown) {
    lastParseError = err;
    if (!isFlyerGeminiJsonParseFailure(err)) {
      throw err;
    }
    const rawRetry = await requestFlyerGeminiJson({
      ...visionInput,
      promptSuffix: sequenceSuffix + FLYER_JSON_RETRY_PROMPT_SUFFIX,
    });
    try {
      events = coerceOrThrow(rawRetry);
    } catch (retryErr: unknown) {
      if (isFlyerGeminiJsonParseFailure(retryErr) || isFlyerGeminiJsonParseFailure(lastParseError)) {
        throw new Error(
          'Flyer IA: não foi possível ler a programação deste print. Recorte a imagem ou envie partes menores da agenda.'
        );
      }
      throw retryErr;
    }
  }

  const { events: kept, genericDiscarded } = partitionFlyerExtractRows(events);
  if (kept.length === 0) {
    if (genericDiscarded.length > 0) {
      throw new Error('Flyer IA: aviso genérico — sem evento para ingestão');
    }
    throw new Error('Flyer IA: nenhum evento identificado na imagem');
  }
  return kept;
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