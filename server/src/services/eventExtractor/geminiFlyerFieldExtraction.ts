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
import { logFlyerGeminiExtractionSummary } from './flyerGeminiExtractionLog';
import {
  buildFlyerAddressRaw,
  parseFlyerLocationCandidatesFromGemini,
} from './flyerLocationCandidates';

export type { GeminiFlyerExtractedFields } from './flyerIaExtractedFields';
import type { GeminiFlyerExtractedFields } from './flyerIaExtractedFields';

/** Alinhado ao default de geminiGenerateContent e limite típico dos modelos vision. */
const FLYER_GEMINI_MAX_OUTPUT_TOKENS = 8192;

const FLYER_SEQUENCE_FRAMES_SUFFIX = `

SEQUÊNCIA DE QUADROS:
- As imagens seguintes são quadros diferentes do MESMO post/reel, em ordem cronológica.
- Se o primeiro quadro tiver data (DD/MM ou dia da semana) e quadros seguintes listarem apenas atrações/horários do MESMO dia, repita a mesma data para todos os eventos desse dia.
- Horários diferentes no mesmo dia = eventos SEPARADOS. Locais diferentes = eventos SEPARADOS.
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

  let startTime = '';
  let startTimeMissing = true;
  if (data.startTime != null && String(data.startTime).trim() !== '') {
    const normalized = normalizeHm(String(data.startTime));
    if (/^\d{2}:\d{2}$/.test(normalized)) {
      startTime = normalized;
      startTimeMissing = false;
    }
  }

  const state = String(data.state || '')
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
  const locationCandidates = parseFlyerLocationCandidatesFromGemini(data);
  const addressRaw = buildFlyerAddressRaw({
    venueName: String(data.venueName || '').trim(),
    neighborhood: String(data.neighborhood || '').trim(),
    suggestedAddress: String(data.suggestedAddress || '').trim(),
    city: String(data.city || '').trim(),
    state,
  });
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
    city: String(data.city || '').trim(),
    state,
    suggestedAddress: String(data.suggestedAddress || '').trim(),
    isOnline,
    price: isFree ? 'Gratuito' : price || '',
    isFree,
    ...(titleResolved.titleInferred ? { titleInferred: true } : {}),
    ...(confidence ? { confidence } : {}),
    ...(reviewReason ? { reviewReason } : {}),
    ...(startTimeMissing ? { startTimeMissing: true } : {}),
    ...(locationCandidates.length > 0 ? { locationCandidates } : {}),
    ...(addressRaw ? { addressRaw } : {}),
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
  referenceYmd: string;
  postPublishedYmd?: string;
  promptSuffix?: string;
}): Promise<string> {
  const promptText =
    buildFlyerCaptureVisionPrompt({
      referenceYmd: input.referenceYmd,
      postPublishedYmd: input.postPublishedYmd,
    }) + (input.promptSuffix ?? '');

  const parts: object[] = [{ text: promptText }];
  const caption = (input.caption || '').trim();
  if (caption) {
    parts.push({
      text: `Legenda do post/Reel (cruzar com o visual — mesma prioridade para data, horário, local, endereço e preço):\n${caption.slice(0, 4000)}`,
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
  /** YYYY-MM-DD — default: hoje em Bahia; ingestão IG deve passar data do post quando houver. */
  referenceYmd?: string;
  /** ISO ou Date do post — ancora "hoje/amanhã" na legenda. */
  postTimestamp?: string | Date;
  logPrefix?: string;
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

function resolveFlyerExtractionReferenceYmd(input: ExtractFlyerEventsWithGeminiInput): {
  referenceYmd: string;
  postPublishedYmd?: string;
} {
  const postDate =
    input.postTimestamp != null
      ? input.postTimestamp instanceof Date
        ? input.postTimestamp
        : new Date(input.postTimestamp)
      : null;
  const postPublishedYmd =
    postDate && !Number.isNaN(postDate.getTime()) ? formatYmdInBahia(postDate) : undefined;

  let referenceYmd = (input.referenceYmd || '').trim();
  if (!isValidYmd(referenceYmd)) {
    referenceYmd = postPublishedYmd || formatYmdInBahia(new Date());
  }
  return { referenceYmd, postPublishedYmd };
}

export async function extractFlyerEventsWithGemini(
  input: ExtractFlyerEventsWithGeminiInput
): Promise<GeminiFlyerExtractedFields[]> {
  const { referenceYmd, postPublishedYmd } = resolveFlyerExtractionReferenceYmd(input);
  const buffers = selectFlyerGeminiBuffers(input);
  const images = await inlineImagesFromBuffers(buffers, input.mimeType, input.mimeTypes);
  const captionHint = (input.caption || '').trim() || undefined;
  const logPrefix = input.logPrefix || '[FlyerGemini]';

  const sequenceSuffix =
    images.length > 1 ? FLYER_SEQUENCE_FRAMES_SUFFIX : '';

  const visionInput = {
    images,
    caption: input.caption,
    referenceYmd,
    postPublishedYmd,
    promptSuffix: sequenceSuffix,
  };

  let lastParseError: unknown;
  let parseRetried = false;
  const coerceOrThrow = (raw: string): GeminiFlyerExtractedFields[] =>
    coerceFromGeminiRaw(raw, referenceYmd, captionHint);

  let events: GeminiFlyerExtractedFields[];
  try {
    const raw = await requestFlyerGeminiJson(visionInput);
    events = coerceOrThrow(raw);
  } catch (err: unknown) {
    lastParseError = err;
    if (!isFlyerGeminiJsonParseFailure(err)) {
      throw err;
    }
    parseRetried = true;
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

  logFlyerGeminiExtractionSummary(
    logPrefix,
    {
      eventCount: kept.length,
      frameCount: images.length,
      referenceYmd,
      hadCaption: Boolean(captionHint),
      genericDiscarded: genericDiscarded.length,
      parseRetried,
    },
    kept
  );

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