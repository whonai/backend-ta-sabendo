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
  price: string;
  isFree: boolean;
};

const FLYER_RESPONSE_SCHEMA = {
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
    'price',
    'isFree',
  ],
} as const;

function buildFlyerVisionPrompt(todayYmd: string): string {
  return [
    'Você extrai dados de UM evento a partir da ARTE do flyer (imagem).',
    `Data de referência (hoje, America/Bahia): ${todayYmd}.`,
    '',
    'Prioridade: leia primeiro o texto IMPRESSO no flyer (título, atrações, local, data, horário, preço).',
    'Use legenda/texto complementar só para preencher lacunas — nunca substitua o que está claro na arte.',
    'Não use @ de perfil divulgador como venueName.',
    'Não use trecho de letra de música como título se o flyer tiver nome oficial do evento.',
    'Resolva datas relativas ("nesta sexta", "dia 19") para YYYY-MM-DD com base na data de referência.',
    'startTime em HH:mm (24h). state = sigla UF (2 letras).',
    'category: shows (shows e festas) | barzinho (bar/pub/boteco/acústico) | infantil | teatro_arte (teatro/cinema/mostra/exposição) | ar_livre (esporte/feira/trilha).',
    'Se não houver preço e for gratuito, isFree=true e price="Grátis".',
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

function coerceExtracted(data: Record<string, unknown>): GeminiFlyerExtractedFields {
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

  return {
    title,
    artists,
    category: normalizeFlyerIaGeminiCategory(String(data.category || 'shows'), {
      title,
    }),
    date,
    startTime,
    venueName: String(data.venueName || '').trim() || 'Local a confirmar',
    neighborhood: String(data.neighborhood || '').trim(),
    city: String(data.city || '').trim() || 'Feira de Santana',
    state: state || 'BA',
    price: isFree ? 'Grátis' : price || '',
    isFree,
  };
}

export async function extractFlyerFieldsWithGemini(input: {
  imageBuffer: Buffer;
  mimeType?: string;
  caption?: string;
}): Promise<GeminiFlyerExtractedFields> {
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
    generationConfig: {
      temperature: 0.12,
      maxOutputTokens: 2048,
      responseMimeType: 'application/json',
      responseSchema: FLYER_RESPONSE_SCHEMA as unknown as Record<string, unknown>,
    },
  });

  const raw = extractGeminiResponseText(payload);
  if (!raw) {
    throw new Error('Flyer IA: Gemini não retornou dados');
  }

  return coerceExtracted(parseFlyerJson(raw));
}