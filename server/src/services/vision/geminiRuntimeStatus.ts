export type GeminiRuntimeStatus = {
  configured: boolean;
  blockers: string[];
};

export function getGeminiApiKey(): string | null {
  const key = process.env.GEMINI_API_KEY?.trim();
  return key || null;
}

/** Modelo com cota generosa no AI Studio; 2.0-flash foi descontinuado na API. */
export const DEFAULT_GEMINI_VISION_MODEL = 'gemini-2.5-flash';

const DEPRECATED_GEMINI_VISION_MODELS = new Set([
  'gemini-2.0-flash',
  'gemini-2.0-flash-lite',
  'gemini-1.5-flash',
  'gemini-1.5-flash-latest',
]);

export function getGeminiVisionModel(): string {
  const configured = String(process.env.GEMINI_VISION_MODEL || '').trim();
  if (!configured) return DEFAULT_GEMINI_VISION_MODEL;
  if (DEPRECATED_GEMINI_VISION_MODELS.has(configured)) {
    return DEFAULT_GEMINI_VISION_MODEL;
  }
  return configured;
}

export function getGeminiRuntimeStatus(): GeminiRuntimeStatus {
  const blockers: string[] = [];
  if (!getGeminiApiKey()) {
    blockers.push('GEMINI_API_KEY ausente (Google AI Studio → API key)');
  }
  return { configured: blockers.length === 0, blockers };
}

export function assertGeminiReadyForVision(): void {
  const status = getGeminiRuntimeStatus();
  if (!status.configured) {
    throw new Error(`Gemini não configurado: ${status.blockers.join(' | ')}`);
  }
}