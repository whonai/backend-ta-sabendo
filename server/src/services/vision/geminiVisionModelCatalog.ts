/**
 * Ordem de fallback para OCR de imagem (generateContent + inline image).
 *
 * Fontes (dez/2026):
 * - https://ai.google.dev/gemini-api/docs/models — 2.5-flash deprecado → `gemini-3.5-flash-lite`
 * - Mesma página: projetos novos em 2.5-flash-lite → Gemini 4 Hydrogen ou 3.5 Flash-Lite
 * - https://ai.google.dev/gemini-api/docs/models/gemini-3.5-flash-lite — aceita Image in
 */
export const GEMINI_VISION_MODEL_DOCS_URL =
  'https://ai.google.dev/gemini-api/docs/models/gemini-3.5-flash-lite';

export const GEMINI_MODELS_LIST_API =
  'https://generativelanguage.googleapis.com/v1beta/models';

export const GEMINI_VISION_MODEL_CANDIDATES = [
  'gemini-3.5-flash-lite',
  'gemini-4-hydrogen',
  'gemini-3.1-flash-lite',
  'gemini-3.6-flash',
  'gemini-3.8-flash',
] as const;

export type GeminiVisionModelCandidate = (typeof GEMINI_VISION_MODEL_CANDIDATES)[number];