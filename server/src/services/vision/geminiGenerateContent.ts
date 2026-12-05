import { assertGeminiReadyForVision, getGeminiApiKey } from './geminiRuntimeStatus';
import { ensureGeminiVisionModelReady } from './geminiVisionModelResolve';
import { waitGeminiVisionSlot } from './geminiVisionThrottle';

const GEMINI_GENERATE_CONTENT_HOST = 'https://generativelanguage.googleapis.com/v1beta';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function extractGeminiResponseText(payload: unknown): string {
  if (!payload || typeof payload !== 'object') return '';
  const candidates = (payload as { candidates?: unknown[] }).candidates;
  if (!Array.isArray(candidates) || candidates.length === 0) return '';
  const parts = (candidates[0] as { content?: { parts?: unknown[] } })?.content?.parts;
  if (!Array.isArray(parts)) return '';
  return parts
    .map((p) => {
      if (!p || typeof p !== 'object') return '';
      return String((p as { text?: string }).text ?? '').trim();
    })
    .filter(Boolean)
    .join('\n')
    .trim();
}

export type GeminiGenerationConfig = {
  temperature?: number;
  maxOutputTokens?: number;
  responseMimeType?: string;
  responseSchema?: Record<string, unknown>;
};

export type GeminiGenerateContentOptions = {
  generationConfig?: GeminiGenerationConfig;
  /** Coleta Instagram: fila ~5,5s. Flyer IA manual: sem espera artificial. */
  throttleMode?: 'batch' | 'interactive';
};

export async function geminiGenerateContent(
  parts: object[],
  options?: GeminiGenerateContentOptions
): Promise<unknown> {
  assertGeminiReadyForVision();
  const apiKey = getGeminiApiKey()!;
  const model = await ensureGeminiVisionModelReady();
  const url = `${GEMINI_GENERATE_CONTENT_HOST}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const generationConfig: GeminiGenerationConfig = {
    temperature: 0.15,
    maxOutputTokens: 8192,
    ...options?.generationConfig,
  };

  const body = JSON.stringify({
    contents: [{ parts }],
    generationConfig,
  });

  const GEMINI_FETCH_TIMEOUT_MS = 90_000;
  const MAX_NETWORK_ATTEMPTS = 3;

  const attempt = async (): Promise<Response> => {
    if (options?.throttleMode !== 'interactive') {
      await waitGeminiVisionSlot();
    }
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), GEMINI_FETCH_TIMEOUT_MS);
    try {
      return await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timeoutId);
    }
  };

  let res: Response | null = null;
  let lastNetworkError: unknown;
  for (let networkTry = 1; networkTry <= MAX_NETWORK_ATTEMPTS; networkTry += 1) {
    try {
      res = await attempt();
      lastNetworkError = undefined;
      break;
    } catch (err: unknown) {
      lastNetworkError = err;
      const name = err instanceof Error ? err.name : '';
      const msg = err instanceof Error ? err.message : String(err);
      const retriable =
        name === 'AbortError' ||
        msg.toLowerCase().includes('fetch failed') ||
        msg.toLowerCase().includes('network');
      // eslint-disable-next-line no-console
      console.warn(
        `[Gemini] tentativa ${networkTry}/${MAX_NETWORK_ATTEMPTS} falhou (${msg})${
          retriable && networkTry < MAX_NETWORK_ATTEMPTS ? ' — retry' : ''
        }`
      );
      if (!retriable || networkTry === MAX_NETWORK_ATTEMPTS) {
        throw new Error(
          `Gemini: falha de rede ao contactar a API (${msg}). Tente de novo em instantes.`
        );
      }
      await sleep(2_000 * networkTry);
    }
  }
  if (!res) {
    const msg =
      lastNetworkError instanceof Error
        ? lastNetworkError.message
        : String(lastNetworkError ?? 'fetch failed');
    throw new Error(`Gemini: falha de rede (${msg}).`);
  }

  if (res.status === 429) {
    // eslint-disable-next-line no-console
    console.warn('[Gemini] HTTP 429 — aguardando 15s e tentando de novo (RPM free tier)');
    await sleep(15_000);
    res = await attempt();
  }

  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Gemini HTTP ${res.status}: ${text.slice(0, 400) || res.statusText}`);
  }

  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`Gemini retornou JSON inválido: ${text.slice(0, 200)}`);
  }
}