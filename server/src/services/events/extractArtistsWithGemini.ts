import {
  geminiGenerateContent,
  extractGeminiResponseText,
} from '../vision/geminiGenerateContent';
import { resolveGeminiEventEnrichmentModel } from '../vision/geminiEnv';
import {
  GEMINI_EVENT_CATEGORY_CLASSIFICATION_RULES,
  GEMINI_OFFICIAL_EVENT_CATEGORY_LABELS,
  appEventSlugFromGeminiCategoryLabel,
} from './geminiEventCategorySchema';

const EVENT_ENRICHMENT_RESPONSE_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    artists: {
      type: 'array',
      items: { type: 'string' },
    },
    category: {
      type: 'string',
      enum: [...GEMINI_OFFICIAL_EVENT_CATEGORY_LABELS],
    },
  },
  required: ['artists', 'category'],
};

const MAX_DESCRIPTION_CHARS = 48_000;
const MAX_RAW_ARTISTS_CHARS = 12_000;

const GEMINI_ARTISTS_INSTRUCTION = `Analise o título, a descrição e os dados brutos de um evento. Extraia APENAS os nomes reais de artistas, cantores, bandas, DJs ou atrações musicais/artísticas que vão se apresentar. Classifique o evento em UMA categoria oficial.
REGRAS ESTRITAS (artists):
- NÃO inclua o nome do evento/festa, nome do local/casa de show, cidade, data, horário, estilo musical, regras de open bar, trechos de sinopse ou termos genéricos (como 'música boa', 'convidados especiais', 'programação musical').
- Se o texto não mencionar claramente nenhum artista, banda ou DJ específico, retorne uma lista vazia: [].

${GEMINI_EVENT_CATEGORY_CLASSIFICATION_RULES}`;

function stripJsonFence(raw: string): string {
  const t = raw.trim();
  if (t.startsWith('```')) {
    return t.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  }
  return t;
}

export type GeminiEventEnrichmentPayload = {
  artists: string[];
  categorySlug: string;
  categoryLabel: string;
};

export function parseGeminiEventEnrichmentJson(raw: string): GeminiEventEnrichmentPayload {
  const jsonText = stripJsonFence(raw);
  const data = JSON.parse(jsonText) as { artists?: unknown; category?: unknown };
  if (!data || typeof data !== 'object' || !Array.isArray(data.artists)) {
    throw new Error('Gemini enrichment: JSON sem campo artists (array)');
  }
  const categoryLabel = typeof data.category === 'string' ? data.category.trim() : '';
  if (!categoryLabel) {
    throw new Error('Gemini enrichment: JSON sem campo category');
  }
  const out: string[] = [];
  for (const entry of data.artists) {
    if (typeof entry !== 'string') continue;
    const trimmed = entry.replace(/\s+/g, ' ').trim();
    if (trimmed.length >= 2) out.push(trimmed);
  }
  const categorySlug = appEventSlugFromGeminiCategoryLabel(categoryLabel);
  return { artists: out, categorySlug, categoryLabel };
}

/** @deprecated use parseGeminiEventEnrichmentJson */
export function parseGeminiArtistsJson(raw: string): string[] {
  return parseGeminiEventEnrichmentJson(raw).artists;
}

function formatRawArtistsBlock(rawArtists: unknown): string {
  if (rawArtists == null) return '(vazio)';
  if (Array.isArray(rawArtists)) {
    const lines = rawArtists
      .filter((x): x is string => typeof x === 'string')
      .map((s) => s.trim())
      .filter(Boolean);
    if (lines.length === 0) return '(vazio)';
    return lines.join('\n').slice(0, MAX_RAW_ARTISTS_CHARS);
  }
  if (typeof rawArtists === 'string' && rawArtists.trim()) {
    return rawArtists.trim().slice(0, MAX_RAW_ARTISTS_CHARS);
  }
  return '(vazio)';
}

function buildUserPrompt(input: {
  title: string;
  description: string;
  rawArtists: unknown;
}): string {
  const title = input.title.trim();
  const description = input.description.trim().slice(0, MAX_DESCRIPTION_CHARS);
  return [
    GEMINI_ARTISTS_INSTRUCTION,
    '',
    'Título do evento:',
    title || '(sem título)',
    '',
    'Descrição:',
    description || '(sem descrição)',
    '',
    'Dados brutos de artists (pré-extração — podem estar errados; use só como pista):',
    formatRawArtistsBlock(input.rawArtists),
  ].join('\n');
}

/**
 * Extrai line-up + categoria via Gemini (Structured Outputs / JSON schema).
 */
export async function extractEventArtistsAndCategoryWithGemini(
  title: string,
  description: string,
  rawArtists: unknown
): Promise<GeminiEventEnrichmentPayload> {
  const parts: object[] = [{ text: buildUserPrompt({ title, description, rawArtists }) }];
  const payload = await geminiGenerateContent(parts, {
    throttleMode: 'batch',
    model: resolveGeminiEventEnrichmentModel(),
    generationConfig: {
      temperature: 0.1,
      maxOutputTokens: 2048,
      responseMimeType: 'application/json',
      responseSchema: EVENT_ENRICHMENT_RESPONSE_SCHEMA,
    },
  });
  const raw = extractGeminiResponseText(payload);
  if (!raw) {
    throw new Error('Gemini enrichment: resposta vazia');
  }
  return parseGeminiEventEnrichmentJson(raw);
}

/** @deprecated use extractEventArtistsAndCategoryWithGemini */
export async function extractArtistsWithGemini(
  title: string,
  description: string,
  rawArtists: unknown
): Promise<string[]> {
  const result = await extractEventArtistsAndCategoryWithGemini(title, description, rawArtists);
  return result.artists;
}