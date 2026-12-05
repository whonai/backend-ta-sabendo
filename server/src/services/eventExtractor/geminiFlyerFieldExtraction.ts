import { geminiGenerateContent, extractGeminiResponseText } from '../vision/geminiGenerateContent';
import { bufferAsGeminiInlinePart } from '../vision/geminiImagePrepare';
import {
  formatYmdInBahia,
  isValidYmd,
  normalizeHm,
} from '../../utils/eventSchedule';
import { normalizeFlyerIaGeminiCategory } from './flyerIaCategory';

export type GeminiFlyerExtractedFields = {
  title: string;
  artists: string[];
  category: string;
  date: string;
  startTime: string;
  venueName: string;
  neighborhood: string;
  city: string;
  state: string;
  suggestedAddress: string;
  isOnline: boolean;
  price: string;
  isFree: boolean;
};

const FLYER_EVENT_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    artists: { type: 'array', items: { type: 'string' } },
    category: {
      type: 'string',
      enum: ['shows', 'barzinho', 'infantil', 'teatro_arte', 'ar_livre'],
    },
    date: { type: 'string', description: 'YYYY-MM-DD' },
    startTime: { type: 'string', description: 'HH:mm 24h' },
    venueName: { type: 'string' },
    neighborhood: { type: 'string' },
    city: { type: 'string' },
    state: { type: 'string', description: 'Sigla UF, ex: BA' },
    suggestedAddress: {
      type: 'string',
      description: 'Endereço postal completo conhecido do espaço, se existir',
    },
    isOnline: { type: 'boolean' },
    price: { type: 'string' },
    isFree: { type: 'boolean' },
  },
  required: [
    'title',
    'artists',
    'category',
    'date',
    'startTime',
    'venueName',
    'neighborhood',
    'city',
    'state',
    'suggestedAddress',
    'isOnline',
    'price',
    'isFree',
  ],
} as const;

const FLYER_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    events: {
      type: 'array',
      items: FLYER_EVENT_SCHEMA,
      minItems: 1,
    },
  },
  required: ['events'],
} as const;

function buildFlyerVisionPrompt(todayYmd: string): string {
  return [
    'Você extrai dados de evento(s) a partir de flyer, arte ou print de celular (imagem).',
    `Data de referência (hoje, America/Bahia): ${todayYmd}.`,
    '',
    'IGNORE completamente elementos de UI do print: hora do aparelho, bateria, barras de status, ícones do Instagram/WhatsApp, botões e molduras do app. Foque só no conteúdo do(s) evento(s).',
    '',
    'Prioridade: leia o texto IMPRESSO no flyer (título, atrações, local, data, horário, preço).',
    'Use legenda/texto complementar só para preencher lacunas — nunca substitua o que está claro na arte.',
    'Não use @ de perfil divulgador como venueName.',
    'Não use trecho de letra de música como título se o flyer tiver nome oficial do evento.',
    'Resolva datas relativas ("nesta sexta", "dia 19") para YYYY-MM-DD com base na data de referência.',
    'startTime em HH:mm (24h). state = sigla UF (2 letras).',
    'category: shows (shows e festas) | barzinho (bar/pub/boteco/acústico) | infantil | teatro_arte (teatro/cinema/mostra/exposição) | ar_livre (esporte/feira/trilha).',
    'Se não houver preço e for gratuito, isFree=true e price="Grátis".',
    '',
    'GEOGRAFIA (obrigatório quando houver local físico):',
    '- Se o flyer citar só nome de espaço, parque, praça, bairro ou ponto (ex: "Parque do Queimado - Liberdade", "Alto do Andu", "Concha Acústica", "Lagoa Grande"), use seu conhecimento geográfico para preencher city (ex: Salvador), state (ex: BA), neighborhood e suggestedAddress (endereço completo conhecido do espaço, se existir).',
    '- isOnline=false sempre que houver local físico ou nome de espaço/bairro. isOnline=true apenas para eventos explicitamente online/stream sem local físico.',
    '',
    'MÚLTIPLOS EVENTOS: se a imagem for agenda cultural ou listagem com vários eventos, retorne um objeto por evento em events[]. Se for um único flyer, events deve ter exatamente 1 item.',
  ].join('\n');
}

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
    price: isFree ? 'Grátis' : price || '',
    isFree,
  };
}

function coerceFlyerEventsPayload(data: Record<string, unknown>): GeminiFlyerExtractedFields[] {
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

  const parts: object[] = [{ text: buildFlyerVisionPrompt(todayYmd) }];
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
      responseSchema: FLYER_RESPONSE_SCHEMA as unknown as Record<string, unknown>,
    },
  });

  const raw = extractGeminiResponseText(payload);
  if (!raw) {
    throw new Error('Flyer IA: Gemini não retornou dados');
  }

  return coerceFlyerEventsPayload(parseFlyerJson(raw));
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