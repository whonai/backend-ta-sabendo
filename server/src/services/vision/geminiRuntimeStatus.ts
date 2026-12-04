export type GeminiRuntimeStatus = {
  configured: boolean;
  blockers: string[];
  visionModel: string;
};

export function getGeminiApiKey(): string | null {
  const key = process.env.GEMINI_API_KEY?.trim();
  return key || null;
}

/**
 * Modelo padrão para OCR de flyers (AI Studio, dez/2026).
 * Projetos novos recebem 404 em gemini-2.5-flash — API sugere 3.5-flash-lite.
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

export function resolveGeminiVisionModel(configuredRaw?: string): string {
  const configured = String(configuredRaw ?? process.env.GEMINI_VISION_MODEL ?? '').trim();
  if (!configured) return DEFAULT_GEMINI_VISION_MODEL;
  if (LEGACY_GEMINI_VISION_MODELS.has(configured)) {
    return DEFAULT_GEMINI_VISION_MODEL;
  }
  return configured;
}

export function getGeminiVisionModel(): string {
  return resolveGeminiVisionModel();
}

export function getGeminiRuntimeStatus(): GeminiRuntimeStatus {
  const blockers: string[] = [];
  if (!getGeminiApiKey()) {
    blockers.push('GEMINI_API_KEY ausente (Google AI Studio → API key)');
  }
  return {
    configured: blockers.length === 0,
    blockers,
    visionModel: getGeminiVisionModel(),
  };
}

export function assertGeminiReadyForVision(): void {
  const status = getGeminiRuntimeStatus();
  if (!status.configured) {
    throw new Error(`Gemini não configurado: ${status.blockers.join(' | ')}`);
  }
}