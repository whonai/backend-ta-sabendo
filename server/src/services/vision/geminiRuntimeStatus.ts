export type GeminiRuntimeStatus = {
  configured: boolean;
  blockers: string[];
};

export function getGeminiApiKey(): string | null {
  const key = process.env.GEMINI_API_KEY?.trim();
  return key || null;
}

export function getGeminiVisionModel(): string {
  return String(process.env.GEMINI_VISION_MODEL || 'gemini-2.0-flash').trim();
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