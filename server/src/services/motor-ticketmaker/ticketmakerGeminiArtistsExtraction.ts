import { SYMPLA_EVENT_ARTISTS_EXTRACTION_RULES } from '@ta-rolando/motor-sympla';
import {
  geminiGenerateContent,
  extractGeminiResponseText,
} from '../vision/geminiGenerateContent';
import { bufferAsGeminiInlinePart } from '../vision/geminiImagePrepare';
import { sanitizeArtistsList } from '../../utils/sanitizeArtistsList';

const TICKETMAKER_ARTISTS_RESPONSE_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    artists: {
      type: 'array',
      items: { type: 'string' },
    },
  },
  required: ['artists'],
};

const TICKETMAKER_ARTISTS_SYSTEM_PROMPT = `Você extrai SOMENTE o line-up (artistas, bandas, blocos carnavalescos, DJs) de eventos vendidos na TicketMaker (Brasil).

Responda APENAS com JSON válido, sem markdown, no formato exato:
{"artists":["Nome 1","Nome 2"]}

${SYMPLA_EVENT_ARTISTS_EXTRACTION_RULES}`;

const MAX_DESCRIPTION_CHARS_FOR_GEMINI = 48_000;

function stripJsonFence(raw: string): string {
  const t = raw.trim();
  if (t.startsWith('```')) {
    return t.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  }
  return t;
}

/** Parse estrito do payload Gemini — sempre retorna array (pode ser vazio). */
export function parseTicketmakerArtistsGeminiJson(raw: string): string[] {
  const jsonText = stripJsonFence(raw);
  const data = JSON.parse(jsonText) as { artists?: unknown };
  if (!data || typeof data !== 'object' || !Array.isArray(data.artists)) {
    throw new Error('TicketMaker Gemini: JSON sem campo artists (array)');
  }
  return sanitizeArtistsList(data.artists);
}

function buildTextUserBlock(input: {
  title: string;
  description: string;
}): string {
  const title = input.title.trim();
  const description = input.description.trim().slice(0, MAX_DESCRIPTION_CHARS_FOR_GEMINI);
  return [
    'Título do evento:',
    title || '(sem título)',
    '',
    'Descrição integral do evento (TicketMaker — única fonte textual):',
    description || '(sem descrição na página)',
  ].join('\n');
}

async function requestTicketmakerArtistsJson(
  parts: object[]
): Promise<string[]> {
  const payload = await geminiGenerateContent(parts, {
    throttleMode: 'batch',
    generationConfig: {
      temperature: 0.1,
      maxOutputTokens: 2048,
      responseMimeType: 'application/json',
      responseSchema: TICKETMAKER_ARTISTS_RESPONSE_SCHEMA,
    },
  });
  const raw = extractGeminiResponseText(payload);
  if (!raw) {
    throw new Error('TicketMaker Gemini: resposta vazia');
  }
  return parseTicketmakerArtistsGeminiJson(raw);
}

export type ExtractTicketmakerArtistsWithGeminiInput = {
  title: string;
  description: string;
  flyerImage?: Buffer;
  flyerMimeHint?: string;
};

export async function extractTicketmakerArtistsFromDescriptionWithGemini(
  input: ExtractTicketmakerArtistsWithGeminiInput
): Promise<string[]> {
  const parts: object[] = [
    { text: TICKETMAKER_ARTISTS_SYSTEM_PROMPT },
    { text: buildTextUserBlock(input) },
  ];
  return requestTicketmakerArtistsJson(parts);
}

export async function extractTicketmakerArtistsFromFlyerWithGemini(input: {
  title: string;
  flyerImage: Buffer;
  flyerMimeHint?: string;
}): Promise<string[]> {
  const inline = await bufferAsGeminiInlinePart(
    input.flyerImage,
    input.flyerMimeHint || 'image/jpeg'
  );
  const parts: object[] = [
    { text: TICKETMAKER_ARTISTS_SYSTEM_PROMPT },
    {
      text: [
        'Leia o flyer/imagem do evento e extraia apenas nomes de atrações musicais (artistas, bandas, blocos, DJs).',
        `Título (contexto): ${input.title.trim() || '(sem título)'}`,
      ].join('\n'),
    },
    { inlineData: { mimeType: inline.mimeType, data: inline.base64 } },
  ];
  return requestTicketmakerArtistsJson(parts);
}