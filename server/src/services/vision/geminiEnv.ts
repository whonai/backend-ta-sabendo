/**
 * Padrão alinhado à doc Google: substituto de gemini-2.5-flash para generateContent.
 * @see https://ai.google.dev/gemini-api/docs/models
 */
export const DEFAULT_GEMINI_VISION_MODEL = 'gemini-3.5-flash-lite';

/** Remapeados automaticamente para DEFAULT (evita 404 no Render). */
const LEGACY_GEMINI_VISION_MODELS = new Set([
  'gemini-2.0-flash',
  'gemini-2.0-flash-lite',
  'gemini-1.5-flash',
  'gemini-1.5-flash-latest',
  'gemini-1.5-flash-8b',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.5-pro',
]);

export function getGeminiApiKey(): string | null {
  const key = process.env.GEMINI_API_KEY?.trim();
  return key || null;
}

export function resolveGeminiVisionModel(configuredRaw?: string): string {
  const configured = String(configuredRaw ?? process.env.GEMINI_VISION_MODEL ?? '').trim();
  if (!configured) return DEFAULT_GEMINI_VISION_MODEL;
  if (LEGACY_GEMINI_VISION_MODELS.has(configured)) {
    return DEFAULT_GEMINI_VISION_MODEL;
  }
  return configured;
}