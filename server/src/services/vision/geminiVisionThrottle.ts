/** Espaçamento entre chamadas Gemini Vision (plano free ~10–15 RPM). */

const DEFAULT_GEMINI_VISION_DELAY_MS = 5500;

let lastVisionRequestAtMs = 0;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function getGeminiVisionDelayMs(): number {
  const raw = Number(process.env.GEMINI_VISION_DELAY_MS ?? DEFAULT_GEMINI_VISION_DELAY_MS);
  if (!Number.isFinite(raw) || raw < 0) return DEFAULT_GEMINI_VISION_DELAY_MS;
  return Math.max(0, Math.min(60_000, raw));
}

/** Aguarda intervalo mínimo desde a última requisição Vision. */
export async function waitGeminiVisionSlot(): Promise<void> {
  const delayMs = getGeminiVisionDelayMs();
  if (delayMs === 0) return;
  const now = Date.now();
  const elapsed = now - lastVisionRequestAtMs;
  if (elapsed < delayMs) {
    await sleep(delayMs - elapsed);
  }
  lastVisionRequestAtMs = Date.now();
}

/** Para testes — não usar em produção. */
export function resetGeminiVisionThrottleForTests(): void {
  lastVisionRequestAtMs = 0;
}